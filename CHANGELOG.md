# PhaseLab Changelog

All notable engineering, scientific, and UX milestones across the PhaseLab desktop characterization workbench.

## [v1.6.0] — Phases 6–9: Interaction, Scientific Trust, WCAG 2.2 AA & Large-Dataset Performance
- **Global Undo / Redo & Undoable Reset:** Added a bounded 50-entry history stack (`src/utils/workspaceHistory.ts`) with rapid slider coalescing, global `Cmd/Ctrl+Z` and `Cmd/Ctrl+Shift+Z` / `Ctrl+Y` shortcuts, archival `ResetConfirmDialog`, and one-click `Undo` toast recovery after resetting or importing sessions.
- **Autosave Lifecycle Transparency:** Replaced ambiguous save badges with an explicit 5-state indicator (`Saved · local` / `Saving…` / `Unsaved` / `Settings only` / `Save failed`) in the global header, paired with `Cmd/Ctrl+S` quick `.phaselab.json` export (`schemaVersion: "1.0"`).
- **Command Palette & Categorized Shortcuts:** Added `Cmd/Ctrl+K` Command Palette (`CommandPalette.tsx`) for instant fuzzy navigation across all 5 modules, presets, and analytical actions (e.g., *Auto-Find Rouquerol Window*, *Auto-Detect Absorption Edge*, *Send All Peaks to W-H*, *Open Sample Dossier*), plus a categorized `?` keyboard shortcuts dialog (`ShortcutsDialog.tsx`).
- **Inline Validation & Scientific Caution Diagnostics:** Added `src/utils/fitDiagnostics.ts`, `<FitQualityChip />`, and `<ScientificCautionBanner />` across XRD, Raman, UV-Vis/Tauc, and BET. Range controls and numeric fields now show immediate inline `--status-error` messages instead of silently discarding invalid entries, and tabular file uploads report exact line-numbered parse failures (`Line N: expected numeric X/Y pair, found "..."`) with loading feedback for files > 150 KB.
- **WCAG 2.2 AA Accessibility Overhaul:** Darkened `--ink-muted` to `#595954` (`>= 4.5:1` across all archival surfaces), standardized high-contrast `2px solid var(--ink-primary)` `:focus-visible` rings, added `@media (prefers-reduced-motion: reduce)`, upgraded `SegmentedControl` to `role="radiogroup"` with arrow-key roving, added roving keyboard navigation to module/inspector/dock tablists, enforced `>= 24×24px` interactive targets, wired focus trapping (`useFocusTrap`) across all modals, and added dynamic `sr-only` summaries for every `ScientificPlot`.
- **Large-Dataset LTTB Performance:** Implemented display-only Largest-Triangle-Three-Buckets downsampling (`src/utils/downsample.ts`, 2,500-point cap) with subtle `display LTTB` telemetry, memoized SVG path strings, `requestAnimationFrame`-throttled pointer hover/pan handling, and O(log N) binary-search cursor snapping — preserving full raw arrays for mathematical fitting and CSV exports while rendering 50,000-point spectra smoothly.

## [v1.5.0] — Phase 5: Sample Dossier Publication Overhaul
- Created single-source-of-truth `buildSampleDossierReport(workspace, derived)` (`src/utils/dossierReport.ts`) driving on-screen rendering, Markdown copy, CSV export, and archival print/PDF output with 100% numeric parity.
- Added mixed-material provenance detection, vector `DossierFigureThumbnail` previews for all 5 pillars, Appendix A (Analytical Methods & Equations), Appendix B (Reproducibility Parameter Snapshot), and clean `@media print` stylesheet.

## [v1.4.0] — Phase 4: Chart Excellence & Publication Export
- Added collision-free label placement (`src/utils/labelLayout.ts`) for peak callouts, top-bracket shaded bands, vertical guide labels, window header badges, and multi-tier XRD reference sticks.
- Added dedicated Raman fit-residual sub-axis, rich crosshair coordinate readouts with nearest-peak snapping, keyboard data stepping (`←`/`→`, `Shift+←`/`→`), IUPAC 2015 BET isotherm classification, and publication-grade SVG/PNG/CSV exports (`src/utils/plotExport.ts`).

## [v1.3.0] — Phases 2–3: Archival Design System & Zero-Shift Layout
- Unified all chrome into semantic CSS variables (`src/index.css`, `DESIGN_SYSTEM.md`) and shared `src/components/ui/` primitives (`AppShell`, `KpiStrip`, `SplitPane`, `InspectorSection`, `PlotFrame`, `SegmentedControl`, `NumberField`, `DataTable`, `Badge`).
- Enforced 0px layout shift across all 5 modules (44px header, 68px KPI strip, docked inspector, resizable plot/analysis split pane).

## [v1.2.0] — Phases 0–1: Mathematical Audit & Single-Source-of-Truth Store
- Audited all 5 characterization pipelines (`AUDIT.md`) and centralized all derived KPIs, fits, and dossier metrics into `deriveAllWorkspaceResults` (`src/utils/derivedResults.ts`) with shared precision formatters (`src/utils/formatters.ts`) and runtime verification harness (`window.__phaselabVerify()`).
