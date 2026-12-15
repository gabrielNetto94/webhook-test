---
name: extend-webhook-feature
description: >-
  Standardized step-by-step workflow for adding new payload parsers, API routes,
  /hook capabilities, cURL export behaviors, and isolated Vitest tests to
  Webhook Inspector without breaking existing contracts.
---

# Extend Webhook Feature

Use this workflow whenever adding or changing domain functionality across `src/lib/`, `src/app/hook/`, `src/app/api/`, `src/components/`, and `tests/`.

## Workflow A: Adding or Modifying a Payload Type / Parser

1. **Types (`src/lib/types.ts`)**:
   - Extend `BodyType` or payload metadata interfaces cleanly with strict TypeScript types.
2. **Parser (`src/lib/payload.ts`)**:
   - Update `parseCapturedBody()` keeping bounded storage (never persist large raw binary blobs).
   - Keep `readRequestBodyWithLimit()` untouched so the 1 MB cap applies before parsing.
3. **cURL Export (`src/lib/curl.ts`)**:
   - Update `buildCurlCommand()` to emit valid POSIX single-quoted flags (`escapeShellSingleQuotes()`), keeping each flag paired with its value on the same line (`' \\\n  '`) for Insomnia/Postman compatibility.
4. **UI Viewer (`src/components/BodyViewer.tsx`)**:
   - Render both **Formatado** and **Raw** views safely using React elements only (never `dangerouslySetInnerHTML`), with PT-BR labels and dark/light Tailwind v4 contrast.
5. **Tests (`tests/hook-capture.test.ts`, `tests/curl.test.ts`)**:
   - Add capture assertions (including storage size bounds) and cURL output assertions (including quote escaping and line-pairing).

## Workflow B: Adding or Updating an API Route (`src/app/api/bins/**`)

1. **Exports**: Declare `export const dynamic = 'force-dynamic';` and `export const runtime = 'nodejs';`.
2. **Params & Validation**:
   - `await context.params` (Next.js 15 async params).
   - Validate `binId` with `isValidUuidV4()` BEFORE calling `getBin(binId)`. Return `404` for invalid or missing bins.
3. **Database (`src/lib/db.ts`)**:
   - Add parameterized SQL helper (`sql` + `args`). Never interpolate parameters into SQL.
   - Keep `ensureSchema()` idempotent if touching schema.
4. **Error Handling**:
   - Log unexpected errors with `console.error(...)` and return `{ error: 'Internal server error' }` with status `500` (do not leak raw DB/system errors).
5. **Tests (`tests/bins-api.test.ts` and `tests/db.test.ts`)**:
   - Use fresh `createDbClient(':memory:')` + `setDbClientForTesting(client)` in `beforeEach` and `resetDbClient()` + `client.close()` in `afterEach`.
   - Test happy path, invalid UUID (`404`), missing bin (`404`), bad query params (`400`), and idempotency/repeat calls.

## Workflow C: Modifying `/hook` Capture (`src/pages/api/hook/[...slug].ts` & `src/lib/hook-capture.ts`)

1. Keep all 8 HTTP methods (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `QUERY`) routed through `captureWebhookRequest()` via `src/pages/api/hook/[...slug].ts` (`bodyParser: false`) and the `beforeFiles` rewrite in `next.config.ts`.
2. Ensure every response attaches `CORS_HEADERS` (`Access-Control-Allow-*: *`, `Cache-Control: no-store`) and returns an empty body for `HEAD`.
3. Keep `sanitizeCapturedHeaders()` on all captured headers and `readNodeRequestBodyWithLimit()` before any body parsing or DB write.
4. Extend `tests/hook-capture.test.ts` covering all affected HTTP methods, CORS headers, and error codes.

## Final Verification

Before concluding any feature change:

```bash
node .agents/skills/quality-gate/scripts/check-invariants.mjs && pnpm verify
```
