---
trigger: glob
globs: '**/src/lib/db.ts, **/next.config.ts, **/.env*'
description: Database resilience, libSQL/Turso HTTP compatibility, schema idempotency, and Vercel serverless configuration rules.
---

# Database & Vercel Serverless Resilience

## Dual-Mode Client Selection (`src/lib/db.ts`)

1. Preserve the exact client resolution order in `createDbClient()`:
   - Explicit `urlOverride` (used for `:memory:` in Vitest).
   - Remote `TURSO_DATABASE_URL` using `createClient` from `@libsql/client/http` and `normalizeTursoUrl()` converting `libsql://` (case-insensitive) to `https://`.
   - Explicit fail-fast error when `process.env.VERCEL === '1'` without `TURSO_DATABASE_URL`.
   - Local development fallback creating the parent directory and opening `file:${path.resolve(LOCAL_SQLITE_PATH)}` when `LOCAL_SQLITE_PATH` is set (rejecting `:memory:`/`file:` values) or `file:${path.join(process.cwd(), 'data', 'local.db')}`, with `PRAGMA busy_timeout = 5000` and `PRAGMA journal_mode = WAL` configured strictly for local file-backed clients.
2. Keep `serverExternalPackages: ['@libsql/client', 'libsql']` in `next.config.ts` so Next.js does not break native/libSQL bundling.
3. Preserve `setDbClientForTesting()` and `resetDbClient()` for deterministic test isolation.

## Schema & Query Safety

1. `ensureSchema(client)` MUST remain idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`) and cache initialization promises per `Client` in `WeakMap`. If initialization fails, evict the rejected promise from the `WeakMap` so subsequent requests can retry cleanly.
2. Every SQL statement MUST use parameterized queries (`sql` + `args` array). Never interpolate user input into SQL strings.
3. Keep `listRequests()` bounded (`limit` clamped to `1..200`; `afterSeq` capped at `LIMIT 200`) and backed by `idx_requests_bin_seq (bin_id, seq DESC)`.
4. Parse stored JSON columns (`query_params`, `headers`) defensively inside `try/catch` so corrupted rows degrade to `[]` instead of crashing the endpoint.
5. Never commit real credentials or `.env.local`; document any new environment variable in `.env.example` and `README.md`.
