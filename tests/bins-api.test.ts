import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import {
  createDbClient,
  insertCapturedRequest,
  resetDbClient,
  setDbClientForTesting,
} from '@/lib/db';
import { isValidUuidV4 } from '@/lib/validation';
import { POST as createBinPost } from '@/app/api/bins/route';
import { GET as getBinById } from '@/app/api/bins/[id]/route';
import {
  DELETE as clearBinRequests,
  GET as listBinRequests,
} from '@/app/api/bins/[id]/requests/route';
import { DELETE as deleteRequestById } from '@/app/api/bins/[id]/requests/[requestId]/route';

describe('Bins & Requests API routes', () => {
  let client: Client;

  beforeEach(() => {
    client = createDbClient(':memory:');
    setDbClientForTesting(client);
  });

  afterEach(() => {
    resetDbClient();
    client.close();
  });

  async function createTestBin(): Promise<{ id: string; createdAt: string }> {
    const res = await createBinPost();
    expect(res.status).toBe(201);
    const data = (await res.json()) as { id: string; createdAt: string };
    expect(isValidUuidV4(data.id)).toBe(true);
    expect(typeof data.createdAt).toBe('string');
    return data;
  }

  it('creates a bin via POST /api/bins and retrieves it via GET /api/bins/:id', async () => {
    const created = await createTestBin();

    const getRes = await getBinById(
      new Request(`http://localhost/api/bins/${created.id}`),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as { id: string; createdAt: string };
    expect(fetched).toEqual(created);
  });

  it('returns 404 for invalid UUID and non-existent UUID on GET /api/bins/:id', async () => {
    const invalidRes = await getBinById(
      new Request('http://localhost/api/bins/not-a-uuid'),
      { params: Promise.resolve({ id: 'not-a-uuid' }) }
    );
    expect(invalidRes.status).toBe(404);

    // UUID v1-like (version digit 1, not 4) should also 404
    const nonV4Res = await getBinById(
      new Request(
        'http://localhost/api/bins/11111111-1111-1111-8111-111111111111'
      ),
      {
        params: Promise.resolve({
          id: '11111111-1111-1111-8111-111111111111',
        }),
      }
    );
    expect(nonV4Res.status).toBe(404);

    const missingUuid = '99999999-9999-4999-8999-999999999999';
    const missingRes = await getBinById(
      new Request(`http://localhost/api/bins/${missingUuid}`),
      { params: Promise.resolve({ id: missingUuid }) }
    );
    expect(missingRes.status).toBe(404);
  });

  it('supports limit=200 descending and incremental ?after=<seq> ascending polling', async () => {
    const bin = await createTestBin();

    const r1 = await insertCapturedRequest({
      id: 'req-a',
      binId: bin.id,
      method: 'GET',
      subpath: '/one',
      url: `http://localhost/hook/${bin.id}/one`,
      queryParams: [],
      headers: [],
      contentType: null,
      bodyType: 'empty',
      body: null,
      sizeBytes: 0,
      ip: null,
      userAgent: null,
      receivedAt: '2026-01-01T00:00:01.000Z',
    });

    const r2 = await insertCapturedRequest({
      id: 'req-b',
      binId: bin.id,
      method: 'POST',
      subpath: '/two',
      url: `http://localhost/hook/${bin.id}/two`,
      queryParams: [],
      headers: [],
      contentType: 'text/plain',
      bodyType: 'text',
      body: 'two',
      sizeBytes: 3,
      ip: null,
      userAgent: null,
      receivedAt: '2026-01-01T00:00:02.000Z',
    });

    const r3 = await insertCapturedRequest({
      id: 'req-c',
      binId: bin.id,
      method: 'PUT',
      subpath: '/three',
      url: `http://localhost/hook/${bin.id}/three`,
      queryParams: [],
      headers: [],
      contentType: 'text/plain',
      bodyType: 'text',
      body: 'three',
      sizeBytes: 5,
      ip: null,
      userAgent: null,
      receivedAt: '2026-01-01T00:00:03.000Z',
    });

    // Initial load: descending seq + bin metadata in a single request
    const initialRes = await listBinRequests(
      new Request(`http://localhost/api/bins/${bin.id}/requests?limit=200`),
      { params: Promise.resolve({ id: bin.id }) }
    );
    expect(initialRes.status).toBe(200);
    expect(initialRes.headers.get('cache-control')).toBe('no-store');
    const initialBody = (await initialRes.json()) as {
      bin: { id: string; createdAt: string };
      requests: Array<{ id: string; seq: number }>;
    };
    expect(initialBody.bin).toEqual(bin);
    expect(initialBody.requests.map((r) => r.id)).toEqual([
      'req-c',
      'req-b',
      'req-a',
    ]);
    expect(initialBody.requests[0].seq).toBeGreaterThan(
      initialBody.requests[1].seq
    );

    // Incremental polling: ascending seq after r1.seq
    const pollRes = await listBinRequests(
      new Request(
        `http://localhost/api/bins/${bin.id}/requests?after=${r1.seq}`
      ),
      { params: Promise.resolve({ id: bin.id }) }
    );
    expect(pollRes.status).toBe(200);
    expect(pollRes.headers.get('cache-control')).toBe('no-store');
    const pollBody = (await pollRes.json()) as {
      bin?: unknown;
      requests: Array<{ id: string; seq: number }>;
    };
    expect(pollBody.bin).toBeUndefined();
    expect(pollBody.requests.map((r) => r.id)).toEqual(['req-b', 'req-c']);
    expect(pollBody.requests[0].seq).toBe(r2.seq);
    expect(pollBody.requests[1].seq).toBe(r3.seq);

    // No new requests after r3.seq
    const emptyPollRes = await listBinRequests(
      new Request(
        `http://localhost/api/bins/${bin.id}/requests?after=${r3.seq}`
      ),
      { params: Promise.resolve({ id: bin.id }) }
    );
    expect(emptyPollRes.status).toBe(200);
    expect((await emptyPollRes.json()).requests).toEqual([]);

    // Invalid after parameters -> 400
    for (const invalidAfter of [
      '-1',
      '',
      '   ',
      'abc',
      '1.5',
      '9007199254740992',
    ]) {
      const badAfterRes = await listBinRequests(
        new Request(
          `http://localhost/api/bins/${bin.id}/requests?after=${encodeURIComponent(invalidAfter)}`
        ),
        { params: Promise.resolve({ id: bin.id }) }
      );
      expect(badAfterRes.status).toBe(400);
    }

    // Missing bin on requests endpoint -> 404
    const missingUuid = '99999999-9999-4999-8999-999999999999';
    const missingInitialRes = await listBinRequests(
      new Request(`http://localhost/api/bins/${missingUuid}/requests`),
      { params: Promise.resolve({ id: missingUuid }) }
    );
    expect(missingInitialRes.status).toBe(404);

    const missingAfterRes = await listBinRequests(
      new Request(`http://localhost/api/bins/${missingUuid}/requests?after=0`),
      { params: Promise.resolve({ id: missingUuid }) }
    );
    expect(missingAfterRes.status).toBe(404);
  });

  it('supports individual request deletion and clearing all requests', async () => {
    const bin = await createTestBin();

    await insertCapturedRequest({
      id: 'req-1',
      binId: bin.id,
      method: 'POST',
      subpath: '/',
      url: `http://localhost/hook/${bin.id}`,
      queryParams: [],
      headers: [],
      contentType: null,
      bodyType: 'empty',
      body: null,
      sizeBytes: 0,
      ip: null,
      userAgent: null,
      receivedAt: '2026-01-01T00:00:01.000Z',
    });

    await insertCapturedRequest({
      id: 'req-2',
      binId: bin.id,
      method: 'POST',
      subpath: '/',
      url: `http://localhost/hook/${bin.id}`,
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

    // Delete single
    const delSingleRes = await deleteRequestById(
      new Request(`http://localhost/api/bins/${bin.id}/requests/req-1`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: bin.id, requestId: 'req-1' }) }
    );
    expect(delSingleRes.status).toBe(200);
    expect(await delSingleRes.json()).toEqual({ ok: true });

    // Deleting same request again -> 404
    const delMissingRes = await deleteRequestById(
      new Request(`http://localhost/api/bins/${bin.id}/requests/req-1`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: bin.id, requestId: 'req-1' }) }
    );
    expect(delMissingRes.status).toBe(404);

    // Clear all remaining requests
    const clearRes = await clearBinRequests(
      new Request(`http://localhost/api/bins/${bin.id}/requests`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: bin.id }) }
    );
    expect(clearRes.status).toBe(200);
    expect(await clearRes.json()).toEqual({ ok: true, deleted: 1 });

    // Verify list is empty
    const listRes = await listBinRequests(
      new Request(`http://localhost/api/bins/${bin.id}/requests`),
      { params: Promise.resolve({ id: bin.id }) }
    );
    expect((await listRes.json()).requests).toEqual([]);
  });

  it('sanitizes 500 error responses across all /api/bins routes when DB fails', async () => {
    const bin = await createTestBin();
    client.close();

    const postBinRes = await createBinPost();
    expect(postBinRes.status).toBe(500);
    expect(postBinRes.headers.get('cache-control')).toBe('no-store');
    expect(await postBinRes.json()).toEqual({ error: 'Internal server error' });

    const getBinRes = await getBinById(
      new Request(`http://localhost/api/bins/${bin.id}`),
      { params: Promise.resolve({ id: bin.id }) }
    );
    expect(getBinRes.status).toBe(500);
    expect(getBinRes.headers.get('cache-control')).toBe('no-store');
    expect(await getBinRes.json()).toEqual({ error: 'Internal server error' });

    const getRes = await listBinRequests(
      new Request(`http://localhost/api/bins/${bin.id}/requests?after=0`),
      { params: Promise.resolve({ id: bin.id }) }
    );
    expect(getRes.status).toBe(500);
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    expect(await getRes.json()).toEqual({ error: 'Internal server error' });

    const delRes = await clearBinRequests(
      new Request(`http://localhost/api/bins/${bin.id}/requests`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: bin.id }) }
    );
    expect(delRes.status).toBe(500);
    expect(delRes.headers.get('cache-control')).toBe('no-store');
    expect(await delRes.json()).toEqual({ error: 'Internal server error' });

    const delSingleRes = await deleteRequestById(
      new Request(`http://localhost/api/bins/${bin.id}/requests/req-1`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: bin.id, requestId: 'req-1' }) }
    );
    expect(delSingleRes.status).toBe(500);
    expect(delSingleRes.headers.get('cache-control')).toBe('no-store');
    expect(await delSingleRes.json()).toEqual({
      error: 'Internal server error',
    });
  });
});
