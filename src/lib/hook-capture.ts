import crypto from 'node:crypto';
import { getBin, insertCapturedRequest } from '@/lib/db';
import {
  extractClientIp,
  parseCapturedBody,
  PayloadTooLargeError,
  sanitizeCapturedHeaders,
} from '@/lib/payload';
import {
  HTTP_METHODS,
  isValidUuidV4,
  MAX_PAYLOAD_BYTES,
} from '@/lib/validation';

const ALLOWED_HTTP_METHODS = new Set<string>(HTTP_METHODS);
const ALLOW_HEADER_VALUE = HTTP_METHODS.join(', ');

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': '*',
  'Access-Control-Allow-Headers': '*',
  'Cache-Control': 'no-store',
};

export interface CaptureWebhookInput {
  method: string;
  slug: string[];
  url: string;
  headers: Headers;
  readBodyBytes: (maxBytes: number) => Promise<Uint8Array>;
}

export interface CaptureWebhookResult {
  status: number;
  body: unknown;
  isHead: boolean;
  extraHeaders?: Record<string, string>;
}

export async function captureWebhookRequest(
  input: CaptureWebhookInput
): Promise<CaptureWebhookResult> {
  const method = input.method.toUpperCase();
  const isHead = method === 'HEAD';

  if (!ALLOWED_HTTP_METHODS.has(method)) {
    return {
      status: 405,
      body: { error: 'Method Not Allowed' },
      isHead,
      extraHeaders: { Allow: ALLOW_HEADER_VALUE },
    };
  }

  try {
    const binId = input.slug[0] ?? '';

    if (!isValidUuidV4(binId)) {
      return { status: 404, body: { error: 'Endpoint not found' }, isHead };
    }

    const bin = await getBin(binId);
    if (!bin) {
      return { status: 404, body: { error: 'Endpoint not found' }, isHead };
    }

    let bodyBytes: Uint8Array;
    try {
      bodyBytes = await input.readBodyBytes(MAX_PAYLOAD_BYTES);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        return {
          status: 413,
          body: { error: 'Payload Too Large', maxBytes: MAX_PAYLOAD_BYTES },
          isHead,
        };
      }
      throw err;
    }

    const urlObj = new URL(input.url);
    const subpath =
      input.slug.length > 1 ? `/${input.slug.slice(1).join('/')}` : '/';
    const queryParams = Array.from(urlObj.searchParams.entries());
    const headers = sanitizeCapturedHeaders(input.headers);
    const contentType = input.headers.get('content-type');
    const ip = extractClientIp(input.headers);
    const userAgent = input.headers.get('user-agent');
    const receivedAt = new Date().toISOString();
    const requestId = crypto.randomUUID();

    const { bodyType, body } = await parseCapturedBody(
      bodyBytes,
      contentType,
      input.url
    );

    await insertCapturedRequest({
      id: requestId,
      binId,
      method,
      subpath,
      url: input.url,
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

    return {
      status: 200,
      body: { ok: true, id: requestId, receivedAt },
      isHead,
    };
  } catch (error) {
    console.error('Webhook capture error:', error);
    return { status: 500, body: { error: 'Internal server error' }, isHead };
  }
}
