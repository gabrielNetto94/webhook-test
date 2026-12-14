import type {
  BinaryBodyPayload,
  BodyType,
  MultipartBodyPayload,
  MultipartField,
  MultipartFileMeta,
} from './types';
import { MAX_PAYLOAD_BYTES } from './validation';

export class PayloadTooLargeError extends Error {
  readonly maxBytes: number;

  constructor(maxBytes = MAX_PAYLOAD_BYTES) {
    super('Payload Too Large');
    this.name = 'PayloadTooLargeError';
    this.maxBytes = maxBytes;
  }
}

export async function readRequestBodyWithLimit(
  request: Request,
  maxBytes = MAX_PAYLOAD_BYTES
): Promise<Uint8Array> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const parsedLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  if (!request.body) {
    return new Uint8Array(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new PayloadTooLargeError(maxBytes);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    return new Uint8Array(0);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

function tryDecodeUtf8(bytes: Uint8Array): string | null {
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const text = decoder.decode(bytes);
    if (text.includes('\u0000')) {
      return null;
    }
    return text;
  } catch {
    return null;
  }
}

function isBinaryMimeType(mime: string): boolean {
  if (!mime) return false;
  if (
    mime.startsWith('image/') ||
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    mime.startsWith('font/')
  ) {
    return true;
  }
  return (
    mime === 'application/octet-stream' ||
    mime === 'application/pdf' ||
    mime === 'application/zip' ||
    mime === 'application/gzip' ||
    mime === 'application/x-tar' ||
    mime === 'application/x-protobuf' ||
    mime === 'application/msgpack'
  );
}

function buildBinaryPayload(
  bytes: Uint8Array,
  contentType: string | null
): { bodyType: 'binary'; body: string } {
  const previewSlice = bytes.subarray(0, 256);
  const hexPreview = Array.from(previewSlice)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
  const payload: BinaryBodyPayload = {
    sizeBytes: bytes.byteLength,
    contentType,
    hexPreview,
    truncated: bytes.byteLength > 256,
  };
  return {
    bodyType: 'binary',
    body: JSON.stringify(payload),
  };
}

export async function parseCapturedBody(
  bytes: Uint8Array,
  contentType: string | null,
  requestUrl: string
): Promise<{ bodyType: BodyType; body: string | null }> {
  if (bytes.byteLength === 0) {
    return { bodyType: 'empty', body: null };
  }

  const mime = (contentType ?? '').split(';')[0].trim().toLowerCase();

  if (mime === 'multipart/form-data' && contentType) {
    try {
      const bufferCopy = new Uint8Array(bytes.byteLength);
      bufferCopy.set(bytes);
      const syntheticReq = new Request(requestUrl, {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: bufferCopy,
      });
      const formData = await syntheticReq.formData();
      const fields: MultipartField[] = [];
      const files: MultipartFileMeta[] = [];

      for (const [key, value] of formData.entries()) {
        if (typeof value === 'string') {
          fields.push({ name: key, value });
        } else {
          files.push({
            name: key,
            filename: value.name || 'blob',
            type: value.type || 'application/octet-stream',
            size: value.size,
          });
        }
      }

      const payload: MultipartBodyPayload = { fields, files };
      return {
        bodyType: 'multipart',
        body: JSON.stringify(payload),
      };
    } catch {
      // Fall through to text/binary fallback if multipart parsing fails
    }
  }

  if (mime === 'application/x-www-form-urlencoded') {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    return { bodyType: 'form', body: text };
  }

  const utf8Text = tryDecodeUtf8(bytes);

  if (
    utf8Text !== null &&
    (mime === 'application/json' || mime.endsWith('+json'))
  ) {
    return { bodyType: 'json', body: utf8Text };
  }

  if (
    utf8Text !== null &&
    (mime.startsWith('text/') ||
      mime === 'application/xml' ||
      mime.endsWith('+xml') ||
      mime === 'application/javascript' ||
      mime === 'application/ecmascript' ||
      mime === 'application/graphql')
  ) {
    return { bodyType: 'text', body: utf8Text };
  }

  if (utf8Text !== null && !isBinaryMimeType(mime)) {
    const trimmed = utf8Text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        JSON.parse(trimmed);
        return { bodyType: 'json', body: utf8Text };
      } catch {
        // Not valid JSON, treat as text
      }
    }
    return { bodyType: 'text', body: utf8Text };
  }

  return buildBinaryPayload(bytes, contentType);
}

export function extractClientIp(headers: Headers): string | null {
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  return null;
}

const SENSITIVE_PLATFORM_HEADERS = new Set([
  'x-vercel-oidc-token',
  'x-vercel-sc-headers',
  'x-vercel-sc-host',
  'x-vercel-sc-protocol',
  'x-vercel-sc-basepath',
  'x-vercel-proxy-signature',
  'x-vercel-proxy-signature-ts',
  'x-vercel-enable-rewrite-caching',
  'x-matched-path',
  'x-invocation-id',
]);

function sanitizeForwardedHeader(value: string): string {
  return value
    .split(',')
    .map((entry) =>
      entry
        .split(';')
        .map((part) => part.trim())
        .filter((part) => {
          const lower = part.toLowerCase();
          return !lower.startsWith('sig=') && !lower.startsWith('exp=');
        })
        .join(';')
    )
    .filter(Boolean)
    .join(', ');
}

export function sanitizeCapturedHeaders(headers: Headers): [string, string][] {
  const result: [string, string][] = [];
  for (const [key, value] of headers.entries()) {
    const lower = key.toLowerCase();
    if (
      SENSITIVE_PLATFORM_HEADERS.has(lower) ||
      lower.startsWith('x-vercel-internal-')
    ) {
      continue;
    }
    if (lower === 'forwarded') {
      const cleaned = sanitizeForwardedHeader(value);
      if (cleaned) {
        result.push([key, cleaned]);
      }
      continue;
    }
    result.push([key, value]);
  }
  return result;
}
