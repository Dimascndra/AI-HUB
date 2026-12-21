# DESIGN.md — Rust Admin Command Starter

## Identity & Purpose
- **Product:** Reusable full-stack Admin Dashboard template (Rust Axum API + React TypeScript frontend).
- **Audience:** Developers and engineering teams building back-office consoles, operational dashboards, and internal admin panels.
- **Design Read:** Reading this as: Modern Precision Admin Console for engineering and operations teams, in an Architectural Slate & Deep Pine style, dial `ENERGY 2 / RHYTHM 3 / MOTION 2`.

## Three Dials
- **ENERGY: 2 (Balanced)** — Crisp operational authority, high information clarity, strong typographic hierarchy without visual clutter.
- **RHYTHM: 3 (Varied)** — Collapsible left navigation rail, compact command topbar with `Ctrl+K` palette, asymmetric overview (primary live telemetry chart + operational pulse rail), full data table with slide-over drawer for record editing.
- **MOTION: 2 (Purposeful)** — Smooth sidebar collapse/expand, `layoutId` active navigation indicator, tactile drawer/modal reveals, and live chart bar transitions. Zero decorative loops.

## Color Palette (WCAG AA Verified)
Core palette: Archival Alabaster / Deep Pine Slate neutrals + 1 deliberate Deep Emerald accent (`#0F6B50` light / `#34B38A` dark).

### Light Mode
- Canvas: `#F4F5F3`
- Surface / Rail / Cards: `#FFFFFF`
- Subtle Surface: `#EAECE8`
- Primary Ink: `#141715` (16.51:1 on canvas)
- Secondary Ink: `#505752` (6.79:1 on canvas, 7.43:1 on surface)
- Structural Border: `#D7DCD8`
- Interactive Border: `#6B736D` (4.47:1 non-text contrast)
- Accent Fill: `#0F6B50` with `#FFFFFF` text (6.48:1)
- Accent Ink: `#0C5942` (7.61:1 on canvas, 8.32:1 on surface)

### Dark Mode
- Canvas: `#0F1211`
- Surface / Rail / Cards: `#171B19`
- Subtle Surface: `#202623`
- Primary Ink: `#EFF2F0` (16.71:1 on canvas)
- Secondary Ink: `#A5B0A9` (8.42:1 on canvas, 7.77:1 on surface)
- Structural Border: `#29302C`
- Interactive Border: `#7A867E` (4.97:1 non-text contrast)
- Accent Fill: `#34B38A` with `#0C1411` text (7.08:1)
- Accent Ink: `#4CC9A0` (9.12:1 on canvas, 8.42:1 on surface)

## Typography
- **Display / Section Headings:** `Bricolage Grotesque` — architectural geometric character with distinctive proportions that breaks away from generic admin templates.
- **Body / Tables / Forms:** `Plus Jakarta Sans` — clean legibility for high-density admin tables and inputs.
- **Numeric Telemetry / Codes / Audit Timestamps:** `IBM Plex Mono` (`tabular-nums`) — aligned columns for real server metrics and IDs.
