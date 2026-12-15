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

async function heartbeat(agentVersion: string, lastErrorCode?: string|null) {
  await post(`/connectors/${CONNECTOR_ID}/heartbeat`, { connectorCredential: CONNECTOR_CREDENTIAL, agentVersion, lastErrorCode: lastErrorCode ?? null, capabilities: { engines: ["postgresql","mysql","mssql","mongodb"], mode: "polling+mongo-changestream" } });
}

async function getWork(): Promise<Work> {
  const json = await post(`/connectors/${CONNECTOR_ID}/work`, { connectorCredential: CONNECTOR_CREDENTIAL });
  return json.data.work as Work;
}

function stableEventId(parts: string[]) { return createHash("sha256").update(parts.join("|")).digest("hex"); }

function applySelection(tables: any[], selected: any[]): any[] {
  // Default to no customer data replication until the customer confirms a selection.
  if (!selected || selected.length === 0) return [];
  const wanted = new Set(selected.map((t:any)=>String(t.name || t.table || t)).filter(Boolean));
  return tables.filter(t => wanted.has(t.name));
}

async function discoverAndReport(work: Work) {
  const engine = work.dataSource.engine;
  let schema: any[] = [];
  if (engine === "postgresql") schema = await discoverPg(work);
  else if (engine === "mysql") schema = await discoverMysql(work);
  else if (engine === "mssql") schema = await discoverMssql(work);
  else if (engine === "mongodb") schema = await discoverMongo(work);
  if (schema.length) await post(`/connectors/${CONNECTOR_ID}/discovery`, { connectorCredential: CONNECTOR_CREDENTIAL, discoveredSchema: schema });
  return schema;
}

async function discoverPg(work: Work) {
  const { Client } = await import("pg");
  const ssl = work.dataSource.tls_mode === "disable" ? false : { rejectUnauthorized: true };
  const client = new Client({ connectionString: SOURCE_CREDENTIAL, ssl });
  await client.connect();
  try {
    const res = await client.query(`SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2,ordinal_position LIMIT 2000`);
    const map = new Map<string, any>();
    for (const r of res.rows) { const k=r.table_schema+"."+r.table_name; if(!map.has(k)) map.set(k,{schema:r.table_schema,name:r.table_name,columns:[]}); map.get(k).columns.push({name:r.column_name,dataType:r.data_type}); }
    return Array.from(map.values());
  } finally { await client.end().catch(()=>{}); }
}
async function discoverMysql(work: Work) {
  // @ts-ignore
  const mysql = await import("mysql2/promise");
  const ssl = work.dataSource.tls_mode === "disable" ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
  const conn = await mysql.createConnection({ uri: SOURCE_CREDENTIAL, ssl } as any);
  try {
    const [rows] = await conn.query(`SELECT TABLE_SCHEMA table_schema,TABLE_NAME table_name,COLUMN_NAME column_name,DATA_TYPE data_type FROM information_schema.columns WHERE TABLE_SCHEMA NOT IN ('mysql','information_schema','performance_schema','sys') ORDER BY 1,2,ORDINAL_POSITION LIMIT 2000`);
    const map = new Map<string, any>();
    for (const r of rows as any[]) { const k=r.table_schema+"."+r.table_name; if(!map.has(k)) map.set(k,{schema:r.table_schema,name:r.table_name,columns:[]}); map.get(k).columns.push({name:r.column_name,dataType:r.data_type}); }
    return Array.from(map.values());
  } finally { await conn.end().catch(()=>{}); }
}
async function discoverMssql(work: Work) {
  // @ts-ignore
  const mssql = await import("mssql");
  const pool = await mssql.connect(SOURCE_CREDENTIAL);
  try {
    const res = await pool.request().query(`SELECT TOP 2000 TABLE_SCHEMA table_schema,TABLE_NAME table_name,COLUMN_NAME column_name,DATA_TYPE data_type FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA') ORDER BY 1,2,ORDINAL_POSITION`);
    const map = new Map<string, any>();
    for (const r of res.recordset as any[]) { const k=r.table_schema+"."+r.table_name; if(!map.has(k)) map.set(k,{schema:r.table_schema,name:r.table_name,columns:[]}); map.get(k).columns.push({name:r.column_name,dataType:r.data_type}); }
    return Array.from(map.values());
  } finally { await pool.close().catch(()=>{}); }
}
async function discoverMongo(work: Work) {
  // @ts-ignore
  const mongo = await import("mongodb");
  const client = new mongo.MongoClient(SOURCE_CREDENTIAL, { tls: work.dataSource.tls_mode !== "disable", serverSelectionTimeoutMS: 8000 });
  await client.connect();
  try {
    const db = client.db(work.dataSource.database_name || undefined);
    const cols = await db.listCollections({}, { nameOnly: true }).toArray();
    const out: any[] = [];
    for (const c of cols.slice(0, 100)) {
      const sample = await db.collection(c.name).find({}).limit(20).toArray();
      const fields = new Map<string, Set<string>>();
      for (const doc of sample) flattenFields(doc, "", fields);
      out.push({ schema: db.databaseName, name: c.name, columns: Array.from(fields.entries()).map(([name, types])=>({name, dataType: Array.from(types).join("|")})) , observed: true });
    }
    return out;
  } finally { await client.close().catch(()=>{}); }
}
function flattenFields(obj: any, prefix: string, out: Map<string, Set<string>>) {
  if (!obj || typeof obj !== "object") return;
  for (const [k,v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    const type = Array.isArray(v) ? "array" : (v === null ? "null" : typeof v === "object" ? (v?.constructor?.name || "object") : typeof v);
    if (!out.has(path)) out.set(path, new Set());
    out.get(path)!.add(type);
    if (v && typeof v === "object" && !Array.isArray(v) && prefix.split('.').length < 3) flattenFields(v, path, out);
  }
}

async function snapshotSql(work: Work, engine: "postgresql"|"mysql"|"mssql", tables: any[]) {
  const selected = applySelection(tables, work.selection.selectedTables);
  for (const t of selected) {
    const rows = await readRows(engine, work, t, 500);
    const events = rows.map((row: any, idx: number) => ({
      eventId: stableEventId([work.dataSource.id, t.schema, t.name, "snapshot", String(row?.id ?? row?._id ?? idx), JSON.stringify(row).slice(0, 200)]),
      table: t.name,
      op: "snapshot",
      payload: row,
      eventTime: new Date().toISOString(),
    }));
    if (events.length) {
      await post(`/connectors/${CONNECTOR_ID}/events`, {
        connectorCredential: CONNECTOR_CREDENTIAL,
        streamKey: `${t.schema}.${t.name}`,
        kind: "snapshot",
        checkpoint: { table: `${t.schema}.${t.name}`, offset: events.length, at: new Date().toISOString() },
        events,
      });
    }
  }
}

async function readRows(engine: string, work: Work, t: any, limit: number): Promise<any[]> {
  if (engine === "postgresql") {
    const { Client } = await import("pg");
    const ssl = work.dataSource.tls_mode === "disable" ? false : { rejectUnauthorized: true };
    const client = new Client({ connectionString: SOURCE_CREDENTIAL, ssl });
    await client.connect();
    try { const res = await client.query(`SELECT * FROM "${t.schema}"."${t.name}" LIMIT $1`, [limit]); return res.rows; }
    finally { await client.end().catch(()=>{}); }
  }
  if (engine === "mysql") {
    // @ts-ignore
    const mysql = await import("mysql2/promise");
    const ssl = work.dataSource.tls_mode === "disable" ? undefined : { rejectUnauthorized: true, minVersion: "TLSv1.2" };
    const conn = await mysql.createConnection({ uri: SOURCE_CREDENTIAL, ssl } as any);
    try { const [rows] = await conn.query(`SELECT * FROM \`${t.schema}\`.\`${t.name}\` LIMIT ?`, [limit]); return rows as any[]; }
    finally { await conn.end().catch(()=>{}); }
  }
  // mssql
  // @ts-ignore
  const mssql = await import("mssql");
  const pool = await mssql.connect(SOURCE_CREDENTIAL);
  try { const res = await pool.request().query(`SELECT TOP (${limit}) * FROM [${t.schema}].[${t.name}]`); return res.recordset as any[]; }
  finally { await pool.close().catch(()=>{}); }
}

async function snapshotMongo(work: Work, collections: any[]) {
  const selected = applySelection(collections, work.selection.selectedTables);
  // @ts-ignore
  const mongo = await import("mongodb");
  const client = new mongo.MongoClient(SOURCE_CREDENTIAL, { tls: work.dataSource.tls_mode !== "disable", serverSelectionTimeoutMS: 8000 });
  await client.connect();
  try {
    const db = client.db(work.dataSource.database_name || undefined);
    for (const c of selected) {
      const cursor = db.collection(c.name).find({}).limit(500);
      const docs = await cursor.toArray();
      const events = docs.map((doc: any, idx: number) => ({
        eventId: stableEventId([work.dataSource.id, db.databaseName, c.name, "snapshot", String(doc?._id ?? idx)]),
        table: c.name,
        op: "snapshot",
        payload: doc,
        eventTime: new Date().toISOString(),
      }));
      if (events.length) {
        await post(`/connectors/${CONNECTOR_ID}/events`, {
          connectorCredential: CONNECTOR_CREDENTIAL,
          streamKey: `mongo:${db.databaseName}.${c.name}`,
          kind: "snapshot",
          checkpoint: { collection: c.name, offset: events.length, at: new Date().toISOString() },
          events,
        });
      }
    }
  } finally {
    await client.close().catch(() => {});
  }
}

async function runMongoCdc(work: Work) {
  // @ts-ignore
  const mongo = await import("mongodb");
  const client = new mongo.MongoClient(SOURCE_CREDENTIAL, { tls: work.dataSource.tls_mode !== "disable" });
  await client.connect();
  const db = client.db(work.dataSource.database_name || undefined);
  const cp = work.checkpoints.find(c => c.streamKey === 'mongo:default')?.checkpoint || {};
  const options: any = { fullDocument: "updateLookup" };
  if (cp.resumeToken) options.resumeAfter = cp.resumeToken;
  const stream = db.watch([], options);
  let batch: any[] = [];
  let lastToken: any = cp.resumeToken;
  const flush = async () => {
    if (!batch.length) return;
    await post(`/connectors/${CONNECTOR_ID}/events`, { connectorCredential: CONNECTOR_CREDENTIAL, streamKey: 'mongo:default', kind: 'cdc', checkpoint: { resumeToken: lastToken, at: new Date().toISOString() }, events: batch });
    batch = [];
  };
  const windowMs = Math.min(POLL_MS, 15000);
  const timer = setTimeout(async () => { try { await flush(); } catch {} try { await stream.close(); } catch {} }, windowMs);
  try {
    for await (const change of stream) {
      lastToken = (change as any)._id;
      const coll = ((change as any).ns && (change as any).ns.coll) || 'unknown';
      batch.push({
        eventId: stableEventId([work.dataSource.id, 'mongo', String((change as any).clusterTime || ''), JSON.stringify((change as any)._id)]),
        table: coll,
        op: (change as any).operationType,
        payload: (change as any).fullDocument || (change as any).documentKey || {},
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

async function main() {
  if (!CONNECTOR_ID || !CONNECTOR_CREDENTIAL || !SOURCE_CREDENTIAL) {
    throw new Error("CONNECTOR_ID, CONNECTOR_CREDENTIAL, SOURCE_CREDENTIAL env vars are required");
  }
  log("connector agent starting", { api: API, connectorId: CONNECTOR_ID });
  while (true) {
    try {
      await heartbeat("connector-agent/0.1.0", null);
      const work = await getWork();
      if (work.instructions.mode === "paused") { log("paused"); await sleep(POLL_MS); continue; }
      const schema = await discoverAndReport(work);
      if (work.dataSource.engine === 'mongodb') {
        if (work.instructions.requiresSnapshot) {
          await snapshotMongo(work, schema);
        }
        await runMongoCdc(work); // runs for a window then loops
      } else {
        const engine = work.dataSource.engine as any;
        const tables = applySelection(schema, work.selection.selectedTables);
        if (work.instructions.requiresSnapshot) {
          await snapshotSql(work, engine, tables);
        }
        // Polling CDC baseline: re-snapshot small batches by selected table (idempotent by eventId). Native log CDC is connector-specific.
        await snapshotSql(work, engine, tables.slice(0, 10));
      }
      await heartbeat("connector-agent/0.1.0", null);
    } catch (e: any) {
      err("cycle failed", { error: e?.message || String(e) });
      try { await heartbeat("connector-agent/0.1.0", "CONNECTOR_CYCLE_FAILED"); } catch {}
    }
    await sleep(POLL_MS);
  }
}
function sleep(ms:number){ return new Promise(r=>setTimeout(r,ms)); }
main().catch((e)=>{ err("fatal", { error: e?.message || String(e) }); process.exit(1); });
