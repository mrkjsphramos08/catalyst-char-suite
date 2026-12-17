# PhaseLab Design System — Swiss Archival Scientific Instrument

PhaseLab uses a single, high-contrast **light-mode archival** design system built for desktop scientific characterization (`XRD`, `Raman`, `FTIR`, `UV-Vis / Tauc`, `BET Physisorption`). Chrome remains strictly monochromatic; color is reserved exclusively for data traces, mathematical fit envelopes, and genuine pass/fail status indicators.

---

## 1. Semantic CSS Tokens (`src/index.css`)

### Surfaces
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-canvas` | `#FFFFFF` | Primary plot stage, data tables, active input fills |
| `--bg-inspector` | `#F7F7F5` | Docked left inspector rail and pinned dataset header |
| `--bg-subtle` | `#FAFAF9` | KPI telemetry strip, sticky table headers, dock tab bar |
| `--bg-recessed` | `#EBEBE6` | Tactile recessed track for `SegmentedControl` |
| `--bg-hover` | `#EFEFEC` | Subtle pointer hover fill on ghost controls and rows |

### Structural Borders
| Token | Value | Role |
| :--- | :--- | :--- |
| `--border-hairline` | `#E4E4E0` | Primary layout dividers, section rules, table row dividers |
| `--border-control` | `#D4D4CE` | Inputs, selects, active segmented pills, popovers |
| `--border-strong` | `#A1A19A` | Hover borders, scrollbar thumb hover, active splitter grip |

### Ink Hierarchy (WCAG 2.2 AA-Safe, ≥ 4.5:1 across all archival surfaces)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--ink-primary` | `#141413` | Primary data values, active tab labels, headings (~18.3:1 on white) |
| `--ink-secondary` | `#52524E` | Field labels, inactive tab text, axis labels, table headers (~7.8:1 on white) |
| `--ink-muted` | `#595954` | Units, secondary metadata, collapsed accordion summaries (~7.0:1 on white, ~5.9:1 on `#EBEBE6`) |

### Interactive Accent & Focus
| Token | Value | Role |
| :--- | :--- | :--- |
| `--cta-bg` | `#18181B` | Strictly reserved for 1–2 primary actions per view (e.g., Sample Dossier, Auto-Detect) |
| `--cta-hover` | `#27272A` | Primary CTA hover fill |
| `--cta-fg` | `#FFFFFF` | Primary CTA text |
| `--focus-ring` | `#141413` | High-contrast keyboard `:focus-visible` outline (`2px solid var(--ink-primary); outline-offset: 2px`) |

### Semantic Status
| Token | Value | Role |
| :--- | :--- | :--- |
| `--status-pass` / `--status-pass-bg` | `#15803D` / `#F0FDF4` | Validated pass criteria (e.g., ISO-9277 Rouquerol Pass, Good fit, Saved) |
| `--status-warn` / `--status-warn-bg` | `#B45309` / `#FFFBEB` | Caution states (e.g., Urbach window `≥ Eg`, partial Rouquerol, Moderate fit) |
| `--status-error` / `--status-error-bg` | `#B91C1C` / `#FEF2F2` | Hard errors, invalid numeric bounds, Poor fit, destructive confirmations |

### Colorblind-Safe Chart Series Palette
| Token | Value | Role |
| :--- | :--- | :--- |
| `--series-primary` | `#1E3A5F` | Primary experimental curve (deep archival navy) |
| `--series-fit` | `#C81E1E` | Fitted model / tangent / active band highlight (crimson) |
| `--series-secondary` | `#0F766E` | Secondary overlay / desorption / t-Plot curve (teal) |
| `--series-tertiary` | `#B45309` | Tertiary comparison / individual deconvolution peak (ochre) |
| `--series-quaternary` | `#6D28D9` | Quaternary comparison / reference phase (muted plum) |

---

## 2. Typography & Geometry

- **Spacing Grid:** `4px` base unit (`--space-unit: 4px`).
- **Border Radii:** `4px` (`--radius-control`) on inputs, buttons, and segmented controls; `6px` (`--radius-popover`) on dropdown menus, popovers, and modals.
- **UI Typography:** `IBM Plex Sans` (400 / 500 / 600) for navigation, controls, and prose.
- **Data Typography:** `IBM Plex Mono` (`font-variant-numeric: tabular-nums`) strictly for numerical readouts, coordinates, chemical formulas, units, and table cells. Negative values use true Unicode minus (`−`, `U+2212`) via `src/utils/formatters.ts`.

---

## 3. Shared UI Primitives (`src/components/ui/`)

| Component | Contract & Behavior |
| :--- | :--- |
| **`AppShell.tsx`** | Full-viewport `100vh` shell (`overflow-hidden`) with fixed `44px` top header bar, dismissible `<1024px` desktop notice banner, and full-height workspace stage. |
| **`InspectorSection.tsx`** | `1px`-divided collapsible accordion with optional right-aligned monospace summary text and persisted open/closed state in `localStorage`. |
| **`KpiStrip.tsx` & `KpiCell.tsx`** | Fixed `68px` height (`border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]`) guaranteeing **0px vertical shift** across all 5 modules. Pure typography; status dots allowed only for real pass/fail states. |
| **`SegmentedControl.tsx`** | Tactile recessed `role="radiogroup"` (`bg-[var(--bg-recessed)] p-[2px]`) with `role="radio"`, `aria-checked`, arrow-key roving focus, and `min-h-[24px]` targets. |
| **`NumberField.tsx`** | Compact `h-7` tabular monospace numeric input with inline unit suffix, keyboard `ArrowUp`/`ArrowDown` stepping (`Shift` = 10×), strict positive validation (`strictMin`), and immediate inline `--status-error` messaging. |
| **`DataTable.tsx`** | Edge-to-edge full-height table with sticky `--bg-subtle` header, hover row highlight, right-aligned tabular numeric columns, and automatic bottom scroll-shadow gradient when overflowing vertically. |
| **`PlotFrame.tsx`** | Standardized `h-9` chart toolbar with `Pan | Select Window` `SegmentedControl`, `Reset` button (when zoomed/panned), `Axes` popover toggle, and unified `Export ▾` dropdown (`SVG Vector`, `PNG 300 DPI`, `CSV Data`, `Copy CSV`). |
| **`SplitPane.tsx`** | Vertical `100vh`-filling split container (`flex-1 min-h-0 flex flex-col`) below `KpiStrip` with a `6px` draggable hairline divider (`min-h-[260px]` top plot / `min-h-[190px]` bottom dock), double-click reset (`58%` / `42%`), keyboard support, and per-module `localStorage` persistence. |
| **`DatasetSelector.tsx`** | Full-width custom archival preset selector popover displaying 2-line items (`Primary Name` + muted `subtitle/type`) with full tooltips and keyboard navigation, paired with the pinned `Upload` control. |
| **`CommandPalette.tsx`** | `Cmd/Ctrl+K` archival command modal with fuzzy search across all 5 modules, built-in presets, and analytical actions, full keyboard navigation (`↑`/`↓`/`Enter`/`Esc`), and focus trapping (`useFocusTrap`). |
| **`ShortcutsDialog.tsx`** | `?` modal grouping all keyboard shortcuts into *Navigation*, *Plot & Cursor*, *Editing & History*, and *General* with focus trapping. |
| **`ResetConfirmDialog.tsx`** | Archival confirmation dialog for workspace resets paired with one-click `Undo` toast recovery. |
| **`FitQualityChip.tsx` & `ScientificCautionBanner.tsx`** | Non-color-dependent fit-quality readout (`Good` / `Moderate` / `Poor fit` + `R²`) and compact domain caution banners (icon + `Caution:` / `Invalid:` text prefix). |

---

## 4. Chrome Parity & Responsive Rules

- **Zero Layout Shift:** Header (`44px`), left inspector (`312px` at `≥1366px`, `280px` at `1280–1365px`), pinned dataset header, inspector tabs (`Analyze` | `Library & Compare`), and `KpiStrip` (`68px`) maintain exact pixel parity across `XRD`, `Raman`, `FTIR`, `UV-Vis / Tauc`, and `BET`.
- **Responsive Guardrails:**
  - `≥1366px`: `312px` docked left inspector.
  - `1280–1365px`: `280px` docked left inspector, `0px` horizontal overflow.
  - `<1280px`: Collapsible inspector rail (`36px` bar with expand toggle) so the main plot retains workspace width.
  - `<1024px`: Dismissible archival notice banner (`PhaseLab is designed for desktop analysis (≥1280px)`).

---

## 5. WCAG 2.2 AA Accessibility & Large-Dataset Performance

- **Target Size & Focus:** All interactive buttons, icon triggers, checkboxes, and range sliders meet `≥ 24×24px` hit-target sizing. Focus rings use `2px solid var(--ink-primary)` with `2px` offset, and `@media (prefers-reduced-motion: reduce)` disables all transitions and animations.
- **ARIA & Keyboard Patterns:** Module tabs, inspector tabs, and `AnalysisDock` tabs implement `role="tablist"` / `role="tab"` / `role="tabpanel"` with `ArrowLeft`/`ArrowRight`/`Home`/`End` roving focus. Every modal (`SampleDossierModal`, `ColumnMapperModal`, `CommandPalette`, `ShortcutsDialog`, `ResetConfirmDialog`) enforces focus trapping and trigger focus restoration via `src/hooks/useFocusTrap.ts`.
- **Accessible Scientific Plots:** Every `ScientificPlot` renders a dynamic `sr-only` chart summary (`aria-describedby`) describing title, axis ranges, active series, annotated features, and keyboard stepping instructions (`←`/`→`, `Shift+←`/`→`, `R`).
- **Display-Only LTTB Downsampling:** Line traces exceeding 2,500 points are automatically downsampled via `downsampleLTTB` (`src/utils/downsample.ts`) strictly for SVG display (`· N pts · display LTTB`), paired with memoized SVG path strings, `requestAnimationFrame`-throttled pointer handlers, and `O(log N)` binary-search cursor snapping. Mathematical fits and CSV exports always operate on 100% raw data.
