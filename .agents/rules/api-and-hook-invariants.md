---
trigger: glob
globs: '**/src/pages/api/hook/**, **/src/app/api/**, **/src/lib/hook-capture.ts, **/src/lib/payload.ts, **/src/lib/validation.ts'
description: Security, validation, header sanitization, CORS, and payload-limit invariants for /hook and /api routes.
---

# API & Webhook Capture Invariants

## Route Handler Contract

1. Every `route.ts` under `src/app/api/` MUST export:
   - `export const dynamic = 'force-dynamic';`
   - `export const runtime = 'nodejs';`
2. `src/pages/api/hook/[...slug].ts` (reached via `beforeFiles` rewrite `/hook/:slug*` → `/api/hook/:slug*` in `next.config.ts` so HTTP `QUERY` is accepted natively by Node.js) MUST export `config = { api: { bodyParser: false } }` and delegate capture logic to `src/lib/hook-capture.ts`.
3. Always await `context.params` in App Router handlers (Next.js 15 async route params).
4. Always validate `binId` with `isValidUuidV4(id)` **before** calling `getBin(id)` or any other database function. Return HTTP `404` for both invalid UUIDs and non-existent bins.
5. For newly added or refactored `500` error handlers, log the full error server-side with `console.error(...)` and return a generic client error message (`'Internal server error'`) rather than leaking raw database errors, stack traces, or host paths.

## `/hook/[...slug]` Specific Rules

1. Support all 8 `HTTP_METHODS` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `QUERY`).
2. Every response — including `200`, `404`, `413`, and `500` — MUST include permissive CORS headers (`Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: *`, `Access-Control-Allow-Headers: *`) and `Cache-Control: no-store`.
3. `HEAD` responses MUST return an empty body while keeping status and CORS headers intact.
4. Enforce `MAX_PAYLOAD_BYTES` (`1_048_576` bytes / 1 MB) via `readNodeRequestBodyWithLimit()` / `readRequestBodyWithLimit()` checking both `Content-Length` upfront and streaming chunks dynamically; stop reading and return `413 Payload Too Large` without persisting anything on overflow.
5. Capture `queryParams` as ordered `Array<[string, string]>` (`Array.from(urlObj.searchParams.entries())`) to preserve repeated keys in order.

## Header Sanitization & Payload Parsing

1. Route all captured request headers through `sanitizeCapturedHeaders(request.headers)`. Never weaken or remove `SENSITIVE_PLATFORM_HEADERS`, the `x-vercel-internal-*` prefix filter, or `sanitizeForwardedHeader()` stripping `sig=` and `exp=`.
2. Never persist raw file contents for `multipart/form-data` — store only text fields and `MultipartFileMeta` (`name`, `filename`, `type`, `size`).
3. Never persist raw binary payloads — store `BinaryBodyPayload` metadata and a hex preview truncated to the first 256 bytes (`truncated: bytes.byteLength > 256`).
4. Treat NUL-containing UTF-8 payloads as binary (`tryDecodeUtf8` returns `null` when `text.includes('\u0000')`).
