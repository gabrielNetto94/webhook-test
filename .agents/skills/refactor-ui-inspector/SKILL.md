---
name: refactor-ui-inspector
description: >-
  Guide for evolving UI components and maintaining the modular React 19
  architecture (hooks, ui primitives, and inspector panes) while preserving
  PT-BR copy, Tailwind v4 Obsidian & Emerald styling, accessibility, and
  polling/localStorage resilience.
---

# Refactor & Evolve UI Inspector

`src/components/WebhookInspector.tsx` is a thin workbench orchestrator backed by focused hooks (`src/hooks/`), reusable Obsidian & Emerald primitives (`src/components/ui/`), and domain panes (`src/components/inspector/`). Use this skill (alongside `ui-craft-polish`) whenever evolving the UI or adding new inspector capabilities.

## Recommended Decomposition Map

Extract incrementally (one cohesive slice per PR/task, never big-bang rewrites):

1. **Custom Hooks (`src/hooks/` or `src/components/inspector/`)**:
   - `useTheme()` — Syncs `document.documentElement.classList.contains('dark')` and `webhook_theme` in `localStorage` safely inside `try/catch`.
   - `useRecentBins()` — Reads/updates `webhook_recent_bins` and `webhook_last_bin` (capped at 20 entries, defensive JSON parsing).
   - `useBinRequests(binId)` — Owns `binStatus`, `binError`, `requests`, single-request `fetchInitial` with `AbortController`, `pollNewRequests` (`?after=<seq>`, `pollInFlightRef` mutex, `id` deduplication, returning `PollOutcome`), `deleteSingleRequest`, `clearAllRequests`, `sendTestRequest`, and cross-tab sync merge helpers.
   - `useAdaptivePolling(...)` — Manages adaptive `setTimeout` backoff (`2s → 30s`), 10-minute idle auto-sleep, offline/error exponential backoff, visibility/focus wakeups, and `navigator.locks` multi-tab leader election.
   - `useBinBroadcastSync(...)` — Syncs newly polled requests, deletions, clears, and wakeups across sibling tabs via `BroadcastChannel`.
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
- [ ] **Polling behavior intact**: Incremental `?after=<seq>`, `cache: 'no-store'`, adaptive backoff (`2s → 30s`), idle auto-sleep, offline/error backoff, pauses on `document.hidden`, multi-tab Web Locks + `BroadcastChannel` sync, deduplicates by `id`, never overlaps in-flight polls.
- [ ] **Accessibility**: Every `<button>` declares `type="button"`, icon-only buttons and `<select>` declare `aria-label`, live toggle preserves `aria-pressed`, async buttons disable while pending.
- [ ] **Selection fallback**: Deleting the currently selected request falls back cleanly to the next available item (`next[0]?.id ?? null`), and clearing all resets selection and closes confirmation state.

## Verification

Run:

```bash
node .agents/skills/quality-gate/scripts/check-invariants.mjs && pnpm verify
```

Then verify the UI manually (or via browser subagent) in both dark and light themes at `/view/<uuid>`.
