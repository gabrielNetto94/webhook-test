import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createBin,
  createDbClient,
  deleteAllRequests,
  deleteSingleRequest,
  ensureSchema,
  getBin,
  getBinAndRequests,
  insertCapturedRequest,
  listRequests,
  normalizeTursoUrl,
  resetDbClient,
  setDbClientForTesting,
} from '@/lib/db';
import type { Client } from '@libsql/client';

describe('Database configuration & operations', () => {
  const originalEnv = { ...process.env };
  let activeClient: Client | null = null;

  afterEach(() => {
    process.env = { ...originalEnv };
    resetDbClient();
    if (activeClient) {
      activeClient.close();
      activeClient = null;
    }
  });

  it('normalizes libsql:// URLs to https://', () => {
    expect(normalizeTursoUrl('libsql://my-db-org.turso.io')).toBe(
      'https://my-db-org.turso.io'
    );
    expect(normalizeTursoUrl('  LIBSQL://another-db.turso.io  ')).toBe(
      'https://another-db.turso.io'
    );
    expect(normalizeTursoUrl('https://already-https.turso.io')).toBe(
      'https://already-https.turso.io'
    );
  });

  it('throws explicit configuration error when VERCEL=1 without TURSO_DATABASE_URL', () => {
    process.env.VERCEL = '1';
    delete process.env.TURSO_DATABASE_URL;

    expect(() => createDbClient()).toThrowError(/VERCEL=1/);
    expect(() => createDbClient()).toThrowError(/TURSO_DATABASE_URL/);
  });

  it('honors LOCAL_SQLITE_PATH with WAL/busy_timeout while preserving precedence and validation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webhook-db-test-'));
    const customDbPath = path.join(tmpDir, 'nested', 'custom-e2e.db');
    let secondClient: Client | null = null;

    try {
      // Whitespace TURSO_DATABASE_URL (used by e2e/start-server.mjs) falls back to LOCAL_SQLITE_PATH
      process.env.TURSO_DATABASE_URL = ' ';
      delete process.env.VERCEL;
      process.env.LOCAL_SQLITE_PATH = customDbPath;

      activeClient = createDbClient();
      await ensureSchema(activeClient);
      expect(fs.existsSync(customDbPath)).toBe(true);

      const journalMode = await activeClient.execute('PRAGMA journal_mode');
      expect(String(journalMode.rows[0]?.journal_mode).toLowerCase()).toBe(
        'wal'
      );
      const busyTimeout = await activeClient.execute('PRAGMA busy_timeout');
      expect(Number(busyTimeout.rows[0]?.timeout)).toBe(5000);

      // Concurrent writes from two independent connections against the same file succeed cleanly
      secondClient = createDbClient();
      await ensureSchema(secondClient);
      await Promise.all([
        activeClient.execute({
          sql: 'INSERT INTO bins (id, created_at) VALUES (?, ?)',
          args: [
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            '2026-01-01T00:00:00.000Z',
          ],
        }),
        secondClient.execute({
          sql: 'INSERT INTO bins (id, created_at) VALUES (?, ?)',
          args: [
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            '2026-01-01T00:00:00.000Z',
          ],
        }),
      ]);

      // urlOverride takes precedence over LOCAL_SQLITE_PATH (does not create overridden path)
      const untouchedPath = path.join(tmpDir, 'should-not-exist.db');
      process.env.LOCAL_SQLITE_PATH = untouchedPath;
      const memClient = createDbClient(':memory:');
      expect(memClient.protocol).toBe('file');
      expect(fs.existsSync(untouchedPath)).toBe(false);
      memClient.close();

      // TURSO_DATABASE_URL takes precedence over LOCAL_SQLITE_PATH
      process.env.TURSO_DATABASE_URL = 'libsql://example-org.turso.io';
      const tursoClient = createDbClient();
      expect(tursoClient.protocol).toBe('http');
      expect(fs.existsSync(untouchedPath)).toBe(false);
      tursoClient.close();

      // VERCEL=1 fail-fast takes precedence over LOCAL_SQLITE_PATH
      delete process.env.TURSO_DATABASE_URL;
      process.env.VERCEL = '1';
      expect(() => createDbClient()).toThrowError(/VERCEL=1/);

      // Rejects :memory: and file: URLs in LOCAL_SQLITE_PATH
      delete process.env.VERCEL;
      process.env.LOCAL_SQLITE_PATH = ':memory:';
      expect(() => createDbClient()).toThrowError(/Invalid LOCAL_SQLITE_PATH/);

      process.env.LOCAL_SQLITE_PATH = 'file:foo.db';
      expect(() => createDbClient()).toThrowError(/Invalid LOCAL_SQLITE_PATH/);
    } finally {
      secondClient?.close();
      if (activeClient) {
        activeClient.close();
        activeClient = null;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('initializes schema idempotently on :memory: and supports bin/request CRUD', async () => {
    activeClient = createDbClient(':memory:');
    setDbClientForTesting(activeClient);

    await ensureSchema(activeClient);
    await ensureSchema(activeClient);

    const binId = '11111111-1111-4111-8111-111111111111';
    const created = await createBin(binId, '2026-01-01T00:00:00.000Z');
    expect(created).toEqual({
      id: binId,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const fetched = await getBin(binId);
    expect(fetched).toEqual(created);
    expect(await getBin('22222222-2222-4222-8222-222222222222')).toBeNull();

    const r1 = await insertCapturedRequest({
      id: 'req-1',
      binId,
      method: 'POST',
      subpath: '/first',
      url: `http://localhost/hook/${binId}/first`,
      queryParams: [['a', '1']],
      headers: [['content-type', 'application/json']],
      contentType: 'application/json',
      bodyType: 'json',
      body: '{"ok":1}',
      sizeBytes: 8,
      ip: '127.0.0.1',
      userAgent: 'vitest',
      receivedAt: '2026-01-01T00:00:01.000Z',
    });

    const r2 = await insertCapturedRequest({
      id: 'req-2',
      binId,
      method: 'GET',
      subpath: '/second',
      url: `http://localhost/hook/${binId}/second`,
      queryParams: [],
      headers: [],
      contentType: null,
      bodyType: 'empty',
      body: null,
      sizeBytes: 0,
      ip: null,
      userAgent: null,
      receivedAt: '2026-01-01T00:00:02.000Z',
    });

    expect(r2.seq).toBeGreaterThan(r1.seq);

    const descList = await listRequests(binId, { limit: 200 });
    expect(descList.map((r) => r.id)).toEqual(['req-2', 'req-1']);

    const afterList = await listRequests(binId, { afterSeq: r1.seq });
    expect(afterList.map((r) => r.id)).toEqual(['req-2']);

    const batchedInitial = await getBinAndRequests(binId, { limit: 200 });
    expect(batchedInitial?.bin).toEqual(created);
    expect(batchedInitial?.requests.map((r) => r.id)).toEqual([
      'req-2',
      'req-1',
    ]);

    const batchedAfter = await getBinAndRequests(binId, { afterSeq: r1.seq });
    expect(batchedAfter?.bin).toEqual(created);
    expect(batchedAfter?.requests.map((r) => r.id)).toEqual(['req-2']);

    expect(
      await getBinAndRequests('22222222-2222-4222-8222-222222222222', {
        limit: 200,
      })
    ).toBeNull();

    expect(await deleteSingleRequest(binId, 'req-1')).toBe(true);
    expect(await deleteSingleRequest(binId, 'req-1')).toBe(false);

    const deletedCount = await deleteAllRequests(binId);
    expect(deletedCount).toBe(1);
    expect(await listRequests(binId)).toEqual([]);
  });

  it('evicts cached ensureSchema promise on transient failure so retry succeeds', async () => {
    let attempts = 0;
    const flakyClient = {
      batch: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('Transient Turso cold-start error');
        }
        return [];
      },
    } as unknown as Client;

    await expect(ensureSchema(flakyClient)).rejects.toThrowError(
      /Transient Turso cold-start error/
    );
    await expect(ensureSchema(flakyClient)).resolves.toBeUndefined();
    expect(attempts).toBe(2);

    // Subsequent call should reuse the cached resolved promise
    await expect(ensureSchema(flakyClient)).resolves.toBeUndefined();
    expect(attempts).toBe(2);
  });
});
