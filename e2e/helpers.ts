import http from 'node:http';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export async function pausePageClock(page: Page): Promise<void> {
  const browserNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(browserNow + 50);
}

export async function createBin(
  request: APIRequestContext
): Promise<{ id: string; createdAt: string }> {
  const res = await request.post('/api/bins');
  if (!res.ok()) {
    throw new Error(`Failed to create bin: ${res.status()}`);
  }
  return (await res.json()) as { id: string; createdAt: string };
}

export interface RawHttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

export interface RawHttpRequestOptions {
  baseURL: string | undefined;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  chunks?: Array<string | Buffer>;
}

export function sendRawHttpRequest(
  options: RawHttpRequestOptions
): Promise<RawHttpResponse> {
  if (!options.baseURL) {
    throw new Error('Playwright baseURL is not configured');
  }

  const url = new URL(options.path, options.baseURL);
  const headers: Record<string, string> = { ...options.headers };
  const hasHeader = (name: string) =>
    Object.keys(headers).some((k) => k.toLowerCase() === name);

  if (
    options.body !== undefined &&
    !hasHeader('content-length') &&
    !hasHeader('transfer-encoding')
  ) {
    headers['content-length'] = String(Buffer.byteLength(options.body));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let responseStarted = false;
    let deferredSocketError: NodeJS.ErrnoException | null = null;

    const finishResolve = (value: RawHttpResponse) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: options.method,
        headers,
      },
      (res) => {
        responseStarted = true;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', finishReject);
        res.on('end', () => {
          finishResolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    req.setTimeout(15_000, () => {
      req.destroy(
        new Error(`Request timed out: ${options.method} ${options.path}`)
      );
    });

    req.on('error', (err: NodeJS.ErrnoException) => {
      // Early server rejections (e.g. 413 + Connection: close) can emit EPIPE/ECONNRESET
      // on the write side while the HTTP response is already readable.
      if (err.code === 'EPIPE' || err.code === 'ECONNRESET') {
        if (responseStarted) return;
        deferredSocketError = err;
        return;
      }
      finishReject(err);
    });

    req.on('close', () => {
      if (!responseStarted && deferredSocketError) {
        finishReject(deferredSocketError);
      }
    });

    if (options.chunks) {
      for (const chunk of options.chunks) {
        if (req.destroyed || responseStarted) break;
        req.write(chunk);
      }
    } else if (options.body !== undefined) {
      req.write(options.body);
    }
    if (!req.destroyed) {
      req.end();
    }
  });
}

export async function sendWebhookOk(
  options: RawHttpRequestOptions
): Promise<RawHttpResponse> {
  const res = await sendRawHttpRequest(options);
  expect(
    res.status,
    `${options.method} ${options.path} failed (${res.status}): ${res.body}`
  ).toBe(200);
  return res;
}
