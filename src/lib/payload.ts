import type { IncomingMessage } from 'node:http';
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

export async function readNodeRequestBodyWithLimit(
  req: IncomingMessage,
  maxBytes = MAX_PAYLOAD_BYTES
): Promise<Uint8Array> {
  const rawContentLength = req.headers['content-length'];
  const contentLengthHeader = Array.isArray(rawContentLength)
    ? rawContentLength[0]
    : rawContentLength;
  if (contentLengthHeader !== undefined) {
    const parsedLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      req.pause();
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
      req.off('close', onClose);
    };

    const onData = (chunk: Buffer | Uint8Array | string) => {
      if (settled) return;
      const bytes =
        typeof chunk === 'string'
          ? Buffer.from(chunk)
          : new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);

      if (bytes.byteLength === 0) return;
      totalBytes += bytes.byteLength;
      if (totalBytes > maxBytes) {
        settled = true;
        cleanup();
        req.pause();
        reject(new PayloadTooLargeError(maxBytes));
        return;
      }
      chunks.push(bytes);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (totalBytes === 0) {
        resolve(new Uint8Array(0));
        return;
      }
      const combined = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      resolve(combined);
    };

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAborted = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Request stream aborted'));
    };

    const onClose = () => {
      if (settled) return;
      if (req.readableEnded || req.complete) {
        onEnd();
        return;
      }
      settled = true;
      cleanup();
      reject(new Error('Request stream aborted'));
    };

    if (req.errored) {
      reject(req.errored);
      return;
    }

    if (req.aborted || (req.destroyed && !req.readableEnded)) {
      reject(new Error('Request stream aborted'));
      return;
    }

    if (req.readableEnded) {
      onEnd();
      return;
    }

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
    req.on('close', onClose);
  });
}

export function nodeHeadersToWebHeaders(
  req: Pick<IncomingMessage, 'headers' | 'rawHeaders'>
): Headers {
  const webHeaders = new Headers();

  if (Array.isArray(req.rawHeaders) && req.rawHeaders.length >= 2) {
    for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i];
      const value = req.rawHeaders[i + 1];
      if (!name || name.startsWith(':')) continue;
      try {
        webHeaders.append(name, value);
      } catch {
        // Ignore malformed header names/values that Fetch Headers rejects
      }
    }
    return webHeaders;
  }

  for (const [name, rawValue] of Object.entries(req.headers)) {
    if (!name || name.startsWith(':') || rawValue === undefined) continue;
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    for (const value of values) {
      try {
        webHeaders.append(name, value);
      } catch {
        // Ignore malformed header names/values
      }
    }
  }

  return webHeaders;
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
  _requestUrl?: string
): Promise<{ bodyType: BodyType; body: string | null }> {
  if (bytes.byteLength === 0) {
    return { bodyType: 'empty', body: null };
  }

  const mime = (contentType ?? '').split(';')[0].trim().toLowerCase();

  if (mime === 'multipart/form-data' && contentType) {
    try {
      const bufferCopy = new Uint8Array(bytes.byteLength);
      bufferCopy.set(bytes);
      const syntheticRes = new Response(bufferCopy, {
        headers: { 'content-type': contentType },
      });
      const formData = await syntheticRes.formData();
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
