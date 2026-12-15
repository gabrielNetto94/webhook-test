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

- Confirm `listRequests()` and `getBinAndRequests()` enforce `LIMIT` caps (`1..200` on initial fetch, `LIMIT 200` on `afterSeq` incremental polling).
- Confirm `getBinAndRequests()` executes bin lookup + requests read via a single `db.batch([...], 'read')` round-trip (halving Turso HTTP calls and Vercel Fluid Compute wait duration), and `ensureSchema()` uses `client.batch([...], 'write')`.
- Confirm `?after=<seq>` rejects negative, empty, NaN, or non-integer values with HTTP `400` before hitting the DB.
- Confirm `idx_requests_bin_seq` on `(bin_id, seq DESC)` covers both descending initial reads and incremental `seq > ?` queries.
- Note any unbounded-growth risk if retention/cleanup features are discussed (currently bins have manual delete/clear only).

## 3. Client Polling & Navigation Resilience

Inspect `src/lib/polling.ts`, `src/hooks/useAdaptivePolling.ts`, `src/hooks/useBinBroadcastSync.ts`, `src/hooks/useBinRequests.ts`, `src/components/WebhookInspector.tsx`, and `src/app/page.tsx`:

- Verify initial load fetches both bin metadata and initial 200 requests in a single `GET /api/bins/:id/requests?limit=200` call with `AbortController` cleanup.
- Verify incremental polling uses `?after=${lastSeqRef.current}` with `cache: 'no-store'` and `pollInFlightRef` mutex so requests never overlap.
- Verify adaptive backoff (`2s → 5s → 10s → 20s → 30s`), idle auto-sleep after `POLL_IDLE_TIMEOUT_MS` (10 min), offline pause (`navigator.onLine`), and exponential error backoff with jitter (`4s → 60s`).
- Verify `visibilitychange` pauses polling when `document.hidden` is true, releases the Web Lock, and triggers a cooldown-guarded catch-up poll when returning.
- Verify multi-tab leader election (`navigator.locks` + `BroadcastChannel`, with standalone fallback) ensures only one tab polls per `binId` while syncing additions, deletions, and clears across tabs.
- Verify incoming requests are deduplicated by `id` before prepending.
- Verify `localStorage`, `BroadcastChannel`, `navigator.locks`, and `navigator.clipboard` calls stay wrapped in defensive feature checks / `try/catch`.

## 4. Executable Verification

Run:

```bash
node .agents/skills/quality-gate/scripts/check-invariants.mjs && pnpm test && pnpm build
```

Verify:

- `tests/db.test.ts` passes (`normalizeTursoUrl`, `VERCEL=1` fail-fast, idempotent `ensureSchema`, CRUD).
- `tests/bins-api.test.ts` passes (initial descending load, incremental `?after=<seq>` ascending load, `400` on invalid `after`).
- `pnpm build` succeeds cleanly with zero Next.js bundling errors for `@libsql/client`.
