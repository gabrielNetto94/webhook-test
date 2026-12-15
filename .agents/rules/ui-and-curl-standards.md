---
trigger: glob
globs: '**/src/components/**, **/src/app/**/page.tsx, **/src/app/layout.tsx, **/src/app/globals.css, **/src/lib/curl.ts'
description: Frontend React 19, Tailwind v4, PT-BR copy, XSS safety, polling resilience, modularity, and cURL formatting standards.
---

# UI & cURL Standards

## User-Facing Copy & Styling

1. All user-facing UI labels, placeholders, empty states, status badges, and error messages MUST be written in **Portuguese (PT-BR)**.
2. Use **Tailwind CSS v4** with the custom `.dark` variant (`@custom-variant dark (&:where(.dark, .dark *))`). Every new or modified UI surface must maintain readable contrast in both dark (default) and light themes.
3. Keep interactive elements accessible: explicit `type="button"` on non-submit buttons, `aria-label` on icon-only controls and unlabeled `<select>` elements, `aria-pressed` on toggle buttons, and disabled states during async mutations.

## XSS & Rendering Safety

1. NEVER use `dangerouslySetInnerHTML` in components or pages to render webhook headers, query params, URLs, or bodies. The only permitted usage in the repository is the static `THEME_INIT_SCRIPT` in `src/app/layout.tsx`.
2. Preserve the recursion depth guard (`depth >= 40`) and malformed-JSON fallback in `src/components/JsonHighlight.tsx`.
3. Treat large payloads (up to 1 MB) cautiously in React render paths (`useMemo` for parsing/filtering, scrollable containers with `max-h-*`).

## Client State & Polling Resilience

1. Preserve incremental polling via `/api/bins/:id/requests?after=<lastSeq>` with `cache: 'no-store'`, in-flight mutex (`pollInFlightRef`), `document.hidden` / `visibilitychange` pause-and-resume, and deduplication by request `id`.
2. Guard all `localStorage` and `navigator.clipboard` operations in `try/catch` blocks so private browsing, storage quotas, or non-HTTPS contexts never throw uncaught errors.
3. Clean up timers, event listeners, and in-flight requests (`AbortController` / cancellation flags) on unmount or `binId` change in any new or refactored effect.
4. **Modularity rule**: `src/components/WebhookInspector.tsx` is already >1,000 lines. Do NOT add substantial new UI sections or complex state directly into it; extract focused hooks or child components instead (follow the `refactor-ui-inspector` skill).

## cURL Export Contract (`src/lib/curl.ts`)

1. Escape all shell arguments with `escapeShellSingleQuotes()` (`'` → `'\''`).
2. Filter hop-by-hop, proxy, and platform headers (`FILTERED_HEADERS` and `FILTERED_HEADER_PREFIXES`), and omit `content-type` for `multipart` so `curl -F` generates its own boundary.
3. Keep each flag paired with its value on the same line (e.g., `-H '...'`, `-F '...'`, `--data-raw '...'`) joined by `' \\\n  '` for Insomnia and Postman import compatibility.
4. Use `curl -I` (not `-X HEAD`) for `HEAD` requests and a non-destructive placeholder for `binary` payloads.
