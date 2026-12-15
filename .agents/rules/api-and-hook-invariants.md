---
trigger: glob
globs: '**/src/app/hook/**, **/src/app/api/**, **/src/lib/payload.ts, **/src/lib/validation.ts'
description: Security, validation, header sanitization, CORS, and payload-limit invariants for /hook and /api routes.
---

# API & Webhook Capture Invariants

## Route Handler Contract

1. Every `route.ts` under `src/app/hook/` and `src/app/api/` MUST export:
   - `export const dynamic = 'force-dynamic';`
   - `export const runtime = 'nodejs';`
2. Always await `context.params` (Next.js 15 async route params).
3. Always validate `binId` with `isValidUuidV4(id)` **before** calling `getBin(id)` or any other database function. Return HTTP `404` for both invalid UUIDs and non-existent bins.
4. For newly added or refactored `500` error handlers, log the full error server-side with `console.error(...)` and return a generic client error message (`'Internal server error'`) rather than leaking raw database errors, stack traces, or host paths.

## `/hook/[...slug]` Specific Rules

1. Support all 7 `HTTP_METHODS` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`).
2. Every response — including `200`, `404`, `413`, and `500` — MUST include permissive CORS headers (`Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: *`, `Access-Control-Allow-Headers: *`) and `Cache-Control: no-store`.
3. `HEAD` responses MUST return `null` body (empty payload) while keeping status and CORS headers intact.
4. Enforce `MAX_PAYLOAD_BYTES` (`1_048_576` bytes / 1 MB) via `readRequestBodyWithLimit()` checking both `Content-Length` upfront and streaming chunks dynamically; cancel the stream reader and return `413 Payload Too Large` without persisting anything on overflow.
5. Capture `queryParams` as ordered `Array<[string, string]>` (`Array.from(urlObj.searchParams.entries())`) to preserve repeated keys in order.

## Header Sanitization & Payload Parsing

1. Route all captured request headers through `sanitizeCapturedHeaders(request.headers)`. Never weaken or remove `SENSITIVE_PLATFORM_HEADERS`, the `x-vercel-internal-*` prefix filter, or `sanitizeForwardedHeader()` stripping `sig=` and `exp=`.
2. Never persist raw file contents for `multipart/form-data` — store only text fields and `MultipartFileMeta` (`name`, `filename`, `type`, `size`).
3. Never persist raw binary payloads — store `BinaryBodyPayload` metadata and a hex preview truncated to the first 256 bytes (`truncated: bytes.byteLength > 256`).
4. Treat NUL-containing UTF-8 payloads as binary (`tryDecodeUtf8` returns `null` when `text.includes('\u0000')`).
