---
name: ui-craft-polish
description: >-
  4-phase anti-AI-slop design engineering and real-browser polish workflow for
  Webhook Inspector. Enforces the Obsidian & Emerald Workbench visual DNA,
  reusable UI primitives, deterministic anti-slop bans, keyboard/a11y craft,
  and worst-case multi-viewport visual verification.
---

# UI Craft & Browser Polish — Webhook Inspector

Apply this 4-phase engineering process whenever creating or modifying any user-facing UI in `src/app/` or `src/components/`. Treat frontend design as deterministic engineering — never improvise generic "modern & clean" layouts from a blank slate.

## Phase 1: Visual DNA Specification (Non-Negotiable Tokens)

Webhook Inspector follows an **Obsidian & Emerald Workbench** visual identity inspired by Supabase, Linear, Resend Webhook Logs, and Stripe Workbench:

- **Typography (`src/app/layout.tsx` & `src/app/globals.css`)**:
  - UI chrome: `Geist` (`--font-sans`), tight heading tracking (`-0.015em` to `-0.02em`).
  - Technical data (URLs, paths, HTTP methods, headers, timestamps, byte sizes, `#seq`, JSON): `Geist Mono` (`--font-mono`) with mandatory `tabular-nums` on every numeric field.
- **Surfaces & Hairlines (`globals.css` CSS variables)**:
  - Dark (default): canvas `#0B0F0E`, subtle `#101614`, elevated `#161F1C`, hover `#1E2A26`, hairline `rgba(167,243,208,0.09)`, strong border `rgba(167,243,208,0.17)`.
  - Light: canvas `#FFFFFF`, subtle `#F6FAF8`, elevated `#EBF3EF`, hover `#DFECE6`, hairline `rgba(6,55,42,0.10)`, strong border `rgba(6,55,42,0.18)`.
- **Color Discipline**:
  - Brand/action accent uses semantic emerald tokens (`--accent`: `#10B981` dark / `#047857` light; `--accent-foreground`: `#042117` dark / `#FFFFFF` light; `--accent-soft`, `--accent-border`, `--accent-text`, `--ring-accent`) with WCAG AA+ contrast across primary CTAs, brand mark, selected request indicator, active filter chip, and keyboard focus rings.
  - Additional color is reserved strictly for semantic signals: HTTP method badges (`MethodBadge`), live/paused status dots (`emerald-500` / `amber-500`), destructive actions (`rose`), binary warnings (`amber`), and JSON syntax tokens (`JsonHighlight`).
- **Geometry & Motion**:
  - Concentric radii: `outerRadius = innerRadius + inset` (e.g., `rounded-[8px] p-0.5` wrapping `rounded-[6px]`).
  - Transitions: `150ms` using `var(--ease-out-expo)` (`cubic-bezier(0.16, 1, 0.3, 1)`), subtle tactile press (`active:scale-[0.98]`), and strict `@media (prefers-reduced-motion: reduce)` compliance.

## Phase 2: Build With Reusable Primitives ("Component Lego")

Before writing custom markup or Tailwind utility stacks, compose from the existing primitive layer:

- `src/components/ui/Button.tsx` — `primary`, `secondary`, `ghost`, `danger`; sizes `sm`, `md`, `icon`.
- `src/components/ui/MethodBadge.tsx` — calibrated HTTP badges (`compact` fixed-width mode for aligned list columns).
- `src/components/ui/SegmentedControl.tsx` — concentric tablist with `tabular-nums` counts and `aria-selected`.
- `src/components/ui/CopyButton.tsx` — clipboard action backed by `useClipboardFeedback` (safe `try/catch` + unmount cleanup).
- `src/components/ui/KeyValueTable.tsx` — borderless/hairline 2-column inspector table with per-row hover/focus copy.
- `src/components/ui/Kbd.tsx` — desktop-only shortcut chips.

Keep `src/components/WebhookInspector.tsx` thin; isolate panes in `src/components/inspector/` and state/effects in `src/hooks/`.

## Phase 3: Anti-AI-Slop Audit Checklist

Reject any UI change that introduces any of these banned patterns:

- [ ] No purple/indigo default AI templates, gradients, or neon glow effects.
- [ ] No pulsing icons or status dots (`animate-ping`).
- [ ] No tiny `uppercase tracking-wider` eyebrow labels stacked above every section or metadata item.
- [ ] No Lucide icon spam on every button, tab, or heading.
- [ ] No redundant box-in-box cards inside hairline panes.
- [ ] No bare `focus:outline-none` without a clear `focus-visible:ring-*` replacement.
- [ ] No missing `tabular-nums` on timestamps, byte sizes, counts, or `#seq`.
- [ ] No non-PT-BR visible user copy (all UI labels/placeholders/empty states must stay in PT-BR).
- [ ] No `dangerouslySetInnerHTML` outside `src/app/layout.tsx` and `depth >= 40` intact in `JsonHighlight.tsx`.

## Phase 4: Real-Browser Stress Testing & Visual Polish Loop

Before shipping non-trivial UI changes, verify live in a browser (via the `browser` subagent when Chrome remote debugging is connected, or manual browser inspection):

1. **Worst-case data stress**:
   - Empty bin (`EmptyState`, `cURL` vs `JavaScript fetch` toggle, test request trigger).
   - Extremely long unbroken subpath (`/api/v2/webhooks/.../very-long-segment-without-spaces`).
   - 30+ headers including long JWT/signature strings (verify `KeyValueTable` break-all + filter + row copy).
   - Large nested JSON, malformed JSON, `form-urlencoded` repeated keys, `multipart` with files, and `binary` hex preview.
   - `404` invalid/missing UUID screen and two-step clear confirmation.
2. **Layout shift & loading**: Confirm zero header jump on hydration and clean loading skeletons.
3. **Viewport parity**: Verify desktop (`1440x900`), laptop (`1024x768`), and mobile (`390x844` — `Requisições | Detalhes` pane switcher).
4. **Theme parity**: Inspect both **Dark** (default) and **Light** modes for crisp contrast and hairline clarity.
5. **Keyboard & focus walk**: Verify `Tab`, `↑`/`↓` (`j`/`k`), `/`, `Escape`, `c`, and `p`.
6. **Automated gate**:

```bash
node .agents/skills/quality-gate/scripts/check-invariants.mjs && pnpm verify
```
