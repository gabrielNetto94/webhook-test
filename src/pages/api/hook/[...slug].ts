import type { NextApiRequest, NextApiResponse } from 'next';
import { captureWebhookRequest, CORS_HEADERS } from '@/lib/hook-capture';
import {
  nodeHeadersToWebHeaders,
  readNodeRequestBodyWithLimit,
} from '@/lib/payload';

export const config = {
  api: {
    bodyParser: false,
  },
};

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function isValidHostHeader(candidate: string): boolean {
  if (!candidate || /[@/?#\\\s]/.test(candidate)) {
    return false;
  }
  try {
    const parsed = new URL(`http://${candidate}`);
    return (
      !parsed.username &&
      !parsed.password &&
      parsed.pathname === '/' &&
      parsed.search === '' &&
      parsed.hash === '' &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

function pickValidHost(
  candidates: ReadonlyArray<string | string[] | undefined>
): string {
  for (const raw of candidates) {
    const first = (Array.isArray(raw) ? raw[0] : raw)?.split(',')[0]?.trim();
    if (first && isValidHostHeader(first)) {
      return first;
    }
  }
  return 'localhost';
}

export function extractHookSlug(req: NextApiRequest): string[] {
  const rawUrl = req.url ?? '';
  const pathname = rawUrl.split('?')[0] ?? '';

  if (pathname.startsWith('/hook/')) {
    return pathname
      .slice('/hook/'.length)
      .split('/')
      .filter(Boolean)
      .map(decodeSegment);
  }

  if (pathname.startsWith('/api/hook/')) {
    return pathname
      .slice('/api/hook/'.length)
      .split('/')
      .filter(Boolean)
      .map(decodeSegment);
  }

  const querySlug = req.query?.slug;
  if (Array.isArray(querySlug)) {
    return querySlug.filter(Boolean);
  }
  if (typeof querySlug === 'string' && querySlug) {
    return [querySlug];
  }
  return [];
}

export function reconstructHookUrl(
  req: NextApiRequest,
  slug: string[]
): string {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const protoCandidate = (
    Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto
  )
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  const proto = protoCandidate === 'https' ? 'https' : 'http';

  const host = pickValidHost([
    req.headers['x-forwarded-host'],
    req.headers.host,
  ]);

  const fallbackPath = `/hook/${slug.map(encodeURIComponent).join('/')}`;
  const rawUrl = req.url ?? fallbackPath;

  let pathAndQuery = rawUrl;
  if (
    rawUrl.startsWith('/api/hook/') ||
    rawUrl === '/api/hook' ||
    rawUrl.startsWith('/api/hook?')
  ) {
    pathAndQuery = rawUrl.slice('/api'.length);
  }

  // Prevent protocol-relative (//host or /\host) resolution from hijacking origin
  pathAndQuery = `/${pathAndQuery.replace(/^[/\\]+/, '')}`;

  const origin = `${proto}://${host}`;
  try {
    return new URL(pathAndQuery, origin).toString();
  } catch {
    return `${origin}${fallbackPath}`;
  }
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase();
  const slug = extractHookSlug(req);
  const url = reconstructHookUrl(req, slug);
  const headers = nodeHeadersToWebHeaders(req);

  const result = await captureWebhookRequest({
    method,
    slug,
    url,
    headers,
    readBodyBytes: (maxBytes) => readNodeRequestBodyWithLimit(req, maxBytes),
  });

  for (const [name, value] of Object.entries(CORS_HEADERS)) {
    res.setHeader(name, value);
  }
  if (result.extraHeaders) {
    for (const [name, value] of Object.entries(result.extraHeaders)) {
      res.setHeader(name, value);
    }
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const httpVersionMajor = req.httpVersionMajor ?? 1;
  const hasUnconsumedBody =
    result.status === 413 ||
    result.status === 405 ||
    (result.status !== 200 && !req.complete);

  if (hasUnconsumedBody) {
    req.pause();
    if (httpVersionMajor < 2) {
      res.setHeader('Connection', 'close');
    } else if (typeof res.once === 'function') {
      res.once('finish', () => {
        if (!req.destroyed) {
          req.destroy();
        }
      });
    }
  }

  if (result.isHead) {
    res.status(result.status).end();
    return;
  }

  const payload = JSON.stringify(result.body);
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.status(result.status).end(payload);
}
