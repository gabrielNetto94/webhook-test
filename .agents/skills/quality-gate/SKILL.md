---
name: quality-gate
description: >-
  Run the full Webhook Inspector quality gate (deterministic invariant checks,
  ESLint, Prettier, TypeScript typecheck, Vitest suite, and Next.js production
  build). Use before finishing any feature, bug fix, refactor, or PR review.
---

# Quality Gate

Execute this runbook before declaring any non-trivial change ready.

## Steps

1. **Run deterministic invariant & `.agents/` schema checks**:

   ```bash
   node .agents/skills/quality-gate/scripts/check-invariants.mjs
   ```

   Confirm every application invariant and `.agents/` customization frontmatter check reports `[PASS]`. If any `[FAIL]` appears, fix the root cause before proceeding.

2. **Run the fast local check** (during iterative work):

   ```bash
   pnpm check
   ```

   This executes `pnpm lint` (`eslint . --max-warnings=0`), `pnpm format:check`, `pnpm typecheck`, and `pnpm test`.

3. **Run the full release verification** (before concluding a task or PR):

   ```bash
   pnpm verify
   ```

   This runs `pnpm check` followed by `pnpm build` to verify App Router route compilation, Server/Client boundaries, and `@libsql/client` externalization.

4. **Check git working tree hygiene**:

   ```bash
   git status --short
   ```

   Confirm no local secrets (`.env.local`), local SQLite files (`data/local.db`), or accidental build outputs are staged or tracked.

5. **Report concise verification output**:
   Summarize:
   - Invariants check status (`check-invariants.mjs`)
   - Lint / Prettier / Typecheck status
   - Vitest files & test count
   - Production build status (`pnpm build`)
   - Any remaining follow-up risks (referencing `file:line`)

## Helper Script

- [check-invariants.mjs](./scripts/check-invariants.mjs) — Zero-dependency Node.js validator for route exports, XSS boundaries, header sanitization markers, payload limits, git hygiene, and `.agents/` frontmatter integrity.
