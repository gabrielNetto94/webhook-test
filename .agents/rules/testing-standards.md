---
trigger: glob
globs: '**/tests/**, **/vitest.config.ts, **/e2e/**, **/playwright.config.ts'
description: Vitest isolation, in-memory SQLite lifecycle, and mandatory regression test coverage standards.
---

# Testing Standards

## Database & Environment Isolation

1. Every test suite touching the database or route handlers MUST inject a fresh in-memory client in `beforeEach`:
   ```ts
   client = createDbClient(':memory:');
   setDbClientForTesting(client);
   ```
   and tear it down cleanly in `afterEach`:
   ```ts
   resetDbClient();
   client.close();
   ```
2. Never rely on `data/local.db` or network access in automated tests.
3. Any test that mutates `process.env` MUST snapshot `const originalEnv = { ...process.env }` and restore it in `afterEach`.

## Mandatory Regression Coverage

Whenever modifying or adding behavior, ensure Vitest covers these boundaries:

1. **UUID validation**: invalid format, non-v4 UUID (e.g., version digit `1`), and valid but non-existent v4 UUID all return `404`.
2. **1 MB payload limit**: exact `MAX_PAYLOAD_BYTES` succeeds (`200`), `Content-Length > MAX_PAYLOAD_BYTES` returns `413` without persisting, and chunked `ReadableStream` without `Content-Length` exceeding `MAX_PAYLOAD_BYTES` returns `413` without persisting.
3. **Header sanitization**: internal Vercel tokens (`x-vercel-oidc-token`, `x-vercel-sc-headers`, `x-vercel-proxy-signature*`, `x-vercel-internal-*`) and `Forwarded` `sig=`/`exp=` parameters are stripped while client headers remain intact.
4. **Payload types**: `empty`, `json`, `text`/XML, `form`, `multipart` (verifying raw file bytes are NOT stored), and `binary` (verifying 256-byte hex preview truncation).
5. **cURL export**: POSIX single-quote escaping, filtered proxy/platform headers, `HEAD` `-I`, `multipart` `-F` without boundary header, `binary` placeholder, and flag+value line-pairing.
6. **Polling & CRUD**: descending initial list, ascending `?after=<seq>` polling, invalid `?after=` (`400`), single delete (`200` then `404`), and clear-all count.

## Playwright E2E Isolation (`e2e/`, `playwright.config.ts`)

1. E2E runs MUST stay strictly isolated from remote Turso (`.env.local`) and local dev `data/local.db` via `e2e/start-server.mjs` (`TURSO_DATABASE_URL=' '`, `VERCEL=''`, `LOCAL_SQLITE_PATH=data/e2e-<port>.db`, dedicated port `3100`, `reuseExistingServer: false`).
2. Every E2E test creates its own UUID v4 bin so parallel workers never collide; avoid arbitrary `waitForTimeout` sleeps in favor of `page.clock` (`pauseAt` + settled `waitForResponse` + `toBeEnabled()`).
