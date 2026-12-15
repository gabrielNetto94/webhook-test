---
name: resilience-turso-vercel
description: >-
  Verify database, serverless deployment, and real-time polling resilience for
  Webhook Inspector across local SQLite and Vercel + Turso production. Use when
  modifying src/lib/db.ts, next.config.ts, route runtimes, environment configs,
  or client polling in WebhookInspector.tsx.
---

# Resilience Audit — Turso, Vercel & Real-Time Polling

Follow this runbook to verify that Webhook Inspector remains resilient across local development (`data/local.db`), Vitest (`:memory:`), and Vercel serverless production (Turso HTTP).

## 1. Database & Serverless Runtime Verification

Inspect `src/lib/db.ts` and `next.config.ts`:

- Confirm `createDbClient()` follows this precedence:
  1. `urlOverride` (`:memory:` in tests)
  2. `TURSO_DATABASE_URL` → `@libsql/client/http` with `normalizeTursoUrl()` (`libsql://` → `https://`) and `TURSO_AUTH_TOKEN`
  3. `VERCEL === '1'` without `TURSO_DATABASE_URL` → explicit thrown `Error` mentioning both `VERCEL=1` and `TURSO_DATABASE_URL`
  4. Local SQLite fallback creating `data/` recursively and opening `file:${path.join(dataDir, 'local.db')}`
- Confirm `ensureSchema(client)` is idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), caches promises per `Client` in `WeakMap`, and **deletes the cache entry on rejection** so transient cold-start Turso failures can recover on retry.
- Confirm `next.config.ts` exports `serverExternalPackages: ['@libsql/client', 'libsql']`.
- Confirm `.env.example` documents `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` without real values.

## 2. Query Bounds & Index Coverage

Inspect `src/lib/db.ts` and `src/app/api/bins/[id]/requests/route.ts`:

- Confirm `listRequests()` enforces `LIMIT` caps (`1..200` on initial fetch, `LIMIT 200` on `afterSeq` incremental polling).
- Confirm `?after=<seq>` rejects negative, NaN, or non-integer values with HTTP `400`.
- Confirm `idx_requests_bin_seq` on `(bin_id, seq DESC)` covers both descending initial reads and incremental `seq > ?` queries.
- Note any unbounded-growth risk if retention/cleanup features are discussed (currently bins have manual delete/clear only).

## 3. Client Polling & Navigation Resilience

Inspect `src/components/WebhookInspector.tsx` and `src/app/page.tsx`:

- Verify incremental polling uses `?after=${lastSeqRef.current}` with `cache: 'no-store'`.
- Verify `pollInFlightRef` prevents overlapping requests when a slow Turso response exceeds `POLL_INTERVAL_MS` (2000 ms).
- Verify `visibilitychange` pauses polling when `document.hidden` is true and immediately polls + restarts the interval when the tab becomes visible.
- Verify incoming requests are deduplicated by `id` before prepending.
- Check for subtle race/cleanup hazards whenever editing effects:
  - **Known baseline observations to watch / fix when touching `WebhookInspector.tsx`**:
    - `fetchInitial` lacks an `AbortController` / cancellation flag if `binId` changes while a fetch is still in flight.
    - Consecutive polling errors are silently swallowed without backoff or user-visible degraded-connection indicator.
    - Clipboard feedback `setTimeout` timers are not cleared on component unmount.
- Verify `localStorage` and `navigator.clipboard` calls stay wrapped in `try/catch`.

## 4. Executable Verification

Run:

```bash
node .agents/skills/quality-gate/scripts/check-invariants.mjs && pnpm test && pnpm build
```

Verify:

- `tests/db.test.ts` passes (`normalizeTursoUrl`, `VERCEL=1` fail-fast, idempotent `ensureSchema`, CRUD).
- `tests/bins-api.test.ts` passes (initial descending load, incremental `?after=<seq>` ascending load, `400` on invalid `after`).
- `pnpm build` succeeds cleanly with zero Next.js bundling errors for `@libsql/client`.
