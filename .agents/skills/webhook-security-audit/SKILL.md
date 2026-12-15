---
name: webhook-security-audit
description: >-
  Structured security audit workflow for Webhook Inspector covering /hook
  capture, Vercel platform header sanitization, 1 MB payload limits, storage
  isolation, XSS/JSON rendering safety, SQL parameterization, error disclosure,
  and POSIX cURL escaping. Use when reviewing or auditing security-sensitive changes.
---

# Webhook Security Audit

Perform a methodical security audit of Webhook Inspector changes or the full codebase using the project's threat model in [threat-checklist.md](./references/threat-checklist.md).

## Audit Procedure

1. **Run automated invariant & test checks first**:

   ```bash
   node .agents/skills/quality-gate/scripts/check-invariants.mjs && pnpm test
   ```

2. **Inspect every modified or relevant surface against [threat-checklist.md](./references/threat-checklist.md)**:
   - **Capture route** (`src/pages/api/hook/[...slug].ts` & `src/lib/hook-capture.ts`): explicit `HTTP_METHODS` allowlist (`405` + `Allow`), UUID v4 pre-DB gate, safe URL/host reconstruction, CORS + `Cache-Control: no-store` on all responses (including `404`/`405`/`413`/`500`/`HEAD`), no ETag `304` mutation, clean HTTP/1.1 + HTTP/2 stream closure on early rejections, and 1 MB cap before `insertCapturedRequest()`.
   - **Payload & headers** (`src/lib/payload.ts`, `src/lib/validation.ts`): `SENSITIVE_PLATFORM_HEADERS`, `x-vercel-internal-*`, `Forwarded` `sig=`/`exp=` scrubbing, chunked stream cancellation on overflow, multipart metadata-only storage, binary 256-byte hex cap, NUL-byte UTF-8 rejection.
   - **API routes** (`src/app/api/bins/**`): UUID v4 validation before DB access, bounded `limit` / strict integer `after`, error message sanitization on `500` responses (flag any raw `error.message` returned to clients).
   - **Database layer** (`src/lib/db.ts`): 100% parameterized SQL queries (`args` array), safe JSON parsing of stored columns, no credential logging.
   - **Frontend rendering** (`src/components/**`, `src/app/layout.tsx`): zero `dangerouslySetInnerHTML` on captured data, `JsonHighlight` recursion cap (`depth >= 40`), safe handling of untrusted URLs/strings.
   - **cURL export** (`src/lib/curl.ts`): `escapeShellSingleQuotes()` on URL, headers, form fields, file metadata, and body; hop-by-hop & Vercel/proxy headers filtered; no shell metacharacter breakouts.

3. **Classify every finding by severity**:
   - `CRITICAL` — Active secret/token leak, arbitrary write without valid bin, SQL injection, XSS, or shell injection in cURL output.
   - `HIGH` — Bypassable 1 MB payload cap, raw binary/multipart storage exhaustion, missing `force-dynamic`/`no-store` causing cross-bin caching, or internal DB/path error leakage on `500`.
   - `MEDIUM` — Defense-in-depth gaps (missing header patterns, overly verbose logs, unvalidated edge inputs).
   - `LOW` — Hardening improvements or missing negative regression tests.

4. **Deliver an actionable audit report**:
   For each finding include:
   - Severity tag
   - Exact `file:line` reference
   - Concrete exploit/failure scenario
   - Minimal remediation and required Vitest regression test

## References

- [threat-checklist.md](./references/threat-checklist.md) — Detailed surface-by-surface threat checklist and known baseline observations.
