# Webhook Inspector — Security Threat Checklist

## 1. Platform Secret & Header Exfiltration

- **Files**: `src/lib/payload.ts` (`sanitizeCapturedHeaders`, `SENSITIVE_PLATFORM_HEADERS`, `sanitizeForwardedHeader`), `src/app/hook/[...slug]/route.ts`.
- **Check**:
  - `x-vercel-oidc-token`, `x-vercel-sc-headers`, `x-vercel-sc-host`, `x-vercel-sc-protocol`, `x-vercel-sc-basepath`, `x-vercel-proxy-signature`, `x-vercel-proxy-signature-ts`, `x-vercel-enable-rewrite-caching`, `x-matched-path`, `x-invocation-id` are stripped case-insensitively.
  - Any header starting with `x-vercel-internal-` is stripped.
  - `Forwarded` strips `sig=` and `exp=` parameters across comma-separated entries while keeping `for=`, `host=`, `proto=`.
  - Regression test exists in `tests/hook-capture.test.ts`.

## 2. Spam Writes & Payload DoS

- **Files**: `src/app/hook/[...slug]/route.ts`, `src/lib/validation.ts`, `src/lib/payload.ts`.
- **Check**:
  - `isValidUuidV4(binId)` rejects invalid/non-v4 UUIDs BEFORE `getBin(binId)` is called.
  - Non-existent bins return `404` without writing to `requests`.
  - `MAX_PAYLOAD_BYTES` equals `1_048_576` (1 MB).
  - `readRequestBodyWithLimit()` rejects oversized `Content-Length` immediately AND tracks cumulative `byteLength` across `ReadableStream` chunks, calling `reader.cancel()` and throwing `PayloadTooLargeError` before returning.
  - `PayloadTooLargeError` maps to HTTP `413` with CORS headers and zero DB writes.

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
  - `req.method` is restricted to HTTP methods captured by the exported route handlers (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`).

## 6. SQL Injection & Data Integrity

- **Files**: `src/lib/db.ts`.
- **Check**:
  - All `db.execute()` calls use static SQL strings with `?` placeholders and `args` arrays.
  - Stored JSON columns (`query_params`, `headers`) are parsed inside `try/catch`.

## 7. Internal Error Disclosure

- **Files**: `src/app/hook/[...slug]/route.ts`, `src/app/api/bins/**/route.ts`.
- **Check**:
  - `500` catch blocks must log details server-side via `console.error(...)` and should NOT return raw `error.message` (which may expose Turso URLs, SQLite file paths, or driver internals) to external HTTP callers.
  - **Known baseline observation**: Existing route handlers currently return `error instanceof Error ? error.message : 'Internal server error'` on `500`. Flag this as `HIGH` during full audits and enforce generic messages on all new or refactored handlers.

## 8. Cross-Bin Caching & CORS Contract

- **Files**: `src/app/hook/[...slug]/route.ts`, `src/app/api/bins/**/route.ts`.
- **Check**:
  - All routes export `dynamic = 'force-dynamic'` and `runtime = 'nodejs'`.
  - `/hook` responses always set `Cache-Control: no-store` and `Access-Control-Allow-*: *`.
