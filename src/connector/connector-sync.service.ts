import { Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import { ConnectorControlPlaneClient, ConnectorWork } from "./connector-control-plane.client";

@Injectable()
export class ConnectorSyncService {
  constructor(private readonly cp: ConnectorControlPlaneClient) {}

  private stableEventId(parts: string[]) {
    return createHash("sha256").update(parts.join("|")).digest("hex");
  }

  private selectedTables(work: ConnectorWork, discovered: any[]) {
    const selected = work.selection?.selectedTables ?? [];
    if (!selected.length) return []; // default deny
    const wanted = new Set(selected.map((t: any) => String(t.name || t.table || t)).filter(Boolean));
    return discovered.filter((t) => wanted.has(t.name));
  }

  async discover(work: ConnectorWork): Promise<any[]> {
    const engine = work.dataSource.engine;
    const cred = process.env.SOURCE_CREDENTIAL || "";
    if (!cred) throw new Error("SOURCE_CREDENTIAL is required for connector runtime");

    if (engine === "postgresql") return this.discoverPg(work, cred);
    if (engine === "mysql") return this.discoverMysql(work, cred);
    if (engine === "mssql") return this.discoverMssql(work, cred);
    if (engine === "mongodb") return this.discoverMongo(work, cred);
    return [];
  }

  private async discoverPg(work: ConnectorWork, cred: string) {
    const { Client } = await import("pg");
    const ssl = work.dataSource.tls_mode === "disable" ? false : { rejectUnauthorized: true };
    const client = new Client({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
    await client.connect();
    try {
      const res = await client.query(`SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2,ordinal_position LIMIT 3000`);
      return this.shapeSql(res.rows);
    } finally { await client.end().catch(() => {}); }
  }

  private async discoverMysql(work: ConnectorWork, cred: string) {
    // @ts-ignore
    const mysql = await import("mysql2/promise");
    const ssl = work.dataSource.tls_mode === "disable" ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
    const conn = await mysql.createConnection({ uri: cred, ssl, connectTimeout: 8000 } as any);
    try {
      const [rows] = await conn.query(`SELECT TABLE_SCHEMA table_schema,TABLE_NAME table_name,COLUMN_NAME column_name,DATA_TYPE data_type FROM information_schema.columns WHERE TABLE_SCHEMA NOT IN ('mysql','information_schema','performance_schema','sys') ORDER BY 1,2,ORDINAL_POSITION LIMIT 3000`);
      return this.shapeSql(rows as any[]);
    } finally { await conn.end().catch(() => {}); }
  }

  private async discoverMssql(work: ConnectorWork, cred: string) {
    // @ts-ignore
    const mssql = await import("mssql");
    const pool = await mssql.connect(cred);
    try {
      const res = await pool.request().query(`SELECT TOP 3000 TABLE_SCHEMA table_schema,TABLE_NAME table_name,COLUMN_NAME column_name,DATA_TYPE data_type FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA') ORDER BY 1,2,ORDINAL_POSITION`);
      return this.shapeSql(res.recordset as any[]);
    } finally { await pool.close().catch(() => {}); }
  }

  private shapeSql(rows: any[]) {
    const map = new Map<string, any>();
    for (const r of rows) {
      const key = `${r.table_schema}.${r.table_name}`;
      if (!map.has(key)) map.set(key, { schema: r.table_schema, name: r.table_name, columns: [] });
      map.get(key).columns.push({ name: r.column_name, dataType: r.data_type });
    }
    return Array.from(map.values());
  }

  private async discoverMongo(work: ConnectorWork, cred: string) {
    // @ts-ignore
    const mongo = await import("mongodb");
    const client = new mongo.MongoClient(cred, { tls: work.dataSource.tls_mode !== "disable", serverSelectionTimeoutMS: 8000 });
    await client.connect();
    try {
      const db = client.db(work.dataSource.database_name || undefined);
      const cols = await db.listCollections({}, { nameOnly: true }).toArray();
      const out: any[] = [];
      for (const c of cols.slice(0, 200)) {
        const sample = await db.collection(c.name).find({}).limit(30).toArray();
        const fields = new Map<string, Set<string>>();
        for (const doc of sample) this.flattenFields(doc, "", fields);
        out.push({ schema: db.databaseName, name: c.name, columns: Array.from(fields.entries()).map(([name, types]) => ({ name, dataType: Array.from(types).join("|") })), observed: true });
      }
      return out;
    } finally { await client.close().catch(() => {}); }
  }

  private flattenFields(obj: any, prefix: string, out: Map<string, Set<string>>) {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      const type = Array.isArray(v) ? "array" : (v === null ? "null" : typeof v === "object" ? ((v as any)?.constructor?.name || "object") : typeof v);
      if (!out.has(path)) out.set(path, new Set());
      out.get(path)!.add(type);
      if (v && typeof v === "object" && !Array.isArray(v) && prefix.split(".").length < 3) this.flattenFields(v, path, out);
    }
  }

  async syncOnce(work: ConnectorWork) {
    const discovered = await this.discover(work);
    if (discovered.length) await this.cp.reportDiscovery(discovered);

    const selected = this.selectedTables(work, discovered);
    if (!selected.length) return { discovered: discovered.length, selected: 0, mode: "idle-no-selection" };

    if (work.dataSource.engine === "mongodb") {
      await this.snapshotMongo(work, selected);
      await this.mongoChangeStreamWindow(work);
      return { discovered: discovered.length, selected: selected.length, mode: "mongo-snapshot+change-stream" };
    }

    // SQL snapshot baseline (resumable). Then CDC:
    await this.snapshotSql(work, selected);
    if (work.dataSource.engine === "postgresql" && this.pgLogicalConfigured(work)) {
      await this.incrementalPgLogical(work);
      return { discovered: discovered.length, selected: selected.length, mode: "postgres-snapshot+logical-slot" };
    }
    await this.incrementalSql(work, selected);
    return { discovered: discovered.length, selected: selected.length, mode: `sql-snapshot+cursor-cdc${work.dataSource.engine === "postgresql" ? "" : ""}` };
  }

  private pgLogicalConfigured(work: ConnectorWork): boolean {
    const cfg = (work.dataSource.source_config ?? {}) as any;
    return String(cfg.cdcMode || "").toLowerCase() === "logical_slot" && !!cfg.logicalSlot;
  }

  private async snapshotSql(work: ConnectorWork, tables: any[]) {
    const engine = work.dataSource.engine;
    const cred = process.env.SOURCE_CREDENTIAL || "";
    const logical = engine === "postgresql" && this.pgLogicalConfigured(work);
    const snapshotBoundaryLsn = logical ? await this.capturePgLsn(work, cred).catch(() => null) : null;
    for (const t of tables) {
      const streamKey = `${t.schema}.${t.name}`;
      const cp = this.checkpointFor(work, streamKey);
      if (cp.snapshotDone) continue; // snapshot completed; incremental CDC/checkpoint reset controls next phase
      const offset = Number(cp.snapshotOffset ?? 0);
      const limit = 500;
      const rows = await this.readRows(engine, work, cred, t, limit, offset);
      if (!rows.length) {
        await this.cp.ingest({
          streamKey,
          kind: "snapshot",
          checkpoint: { ...cp, table: streamKey, snapshotDone: true, snapshotOffset: offset, at: new Date().toISOString(), engine, schemaHash: work.selection?.schemaHash ?? null, snapshotLsn: cp.snapshotLsn ?? snapshotBoundaryLsn ?? null },
          events: [],
        });
        continue;
      }
      const events = rows.map((row: any, idx: number) => ({
        eventId: this.stableEventId([work.dataSource.id, t.schema, t.name, "snapshot", String(offset + idx), String(row?.id ?? row?._id ?? ""), JSON.stringify(row).slice(0, 200)]),
        table: t.name,
        op: "snapshot",
        payload: row,
        eventTime: new Date().toISOString(),
      }));
      const nextOffset = offset + rows.length;
      const done = rows.length < limit;
      await this.cp.ingest({
        streamKey,
        kind: "snapshot",
        checkpoint: { ...cp, table: streamKey, snapshotDone: done, snapshotOffset: nextOffset, at: new Date().toISOString(), engine, schemaHash: work.selection?.schemaHash ?? null, snapshotLsn: cp.snapshotLsn ?? snapshotBoundaryLsn ?? null },
        events,
      });
    }
  }

  private async capturePgLsn(work: ConnectorWork, cred: string): Promise<string | null> {
    const { Client } = await import("pg");
    const ssl = work.dataSource.tls_mode === "disable" ? false : { rejectUnauthorized: true };
    const client = new Client({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
    await client.connect();
    try {
      const res = await client.query("SELECT pg_current_wal_lsn()::text AS lsn");
      return (res.rows?.[0]?.lsn as string) || null;
    } finally {
      await client.end().catch(() => {});
    }
  }

  private async ensurePgLogicalSetup(work: ConnectorWork, tables: any[], cred: string): Promise<{ slot: string; publication: string | null; startLsn: string | null }> {
    const cfg = (work.dataSource.source_config ?? {}) as any;
    const slot = String(cfg.logicalSlot);
    const publication = cfg.logicalPublication ? String(cfg.logicalPublication) : `onapulse_${work.dataSource.id.replace(/-/g, "").slice(0, 16)}`;
    const autoProvision = cfg.autoProvisionLogical === true;
    const { Client } = await import("pg");
    const ssl = work.dataSource.tls_mode === "disable" ? false : { rejectUnauthorized: true };
    const client = new Client({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
    await client.connect();
    try {
      const lsnRes = await client.query("SELECT pg_current_wal_lsn()::text AS lsn");
      const startLsn = (lsnRes.rows?.[0]?.lsn as string) || null;

      if (autoProvision) {
        // Publication for selected tables (best-effort; requires CREATE privilege).
        const tableRefs = tables.map((t) => `${this.quoteIdent('postgresql', t.schema)}.${this.quoteIdent('postgresql', t.name)}`);
        const pubRes = await client.query("SELECT 1 FROM pg_publication WHERE pubname = $1", [publication]);
        if (pubRes.rowCount === 0) {
          if (tableRefs.length > 0) {
            await client.query(`CREATE PUBLICATION ${this.quoteIdent('postgresql', publication)} FOR TABLE ${tableRefs.join(", ")}`);
          } else {
            await client.query(`CREATE PUBLICATION ${this.quoteIdent('postgresql', publication)} FOR ALL TABLES`);
          }
        }

        // Slot (best-effort; requires replication privilege).
        const slotRes = await client.query("SELECT 1 FROM pg_replication_slots WHERE slot_name = $1", [slot]);
        if (slotRes.rowCount === 0) {
          await client.query("SELECT pg_create_logical_replication_slot($1, 'pgoutput')", [slot]);
        }
      }

      return { slot, publication, startLsn };
    } finally {
      await client.end().catch(() => {});
    }
  }

  private async readRows(engine: string, work: ConnectorWork, cred: string, t: any, limit: number, offset = 0): Promise<any[]> {
    const ref = this.tableRef(engine, t);
    const orderCol = this.pickOrderColumn(t.columns || []);
    const orderSql = orderCol ? ` ORDER BY ${this.quoteIdent(engine, orderCol)} ASC` : "";
    if (engine === "postgresql") {
      const { Client } = await import("pg");
      const ssl = work.dataSource.tls_mode === "disable" ? false : { rejectUnauthorized: true };
      const client = new Client({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
      await client.connect();
      try { const res = await client.query(`SELECT * FROM ${ref}${orderSql} OFFSET $1 LIMIT $2`, [offset, limit]); return res.rows; }
      finally { await client.end().catch(() => {}); }
    }
    if (engine === "mysql") {
      // @ts-ignore
      const mysql = await import("mysql2/promise");
      const ssl = work.dataSource.tls_mode === "disable" ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
      const conn = await mysql.createConnection({ uri: cred, ssl, connectTimeout: 8000 } as any);
      try { const [rows] = await conn.query(`SELECT * FROM ${ref}${orderSql} LIMIT ? OFFSET ?`, [limit, offset]); return rows as any[]; }
      finally { await conn.end().catch(() => {}); }
    }
    // @ts-ignore
    const mssql = await import("mssql");
    const pool = await mssql.connect(cred);
    try {
      const req = pool.request();
      req.input("offset", offset);
      req.input("limit", limit);
      const mssqlOrder = orderSql || " ORDER BY (SELECT NULL)";
      const res = await req.query(`SELECT * FROM ${ref}${mssqlOrder} OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`);
      return res.recordset as any[];
    }
    finally { await pool.close().catch(() => {}); }
  }

  private async snapshotMongo(work: ConnectorWork, tables: any[]) {
    const cred = process.env.SOURCE_CREDENTIAL || "";
    // @ts-ignore
    const mongo = await import("mongodb");
    const client = new mongo.MongoClient(cred, { tls: work.dataSource.tls_mode !== "disable", serverSelectionTimeoutMS: 8000 });
    await client.connect();
    try {
      const db = client.db(work.dataSource.database_name || undefined);
      for (const c of tables) {
        const streamKey = `mongo:${db.databaseName}.${c.name}`;
        const cp = this.checkpointFor(work, streamKey);
        if (cp.snapshotDone) continue;
        const offset = Number(cp.snapshotOffset ?? 0);
        const limit = 500;
        const docs = await db.collection(c.name).find({}).skip(offset).limit(limit).toArray();
        if (!docs.length) {
          await this.cp.ingest({ streamKey, kind: "snapshot", checkpoint: { ...cp, collection: c.name, snapshotDone: true, snapshotOffset: offset, at: new Date().toISOString(), schemaHash: work.selection?.schemaHash ?? null }, events: [] });
          continue;
        }
        const events = docs.map((doc: any, idx: number) => ({
          eventId: this.stableEventId([work.dataSource.id, db.databaseName, c.name, "snapshot", String(offset + idx), String(doc?._id ?? "")]),
          table: c.name,
          op: "snapshot",
          payload: doc,
          eventTime: new Date().toISOString(),
        }));
        const nextOffset = offset + docs.length;
        await this.cp.ingest({
          streamKey,
          kind: "snapshot",
          checkpoint: { ...cp, collection: c.name, snapshotDone: docs.length < limit, snapshotOffset: nextOffset, at: new Date().toISOString(), schemaHash: work.selection?.schemaHash ?? null },
          events,
        });
      }
    } finally { await client.close().catch(() => {}); }
  }

  private async mongoChangeStreamWindow(work: ConnectorWork) {
    const cred = process.env.SOURCE_CREDENTIAL || "";
    // @ts-ignore
    const mongo = await import("mongodb");
    const client = new mongo.MongoClient(cred, { tls: work.dataSource.tls_mode !== "disable" });
    await client.connect();
    const db = client.db(work.dataSource.database_name || undefined);
    const cp = (work.checkpoints || []).find((c) => c.streamKey === "mongo:default")?.checkpoint || {};
    const options: any = { fullDocument: "updateLookup" };
    if (cp.resumeToken) options.resumeAfter = cp.resumeToken;
    const stream = db.watch([], options);
    let batch: any[] = [];
    let lastToken: any = cp.resumeToken;
    const flush = async () => {
      if (!batch.length) return;
      await this.cp.ingest({ streamKey: "mongo:default", kind: "cdc", checkpoint: { resumeToken: lastToken, at: new Date().toISOString(), schemaHash: work.selection?.schemaHash ?? null }, events: batch });
      batch = [];
    };
    const timer = setTimeout(async () => { try { await flush(); } catch {} try { await stream.close(); } catch {} }, 15000);
    try {
      for await (const change of stream as any) {
        lastToken = change._id;
        const coll = change?.ns?.coll || "unknown";
        batch.push({
          eventId: this.stableEventId([work.dataSource.id, "mongo", String(change.clusterTime || ""), JSON.stringify(change._id)]),
          table: coll,
          op: change.operationType,
          payload: change.fullDocument || change.documentKey || {},
          eventTime: new Date().toISOString(),
        });
        if (batch.length >= 100) await flush();
      }
      await flush();
    } finally {
      clearTimeout(timer);
      try { await stream.close(); } catch {}
      try { await client.close(); } catch {}
    }
  }

  private checkpointFor(work: ConnectorWork, streamKey: string): Record<string, any> {
    return ((work.checkpoints || []).find((c) => c.streamKey === streamKey)?.checkpoint as Record<string, any>) || {};
  }

  private pickCursorColumn(columns: any[]): string | null {
    const names = new Set((columns || []).map((c: any) => String(c.name || c.column_name || "").toLowerCase()));
    for (const c of ["updated_at", "modified_at", "updatedon", "last_modified_at", "created_at", "id"]) {
      if (names.has(c)) return c;
    }
    return null;
  }

  private pickOrderColumn(columns: any[]): string | null {
    const cols = (columns || []).map((c: any) => String(c.name || c.column_name || "")).filter(Boolean);
    const lower = new Map(cols.map((c: string) => [c.toLowerCase(), c]));
    for (const c of ["id", "_id", "uuid", "created_at", "updated_at"]) {
      const found = lower.get(c);
      if (found) return found;
    }
    return cols[0] ?? null;
  }

  private quoteIdent(engine: string, name: string): string {
    if (engine === "mysql") return "`" + name.replace(/`/g, "``") + "`";
    if (engine === "mssql") return "[" + name.replace(/\]/g, "]]") + "]";
    return '"' + name.replace(/"/g, '""') + '"';
  }

  private tableRef(engine: string, t: any): string {
    return `${this.quoteIdent(engine, t.schema)}.${this.quoteIdent(engine, t.name)}`;
  }

  private async incrementalSql(work: ConnectorWork, tables: any[]) {
    const engine = work.dataSource.engine;
    const cred = process.env.SOURCE_CREDENTIAL || "";
    for (const t of tables) {
      const cursor = this.pickCursorColumn(t.columns || []);
      if (!cursor) continue; // no safe cursor; snapshot baseline already ran
      const streamKey = `${t.schema}.${t.name}`;
      const cp = this.checkpointFor(work, streamKey);
      const lastCursor = cp.cursorValue ?? null;
      const rows = await this.readRowsIncremental(engine, work, cred, t, cursor, lastCursor, 500);
      if (!rows.length) continue;
      const events = rows.map((row: any, idx: number) => ({
        eventId: this.stableEventId([work.dataSource.id, t.schema, t.name, "cdc", String(row?.id ?? row?._id ?? ""), String(row?.[cursor] ?? idx), JSON.stringify(row).slice(0, 200)]),
        table: t.name,
        op: "upsert",
        payload: row,
        eventTime: row?.[cursor] ? new Date(row[cursor]).toISOString() : new Date().toISOString(),
      }));
      const maxCursor = rows[rows.length - 1]?.[cursor] ?? lastCursor;
      await this.cp.ingest({
        streamKey,
        kind: "cdc",
        checkpoint: { ...cp, table: streamKey, cursorColumn: cursor, cursorValue: maxCursor, at: new Date().toISOString(), engine, schemaHash: work.selection?.schemaHash ?? null, mode: "cursor-poll" },
        events,
      });
    }
  }

  private async incrementalPgLogical(work: ConnectorWork) {
    const cred = process.env.SOURCE_CREDENTIAL || "";
    const cfg = (work.dataSource.source_config ?? {}) as any;
    const configuredSlot = String(cfg.logicalSlot);
    const configuredPublication = cfg.logicalPublication ? String(cfg.logicalPublication) : undefined;
    const streamKey = "postgres:logical";
    const cp = this.checkpointFor(work, streamKey);
    const tableCheckpoints = (work.checkpoints || []).filter((c) => String(c.streamKey || "").includes(".")).map((c: any) => c.checkpoint || {});
    const snapshotLsn = cp.lsn || cp.snapshotLsn || tableCheckpoints.find((c: any) => c.snapshotLsn)?.snapshotLsn || null;

    // Best-effort provisioning (only when explicitly enabled) to make logical mode runnable.
    let slot = configuredSlot;
    let publication = configuredPublication ?? null;
    let provisionedStartLsn: string | null = null;
    if (cfg.autoProvisionLogical === true) {
      try {
        const discovered = await this.discover(work).catch(() => [] as any[]);
        const selected = this.selectedTables(work, discovered);
        const setup = await this.ensurePgLogicalSetup(work, selected, cred);
        slot = setup.slot || configuredSlot;
        publication = setup.publication ?? publication;
        provisionedStartLsn = setup.startLsn;
      } catch {
        // fall back to configured values; runtime will report safe error if slot/publication missing
      }
    }

    // @ts-ignore optional dependency used by connector runtime
    const mod = await import("pg-logical-replication");
    const { LogicalReplicationService, PgoutputPlugin } = mod as any;
    const service = new LogicalReplicationService({ connectionString: cred }, { acknowledge: { auto: false, timeoutSeconds: 0 } });
    const plugin = new PgoutputPlugin({ protoVersion: 1, publicationNames: publication ? [publication] : [] });
    const events: any[] = [];
    let lastLsn: string | null = snapshotLsn || provisionedStartLsn;
    const flush = async () => {
      if (!events.length) return;
      await this.cp.ingest({
        streamKey,
        kind: "cdc",
        checkpoint: { ...cp, lsn: lastLsn, slot, publication: publication ?? null, mode: "logical-slot", at: new Date().toISOString(), schemaHash: work.selection?.schemaHash ?? null },
        events: events.splice(0, events.length),
      });
    };
    const timer = setTimeout(async () => { try { await flush(); await service.stop(); } catch {} }, 10000);
    try {
      service.on("data", async (_lsn: string, msg: any) => {
        if (!msg?.tag) return;
        const tag = String(msg.tag);
        if (!["insert", "update", "delete"].includes(tag)) return;
        const table = msg.relation?.name || "unknown";
        const payload = msg.new || msg.old || msg.key || {};
        const eventId = this.stableEventId([work.dataSource.id, "pg-logical", slot, String(msg.transactionXid || ""), table, tag, JSON.stringify(payload).slice(0, 500)]);
        lastLsn = _lsn || lastLsn;
        events.push({ eventId, table, op: tag, payload, eventTime: new Date().toISOString() });
        if (events.length >= 100) {
          await flush();
          try { await service.acknowledge(_lsn); } catch {}
        }
      });
      await service.subscribe(plugin, slot, lastLsn || undefined);
      await flush();
      if (lastLsn) { try { await service.acknowledge(lastLsn); } catch {} }
    } finally {
      clearTimeout(timer);
      try { await service.stop(); } catch {}
    }
  }

  private async readRowsIncremental(engine: string, work: ConnectorWork, cred: string, t: any, cursor: string, lastCursor: any, limit: number): Promise<any[]> {
    const ref = this.tableRef(engine, t);
    const col = this.quoteIdent(engine, cursor);
    if (engine === "postgresql") {
      const { Client } = await import("pg");
      const ssl = work.dataSource.tls_mode === "disable" ? false : { rejectUnauthorized: true };
      const client = new Client({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
      await client.connect();
      try {
        const sql = lastCursor == null
          ? `SELECT * FROM ${ref} ORDER BY ${col} ASC LIMIT $1`
          : `SELECT * FROM ${ref} WHERE ${col} > $1 ORDER BY ${col} ASC LIMIT $2`;
        const res = await client.query(sql, lastCursor == null ? [limit] : [lastCursor, limit]);
        return res.rows;
      } finally { await client.end().catch(() => {}); }
    }
    if (engine === "mysql") {
      // @ts-ignore
      const mysql = await import("mysql2/promise");
      const ssl = work.dataSource.tls_mode === "disable" ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
      const conn = await mysql.createConnection({ uri: cred, ssl, connectTimeout: 8000 } as any);
      try {
        const sql = lastCursor == null
          ? `SELECT * FROM ${ref} ORDER BY ${col} ASC LIMIT ?`
          : `SELECT * FROM ${ref} WHERE ${col} > ? ORDER BY ${col} ASC LIMIT ?`;
        const [rows] = await conn.query(sql, lastCursor == null ? [limit] : [lastCursor, limit]);
        return rows as any[];
      } finally { await conn.end().catch(() => {}); }
    }
    // @ts-ignore
    const mssql = await import("mssql");
    const pool = await mssql.connect(cred);
    try {
      const req = pool.request();
      if (lastCursor == null) {
        req.input("limit", limit);
        const res = await req.query(`SELECT TOP (@limit) * FROM ${ref} ORDER BY ${col} ASC`);
        return res.recordset as any[];
      }
      req.input("lastCursor", lastCursor);
      req.input("limit", limit);
      const res = await req.query(`SELECT TOP (@limit) * FROM ${ref} WHERE ${col} > @lastCursor ORDER BY ${col} ASC`);
      return res.recordset as any[];
    } finally { await pool.close().catch(() => {}); }
  }
}
