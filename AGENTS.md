---
description: Core engineering constitution, architectural invariants, quality commands, and agent delegation rules for Webhook Inspector.
---

# Webhook Inspector — Agent Guidelines

Webhook Inspector is a real-time HTTP request and webhook capture/inspection app (webhook.site style) built with **Next.js 15 (App Router)**, **React 19**, **TypeScript 5.8 (`strict: true`)**, **Tailwind CSS v4**, **@libsql/client** (local SQLite in development, Turso HTTP in Vercel production), and **Vitest**.

## Repository Map

- `src/pages/api/hook/[...slug].ts` — Universal webhook capture endpoint rewritten from `/hook/:slug*` in `next.config.ts` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `QUERY` via Node.js raw stream with `bodyParser: false`), delegating to `src/lib/hook-capture.ts` with CORS, UUID v4 check, 1 MB limit, and header sanitization.
- `src/app/api/bins/` — Bin lifecycle and captured-request management routes (`POST /api/bins`, `GET /api/bins/:id`, `GET|DELETE /api/bins/:id/requests`, `DELETE /api/bins/:id/requests/:requestId`).
- `src/lib/` — Core domain logic: `db.ts` (libSQL/Turso client, `db.batch()` single-roundtrip reads & CRUD), `hook-capture.ts` (shared `/hook` capture workflow & CORS), `payload.ts` (stream limits, Node header conversion, body parsing, header sanitization, IP extraction), `polling.ts` (adaptive backoff tiers, idle auto-sleep, error backoff, `BroadcastChannel` sync validation), `curl.ts` (POSIX cURL generator), `validation.ts` (`MAX_PAYLOAD_BYTES`, `HTTP_METHODS`, `isValidUuidV4`), `format.ts` (bytes/timestamps/request filtering), `cn.ts`, `types.ts`.
- `src/hooks/` — Client React 19 hooks: `useBinRequests.ts`, `useAdaptivePolling.ts` (adaptive `2s → 30s` backoff, idle auto-sleep, offline/error backoff, Web Locks leader election), `useBinBroadcastSync.ts` (multi-tab `BroadcastChannel` sync), `useRecentBins.ts`, `useTheme.ts`, `useClipboardFeedback.ts`, `useInspectorShortcuts.ts`.
- `src/components/` — Client UI: `WebhookInspector.tsx` (thin workbench orchestrator), `ui/` (reusable Obsidian & Emerald primitives: `Button`, `MethodBadge`, `SegmentedControl`, `CopyButton`, `KeyValueTable`, `Kbd`), `inspector/` (`InspectorHeader`, `RequestSidebar`, `RequestDetailPanel`, `BinStatusState`), `BodyViewer.tsx`, `JsonHighlight.tsx`, `EmptyState.tsx`.
- `src/app/` — App shell (`layout.tsx`, `page.tsx`, `view/[id]/page.tsx`, `globals.css`).
- `tests/` — Vitest test suites using in-memory SQLite (`:memory:`): `hook-capture.test.ts`, `bins-api.test.ts`, `db.test.ts`, `polling.test.ts`, `curl.test.ts`, `ui-helpers.test.ts`.
- `e2e/` — Playwright Chromium E2E suite (`webhook-capture.spec.ts`, `inspector-interactions.spec.ts`, `adaptive-polling.spec.ts`, `multi-tab-sync.spec.ts`) running against an isolated `data/e2e-<port>.db` server (`e2e/start-server.mjs`, `playwright.config.ts`).

## Required Quality Commands

Always use `pnpm` (Node.js 22+):

- `pnpm check` — Fast quality gate (`lint`, `format:check`, `typecheck`, `test`). Run after every meaningful change.
- `pnpm verify` — Full release/PR gate (`pnpm check` + `pnpm build`). Run before finalizing features, refactors, or runtime changes.
- `pnpm test:e2e` — Run Playwright E2E suite in headless Chromium against an isolated local SQLite server (`data/e2e-3100.db` on port `3100`).
- `pnpm verify:all` — Full quality gate (`pnpm verify` + `pnpm test:e2e`).
- `pnpm format` — Apply Prettier formatting across the repository.
- `node .agents/skills/quality-gate/scripts/check-invariants.mjs` — Deterministic static check for critical security, runtime, and `.agents/` invariants.

## Non-Negotiable Invariants

1. **UUID v4 pre-DB gate**: Always validate `binId` with `isValidUuidV4()` before querying or writing to the database. Return `404` for invalid or missing bins.
2. **Hard 1 MB payload cap**: Enforce `MAX_PAYLOAD_BYTES` (`1_048_576`) on both `Content-Length` and streaming chunk reads (`readRequestBodyWithLimit`). Reject oversized requests with `413` before persisting anything.
3. **Platform token sanitization**: Never persist internal Vercel/platform tokens (`SENSITIVE_PLATFORM_HEADERS`, `x-vercel-internal-*`, or `sig=`/`exp=` in `Forwarded`). All `/hook` header captures must go through `sanitizeCapturedHeaders()`.
4. **Bounded payload storage**: Never persist raw multipart file binaries (store `MultipartFileMeta` only) or full binary payloads (store `BinaryBodyPayload` metadata + 256-byte hex preview only).
5. **XSS-safe rendering**: Never use `dangerouslySetInnerHTML` to render captured webhook data. `dangerouslySetInnerHTML` is strictly restricted to the static `THEME_INIT_SCRIPT` in `src/app/layout.tsx`. Keep the recursion depth cap (`depth >= 40`) in `JsonHighlight.tsx`.
6. **Vercel & Turso serverless resilience**:
   - Every App Router route handler under `src/app/api/` must export `dynamic = 'force-dynamic'` and `runtime = 'nodejs'`.
   - `src/pages/api/hook/[...slug].ts` (rewritten from `/hook/:slug*` in `next.config.ts` to support RFC 10008 `QUERY` alongside standard HTTP verbs) must keep `config = { api: { bodyParser: false } }`.
   - Remote Turso connections must use `@libsql/client/http` with `normalizeTursoUrl()` (`libsql://` → `https://`).
   - Running with `VERCEL=1` without `TURSO_DATABASE_URL` must fail fast with an explicit configuration error.
   - Keep `serverExternalPackages: ['@libsql/client', 'libsql']` in `next.config.ts`.
7. **Safe cURL export**: Preserve POSIX single-quote escaping (`escapeShellSingleQuotes`), hop-by-hop/proxy/platform header filtering, and flag+value line-pairing (`-H '...'`, `--data-raw '...'`) for Insomnia/Postman import compatibility.
8. **Language policy**:
   - Code identifiers, comments, commit messages, tests, and `.agents/` files: **English**.
   - User-facing UI copy (`src/app/`, `src/components/`) and `README.md`: **Portuguese (PT-BR)**.
9. **Local artifact hygiene**: Never commit `data/local.db`, `.env.local`, or Turso credentials.

## Agent Delegation Matrix

Invoke the repository's specialized agents under `.agents/agents/` whenever changes touch their domains:

| Agent                         | Permissions         | When to invoke                                                                                                                                        |
| ----------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security-resilience-auditor` | Read-only + checks  | Changes to `/hook`, `/api/bins`, `payload.ts`, `validation.ts`, `db.ts`, `curl.ts`, `next.config.ts`, `JsonHighlight.tsx`, or polling/error handling. |
| `code-quality-reviewer`       | Read-only + checks  | Non-trivial PRs, UI refactors, React 19 / Tailwind v4 changes, or architecture reviews against `AGENTS.md` and `.agents/rules/`.                      |
| `qa-verification-engineer`    | Read/write + checks | Adding/expanding Vitest coverage, verifying edge/boundary cases, and executing the full `quality-gate` before completion.                             |

## Skills Catalog

Load the relevant skill under `.agents/skills/` before executing specialized procedures:

- `quality-gate` — Run full verification (`check-invariants.mjs` + `pnpm verify`) and produce a release readiness report.
- `webhook-security-audit` — Run a structured threat-model audit across all capture, sanitization, storage, XSS, SQL, and cURL surfaces.
- `resilience-turso-vercel` — Verify dual-mode SQLite/Turso behavior, Vercel serverless readiness, schema idempotency, and client polling resilience.
- `extend-webhook-feature` — Standardized workflow for adding payload parsers, API endpoints, cURL rules, and isolated `:memory:` tests.
- `refactor-ui-inspector` — Safe decomposition guide for `WebhookInspector.tsx` and UI additions preserving PT-BR copy, dark-first theme, accessibility, and polling state.
- `ui-craft-polish` — 4-phase anti-AI-slop design engineering and real-browser polish workflow enforcing the Obsidian & Emerald Workbench DNA, reusable primitives, anti-slop bans, keyboard craft, and worst-case verification.
