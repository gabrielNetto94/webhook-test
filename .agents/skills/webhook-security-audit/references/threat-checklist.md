# Webhook Inspector — Security Threat Checklist

## 1. Platform Secret & Header Exfiltration

- **Files**: `src/lib/payload.ts` (`sanitizeCapturedHeaders`, `SENSITIVE_PLATFORM_HEADERS`, `sanitizeForwardedHeader`, `nodeHeadersToWebHeaders`), `src/pages/api/hook/[...slug].ts`, `src/lib/hook-capture.ts`.
- **Check**:
  - `x-vercel-oidc-token`, `x-vercel-sc-headers`, `x-vercel-sc-host`, `x-vercel-sc-protocol`, `x-vercel-sc-basepath`, `x-vercel-proxy-signature`, `x-vercel-proxy-signature-ts`, `x-vercel-enable-rewrite-caching`, `x-matched-path`, `x-invocation-id` are stripped case-insensitively.
  - Any header starting with `x-vercel-internal-` is stripped.
  - `Forwarded` strips `sig=` and `exp=` parameters across comma-separated entries while keeping `for=`, `host=`, `proto=`.
  - Regression test exists in `tests/hook-capture.test.ts`.

## 2. Spam Writes & Payload DoS

- **Files**: `src/pages/api/hook/[...slug].ts`, `src/lib/hook-capture.ts`, `src/lib/validation.ts`, `src/lib/payload.ts`.
- **Check**:
  - `captureWebhookRequest()` enforces `HTTP_METHODS` allowlist (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `QUERY`) before DB access, returning `405` + `Allow` + CORS headers on unsupported verbs.
  - `isValidUuidV4(binId)` rejects invalid/non-v4 UUIDs BEFORE `getBin(binId)` is called.
  - Non-existent bins return `404` without writing to `requests`.
  - `MAX_PAYLOAD_BYTES` equals `1_048_576` (1 MB).
  - `readNodeRequestBodyWithLimit()` / `readRequestBodyWithLimit()` rejects oversized `Content-Length` immediately, tracks cumulative `byteLength` across stream chunks, handles pre-aborted/destroyed/`close` streams without hanging, and throws `PayloadTooLargeError` before persisting.
  - `PayloadTooLargeError` maps to HTTP `413` with CORS headers, `Connection: close` on HTTP/1.1 (and stream cleanup on HTTP/2), and zero DB writes.

## 3. Storage Exhaustion via Multipart / Binary Payloads

- **Files**: `src/lib/payload.ts` (`parseCapturedBody`, `buildBinaryPayload`).
- **Check**:
  - `multipart/form-data` persists only `{ fields, files }` where `files` contains `{ name, filename, type, size }` — never file bytes.
  - Binary payloads persist only `{ sizeBytes, contentType, hexPreview, truncated }` where `hexPreview` is strictly capped at the first 256 bytes.
  - UTF-8 strings containing `\u0000` fall back to binary classification.

## 4. XSS & Rendering DoS

- **Files**: `src/components/JsonHighlight.tsx`, `src/components/BodyViewer.tsx`, `src/components/WebhookInspector.tsx`, `src/app/layout.tsx`.
- **Check**:
  - Zero `dangerouslySetInnerHTML` in `src/components/` or pages handling captured requests (allowed only for static `THEME_INIT_SCRIPT` in `src/app/layout.tsx`).
  - `JsonHighlight.tsx` caps recursive rendering (`depth >= 40`) to prevent call-stack exhaustion on deeply nested JSON payloads.
  - `formatXmlIfLikely()` does not use catastrophic backtracking regexes.

## 5. Shell Injection in cURL Export

- **Files**: `src/lib/curl.ts`.
- **Check**:
  - Every user-controlled token (URL, header name/value, multipart field/filename/type, body) passes through `escapeShellSingleQuotes()`.
  - `FILTERED_HEADERS` and `FILTERED_HEADER_PREFIXES` (`x-forwarded-`, `x-vercel-`, `x-middleware-`) strip proxy and platform headers.
  - `req.method` is restricted by `HTTP_METHODS` allowlist (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `QUERY`) and defended in depth by escaping non-alphabetic values in `buildCurlCommand()`.

## 6. SQL Injection & Data Integrity

- **Files**: `src/lib/db.ts`.
- **Check**:
  - All `db.execute()` calls use static SQL strings with `?` placeholders and `args` arrays.
  - Stored JSON columns (`query_params`, `headers`) are parsed inside `try/catch`.

## 7. Internal Error Disclosure

- **Files**: `src/lib/hook-capture.ts`, `src/app/api/bins/**/route.ts`.
- **Check**:
  - `500` catch blocks must log details server-side via `console.error(...)` and should NOT return raw `error.message` (which may expose Turso URLs, SQLite file paths, or driver internals) to external HTTP callers.
  - `src/lib/hook-capture.ts` returns sanitized `{ error: 'Internal server error' }` on `500`.
  - **Known baseline observation**: Existing `src/app/api/bins/**/route.ts` handlers currently return `error instanceof Error ? error.message : 'Internal server error'` on `500`. Flag this as `HIGH` during full audits and enforce generic messages on all new or refactored handlers.

## 8. Cross-Bin Caching & CORS Contract

- **Files**: `src/pages/api/hook/[...slug].ts`, `src/app/api/bins/**/route.ts`, `next.config.ts`.
- **Check**:
  - All App Router API routes under `src/app/api/` export `dynamic = 'force-dynamic'` and `runtime = 'nodejs'`.
  - `src/pages/api/hook/[...slug].ts` disables `bodyParser`, writes raw JSON via `res.end()` (avoiding Next.js ETag `304` rewrites), and always sets `Cache-Control: no-store` and `Access-Control-Allow-*: *`.
