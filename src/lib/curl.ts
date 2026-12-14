import type { CapturedRequest, MultipartBodyPayload } from './types';

const FILTERED_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'x-real-ip',
  'cf-connecting-ip',
  'accept-encoding',
]);

const FILTERED_HEADER_PREFIXES = [
  'x-forwarded-',
  'x-vercel-',
  'x-middleware-',
];

export function shouldFilterCurlHeader(headerName: string): boolean {
  const lower = headerName.toLowerCase();
  if (FILTERED_HEADERS.has(lower)) return true;
  return FILTERED_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function escapeShellSingleQuotes(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildCurlCommand(req: CapturedRequest): string {
  const parts: string[] = ['curl'];

  if (req.method === 'HEAD') {
    parts.push('-I');
  } else {
    parts.push('-X', req.method);
  }

  parts.push(escapeShellSingleQuotes(req.url));

  for (const [name, value] of req.headers) {
    if (shouldFilterCurlHeader(name)) continue;
    if (req.bodyType === 'multipart' && name.toLowerCase() === 'content-type') {
      continue;
    }
    parts.push('-H', escapeShellSingleQuotes(`${name}: ${value}`));
  }

  if (req.body !== null && req.bodyType !== 'empty') {
    if (req.bodyType === 'multipart') {
      try {
        const parsed = JSON.parse(req.body) as MultipartBodyPayload;
        for (const field of parsed.fields ?? []) {
          parts.push(
            '-F',
            escapeShellSingleQuotes(`${field.name}=${field.value}`)
          );
        }
        for (const file of parsed.files ?? []) {
          parts.push(
            '-F',
            escapeShellSingleQuotes(
              `${file.name}=@${file.filename};type=${file.type}`
            )
          );
        }
      } catch {
        parts.push('--data-raw', escapeShellSingleQuotes(req.body));
      }
    } else if (req.bodyType === 'binary') {
      parts.push(
        '--data-binary',
        escapeShellSingleQuotes(`<binary payload: ${req.sizeBytes} bytes>`)
      );
    } else {
      parts.push('--data-raw', escapeShellSingleQuotes(req.body));
    }
  }

  return parts.join(' \\\n  ');
}
