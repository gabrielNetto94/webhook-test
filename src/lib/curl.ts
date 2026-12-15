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
  'forwarded',
  'x-real-ip',
  'cf-connecting-ip',
  'accept-encoding',
]);

const FILTERED_HEADER_PREFIXES = ['x-forwarded-', 'x-vercel-', 'x-middleware-'];

export function shouldFilterCurlHeader(headerName: string): boolean {
  const lower = headerName.toLowerCase();
  if (FILTERED_HEADERS.has(lower)) return true;
  return FILTERED_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function escapeShellSingleQuotes(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildCurlCommand(req: CapturedRequest): string {
  const safeMethod = /^[A-Z]+$/.test(req.method)
    ? req.method
    : escapeShellSingleQuotes(req.method);
  const firstLine =
    req.method === 'HEAD'
      ? `curl -I ${escapeShellSingleQuotes(req.url)}`
      : `curl -X ${safeMethod} ${escapeShellSingleQuotes(req.url)}`;

  const lines: string[] = [firstLine];

  for (const [name, value] of req.headers) {
    if (shouldFilterCurlHeader(name)) continue;
    if (req.bodyType === 'multipart' && name.toLowerCase() === 'content-type') {
      continue;
    }
    lines.push(`-H ${escapeShellSingleQuotes(`${name}: ${value}`)}`);
  }

  if (req.body !== null && req.bodyType !== 'empty') {
    if (req.bodyType === 'multipart') {
      try {
        const parsed = JSON.parse(req.body) as MultipartBodyPayload;
        for (const field of parsed.fields ?? []) {
          lines.push(
            `-F ${escapeShellSingleQuotes(`${field.name}=${field.value}`)}`
          );
        }
        for (const file of parsed.files ?? []) {
          lines.push(
            `-F ${escapeShellSingleQuotes(
              `${file.name}=@${file.filename};type=${file.type}`
            )}`
          );
        }
      } catch {
        lines.push(`--data-raw ${escapeShellSingleQuotes(req.body)}`);
      }
    } else if (req.bodyType === 'binary') {
      lines.push(
        `--data-binary ${escapeShellSingleQuotes(
          `<binary payload: ${req.sizeBytes} bytes>`
        )}`
      );
    } else {
      lines.push(`--data-raw ${escapeShellSingleQuotes(req.body)}`);
    }
  }

  return lines.join(' \\\n  ');
}
