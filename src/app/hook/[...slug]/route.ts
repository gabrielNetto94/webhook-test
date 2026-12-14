import crypto from 'node:crypto';
import { getBin, insertCapturedRequest } from '@/lib/db';
import {
  extractClientIp,
  parseCapturedBody,
  PayloadTooLargeError,
  readRequestBodyWithLimit,
  sanitizeCapturedHeaders,
} from '@/lib/payload';
import { isValidUuidV4, MAX_PAYLOAD_BYTES } from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': '*',
  'Access-Control-Allow-Headers': '*',
  'Cache-Control': 'no-store',
};

function respond(method: string, body: unknown, status: number): Response {
  const headers = new Headers(CORS_HEADERS);
  headers.set('Content-Type', 'application/json; charset=utf-8');

  if (method.toUpperCase() === 'HEAD') {
    return new Response(null, { status, headers });
  }

  return new Response(JSON.stringify(body), { status, headers });
}

async function handleHook(
  request: Request,
  context: { params: Promise<{ slug: string[] }> }
): Promise<Response> {
  const method = request.method.toUpperCase();

  try {
    const { slug } = await context.params;
    const binId = slug?.[0] ?? '';

    if (!isValidUuidV4(binId)) {
      return respond(method, { error: 'Endpoint not found' }, 404);
    }

    const bin = await getBin(binId);
    if (!bin) {
      return respond(method, { error: 'Endpoint not found' }, 404);
    }

    let bodyBytes: Uint8Array;
    try {
      bodyBytes = await readRequestBodyWithLimit(request, MAX_PAYLOAD_BYTES);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        return respond(
          method,
          { error: 'Payload Too Large', maxBytes: MAX_PAYLOAD_BYTES },
          413
        );
      }
      throw err;
    }

    const urlObj = new URL(request.url);
    const subpath = slug.length > 1 ? `/${slug.slice(1).join('/')}` : '/';
    const queryParams = Array.from(urlObj.searchParams.entries());
    const headers = sanitizeCapturedHeaders(request.headers);
    const contentType = request.headers.get('content-type');
    const ip = extractClientIp(request.headers);
    const userAgent = request.headers.get('user-agent');
    const receivedAt = new Date().toISOString();
    const requestId = crypto.randomUUID();

    const { bodyType, body } = await parseCapturedBody(
      bodyBytes,
      contentType,
      request.url
    );

    await insertCapturedRequest({
      id: requestId,
      binId,
      method,
      subpath,
      url: request.url,
      queryParams,
      headers,
      contentType,
      bodyType,
      body,
      sizeBytes: bodyBytes.byteLength,
      ip,
      userAgent,
      receivedAt,
    });

    return respond(method, { ok: true, id: requestId, receivedAt }, 200);
  } catch (error) {
    console.error('Webhook capture error:', error);
    const message =
      error instanceof Error ? error.message : 'Internal server error';
    return respond(method, { error: message }, 500);
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  return handleHook(request, context);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  return handleHook(request, context);
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  return handleHook(request, context);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  return handleHook(request, context);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  return handleHook(request, context);
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  return handleHook(request, context);
}

export async function OPTIONS(
  request: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  return handleHook(request, context);
}
