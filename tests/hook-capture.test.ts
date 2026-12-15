import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import type { NextApiRequest, NextApiResponse } from 'next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import hookHandler, { reconstructHookUrl } from '@/pages/api/hook/[...slug]';

interface MockResponseResult {
  status: number;
  headers: Headers;
  text: string;
  reqDestroyed: boolean;
  json: <T>() => T;
}

async function invokeHook(options: {
  method: string;
  url: string;
  slug?: string[];
  headers?: Record<string, string | string[]>;
  rawHeaders?: string[];
  body?: Uint8Array | string | Readable;
  httpVersionMajor?: number;
  complete?: boolean;
  preAbort?: boolean;
}): Promise<MockResponseResult> {
  let reqStream: Readable;
  if (options.body instanceof Readable) {
    reqStream = options.body;
  } else if (options.body !== undefined) {
    const buf =
      typeof options.body === 'string'
        ? Buffer.from(options.body)
        : Buffer.from(
            options.body.buffer,
            options.body.byteOffset,
            options.body.byteLength
          );
    reqStream = Readable.from([buf]);
  } else {
    reqStream = Readable.from([]);
  }

  const req = reqStream as unknown as NextApiRequest & {
    aborted?: boolean;
    complete?: boolean;
    httpVersionMajor?: number;
  };
  req.method = options.method;
  req.url = options.url;
  req.query = options.slug ? { slug: options.slug } : {};
  req.headers = { host: 'localhost', ...(options.headers ?? {}) };
  req.rawHeaders = options.rawHeaders ?? [];
  req.httpVersionMajor = options.httpVersionMajor ?? 1;
  req.complete = options.complete ?? false;

  if (options.preAbort) {
    req.aborted = true;
    req.destroy();
  }

  let statusCode = 200;
  const responseHeaders = new Headers();
  let responseBody = '';
  const resEvents = new EventEmitter();

  const res = {
    once(event: string, listener: (...args: unknown[]) => void) {
      resEvents.once(event, listener);
      return this;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      if (Array.isArray(value)) {
        responseHeaders.delete(name);
        for (const item of value) {
          responseHeaders.append(name, String(item));
        }
      } else {
        responseHeaders.set(name, String(value));
      }
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    end(payload?: string | Buffer) {
      if (typeof payload === 'string') {
        responseBody = payload;
      } else if (Buffer.isBuffer(payload)) {
        responseBody = payload.toString('utf8');
      }
      resEvents.emit('finish');
      return this;
    },
  } as unknown as NextApiResponse;

  await hookHandler(req, res);

  return {
    status: statusCode,
    headers: responseHeaders,
    text: responseBody,
    reqDestroyed: req.destroyed,
    json: <T>() => JSON.parse(responseBody) as T,
  };
}

describe('Webhook capture route (/hook/[...slug] via Pages API)', () => {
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

  function assertCorsHeaders(res: MockResponseResult) {
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('*');
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('*');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  }

  it('returns 404 with CORS headers for invalid and non-existent UUIDs', async () => {
    const invalidRes = await invokeHook({
      method: 'POST',
      url: '/hook/invalid-uuid',
      slug: ['invalid-uuid'],
    });
    expect(invalidRes.status).toBe(404);
    assertCorsHeaders(invalidRes);

    const nonExistent = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const missingRes = await invokeHook({
      method: 'QUERY',
      url: `/hook/${nonExistent}`,
      slug: [nonExistent],
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filter: 'active' }),
    });
    expect(missingRes.status).toBe(404);
    assertCorsHeaders(missingRes);

    const headMissingRes = await invokeHook({
      method: 'HEAD',
      url: `/hook/${nonExistent}`,
      slug: [nonExistent],
    });
    expect(headMissingRes.status).toBe(404);
    assertCorsHeaders(headMissingRes);
    expect(headMissingRes.text).toBe('');
  });

  it('captures all HTTP methods (including QUERY with payload) and subpaths with 200 OK and CORS headers', async () => {
    const binId = await createTestBinId();

    for (const method of HTTP_METHODS) {
      const hasBody =
        method === 'POST' ||
        method === 'PUT' ||
        method === 'PATCH' ||
        method === 'QUERY';
      const res = await invokeHook({
        method,
        url: `/hook/${binId}/webhooks/stripe`,
        slug: [binId, 'webhooks', 'stripe'],
        headers: {
          'x-forwarded-for': '203.0.113.10, 10.0.0.1',
          'user-agent': 'vitest-agent/1.0',
          ...(hasBody ? { 'content-type': 'text/plain' } : {}),
        },
        body: hasBody ? `payload-${method}` : undefined,
      });

      expect(res.status).toBe(200);
      assertCorsHeaders(res);

      if (method === 'HEAD') {
        expect(res.text).toBe('');
      } else {
        const json = res.json<{
          ok: boolean;
          id: string;
          receivedAt: string;
        }>();
        expect(json.ok).toBe(true);
        expect(typeof json.id).toBe('string');
        expect(typeof json.receivedAt).toBe('string');
      }
    }

    const stored = await listRequests(binId, { limit: 200 });
    expect(stored).toHaveLength(HTTP_METHODS.length);
    const methodsStored = stored.map((r) => r.method).reverse();
    expect(methodsStored).toEqual([...HTTP_METHODS]);
    expect(stored[0].method).toBe('QUERY');
    expect(stored[0].bodyType).toBe('text');
    expect(stored[0].body).toBe('payload-QUERY');
    expect(stored[0].subpath).toBe('/webhooks/stripe');
    expect(stored[0].url).toBe(
      `http://localhost/hook/${binId}/webhooks/stripe`
    );
    expect(stored[0].ip).toBe('203.0.113.10');
    expect(stored[0].userAgent).toBe('vitest-agent/1.0');
  });

  it('preserves repeated query parameters and normalizes rewritten /api/hook URLs back to /hook', async () => {
    const binId = await createTestBinId();
    const res = await invokeHook({
      method: 'QUERY',
      url: `/api/hook/${binId}/events?tag=a&tag=b&single=1&slug=client-value`,
      slug: [binId, 'events'],
      headers: {
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'hooks.example.com',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ select: ['id', 'status'], limit: 25 }),
    });
    expect(res.status).toBe(200);

    const [stored] = await listRequests(binId);
    expect(stored.method).toBe('QUERY');
    expect(stored.subpath).toBe('/events');
    expect(stored.url).toBe(
      `https://hooks.example.com/hook/${binId}/events?tag=a&tag=b&single=1&slug=client-value`
    );
    expect(stored.queryParams).toEqual([
      ['tag', 'a'],
      ['tag', 'b'],
      ['single', '1'],
      ['slug', 'client-value'],
    ]);
    expect(stored.bodyType).toBe('json');
    expect(JSON.parse(stored.body!)).toEqual({
      select: ['id', 'status'],
      limit: 25,
    });
  });

  it('captures empty, json, text/xml, form, multipart metadata, and binary payloads', async () => {
    const binId = await createTestBinId();

    // 1. empty
    await invokeHook({
      method: 'GET',
      url: `/hook/${binId}`,
      slug: [binId],
    });

    // 2. json
    const jsonPayload = JSON.stringify({ event: 'invoice.paid', amount: 4200 });
    await invokeHook({
      method: 'POST',
      url: `/hook/${binId}`,
      slug: [binId],
      headers: { 'content-type': 'application/json' },
      body: jsonPayload,
    });

    // 3. text / XML
    const xmlPayload = '<event><type>order.created</type></event>';
    await invokeHook({
      method: 'POST',
      url: `/hook/${binId}`,
      slug: [binId],
      headers: { 'content-type': 'application/xml' },
      body: xmlPayload,
    });

    // 4. form-urlencoded
    const formPayload = 'name=Alice&role=admin&tag=a&tag=b';
    await invokeHook({
      method: 'POST',
      url: `/hook/${binId}`,
      slug: [binId],
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formPayload,
    });

    // 5. multipart/form-data (verify metadata only, no huge binary persisted)
    const fd = new FormData();
    fd.append('source', 'stripe');
    const bigFileBytes = new Uint8Array(64 * 1024).fill(0x41); // 64 KB 'A'
    const file = new File([bigFileBytes], 'report.pdf', {
      type: 'application/pdf',
    });
    fd.append('attachment', file);
    const multipartSynthetic = new Response(fd);
    const multipartBytes = new Uint8Array(
      await multipartSynthetic.arrayBuffer()
    );
    const multipartContentType =
      multipartSynthetic.headers.get('content-type')!;

    await invokeHook({
      method: 'POST',
      url: `/hook/${binId}`,
      slug: [binId],
      headers: { 'content-type': multipartContentType },
      body: multipartBytes,
    });

    // 6. binary payload
    const binBytes = new Uint8Array(300);
    for (let i = 0; i < binBytes.length; i++) {
      binBytes[i] = i % 256;
    }
    await invokeHook({
      method: 'POST',
      url: `/hook/${binId}`,
      slug: [binId],
      headers: { 'content-type': 'application/octet-stream' },
      body: binBytes,
    });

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
    const exactRes = await invokeHook({
      method: 'QUERY',
      url: `/hook/${binId}/exact`,
      slug: [binId, 'exact'],
      headers: {
        'content-type': 'text/plain',
        'content-length': String(MAX_PAYLOAD_BYTES),
      },
      body: exactBytes,
    });
    expect(exactRes.status).toBe(200);
    assertCorsHeaders(exactRes);

    // Content-Length > 1_048_576 -> 413 without persisting
    const overLenRes = await invokeHook({
      method: 'QUERY',
      url: `/hook/${binId}/over-cl`,
      slug: [binId, 'over-cl'],
      headers: {
        'content-type': 'text/plain',
        'content-length': String(MAX_PAYLOAD_BYTES + 1),
      },
      body: 'tiny',
    });
    expect(overLenRes.status).toBe(413);
    assertCorsHeaders(overLenRes);
    const overLenJson = overLenRes.json<{
      error: string;
      maxBytes: number;
    }>();
    expect(overLenJson.maxBytes).toBe(MAX_PAYLOAD_BYTES);

    // Chunked / streaming body without Content-Length exceeding 1_048_576 -> 413 without persisting
    const chunkSize = 256 * 1024; // 256 KB
    let chunksSent = 0;
    const stream = new Readable({
      read() {
        if (chunksSent < 5) {
          // 5 * 256 KB = 1.25 MB > 1 MB
          chunksSent++;
          this.push(Buffer.alloc(chunkSize, 0x79));
        } else {
          this.push(null);
        }
      },
    });

    const streamRes = await invokeHook({
      method: 'QUERY',
      url: `/hook/${binId}/over-stream`,
      slug: [binId, 'over-stream'],
      headers: { 'content-type': 'application/octet-stream' },
      body: stream,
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

    const res = await invokeHook({
      method: 'POST',
      url: `/hook/${binId}/secure`,
      slug: [binId, 'secure'],
      rawHeaders: [
        ':authority',
        'example.vercel.app',
        'content-type',
        'application/json',
        'x-custom-signature',
        'sha256=client-secret',
        'x-vercel-oidc-token',
        'eyJ.secret.oidc',
        'x-vercel-sc-headers',
        '{"Authorization":"Bearer internal-jwt"}',
        'x-vercel-proxy-signature',
        'Bearer proxy-sig',
        'x-vercel-proxy-signature-ts',
        '123456',
        'x-vercel-internal-foo',
        'bar',
        'forwarded',
        'for=1.2.3.4;host=example.vercel.app;proto=https;sig=Bearer secret-sig;exp=999999',
      ],
      body: JSON.stringify({ ok: true }),
    });
    expect(res.status).toBe(200);

    const stored = await listRequests(binId);
    expect(stored).toHaveLength(1);
    const headerMap = new Map(stored[0].headers);
    expect(headerMap.get('x-custom-signature')).toBe('sha256=client-secret');
    expect(headerMap.has(':authority')).toBe(false);
    expect(headerMap.has('x-vercel-oidc-token')).toBe(false);
    expect(headerMap.has('x-vercel-sc-headers')).toBe(false);
    expect(headerMap.has('x-vercel-proxy-signature')).toBe(false);
    expect(headerMap.has('x-vercel-proxy-signature-ts')).toBe(false);
    expect(headerMap.has('x-vercel-internal-foo')).toBe(false);
    expect(headerMap.get('forwarded')).toBe(
      'for=1.2.3.4;host=example.vercel.app;proto=https'
    );
  });

  it('rejects unsupported HTTP methods with 405, Allow header, CORS headers, and zero persisted rows', async () => {
    const binId = await createTestBinId();

    for (const method of ['TRACE', 'PROPFIND', 'BAD;ID']) {
      const res = await invokeHook({
        method,
        url: `/hook/${binId}/bad`,
        slug: [binId, 'bad'],
      });

      expect(res.status).toBe(405);
      assertCorsHeaders(res);
      expect(res.headers.get('Allow')).toBe(HTTP_METHODS.join(', '));
      expect(res.headers.get('Connection')).toBe('close');
      expect(res.json<{ error: string }>()).toEqual({
        error: 'Method Not Allowed',
      });
    }

    const stored = await listRequests(binId);
    expect(stored).toHaveLength(0);
  });

  it('settles promptly with sanitized 500 when request stream is pre-aborted or closes prematurely', async () => {
    const binId = await createTestBinId();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const preAbortedRes = await invokeHook({
        method: 'QUERY',
        url: `/hook/${binId}/aborted`,
        slug: [binId, 'aborted'],
        body: new Readable({ read() {} }),
        preAbort: true,
      });
      expect(preAbortedRes.status).toBe(500);
      assertCorsHeaders(preAbortedRes);
      expect(preAbortedRes.json<{ error: string }>()).toEqual({
        error: 'Internal server error',
      });

      const prematureCloseStream = new Readable({ read() {} });
      const pending = invokeHook({
        method: 'QUERY',
        url: `/hook/${binId}/closed`,
        slug: [binId, 'closed'],
        body: prematureCloseStream,
      });
      setTimeout(() => {
        prematureCloseStream.emit('close');
      }, 15);

      const closedRes = await pending;
      expect(closedRes.status).toBe(500);
      assertCorsHeaders(closedRes);
      expect(closedRes.json<{ error: string }>()).toEqual({
        error: 'Internal server error',
      });
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('hardens reconstructHookUrl against spoofed credentials, empty/malformed hosts, and protocol-relative paths, and keeps multipart isolated', async () => {
    const binId = await createTestBinId();

    const makeMockReq = (
      url: string,
      headers: Record<string, string | string[] | undefined>
    ) => ({ url, headers }) as unknown as NextApiRequest;

    expect(
      reconstructHookUrl(
        makeMockReq(`/hook/${binId}`, {
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'user:pass@evil.com',
          host: 'hooks.example.com',
        }),
        [binId]
      )
    ).toBe(`https://hooks.example.com/hook/${binId}`);

    expect(
      reconstructHookUrl(
        makeMockReq(`/hook/${binId}`, {
          'x-forwarded-proto': 'https',
          'x-forwarded-host': '',
          host: 'hooks.example.com',
        }),
        [binId]
      )
    ).toBe(`https://hooks.example.com/hook/${binId}`);

    expect(
      reconstructHookUrl(
        makeMockReq(`/hook/${binId}`, {
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'bad host!',
          host: 'hooks.example.com',
        }),
        [binId]
      )
    ).toBe(`https://hooks.example.com/hook/${binId}`);

    expect(
      reconstructHookUrl(
        makeMockReq(`//evil.com/hook/${binId}?a=1`, {
          host: 'hooks.example.com',
        }),
        [binId]
      )
    ).toBe(`http://hooks.example.com/evil.com/hook/${binId}?a=1`);

    expect(
      reconstructHookUrl(
        makeMockReq(`/\\evil.com/hook/${binId}`, {
          host: 'hooks.example.com',
        }),
        [binId]
      )
    ).toBe(`http://hooks.example.com/evil.com/hook/${binId}`);

    // Multipart upload still parses as metadata even if incoming Host contains credentials
    const fd = new FormData();
    fd.append('field', 'value');
    const mpRes = new Response(fd);
    const mpBytes = new Uint8Array(await mpRes.arrayBuffer());
    const mpCapture = await invokeHook({
      method: 'POST',
      url: `/hook/${binId}/upload`,
      slug: [binId, 'upload'],
      headers: {
        host: 'user:pass@evil.com',
        'content-type': mpRes.headers.get('content-type')!,
      },
      body: mpBytes,
    });
    expect(mpCapture.status).toBe(200);
    const [stored] = await listRequests(binId);
    expect(stored.bodyType).toBe('multipart');
    expect(stored.url).toBe(`http://localhost/hook/${binId}/upload`);
  });

  it('handles HTTP/1.1 Connection: close, HTTP/2 stream cleanup, ETag-free GET responses, and sanitized 500 DB errors', async () => {
    const binId = await createTestBinId();

    // GET with If-None-Match: * still returns 200 JSON without ETag
    const getRes = await invokeHook({
      method: 'GET',
      url: `/hook/${binId}/etag-check`,
      slug: [binId, 'etag-check'],
      headers: { 'if-none-match': '*' },
    });
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('ETag')).toBeNull();
    expect(getRes.headers.get('Content-Length')).toBeTruthy();

    // HTTP/1.1 413 and early 404 set Connection: close
    const h1Over = await invokeHook({
      method: 'QUERY',
      url: `/hook/${binId}/over-h1`,
      slug: [binId, 'over-h1'],
      httpVersionMajor: 1,
      headers: { 'content-length': String(MAX_PAYLOAD_BYTES + 1) },
      body: 'tiny',
    });
    expect(h1Over.status).toBe(413);
    expect(h1Over.headers.get('Connection')).toBe('close');

    const h1NotFound = await invokeHook({
      method: 'POST',
      url: '/hook/invalid-uuid',
      slug: ['invalid-uuid'],
      httpVersionMajor: 1,
      complete: false,
      body: 'unread-body',
    });
    expect(h1NotFound.status).toBe(404);
    expect(h1NotFound.headers.get('Connection')).toBe('close');

    // HTTP/2 413 omits Connection header and destroys request stream on finish
    const h2Over = await invokeHook({
      method: 'QUERY',
      url: `/hook/${binId}/over-h2`,
      slug: [binId, 'over-h2'],
      httpVersionMajor: 2,
      headers: { 'content-length': String(MAX_PAYLOAD_BYTES + 1) },
      body: new Readable({ read() {} }),
    });
    expect(h2Over.status).toBe(413);
    expect(h2Over.headers.get('Connection')).toBeNull();
    expect(h2Over.reqDestroyed).toBe(true);

    // Unexpected DB error returns sanitized 500 without leaking internals
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const brokenClient = {
        execute: vi
          .fn()
          .mockRejectedValue(
            new Error('SQLITE_CANTOPEN: /secret/internal/turso.db')
          ),
        close: vi.fn(),
      } as unknown as Client;
      setDbClientForTesting(brokenClient);

      const errRes = await invokeHook({
        method: 'GET',
        url: `/hook/${binId}/db-fail`,
        slug: [binId, 'db-fail'],
      });
      expect(errRes.status).toBe(500);
      assertCorsHeaders(errRes);
      expect(errRes.json<{ error: string }>()).toEqual({
        error: 'Internal server error',
      });
      expect(errRes.text).not.toContain('SQLITE_CANTOPEN');
      expect(errRes.text).not.toContain('/secret/internal');
    } finally {
      setDbClientForTesting(client);
      errorSpy.mockRestore();
    }
  });
});
