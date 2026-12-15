import { describe, expect, it } from 'vitest';
import { buildCurlCommand, escapeShellSingleQuotes } from '@/lib/curl';
import type { CapturedRequest } from '@/lib/types';

function makeRequest(
  overrides: Partial<CapturedRequest> = {}
): CapturedRequest {
  return {
    seq: 1,
    id: 'req-1',
    binId: '11111111-1111-4111-8111-111111111111',
    method: 'POST',
    subpath: '/webhooks/test',
    url: 'https://example.com/hook/11111111-1111-4111-8111-111111111111/webhooks/test?tag=a&tag=b',
    queryParams: [
      ['tag', 'a'],
      ['tag', 'b'],
    ],
    headers: [
      ['host', 'example.com'],
      ['content-length', '15'],
      ['connection', 'keep-alive'],
      ['forwarded', 'for=1.2.3.4;host=example.com;proto=https'],
      ['x-forwarded-for', '1.2.3.4'],
      ['x-vercel-id', 'iad1::123'],
      ['x-real-ip', '1.2.3.4'],
      ['cf-connecting-ip', '1.2.3.4'],
      ['accept-encoding', 'gzip'],
      ['content-type', 'application/json'],
      ['x-custom-signature', "sha256='abc'"],
    ],
    contentType: 'application/json',
    bodyType: 'json',
    body: `{"msg":"it's ok"}`,
    sizeBytes: 17,
    ip: '1.2.3.4',
    userAgent: 'curl/8.0',
    receivedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('buildCurlCommand', () => {
  it('escapes single quotes safely for POSIX shells', () => {
    expect(escapeShellSingleQuotes("it's a 'test'")).toBe(
      `'it'\\''s a '\\''test'\\'''`
    );
  });

  it('filters hop-by-hop and proxy headers, keeps custom headers, and emits --data-raw with escaped quotes', () => {
    const cmd = buildCurlCommand(makeRequest());
    const singleLine = cmd.replace(/ \\\n\s+/g, ' ');

    expect(singleLine).toContain(
      "curl -X POST 'https://example.com/hook/11111111-1111-4111-8111-111111111111/webhooks/test?tag=a&tag=b'"
    );
    expect(singleLine).toContain("-H 'content-type: application/json'");
    expect(singleLine).toContain(
      `-H 'x-custom-signature: sha256='\\''abc'\\'''`
    );
    expect(singleLine).toContain(`--data-raw '{"msg":"it'\\''s ok"}'`);

    // Filtered headers must not appear
    expect(cmd).not.toContain('host:');
    expect(cmd).not.toContain('content-length:');
    expect(cmd).not.toContain('connection:');
    expect(cmd).not.toContain('forwarded:');
    expect(cmd).not.toContain('x-forwarded-for:');
    expect(cmd).not.toContain('x-vercel-id:');
    expect(cmd).not.toContain('x-real-ip:');
    expect(cmd).not.toContain('cf-connecting-ip:');
    expect(cmd).not.toContain('accept-encoding:');

    // Keep each flag paired with its argument on the same line (Insomnia/Postman compatibility)
    const lines = cmd.split('\n');
    expect(lines[0]).toBe(
      "curl -X POST 'https://example.com/hook/11111111-1111-4111-8111-111111111111/webhooks/test?tag=a&tag=b' \\"
    );
    expect(lines[1]).toBe("  -H 'content-type: application/json' \\");
    expect(lines[2]).toBe(`  -H 'x-custom-signature: sha256='\\''abc'\\''' \\`);
    expect(lines[3]).toBe(`  --data-raw '{"msg":"it'\\''s ok"}'`);
  });

  it('uses -I for HEAD requests without body', () => {
    const cmd = buildCurlCommand(
      makeRequest({
        method: 'HEAD',
        bodyType: 'empty',
        body: null,
        sizeBytes: 0,
      })
    );
    const singleLine = cmd.replace(/ \\\n\s+/g, ' ');

    expect(singleLine).toContain('curl -I ');
    expect(singleLine).not.toContain('-X HEAD');
    expect(singleLine).not.toContain('--data-raw');
  });

  it('uses -F flags and omits boundary content-type header for multipart requests', () => {
    const cmd = buildCurlCommand(
      makeRequest({
        headers: [
          ['content-type', 'multipart/form-data; boundary=----abc'],
          ['x-api-key', 'secret'],
        ],
        contentType: 'multipart/form-data; boundary=----abc',
        bodyType: 'multipart',
        body: JSON.stringify({
          fields: [{ name: 'title', value: "O'Reilly" }],
          files: [
            {
              name: 'doc',
              filename: 'invoice.pdf',
              type: 'application/pdf',
              size: 1200,
            },
          ],
        }),
      })
    );
    const singleLine = cmd.replace(/ \\\n\s+/g, ' ');

    expect(singleLine).toContain("-H 'x-api-key: secret'");
    expect(singleLine).not.toContain('content-type: multipart/form-data');
    expect(singleLine).toContain(`-F 'title=O'\\''Reilly'`);
    expect(singleLine).toContain("-F 'doc=@invoice.pdf;type=application/pdf'");
  });

  it('uses --data-binary placeholder for binary payloads', () => {
    const cmd = buildCurlCommand(
      makeRequest({
        bodyType: 'binary',
        body: JSON.stringify({
          sizeBytes: 512,
          contentType: 'application/octet-stream',
          hexPreview: '00 01',
          truncated: true,
        }),
        sizeBytes: 512,
      })
    );
    const singleLine = cmd.replace(/ \\\n\s+/g, ' ');

    expect(singleLine).toContain("--data-binary '<binary payload: 512 bytes>'");
  });

  it('emits -X QUERY with --data-raw for HTTP QUERY requests', () => {
    const cmd = buildCurlCommand(
      makeRequest({
        method: 'QUERY',
        bodyType: 'json',
        body: '{"filter":{"status":"active"}}',
        sizeBytes: 31,
      })
    );
    const lines = cmd.split('\n');

    expect(lines[0]).toBe(
      "curl -X QUERY 'https://example.com/hook/11111111-1111-4111-8111-111111111111/webhooks/test?tag=a&tag=b' \\"
    );
    expect(cmd).toContain(`--data-raw '{"filter":{"status":"active"}}'`);
  });

  it('safely quotes unexpected non-alphabetic HTTP method values', () => {
    const cmd = buildCurlCommand(
      makeRequest({
        method: "BAD';id;#",
        bodyType: 'empty',
        body: null,
        sizeBytes: 0,
      })
    );
    const firstLine = cmd.split('\n')[0];

    expect(firstLine).toContain(`curl -X 'BAD'\\''`);
    expect(firstLine).not.toContain("curl -X BAD';id;#");
  });
});
