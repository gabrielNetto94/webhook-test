import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import {
  createDbClient,
  listRequests,
  resetDbClient,
  setDbClientForTesting,
} from '@/lib/db';
import type { BinaryBodyPayload, MultipartBodyPayload } from '@/lib/types';
import { HTTP_METHODS, MAX_PAYLOAD_BYTES } from '@/lib/validation';
import { POST as createBinPost } from '@/app/api/bins/route';
import {
  DELETE as hookDelete,
  GET as hookGet,
  HEAD as hookHead,
  OPTIONS as hookOptions,
  PATCH as hookPatch,
  POST as hookPost,
  PUT as hookPut,
} from '@/app/hook/[...slug]/route';

const methodHandlers = {
  GET: hookGet,
  POST: hookPost,
  PUT: hookPut,
  PATCH: hookPatch,
  DELETE: hookDelete,
  HEAD: hookHead,
  OPTIONS: hookOptions,
} as const;

describe('Webhook capture route (/hook/[...slug])', () => {
  let client: Client;

  beforeEach(() => {
    client = createDbClient(':memory:');
    setDbClientForTesting(client);
  });

  afterEach(() => {
    resetDbClient();
    client.close();
  });

  async function createTestBinId(): Promise<string> {
    const res = await createBinPost();
    expect(res.status).toBe(201);
    const data = (await res.json()) as { id: string };
    return data.id;
  }

  function assertCorsHeaders(res: Response) {
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('*');
  }

  it('returns 404 with CORS headers for invalid and non-existent UUIDs', async () => {
    const invalidRes = await hookPost(
      new Request('http://localhost/hook/invalid-uuid', { method: 'POST' }),
      { params: Promise.resolve({ slug: ['invalid-uuid'] }) }
    );
    expect(invalidRes.status).toBe(404);
    assertCorsHeaders(invalidRes);

    const nonExistent = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const missingRes = await hookGet(
      new Request(`http://localhost/hook/${nonExistent}`),
      { params: Promise.resolve({ slug: [nonExistent] }) }
    );
    expect(missingRes.status).toBe(404);
    assertCorsHeaders(missingRes);

    const headMissingRes = await hookHead(
      new Request(`http://localhost/hook/${nonExistent}`, { method: 'HEAD' }),
      { params: Promise.resolve({ slug: [nonExistent] }) }
    );
    expect(headMissingRes.status).toBe(404);
    assertCorsHeaders(headMissingRes);
    expect(await headMissingRes.text()).toBe('');
  });

  it('captures all HTTP methods and subpaths with 200 OK and CORS headers', async () => {
    const binId = await createTestBinId();

    for (const method of HTTP_METHODS) {
      const handler = methodHandlers[method];
      const hasBody =
        method === 'POST' || method === 'PUT' || method === 'PATCH';
      const url = `http://localhost/hook/${binId}/webhooks/stripe`;
      const req = new Request(url, {
        method,
        headers: {
          'x-forwarded-for': '203.0.113.10, 10.0.0.1',
          'user-agent': 'vitest-agent/1.0',
          ...(hasBody ? { 'content-type': 'text/plain' } : {}),
        },
        body: hasBody ? `payload-${method}` : undefined,
      });

      const res = await handler(req, {
        params: Promise.resolve({ slug: [binId, 'webhooks', 'stripe'] }),
      });

      expect(res.status).toBe(200);
      assertCorsHeaders(res);

      if (method === 'HEAD') {
        expect(await res.text()).toBe('');
      } else {
        const json = (await res.json()) as {
          ok: boolean;
          id: string;
          receivedAt: string;
        };
        expect(json.ok).toBe(true);
        expect(typeof json.id).toBe('string');
        expect(typeof json.receivedAt).toBe('string');
      }
    }

    const stored = await listRequests(binId, { limit: 200 });
    expect(stored).toHaveLength(HTTP_METHODS.length);
    const methodsStored = stored.map((r) => r.method).reverse();
    expect(methodsStored).toEqual([...HTTP_METHODS]);
    expect(stored[0].subpath).toBe('/webhooks/stripe');
    expect(stored[0].ip).toBe('203.0.113.10');
    expect(stored[0].userAgent).toBe('vitest-agent/1.0');
  });

  it('preserves repeated query parameters in order', async () => {
    const binId = await createTestBinId();
    const url = `http://localhost/hook/${binId}/events?tag=a&tag=b&single=1`;

    const res = await hookGet(new Request(url), {
      params: Promise.resolve({ slug: [binId, 'events'] }),
    });
    expect(res.status).toBe(200);

    const [stored] = await listRequests(binId);
    expect(stored.subpath).toBe('/events');
    expect(stored.queryParams).toEqual([
      ['tag', 'a'],
      ['tag', 'b'],
      ['single', '1'],
    ]);
  });

  it('captures empty, json, text/xml, form, multipart metadata, and binary payloads', async () => {
    const binId = await createTestBinId();

    // 1. empty
    await hookGet(new Request(`http://localhost/hook/${binId}`), {
      params: Promise.resolve({ slug: [binId] }),
    });

    // 2. json
    const jsonPayload = JSON.stringify({ event: 'invoice.paid', amount: 4200 });
    await hookPost(
      new Request(`http://localhost/hook/${binId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: jsonPayload,
      }),
      { params: Promise.resolve({ slug: [binId] }) }
    );

    // 3. text / XML
    const xmlPayload = '<event><type>order.created</type></event>';
    await hookPost(
      new Request(`http://localhost/hook/${binId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/xml' },
        body: xmlPayload,
      }),
      { params: Promise.resolve({ slug: [binId] }) }
    );

    // 4. form-urlencoded
    const formPayload = 'name=Alice&role=admin&tag=a&tag=b';
    await hookPost(
      new Request(`http://localhost/hook/${binId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: formPayload,
      }),
      { params: Promise.resolve({ slug: [binId] }) }
    );

    // 5. multipart/form-data (verify metadata only, no huge binary persisted)
    const fd = new FormData();
    fd.append('source', 'stripe');
    const bigFileBytes = new Uint8Array(64 * 1024).fill(0x41); // 64 KB 'A'
    const file = new File([bigFileBytes], 'report.pdf', {
      type: 'application/pdf',
    });
    fd.append('attachment', file);

    await hookPost(
      new Request(`http://localhost/hook/${binId}`, {
        method: 'POST',
        body: fd,
      }),
      { params: Promise.resolve({ slug: [binId] }) }
    );

    // 6. binary payload
    const binBytes = new Uint8Array(300);
    for (let i = 0; i < binBytes.length; i++) {
      binBytes[i] = i % 256;
    }
    await hookPost(
      new Request(`http://localhost/hook/${binId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: binBytes,
      }),
      { params: Promise.resolve({ slug: [binId] }) }
    );

    const stored = (await listRequests(binId)).reverse();
    expect(stored).toHaveLength(6);

    // 1. empty
    expect(stored[0].bodyType).toBe('empty');
    expect(stored[0].body).toBeNull();
    expect(stored[0].sizeBytes).toBe(0);

    // 2. json
    expect(stored[1].bodyType).toBe('json');
    expect(stored[1].body).toBe(jsonPayload);

    // 3. xml/text
    expect(stored[2].bodyType).toBe('text');
    expect(stored[2].body).toBe(xmlPayload);

    // 4. form
    expect(stored[3].bodyType).toBe('form');
    expect(stored[3].body).toBe(formPayload);

    // 5. multipart
    expect(stored[4].bodyType).toBe('multipart');
    const mp = JSON.parse(stored[4].body!) as MultipartBodyPayload;
    expect(mp.fields).toEqual([{ name: 'source', value: 'stripe' }]);
    expect(mp.files).toEqual([
      {
        name: 'attachment',
        filename: 'report.pdf',
        type: 'application/pdf',
        size: 64 * 1024,
      },
    ]);
    // Ensure raw 64KB file content was NOT persisted in body string
    expect(stored[4].body!.length).toBeLessThan(1024);

    // 6. binary
    expect(stored[5].bodyType).toBe('binary');
    const binParsed = JSON.parse(stored[5].body!) as BinaryBodyPayload;
    expect(binParsed.sizeBytes).toBe(300);
    expect(binParsed.contentType).toBe('application/octet-stream');
    expect(binParsed.truncated).toBe(true);
    expect(binParsed.hexPreview.startsWith('00 01 02 03')).toBe(true);
    expect(binParsed.hexPreview.split(' ')).toHaveLength(256);
  });

  it('enforces hard 1 MB limit: exact 1_048_576 succeeds, Content-Length > 1MB returns 413, chunked stream > 1MB returns 413 without persisting', async () => {
    const binId = await createTestBinId();

    // Exact 1_048_576 bytes -> 200 OK
    const exactBytes = new Uint8Array(MAX_PAYLOAD_BYTES).fill(0x78); // 'x'
    const exactRes = await hookPost(
      new Request(`http://localhost/hook/${binId}/exact`, {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          'content-length': String(MAX_PAYLOAD_BYTES),
        },
        body: exactBytes,
      }),
      { params: Promise.resolve({ slug: [binId, 'exact'] }) }
    );
    expect(exactRes.status).toBe(200);
    assertCorsHeaders(exactRes);

    // Content-Length > 1_048_576 -> 413 without persisting
    const overLenRes = await hookPost(
      new Request(`http://localhost/hook/${binId}/over-cl`, {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          'content-length': String(MAX_PAYLOAD_BYTES + 1),
        },
        body: 'tiny',
      }),
      { params: Promise.resolve({ slug: [binId, 'over-cl'] }) }
    );
    expect(overLenRes.status).toBe(413);
    assertCorsHeaders(overLenRes);
    const overLenJson = (await overLenRes.json()) as {
      error: string;
      maxBytes: number;
    };
    expect(overLenJson.maxBytes).toBe(MAX_PAYLOAD_BYTES);

    // Chunked / streaming body without Content-Length exceeding 1_048_576 -> 413 without persisting
    const chunkSize = 256 * 1024; // 256 KB
    let chunksSent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunksSent < 5) {
          // 5 * 256 KB = 1.25 MB > 1 MB
          chunksSent++;
          controller.enqueue(new Uint8Array(chunkSize).fill(0x79));
        } else {
          controller.close();
        }
      },
    });

    const streamReq = new Request(
      `http://localhost/hook/${binId}/over-stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: stream,
        // @ts-expect-error Node fetch RequestInit requires duplex: 'half' for ReadableStream body
        duplex: 'half',
      }
    );
    expect(streamReq.headers.get('content-length')).toBeNull();

    const streamRes = await hookPost(streamReq, {
      params: Promise.resolve({ slug: [binId, 'over-stream'] }),
    });
    expect(streamRes.status).toBe(413);
    assertCorsHeaders(streamRes);

    // Verify ONLY the exact 1 MB request was persisted
    const stored = await listRequests(binId);
    expect(stored).toHaveLength(1);
    expect(stored[0].subpath).toBe('/exact');
    expect(stored[0].sizeBytes).toBe(MAX_PAYLOAD_BYTES);
  });

  it('strips internal Vercel platform tokens from captured headers while keeping client headers', async () => {
    const binId = await createTestBinId();

    const res = await hookPost(
      new Request(`http://localhost/hook/${binId}/secure`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-custom-signature': 'sha256=client-secret',
          'x-vercel-oidc-token': 'eyJ.secret.oidc',
          'x-vercel-sc-headers': '{"Authorization":"Bearer internal-jwt"}',
          'x-vercel-proxy-signature': 'Bearer proxy-sig',
          'x-vercel-proxy-signature-ts': '123456',
          'x-vercel-internal-foo': 'bar',
          forwarded:
            'for=1.2.3.4;host=example.vercel.app;proto=https;sig=Bearer secret-sig;exp=999999',
        },
        body: JSON.stringify({ ok: true }),
      }),
      { params: Promise.resolve({ slug: [binId, 'secure'] }) }
    );
    expect(res.status).toBe(200);

    const stored = await listRequests(binId);
    expect(stored).toHaveLength(1);
    const headerMap = new Map(stored[0].headers);
    expect(headerMap.get('x-custom-signature')).toBe('sha256=client-secret');
    expect(headerMap.has('x-vercel-oidc-token')).toBe(false);
    expect(headerMap.has('x-vercel-sc-headers')).toBe(false);
    expect(headerMap.has('x-vercel-proxy-signature')).toBe(false);
    expect(headerMap.has('x-vercel-proxy-signature-ts')).toBe(false);
    expect(headerMap.has('x-vercel-internal-foo')).toBe(false);
    expect(headerMap.get('forwarded')).toBe(
      'for=1.2.3.4;host=example.vercel.app;proto=https'
    );
  });
});
