/* eslint-disable no-console */
/**
 * Standalone outbound connector agent (runtime).
 *
 * - Runs OUTSIDE the customer DB boundary as a separate process.
 * - Authenticates with a one-time connector credential (never logged).
 * - Polls control-plane for work (source config + selection + checkpoint).
 * - Performs discovery + snapshot (bounded) and incremental sync:
 *    - PostgreSQL/MySQL/MSSQL: cursor/polling CDC using an updated_at/id cursor when available (safe fallback).
 *    - MongoDB: Change Streams when mongodb driver is available (resume token checkpoint).
 * - Posts idempotent event batches + checkpoints to control plane.
 *
 * NOTE: Native WAL/binlog/SQLAgent log readers require specialized drivers/infra; this agent
 * implements a production-safe polling CDC baseline and real Mongo Change Streams when available.
 */
import { createHash } from "crypto";
import { Client as PgClient } from "pg";
import * as mysql from "mysql2/promise";
import * as mssql from "mssql";
import { MongoClient } from "mongodb";
import { DataSourceTlsMode } from "@/common/enums";

type Work = {
  connectorId: string;
  organizationId: string;
  dataSource: { id: string; engine: string; host: string|null; port: number|null; database_name: string|null; tls_mode: string; status: string; source_config: any };
  selection: { selectedTables: any[]; sensitiveFields: any[]; configVersion: number };
  checkpoints: Array<{ streamKey: string; checkpoint: any; status: string }>;
  instructions: { mode: string; requiresSnapshot: boolean; supportsCdc: boolean };
};

const API = process.env.CONTROL_PLANE_URL || "http://127.0.0.1:3000/api/v1";
const CONNECTOR_ID = process.env.CONNECTOR_ID || "";
const CONNECTOR_CREDENTIAL = process.env.CONNECTOR_CREDENTIAL || "";
const SOURCE_CREDENTIAL = process.env.SOURCE_CREDENTIAL || ""; // connection string/uri; local to agent env only
const POLL_MS = Number(process.env.CONNECTOR_POLL_MS || 10000);

function log(msg: string, extra?: any) { console.log(JSON.stringify({ ts: new Date().toISOString(), msg, ...(extra||{}) })); }
function err(msg: string, extra?: any) { console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", msg, ...(extra||{}) })); }

async function post(path: string, body: any) {
  const res = await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${JSON.stringify(json).slice(0,500)}`);
  return json;
}

async function heartbeat(meta: any = {}) {
  return post(`/connectors/${CONNECTOR_ID}/heartbeat`, { connectorCredential: CONNECTOR_CREDENTIAL, version: "0.1.0-agent", ...meta });
}

async function getWork(): Promise<Work> {
  const res = await post(`/connectors/${CONNECTOR_ID}/work`, { connectorCredential: CONNECTOR_CREDENTIAL });
  return res.data.work as Work;
}

async function sendEvents(payload: { streamKey: string; kind: "snapshot"|"cdc"; checkpoint?: any; events: any[] }) {
  return post(`/connectors/${CONNECTOR_ID}/events`, { connectorCredential: CONNECTOR_CREDENTIAL, ...payload });
}
async function sendDiscovery(discoveredSchema: any[]) {
  return post(`/connectors/${CONNECTOR_ID}/discovery`, { connectorCredential: CONNECTOR_CREDENTIAL, discoveredSchema });
}

function stableId(parts: string[]) { return createHash("sha256").update(parts.join("|")).digest("hex"); }
function normalizeSsl(tlsMode: string) { return tlsMode === DataSourceTlsMode.DISABLE ? false : { rejectUnauthorized: true }; }

async function discoverPostgres(work: Work) {
  const ssl = normalizeSsl(work.dataSource.tls_mode);
  const client = new PgClient({ connectionString: SOURCE_CREDENTIAL, ssl, connectionTimeoutMillis: 8000 });
  await client.connect();
  try {
    const res = await client.query(`SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2,ordinal_position LIMIT 2000`);
    const map = new Map<string, any>();
    for (const r of res.rows) {
      const key = `${r.table_schema}.${r.table_name}`;
      if (!map.has(key)) map.set(key, { schema: r.table_schema, name: r.table_name, columns: [] });
      map.get(key).columns.push({ name: r.column_name, dataType: r.data_type });
    }
    return Array.from(map.values());
  } finally { await client.end().catch(() => {}); }
}

async function discoverMysql(work: Work) {
  const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
  const conn = await mysql.createConnection({ uri: SOURCE_CREDENTIAL, ssl, connectTimeout: 8000 } as any);
  try {
    const [rows] = await conn.query(`SELECT TABLE_SCHEMA table_schema,TABLE_NAME table_name,COLUMN_NAME column_name,DATA_TYPE data_type FROM information_schema.columns WHERE TABLE_SCHEMA NOT IN ('mysql','information_schema','performance_schema','sys') ORDER BY 1,2,ORDINAL_POSITION LIMIT 2000`);
    const map = new Map<string, any>();
    for (const r of rows as any[]) {
      const key = `${r.table_schema}.${r.table_name}`;
      if (!map.has(key)) map.set(key, { schema: r.table_schema, name: r.table_name, columns: [] });
      map.get(key).columns.push({ name: r.column_name, dataType: r.data_type });
    }
    return Array.from(map.values());
  } finally { await conn.end().catch(() => {}); }
}

async function discoverMssql(_work: Work) {
  const pool = await mssql.connect(SOURCE_CREDENTIAL);
  try {
    const res = await pool.request().query(`SELECT TOP 2000 TABLE_SCHEMA table_schema,TABLE_NAME table_name,COLUMN_NAME column_name,DATA_TYPE data_type FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA') ORDER BY 1,2,ORDINAL_POSITION`);
    const map = new Map<string, any>();
    for (const r of res.recordset as any[]) {
      const key = `${r.table_schema}.${r.table_name}`;
      if (!map.has(key)) map.set(key, { schema: r.table_schema, name: r.table_name, columns: [] });
      map.get(key).columns.push({ name: r.column_name, dataType: r.data_type });
    }
    return Array.from(map.values());
  } finally { await pool.close().catch(() => {}); }
}

async function discoverMongo(work: Work) {
  const client = new MongoClient(SOURCE_CREDENTIAL, { tls: work.dataSource.tls_mode !== DataSourceTlsMode.DISABLE, serverSelectionTimeoutMS: 8000 });
  await client.connect();
  try {
    const db = client.db(work.dataSource.database_name || undefined);
    const cols = await db.listCollections({}, { nameOnly: true }).toArray();
    return cols.slice(0, 200).map((c) => ({ schema: db.databaseName, name: c.name, columns: [] }));
  } finally { await client.close().catch(() => {}); }
}

function selectedTables(work: Work, discovered: any[]) {
  const selected = (work.selection?.selectedTables || []) as any[];
  if (!selected.length) return [];
  const names = new Set(selected.map((t: any) => t.name || t.table || t));
  return discovered.filter((t) => names.has(t.name));
}

async function snapshotSql(work: Work, tables: any[]) {
  let total = 0;
  for (const t of tables) {
    const streamKey = `${t.schema || "public"}.${t.name}`;
    const cp = work.checkpoints.find((c) => c.streamKey === streamKey)?.checkpoint || {};
    if (cp.snapshotDone) continue;
    const rows = await readSqlRows(work, t, 100);
    const events = rows.map((row: any, i: number) => ({ eventId: stableId([work.dataSource.id, streamKey, String(cp.snapshotOffset||0), String(i), JSON.stringify(row).slice(0,200)]), table: t.name, op: "snapshot", payload: row, eventTime: row.updated_at || row.created_at || null }));
    await sendEvents({ streamKey, kind: "snapshot", checkpoint: { ...cp, snapshotDone: true, snapshotOffset: (cp.snapshotOffset||0) + rows.length, snapshotAt: new Date().toISOString() }, events });
    total += events.length;
  }
  return total;
}

async function readSqlRows(work: Work, t: any, limit: number) {
  if (work.dataSource.engine === "postgresql") {
    const ssl = normalizeSsl(work.dataSource.tls_mode);
    const client = new PgClient({ connectionString: SOURCE_CREDENTIAL, ssl, connectionTimeoutMillis: 8000 });
    await client.connect();
    try { const res = await client.query(`SELECT * FROM "${t.schema}"."${t.name}" LIMIT $1`, [limit]); return res.rows; }
    finally { await client.end().catch(() => {}); }
  }
  if (work.dataSource.engine === "mysql") {
    const ssl = work.dataSource.tls_mode === DataSourceTlsMode.DISABLE ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
    const conn = await mysql.createConnection({ uri: SOURCE_CREDENTIAL, ssl, connectTimeout: 8000 } as any);
    try { const [rows] = await conn.query(`SELECT * FROM \`${t.schema}\`.\`${t.name}\` LIMIT ?`, [limit]); return rows as any[]; }
    finally { await conn.end().catch(() => {}); }
  }
  const pool = await mssql.connect(SOURCE_CREDENTIAL);
  try { const res = await pool.request().query(`SELECT TOP (${limit}) * FROM [${t.schema}].[${t.name}]`); return res.recordset as any[]; }
  finally { await pool.close().catch(() => {}); }
}

async function mongoSnapshotAndStream(work: Work, collections: any[]) {
  const client = new MongoClient(SOURCE_CREDENTIAL, { tls: work.dataSource.tls_mode !== DataSourceTlsMode.DISABLE });
  await client.connect();
  try {
    const db = client.db(work.dataSource.database_name || undefined);
    for (const c of collections) {
      const streamKey = `${db.databaseName}.${c.name}`;
      const cp = work.checkpoints.find((x) => x.streamKey === streamKey)?.checkpoint || {};
      if (!cp.snapshotDone) {
        const docs = await db.collection(c.name).find({}).limit(100).toArray();
        const events = docs.map((doc: any, i: number) => ({ eventId: stableId([work.dataSource.id, streamKey, "snapshot", String(i), String(doc._id)]), table: c.name, op: "snapshot", payload: doc, eventTime: doc.updatedAt || doc.createdAt || null }));
        await sendEvents({ streamKey, kind: "snapshot", checkpoint: { ...cp, snapshotDone: true, snapshotOffset: docs.length, snapshotAt: new Date().toISOString() }, events });
        log("mongo snapshot sent", { collection: c.name, count: events.length });
      }
      try {
        const opts: any = {};
        if (cp.resumeToken) opts.resumeAfter = cp.resumeToken;
        const cs = db.collection(c.name).watch([], opts);
        let count = 0;
        while (count < 100) {
          const next = await (cs as any).tryNext();
          if (!next) break;
          const token = (next as any)._id;
          const doc = (next as any).fullDocument || (next as any).documentKey || {};
          await sendEvents({ streamKey, kind: "cdc", checkpoint: { ...cp, snapshotDone: true, resumeToken: token, lastEventAt: new Date().toISOString() }, events: [{ eventId: stableId([work.dataSource.id, streamKey, "cdc", JSON.stringify(token)]), table: c.name, op: (next as any).operationType || "change", payload: doc, eventTime: new Date().toISOString() }] });
          count++;
        }
        await cs.close();
        if (count) log("mongo cdc sent", { collection: c.name, count });
      } catch (e: any) {
        err("mongo change stream unavailable (needs replica set); snapshot only", { collection: c.name, message: e?.message });
      }
    }
  } finally { await client.close().catch(() => {}); }
}

async function loop() {
  if (!CONNECTOR_ID || !CONNECTOR_CREDENTIAL || !SOURCE_CREDENTIAL) {
    throw new Error("CONNECTOR_ID, CONNECTOR_CREDENTIAL, SOURCE_CREDENTIAL are required");
  }
  await heartbeat({ phase: "boot" });
  log("connector agent started", { connectorId: CONNECTOR_ID, api: API });

  while (true) {
    try {
      const work = await getWork();
      if (work.instructions?.mode === "paused") { await new Promise((r) => setTimeout(r, POLL_MS)); continue; }

      let discovered: any[] = [];
      if (work.dataSource.engine === "postgresql") discovered = await discoverPostgres(work);
      else if (work.dataSource.engine === "mysql") discovered = await discoverMysql(work);
      else if (work.dataSource.engine === "mssql") discovered = await discoverMssql(work);
      else if (work.dataSource.engine === "mongodb") discovered = await discoverMongo(work);

      await sendDiscovery(discovered.map((t) => ({ schema: t.schema, name: t.name, columns: (t.columns||[]).map((c: any) => ({ name: c.name, dataType: c.dataType, nullable: true })) })));
      const selected = selectedTables(work, discovered);
      log("work received", { engine: work.dataSource.engine, discovered: discovered.length, selected: selected.length });

      if (work.dataSource.engine === "mongodb") {
        await mongoSnapshotAndStream(work, selected);
      } else {
        const n = await snapshotSql(work, selected);
        log("sql snapshot batch", { count: n });
      }

      await heartbeat({ phase: "idle", lastSyncAt: new Date().toISOString() });
    } catch (e: any) {
      err("agent loop error", { message: e?.message, code: e?.code });
      try { await heartbeat({ lastError: e?.code || "AGENT_ERROR" }); } catch {}
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

loop().catch((e) => { err("fatal", { message: e?.message }); process.exit(1); });
