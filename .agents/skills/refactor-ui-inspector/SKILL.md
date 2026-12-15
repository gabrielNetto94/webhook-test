---
name: refactor-ui-inspector
description: >-
  Guide for evolving UI components and safely decomposing the monolithic
  WebhookInspector.tsx (~1,041 lines) into cohesive React 19 hooks and
  subcomponents while preserving PT-BR copy, Tailwind v4 dark-first styling,
  accessibility, and polling/localStorage resilience.
---

# Refactor & Evolve UI Inspector

`src/components/WebhookInspector.tsx` currently exceeds 1,000 lines and combines theme management, `localStorage` recent-bin persistence, initial bin loading, incremental polling, filtering, clipboard feedback, header bar, sidebar list, and detail panels. Use this skill whenever refactoring it or adding UI features.

## Recommended Decomposition Map

Extract incrementally (one cohesive slice per PR/task, never big-bang rewrites):

1. **Custom Hooks (`src/hooks/` or `src/components/inspector/`)**:
   - `useTheme()` — Syncs `document.documentElement.classList.contains('dark')` and `webhook_theme` in `localStorage` safely inside `try/catch`.
   - `useRecentBins()` — Reads/updates `webhook_recent_bins` and `webhook_last_bin` (capped at 20 entries, defensive JSON parsing).
   - `useBinRequests(binId)` — Owns `binStatus`, `binError`, `requests`, `fetchInitial` (add `AbortController` to cancel stale loads on rapid `binId` switches), `pollNewRequests` (`?after=<seq>`, `pollInFlightRef` mutex, `id` deduplication), `handleDeleteSingle`, `handleClearAll`, and `handleSendTest`.
   - `useVisibilityPolling(enabled, onPoll, intervalMs)` — Manages `setInterval` and `document.addEventListener('visibilitychange', ...)` cleanly.
   - `useClipboardFeedback(durationMs = 1800)` — Wraps `navigator.clipboard.writeText()` in `try/catch` and cleans up its `setTimeout` on unmount.

2. **Presentational Components (`src/components/inspector/`)**:
   - `InspectorHeader.tsx` — Brand, recent-bins `<select>`, "Novo UUID", highlighted hook URL + copy, "Enviar teste", live/paused toggle, manual refresh, theme toggle.
   - `RequestSidebar.tsx` — Counter, "Limpar histórico" two-step confirm, search input, HTTP method filter pills, scrollable request list.
   - `RequestDetailPanel.tsx` — Request summary, metadata grid, "Copiar como cURL", "Excluir", `QueryParamsTable`, `HeadersTable` (with filter + copy), and `BodyViewer`.
   - `BinStatusState.tsx` — `not_found` and `error` full-page fallback cards.

## Behavioral & Visual Preservation Checklist

Before finishing any UI change or refactor, verify:

- [ ] **PT-BR copy**: Every visible label, placeholder, button, empty state, and error message remains in Portuguese (PT-BR).
- [ ] **Tailwind v4 dark & light parity**: All classes support both dark (default) and light themes using `dark:*` variants matching `globals.css` (`@custom-variant dark`).
- [ ] **No XSS regression**: Zero `dangerouslySetInnerHTML` in components; `JsonHighlight` depth guard intact.
- [ ] **Polling behavior intact**: Incremental `?after=<seq>`, `cache: 'no-store'`, pauses on `document.hidden`, resumes immediately on tab return, deduplicates by `id`, never overlaps in-flight polls.
- [ ] **Accessibility**: Every `<button>` declares `type="button"`, icon-only buttons and `<select>` declare `aria-label`, live toggle preserves `aria-pressed`, async buttons disable while pending.
- [ ] **Selection fallback**: Deleting the currently selected request falls back cleanly to the next available item (`next[0]?.id ?? null`), and clearing all resets selection and closes confirmation state.

## Verification

Run:

```bash
node .agents/skills/quality-gate/scripts/check-invariants.mjs && pnpm verify
```

Then verify the UI manually (or via browser subagent) in both dark and light themes at `/view/<uuid>`.
