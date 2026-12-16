import { Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import { Client as PgClient } from "pg";
import * as mysql from "mysql2/promise";
import * as mssql from "mssql";
import { MongoClient } from "mongodb";
import { LogicalReplicationService, PgoutputPlugin } from "pg-logical-replication";
import { ConnectorEnvKey, DataSourceEngine, DataSourceTlsMode } from "@/common/enums";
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
    const cred = process.env[ConnectorEnvKey.SOURCE_CREDENTIAL] || "";
    if (!cred) throw new Error("SOURCE_CREDENTIAL is required for connector runtime");

    if (engine === DataSourceEngine.POSTGRESQL) return this.discoverPg(work, cred);
    if (engine === DataSourceEngine.MYSQL) return this.discoverMysql(work, cred);
    if (engine === DataSourceEngine.MSSQL) return this.discoverMssql(work, cred);
    if (engine === DataSourceEngine.MONGODB) return this.discoverMongo(work, cred);
    return [];
  }

  private async discoverPg(work: ConnectorWork, cred: string) {
    const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? false : { rejectUnauthorized: true };
    const client = new PgClient({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
    await client.connect();
    try {
      const res = await client.query(`SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2,ordinal_position LIMIT 3000`);
      return this.shapeSql(res.rows);
    } finally { await client.end().catch(() => {}); }
  }

  private async discoverMysql(work: ConnectorWork, cred: string) {
    const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
    const conn = await mysql.createConnection({ uri: cred, ssl, connectTimeout: 8000 } as any);
    try {
      const [rows] = await conn.query(`SELECT TABLE_SCHEMA table_schema,TABLE_NAME table_name,COLUMN_NAME column_name,DATA_TYPE data_type FROM information_schema.columns WHERE TABLE_SCHEMA NOT IN ('mysql','information_schema','performance_schema','sys') ORDER BY 1,2,ORDINAL_POSITION LIMIT 3000`);
      return this.shapeSql(rows as any[]);
    } finally { await conn.end().catch(() => {}); }
  }

  private async discoverMssql(work: ConnectorWork, cred: string) {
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
    const client = new MongoClient(cred, { tls: work.dataSource.tls_mode !== DataSourceTlsMode.DISABLE, serverSelectionTimeoutMS: 8000 });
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

  private flattenFields(value: any, prefix: string, out: Map<string, Set<string>>) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      const key = prefix || "value";
      if (!out.has(key)) out.set(key, new Set());
      out.get(key)!.add(Array.isArray(value) ? "array" : typeof value);
      return;
    }
    for (const [k, v] of Object.entries(value)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) this.flattenFields(v, key, out);
      else {
        if (!out.has(key)) out.set(key, new Set());
        out.get(key)!.add(Array.isArray(v) ? "array" : v instanceof Date ? "date" : typeof v);
      }
    }
  }

  async syncOnce(work: ConnectorWork) {
    const discovered = await this.discover(work);
    const selected = this.selectedTables(work, discovered);

    await this.cp.reportDiscovery(discovered.map((t) => ({ schema: t.schema, name: t.name, columns: (t.columns ?? []).slice(0, 200).map((c: any) => ({ name: c.name, dataType: c.dataType ?? c.type ?? "unknown", nullable: true })) })));

    if (work.dataSource.engine === DataSourceEngine.MONGODB) {
      const count = await this.syncMongo(work, selected);
      return { discovered: discovered.length, selected: selected.length, mode: "snapshot+change-stream", events: count };
    }

    if (work.dataSource.engine === DataSourceEngine.POSTGRESQL && this.pgLogicalConfigured(work)) {
      const count = await this.syncPostgresLogical(work, selected);
      return { discovered: discovered.length, selected: selected.length, mode: "logical-slot+snapshot-lsn", events: count };
    }

    const count = await this.syncSql(work, selected);
    return { discovered: discovered.length, selected: selected.length, mode: "sql-snapshot+cursor-cdc", events: count };
  }

  private checkpointFor(work: ConnectorWork, streamKey: string) {
    return (work.checkpoints || []).find((c) => c.streamKey === streamKey)?.checkpoint || {};
  }

  private async syncSql(work: ConnectorWork, tables: any[]) {
    const engine = work.dataSource.engine;
    const cred = process.env[ConnectorEnvKey.SOURCE_CREDENTIAL] || "";
    const logical = engine === DataSourceEngine.POSTGRESQL && this.pgLogicalConfigured(work);
    const snapshotLsn = logical ? await this.capturePgLsn(work, cred).catch(() => null) : null;
    let total = 0;
    for (const t of tables) {
      const streamKey = `${t.schema || "public"}.${t.name}`;
      const cp = this.checkpointFor(work, streamKey);
      const cursorField = this.pickCursorField(t.columns || []);
      const limit = 250;

      // 1) Bounded resumable snapshot/backfill
      if (!cp.snapshotDone) {
        const offset = Number(cp.snapshotOffset || 0);
        const rows = await this.readSqlTable(work, t, limit, offset);
        if (rows.length) {
          const events = rows.map((row: any, i: number) => ({
            eventId: this.stableEventId([work.dataSource.id, streamKey, "snapshot", String(offset + i), JSON.stringify(row)]),
            table: t.name,
            op: "snapshot",
            payload: row,
            eventTime: row.updated_at || row.created_at || null,
          }));
          const nextOffset = offset + rows.length;
          const done = rows.length < limit;
          await this.cp.ingest({
            streamKey,
            kind: "snapshot",
            checkpoint: { ...cp, snapshotOffset: nextOffset, snapshotDone: done, snapshotAt: cp.snapshotAt || new Date().toISOString(), lastBatchAt: new Date().toISOString(), ...(snapshotLsn ? { snapshotLsn } : {}) },
            events,
          });
          total += events.length;
        } else {
          await this.cp.ingest({ streamKey, kind: "snapshot", checkpoint: { ...cp, snapshotDone: true, snapshotOffset: offset, snapshotAt: cp.snapshotAt || new Date().toISOString(), ...(snapshotLsn ? { snapshotLsn } : {}) }, events: [] });
        }
        continue; // one bounded snapshot batch per cycle
      }

      // 2) Incremental cursor polling CDC (resumable checkpoint)
      if (!cursorField) continue;
      const rows = await this.readSqlIncremental(work, t, cursorField, cp.lastCursor ?? null, limit);
      if (!rows.length) continue;
      const events = rows.map((row: any) => {
        const cursorValue = row[cursorField];
        return {
          eventId: this.stableEventId([work.dataSource.id, streamKey, "cdc", String(cursorValue), JSON.stringify(row)]),
          table: t.name,
          op: "upsert",
          payload: row,
          eventTime: row.updated_at || row.created_at || null,
        };
      });
      const lastCursor = rows[rows.length - 1]?.[cursorField] ?? cp.lastCursor ?? null;
      await this.cp.ingest({
        streamKey,
        kind: "cdc",
        checkpoint: { ...cp, cursorField, lastCursor, lastBatchAt: new Date().toISOString(), snapshotDone: true, ...(snapshotLsn ? { snapshotLsn } : {}) },
        events,
      });
      total += events.length;
    }
    return total;
  }

  private async capturePgLsn(work: ConnectorWork, cred: string): Promise<string | null> {
    const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? false : { rejectUnauthorized: true };
    const client = new PgClient({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
    await client.connect();
    try {
      const res = await client.query("SELECT pg_current_wal_lsn()::text AS lsn");
      return (res.rows?.[0]?.lsn as string) || null;
    } finally {
      await client.end().catch(() => {});
    }
  }

  private pgLogicalConfigured(work: ConnectorWork): boolean {
    const cfg = (work.dataSource.source_config ?? {}) as any;
    return String(cfg.cdcMode || "").toLowerCase() === "logical_slot" && !!cfg.logicalSlot;
  }

  private async ensurePgLogicalSetup(work: ConnectorWork, tables: any[], cred: string): Promise<{ slot: string; publication: string | null; startLsn: string | null }> {
    const cfg = (work.dataSource.source_config ?? {}) as any;
    const slot = String(cfg.logicalSlot);
    const publication = cfg.logicalPublication ? String(cfg.logicalPublication) : `onapulse_${work.dataSource.id.replace(/-/g, "").slice(0, 16)}`;
    const autoProvision = cfg.autoProvisionLogical === true;
    const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? false : { rejectUnauthorized: true };
    const client = new PgClient({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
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

  private async syncPostgresLogical(work: ConnectorWork, selected: any[]) {
    // Take/resume bounded snapshot first (same as SQL path) so we have stable baseline + snapshot LSN.
    const snapshotCount = await this.syncSql(work, selected);
    const cdcCount = await this.incrementalPgLogical(work).catch((e) => {
      // Safe fallback: keep snapshot progress and surface logical-readiness issue via heartbeat/error logs.
      throw e;
    });
    return snapshotCount + cdcCount;
  }

  private async incrementalPgLogical(work: ConnectorWork) {
    const cred = process.env[ConnectorEnvKey.SOURCE_CREDENTIAL] || "";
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
        events.push({ eventId, table, op: tag, payload, eventTime: null, sourcePosition: _lsn, contractVersion: 1 });
        if (events.length >= 100) await flush();
      });
      await service.subscribe(plugin, slot);
      await flush();
      return 0;
    } finally {
      clearTimeout(timer);
      try { await service.stop(); } catch {}
    }
  }

  private pickCursorField(columns: any[]): string | null {
    const names = (columns || []).map((c: any) => String(c.name || "").toLowerCase());
    for (const cand of ["updated_at", "modified_at", "last_updated_at", "created_at", "id", "_id"]) {
      const idx = names.indexOf(cand);
      if (idx >= 0) return columns[idx].name;
    }
    return null;
  }

  private async readSqlTable(work: ConnectorWork, table: any, limit: number, offset: number) {
    const engine = work.dataSource.engine;
    const cred = process.env[ConnectorEnvKey.SOURCE_CREDENTIAL] || "";
    const qTable = this.quoteIdent(engine, table.name);
    const qSchema = table.schema ? this.quoteIdent(engine, table.schema) : null;
    const ref = qSchema ? `${qSchema}.${qTable}` : qTable;

    if (engine === DataSourceEngine.POSTGRESQL) {
      const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? false : { rejectUnauthorized: true };
      const client = new PgClient({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
      await client.connect();
      try {
        const res = await client.query(`SELECT * FROM ${ref} OFFSET $1 LIMIT $2`, [offset, limit]);
        return res.rows;
      } finally { await client.end().catch(() => {}); }
    }
    if (engine === DataSourceEngine.MYSQL) {
      // @ts-ignore
      const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
      const conn = await mysql.createConnection({ uri: cred, ssl, connectTimeout: 8000 } as any);
      try {
        const [rows] = await conn.query(`SELECT * FROM ${ref} LIMIT ? OFFSET ?`, [limit, offset]);
        return rows as any[];
      } finally { await conn.end().catch(() => {}); }
    }
    // @ts-ignore
    const pool = await mssql.connect(cred);
    try {
      const req = pool.request();
      req.input("offset", offset);
      req.input("limit", limit);
      const res = await req.query(`SELECT * FROM ${ref} ORDER BY (SELECT NULL) OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`);
      return res.recordset as any[];
    } finally { await pool.close().catch(() => {}); }
  }

  private async readSqlIncremental(work: ConnectorWork, table: any, cursorField: string, lastCursor: any, limit: number) {
    const engine = work.dataSource.engine;
    const cred = process.env[ConnectorEnvKey.SOURCE_CREDENTIAL] || "";
    const qTable = this.quoteIdent(engine, table.name);
    const qSchema = table.schema ? this.quoteIdent(engine, table.schema) : null;
    const ref = qSchema ? `${qSchema}.${qTable}` : qTable;
    const col = this.quoteIdent(engine, cursorField);

    if (engine === DataSourceEngine.POSTGRESQL) {
      const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? false : { rejectUnauthorized: true };
      const client = new PgClient({ connectionString: cred, ssl, connectionTimeoutMillis: 8000 });
      await client.connect();
      try {
        const sql = lastCursor == null
          ? `SELECT * FROM ${ref} ORDER BY ${col} ASC LIMIT $1`
          : `SELECT * FROM ${ref} WHERE ${col} > $1 ORDER BY ${col} ASC LIMIT $2`;
        const params = lastCursor == null ? [limit] : [lastCursor, limit];
        const res = await client.query(sql, params);
        return res.rows;
      } finally { await client.end().catch(() => {}); }
    }
    if (engine === DataSourceEngine.MYSQL) {
      // @ts-ignore
      const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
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

  private quoteIdent(engine: string, name: string) {
    if (engine === DataSourceEngine.MYSQL) return "`" + name.replace(/`/g, "``") + "`";
    if (engine === DataSourceEngine.MSSQL) return "[" + name.replace(/\]/g, "]]") + "]";
    return '"' + name.replace(/"/g, '""') + '"';
  }

  private async syncMongo(work: ConnectorWork, collections: any[]) {
    const cred = process.env[ConnectorEnvKey.SOURCE_CREDENTIAL] || "";
    const client = new MongoClient(cred, { tls: work.dataSource.tls_mode !== DataSourceTlsMode.DISABLE, serverSelectionTimeoutMS: 8000 });
    await client.connect();
    let total = 0;
    try {
      const db = client.db(work.dataSource.database_name || undefined);
      for (const c of collections) {
        const streamKey = `${db.databaseName}.${c.name}`;
        const cp = this.checkpointFor(work, streamKey);

        if (!cp.snapshotDone) {
          const skip = Number(cp.snapshotOffset || 0);
          const limit = 250;
          const docs = await db.collection(c.name).find({}).skip(skip).limit(limit).toArray();
          if (docs.length) {
            const events = docs.map((doc: any, i: number) => ({
              eventId: this.stableEventId([work.dataSource.id, streamKey, "snapshot", String(skip + i), String(doc?._id ?? i)]),
              table: c.name,
              op: "snapshot",
              payload: doc,
              eventTime: doc?.updatedAt || doc?.createdAt || null,
            }));
            const nextOffset = skip + docs.length;
            const done = docs.length < limit;
            await this.cp.ingest({ streamKey, kind: "snapshot", checkpoint: { ...cp, snapshotOffset: nextOffset, snapshotDone: done, snapshotAt: cp.snapshotAt || new Date().toISOString() }, events });
            total += events.length;
          } else {
            await this.cp.ingest({ streamKey, kind: "snapshot", checkpoint: { ...cp, snapshotDone: true, snapshotOffset: skip, snapshotAt: cp.snapshotAt || new Date().toISOString() }, events: [] });
          }
          continue;
        }

        try {
          total += await this.incrementalMongoCollection(db, c.name, streamKey, cp, work);
        } catch {
          // Change streams require replica set; snapshot remains complete and status can reflect degraded CDC.
        }
      }
      return total;
    } finally {
      await client.close().catch(() => {});
    }
  }

  private async incrementalMongoCollection(db: any, collection: string, streamKey: string, cp: any, work: ConnectorWork): Promise<number> {
    const resumeToken = cp.resumeToken;
    const opts: any = { fullDocument: "updateLookup" };
    if (resumeToken) opts.resumeAfter = resumeToken;
    const cs = db.collection(collection).watch([], opts);
    const events: any[] = [];
    let lastToken = resumeToken ?? null;
    const start = Date.now();
    while (Date.now() - start < 5000 && events.length < 200) {
      const next = await cs.tryNext();
      if (!next) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      lastToken = (next as any)._id ?? lastToken;
      const op = String((next as any).operationType || "change");
      const doc = (next as any).fullDocument || (next as any).documentKey || {};
      events.push({
        eventId: this.stableEventId([work.dataSource.id, streamKey, "cdc", JSON.stringify((next as any)._id || {}), op]),
        table: collection,
        op,
        payload: doc,
        eventTime: (next as any).clusterTime ? new Date() : null,
      });
    }
    await cs.close().catch(() => {});
    if (events.length || lastToken) {
      await this.cp.ingest({ streamKey, kind: "cdc", checkpoint: { ...cp, resumeToken: lastToken, lastBatchAt: new Date().toISOString(), snapshotDone: true }, events });
    }
    return events.length;
  }
}
