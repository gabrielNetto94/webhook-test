import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { createClient as createHttpClient } from '@libsql/client/http';
import type { BinRecord, BodyType, CapturedRequest } from './types';

const globalForDb = globalThis as unknown as {
  __webhookInspectorDbClient?: Client;
};

const schemaPromises = new WeakMap<Client, Promise<void>>();
const localFileClients = new WeakSet<Client>();

export function normalizeTursoUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/^libsql:\/\//i, 'https://');
}

export function createDbClient(urlOverride?: string): Client {
  if (urlOverride) {
    const client = createClient({ url: urlOverride });
    if (/^file:/i.test(urlOverride) && !/^file::memory:/i.test(urlOverride)) {
      localFileClients.add(client);
    }
    return client;
  }

  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) {
    return createHttpClient({
      url: normalizeTursoUrl(tursoUrl),
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
  }

  if (process.env.VERCEL === '1') {
    throw new Error(
      'Database configuration error: running on Vercel (VERCEL=1) without TURSO_DATABASE_URL. ' +
        'Configure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in your Vercel Environment Variables.'
    );
  }

  const localSqlitePath = process.env.LOCAL_SQLITE_PATH?.trim();
  if (
    localSqlitePath &&
    (localSqlitePath === ':memory:' || /^file:/i.test(localSqlitePath))
  ) {
    throw new Error(
      'Invalid LOCAL_SQLITE_PATH: provide a filesystem path (use createDbClient(":memory:") for in-memory testing).'
    );
  }

  const dbPath = localSqlitePath
    ? path.resolve(localSqlitePath)
    : path.join(process.cwd(), 'data', 'local.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const client = createClient({
    url: `file:${dbPath}`,
  });
  localFileClients.add(client);
  return client;
}

export function setDbClientForTesting(client: Client): void {
  globalForDb.__webhookInspectorDbClient = client;
}

export function resetDbClient(): void {
  globalForDb.__webhookInspectorDbClient = undefined;
}

export async function ensureSchema(client: Client): Promise<void> {
  let promise = schemaPromises.get(client);
  if (!promise) {
    promise = (async () => {
      if (localFileClients.has(client)) {
        // Set busy_timeout before WAL so concurrent local processes wait cleanly.
        await client.execute('PRAGMA busy_timeout = 5000');
        await client.execute('PRAGMA journal_mode = WAL');
      }
      await client.batch(
        [
          `
            CREATE TABLE IF NOT EXISTS bins (
              id TEXT PRIMARY KEY,
              created_at TEXT NOT NULL
            )
          `,
          `
            CREATE TABLE IF NOT EXISTS requests (
              seq INTEGER PRIMARY KEY AUTOINCREMENT,
              id TEXT NOT NULL UNIQUE,
              bin_id TEXT NOT NULL,
              method TEXT NOT NULL,
              subpath TEXT NOT NULL,
              url TEXT NOT NULL,
              query_params TEXT NOT NULL,
              headers TEXT NOT NULL,
              content_type TEXT,
              body_type TEXT NOT NULL,
              body TEXT,
              size_bytes INTEGER NOT NULL,
              ip TEXT,
              user_agent TEXT,
              received_at TEXT NOT NULL,
              FOREIGN KEY (bin_id) REFERENCES bins(id) ON DELETE CASCADE
            )
          `,
          `
            CREATE INDEX IF NOT EXISTS idx_requests_bin_seq ON requests (bin_id, seq DESC)
          `,
        ],
        'write'
      );
    })().catch((err) => {
      schemaPromises.delete(client);
      throw err;
    });
    schemaPromises.set(client, promise);
  }
  await promise;
}

export async function getDb(): Promise<Client> {
  if (!globalForDb.__webhookInspectorDbClient) {
    globalForDb.__webhookInspectorDbClient = createDbClient();
  }
  const client = globalForDb.__webhookInspectorDbClient;
  await ensureSchema(client);
  return client;
}

export async function createBin(
  id: string,
  createdAt = new Date().toISOString()
): Promise<BinRecord> {
  const db = await getDb();
  await db.execute({
    sql: 'INSERT INTO bins (id, created_at) VALUES (?, ?)',
    args: [id, createdAt],
  });
  return { id, createdAt };
}

export async function getBin(id: string): Promise<BinRecord | null> {
  const db = await getDb();
  const res = await db.execute({
    sql: 'SELECT id, created_at FROM bins WHERE id = ? LIMIT 1',
    args: [id],
  });
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: String(row.id),
    createdAt: String(row.created_at),
  };
}

function mapRowToCapturedRequest(
  row: Record<string, unknown>
): CapturedRequest {
  let queryParams: Array<[string, string]> = [];
  let headers: Array<[string, string]> = [];
  try {
    queryParams = JSON.parse(String(row.query_params ?? '[]')) as Array<
      [string, string]
    >;
  } catch {
    queryParams = [];
  }
  try {
    headers = JSON.parse(String(row.headers ?? '[]')) as Array<
      [string, string]
    >;
  } catch {
    headers = [];
  }

  return {
    seq: Number(row.seq),
    id: String(row.id),
    binId: String(row.bin_id),
    method: String(row.method),
    subpath: String(row.subpath),
    url: String(row.url),
    queryParams,
    headers,
    contentType:
      row.content_type === null || row.content_type === undefined
        ? null
        : String(row.content_type),
    bodyType: String(row.body_type) as BodyType,
    body: row.body === null || row.body === undefined ? null : String(row.body),
    sizeBytes: Number(row.size_bytes),
    ip: row.ip === null || row.ip === undefined ? null : String(row.ip),
    userAgent:
      row.user_agent === null || row.user_agent === undefined
        ? null
        : String(row.user_agent),
    receivedAt: String(row.received_at),
  };
}

export async function insertCapturedRequest(
  req: Omit<CapturedRequest, 'seq'>
): Promise<CapturedRequest> {
  const db = await getDb();
  const result = await db.execute({
    sql: `
      INSERT INTO requests (
        id, bin_id, method, subpath, url, query_params, headers,
        content_type, body_type, body, size_bytes, ip, user_agent, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    args: [
      req.id,
      req.binId,
      req.method,
      req.subpath,
      req.url,
      JSON.stringify(req.queryParams),
      JSON.stringify(req.headers),
      req.contentType,
      req.bodyType,
      req.body,
      req.sizeBytes,
      req.ip,
      req.userAgent,
      req.receivedAt,
    ],
  });

  const seq =
    result.lastInsertRowid !== undefined ? Number(result.lastInsertRowid) : 0;

  return {
    ...req,
    seq,
  };
}

function buildListRequestsStmt(
  binId: string,
  options?: { limit?: number; afterSeq?: number }
): { sql: string; args: Array<string | number> } {
  if (options?.afterSeq !== undefined) {
    return {
      sql: `
        SELECT seq, id, bin_id, method, subpath, url, query_params, headers,
               content_type, body_type, body, size_bytes, ip, user_agent, received_at
        FROM requests
        WHERE bin_id = ? AND seq > ?
        ORDER BY seq ASC
        LIMIT 200
      `,
      args: [binId, options.afterSeq],
    };
  }

  const limit = Math.min(200, Math.max(1, options?.limit ?? 200));
  return {
    sql: `
      SELECT seq, id, bin_id, method, subpath, url, query_params, headers,
             content_type, body_type, body, size_bytes, ip, user_agent, received_at
      FROM requests
      WHERE bin_id = ?
      ORDER BY seq DESC
      LIMIT ?
    `,
    args: [binId, limit],
  };
}

export async function listRequests(
  binId: string,
  options?: { limit?: number; afterSeq?: number }
): Promise<CapturedRequest[]> {
  const db = await getDb();
  const res = await db.execute(buildListRequestsStmt(binId, options));
  return res.rows.map((r) =>
    mapRowToCapturedRequest(r as Record<string, unknown>)
  );
}

export async function getBinAndRequests(
  binId: string,
  options?: { limit?: number; afterSeq?: number }
): Promise<{ bin: BinRecord; requests: CapturedRequest[] } | null> {
  const db = await getDb();

  const binStmt = {
    sql: 'SELECT id, created_at FROM bins WHERE id = ? LIMIT 1',
    args: [binId],
  };
  const reqStmt = buildListRequestsStmt(binId, options);

  const [binRes, reqRes] = await db.batch([binStmt, reqStmt], 'read');
  const binRow = binRes.rows[0];
  if (!binRow) return null;

  return {
    bin: {
      id: String(binRow.id),
      createdAt: String(binRow.created_at),
    },
    requests: reqRes.rows.map((r) =>
      mapRowToCapturedRequest(r as Record<string, unknown>)
    ),
  };
}

export async function deleteAllRequests(binId: string): Promise<number> {
  const db = await getDb();
  const res = await db.execute({
    sql: 'DELETE FROM requests WHERE bin_id = ?',
    args: [binId],
  });
  return res.rowsAffected;
}

export async function deleteSingleRequest(
  binId: string,
  requestId: string
): Promise<boolean> {
  const db = await getDb();
  const res = await db.execute({
    sql: 'DELETE FROM requests WHERE bin_id = ? AND id = ?',
    args: [binId, requestId],
  });
  return res.rowsAffected > 0;
}
