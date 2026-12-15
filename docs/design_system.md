---
name: "PayLink — Mediterranean Summer"
description: "A calm, trustworthy fintech design system for PayLink, pairing Deep Ocean teal and Soft Cream surfaces with crisp tabular typography and generous coastal whitespace."
---

## Overview

PayLink is an Egyptian digital wallet and bill-payment platform serving customers, agents, administrators, and support teams. The visual identity draws from a Mediterranean summer—clear sea water, warm coastal limestone, and sunlit sand—translated into a disciplined, modern fintech interface.

The design prioritizes **trust first, usability second, and quiet visual beauty**. Every screen uses a predominantly light palette with generous whitespace, fine hairline borders, clear financial hierarchy, and unmistakable payment status communication.

## Colors

The palette anchors on **Deep Ocean (`#126B72`)** for primary brand authority and **Soft Cream (`#FAF8F1`)** for calm, glare-free reading, accented by **Sea Teal (`#35AFA7`)**, **Aqua Mist (`#DDF3ED`)**, **Ocean Blue (`#75C9D0`)**, and **Beach Sand (`#F2E8D5`)**.

- **Brand & Surface Tokens:** User-specified hex values are preserved verbatim for brand surfaces, highlights, and coastal accents.
- **Accessible Text & Interactive Pairs:** Every `on-*` foreground token meets WCAG AA (>= 4.5:1) against its paired background. Because `sea-teal` (`#35AFA7`) is mid-tone, pair it with dark ink (`#203638`) or reserve white text for `light-primary` (`#126B72`).
- **Semantic Status:** `success` (`#329B78`), `coral` (`#E58A72`), `error`, and `unknown` are reserved strictly for payment, wallet, and system states—never decorative.

```yaml
colors:
  deep-ocean: "#126B72"
  sea-teal: "#35AFA7"
  aqua-mist: "#DDF3ED"
  ocean-blue: "#75C9D0"
  beach-sand: "#F2E8D5"
  soft-cream: "#FAF8F1"
  deep-ink: "#203638"
  muted-slate: "#7D9190"
  success: "#329B78"
  coral: "#E58A72"
  primary-30: "#004F55"
  primary-90: "#A4EFF7"
  neutral-30: "#344B4D"
  neutral-40: "#4C6264"
  neutral-variant-90: "#DAE4E5"
  neutral-variant-95: "#E8F3F4"
  success-30: "#00513B"
  success-95: "#BCFFE1"
  coral-30: "#763220"
  coral-95: "#FFEDE9"
  light:
    primary: "#126B72"
    on-primary: "#FFFFFF"
    primary-container: "#DDF3ED"
    on-primary-container: "#002022"
    secondary: "#006A65"
    on-secondary: "#FFFFFF"
    secondary-container: "#F2E8D5"
    on-secondary-container: "#203638"
    tertiary: "#00696F"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#C4FAFF"
    on-tertiary-container: "#002022"
    surface: "#FAF8F1"
    on-surface: "#203638"
    surface-container: "#FFFFFF"
    surface-container-low: "#F3F1EA"
    surface-container-high: "#EBE1CF"
    on-surface-variant: "#4C6264"
    outline: "#4C6264"
    outline-variant: "#DAE4E5"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFEDEA"
    on-error-container: "#410002"
    warning: "#944935"
    on-warning: "#FFFFFF"
    warning-container: "#FFEDE9"
    on-warning-container: "#3C0800"
    success: "#006C50"
    on-success: "#FFFFFF"
    success-container: "#BCFFE1"
    on-success-container: "#002116"
    unknown: "#344B4D"
    on-unknown: "#FFFFFF"
    unknown-container: "#E8F3F4"
    on-unknown-container: "#141D1E"
```

## Typography

**Manrope** gives headlines geometric warmth and modern authority, **Inter** provides crisp legibility for dense forms, tables, and transaction lists, and **Red Hat Mono** anchors payment references, inquiry IDs, and tabular currency figures.

All financial amounts, timestamps, and reference numbers must use `tabular-nums` so columns align cleanly.

```yaml
typography:
  display-lg:
    fontFamily: "Manrope"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 48px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Manrope"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Manrope"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Manrope"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.15px
  headline-sm:
    fontFamily: "Manrope"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontWeight: 600
    fontSize: 11px
    lineHeight: 16px
    letterSpacing: 0.25px
  mono-md:
    fontFamily: "Red Hat Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Red Hat Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

PayLink uses a **responsive sidebar shell** on desktop (`1280px+`) with a fixed 256px left navigation rail and a centered, readable main content column (max `1120px` for customer/agent views, wider for admin/support tables). On tablet and mobile, the sidebar collapses into a slide-over drawer and multi-column grids stack cleanly to a single column.

A strict **8px spacing system** (with a `4px` half-step for micro-gaps) keeps every card, form field, and table cell aligned.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy is established primarily through **tonal surface contrast** and **fine 1px borders** (`light-outline-variant` `#DAE4E5`) rather than heavy drop shadows. Primary cards sit as crisp `#FFFFFF` (`light-surface-container`) panels on the `#FAF8F1` (`light-surface`) canvas, with ultra-subtle ambient shadows (`0 2px 8px rgba(18, 107, 114, 0.05)`) reserved for elevated cards, dropdowns, and modals. Glassmorphism (`backdrop-blur`) and heavy shadows are strictly avoided.

## Shapes

Containers feel approachable and refined with **16px–20px** corner radii on cards and panels, **12px** on inputs and buttons, and pill-shaped (`9999px`) status badges.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Motion is calm, precise, and purposeful. Button presses and focus rings respond immediately (`100ms`), while drawers, modals, and payment state transitions settle smoothly (`220ms`). Nothing loops or bounces decoratively, and `prefers-reduced-motion` is respected.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Calm, transparent, and reassuring—especially around money movement, held funds, and unresolved (`UNKNOWN`) payment states.
- **Capitalisation:** Sentence case for headings, labels, and buttons (`Pay a bill`, `Confirm payment`, `Request refund`).
- **Currency & Numbers:** Always format Egyptian Pounds as `EGP 12,450.00` using `tabular-nums`. Never imply mock sample data is real.
- **Payment Honesty:**
  - `COMPLETED`: Confirm success with reference and receipt.
  - `REJECTED` / `FAILED`: State clearly that payment did not complete and funds were not captured.
  - `UNKNOWN`: Clearly state that biller confirmation is unresolved and funds remain **held**; never show success/failure, and never encourage duplicate submission.
  - **Top-up:** Clearly communicate that `agent_cash` is the supported top-up method; never present card top-up as a working feature.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`

## Do's and Don'ts

- **Do** use generous whitespace, fine 1px borders, and calm coastal tones (`Soft Cream`, `Aqua Mist`, `Beach Sand`, `Deep Ocean`).
- **Do** pair every status color with an icon and clear text label so status never relies on color alone.
- **Don't** use literal beach photos, palm trees, waves, tropical clichés, neon colors, heavy shadows, or glassmorphism (`backdrop-blur`).
- **Don't** invent unsupported API features (such as card top-ups, customer search directories, or fake analytics charts).
