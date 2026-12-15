---
trigger: glob
globs: '**/src/components/**, **/src/hooks/**, **/src/app/**/page.tsx, **/src/app/layout.tsx, **/src/app/globals.css, **/src/lib/curl.ts'
description: Frontend React 19, Tailwind v4, PT-BR copy, anti-AI-slop craft rules, XSS safety, polling resilience, modularity, and cURL formatting standards.
---

# UI & cURL Standards

## User-Facing Copy & Styling

1. All user-facing UI labels, placeholders, empty states, status badges, and error messages MUST be written in **Portuguese (PT-BR)**.
2. Use **Tailwind CSS v4** with the custom `.dark` variant (`@custom-variant dark (&:where(.dark, .dark *))`) and the semantic CSS variables in `src/app/globals.css` (`--surface-*`, `--border-*`, `--text-*`). Every new or modified UI surface must maintain readable contrast in both dark (default) and light themes.
3. Keep interactive elements accessible: explicit `type="button"` on non-submit buttons, `aria-label` on icon-only controls and unlabeled `<select>` elements, `aria-pressed` on toggle buttons, `aria-current="true"` on selected list items, disabled states during async mutations, and crisp `focus-visible:ring-2` outlines (never strip focus outlines with bare `focus:outline-none`).

## Anti-AI-Slop & Design Craft Standards

1. **Banned visual patterns**:
   - Never use default purple/indigo AI gradients, neon glows, or glowing text effects.
   - Never use pulsing indicators (`animate-ping`) or decorative looping animations on status dots/icons.
   - Never stack tiny uppercase eyebrow labels (`text-[11px] uppercase tracking-wider`) above every section or metadata item — use clean sentence case with calibrated typography (`Geist` + `Geist Mono`).
   - Never spam Lucide icons onto every button, tab, and section heading — reserve icons for standalone icon buttons, confirmation feedback (`Check`), and genuine visual affordances.
   - Never wrap tables or code panes in redundant nested box-in-box cards when hairline dividers suffice.
   - Never add decorative fake dashboards, 3-card feature rows, or cliché placeholder names (e.g., Sarah Chen, Marcus Chen).
2. **Precision craft requirements**:
   - Apply `tabular-nums` on every numeric metric, timestamp, byte size, counter, and `#seq` identifier.
   - Keep nested border radii mathematically concentric (`outerRadius = innerRadius + inset`, e.g., `rounded-[8px] p-0.5` wrapping `rounded-[6px]`).
   - Keep comfortable hit targets (`h-8` / `32px` on primary/header controls, at least `h-7` / `28px` on dense filter chips) and respect `prefers-reduced-motion`.
   - Reuse the local UI primitives in `src/components/ui/` (`Button`, `MethodBadge`, `SegmentedControl`, `CopyButton`, `KeyValueTable`, `Kbd`) instead of inventing ad-hoc button/tab/table styles.
   - Preserve keyboard navigation in the workbench (`↑`/`↓` or `j`/`k`, `/`, `Escape`, `c`, `p`), always ignoring shortcuts while an editable field has focus.

## XSS & Rendering Safety

1. NEVER use `dangerouslySetInnerHTML` in components or pages to render webhook headers, query params, URLs, or bodies. The only permitted usage in the repository is the static `THEME_INIT_SCRIPT` in `src/app/layout.tsx`.
2. Preserve the recursion depth guard (`depth >= 40`) and malformed-JSON fallback in `src/components/JsonHighlight.tsx`.
3. Treat large payloads (up to 1 MB) cautiously in React render paths (`useMemo` for parsing/filtering, scrollable containers with `max-h-*`).

## Client State & Polling Resilience

1. Preserve incremental polling via `/api/bins/:id/requests?after=<lastSeq>` with `cache: 'no-store'`, in-flight mutex (`pollInFlightRef`), `document.hidden` / `visibilitychange` pause-and-resume, and deduplication by request `id`.
2. Guard all `localStorage` and `navigator.clipboard` operations in `try/catch` blocks so private browsing, storage quotas, or non-HTTPS contexts never throw uncaught errors.
3. Clean up timers, event listeners, and in-flight requests (`AbortController` / cancellation flags) on unmount or `binId` change in any new or refactored effect.
4. **Modularity rule**: Keep `src/components/WebhookInspector.tsx` as a thin orchestrator; place reusable primitives in `src/components/ui/`, domain panes in `src/components/inspector/`, and state/effect logic in `src/hooks/`.

## cURL Export Contract (`src/lib/curl.ts`)

1. Escape all shell arguments with `escapeShellSingleQuotes()` (`'` → `'\''`).
2. Filter hop-by-hop, proxy, and platform headers (`FILTERED_HEADERS` and `FILTERED_HEADER_PREFIXES`), and omit `content-type` for `multipart` so `curl -F` generates its own boundary.
3. Keep each flag paired with its value on the same line (e.g., `-H '...'`, `-F '...'`, `--data-raw '...'`) joined by `' \\\n  '` for Insomnia and Postman import compatibility.
4. Use `curl -I` (not `-X HEAD`) for `HEAD` requests and a non-destructive placeholder for `binary` payloads.
