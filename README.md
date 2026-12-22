# PhaseLab — Materials Characterization Workbench

**Live Workbench:** [https://catalyst-char-suite.vercel.app](https://catalyst-char-suite.vercel.app)

PhaseLab is a zero-backend, offline-first Progressive Web App (PWA) for quantitative materials and catalyst characterization. Every peak deconvolution, baseline correction, bandgap extrapolation, physisorption regression, and reference-pattern simulation runs **100% client-side in TypeScript**—requiring no accounts, no database, and no LLM API keys.

![PhaseLab Powder XRD Workbench](docs/screenshots/xrd.png)

---

## Five Characterization Modules

| Module | Supported Formats | Preprocessing & Models | Reference Libraries |
| :--- | :--- | :--- | :--- |
| **Powder XRD** | `.xy`, `.csv`, `.tsv`, `.txt`, Rigaku `.ras`, `.cif` | **`2θ` / `d (Å)` / `Q (Å⁻¹)`** axes & **`Lin` / `√I` / `Log₁₀`** scales, Cu / Co / Mo Kα wavelength conversion, 2θ crop & zero-offset standard calibration (`Si`, `Al₂O₃`, `LaB₆`), Savitzky-Golay smoothing, Kα₂ Rachinger stripping, **SNIP & Anchor-Spline (PCHIP)** background removal, **Precision Difference XRD v2** (Split Stack view, Displacement+Strain alignment, linear drift, exclusion zones, measured scans & exploratory COD/`.cif` simulation), Levenberg-Marquardt 1–3 peak Gaussian / Lorentzian / Pseudo-Voigt / **Split Pseudo-Voigt** fitting with $R_{wp}$, integral breadth $\beta_{\text{int}}$, residual sub-axis & CSV export, **9-scan Waterfall Stack** with right-margin labels, **Publication Figure Studio** (ACS/Nature/Elsevier physical presets, inward-tick box, vertical `(hkl)`, Bragg ticks, phase symbols, shift guides, zoom inset, X-axis breaks), Scherrer, Williamson-Hall UDM, least-squares lattice refinement, Crystallinity Index | Live Crystallography Open Database (`/api/cod`) with intensity-weighted **FOM %** & Vegard $\Delta d/d$ shift slider + offline local `.cif` structure-factor powder XRD simulator |
| **Raman Spectroscopy** | `.xy`, `.csv`, `.tsv`, RRUFF `.txt` | ModPoly iterative polynomial fluorescence baseline (deg 2–5), linear baseline, Savitzky-Golay smoothing, Levenberg-Marquardt 1–3 peak deconvolution with synchronized residual sub-axis ($I_{\text{obs}} - I_{\text{fit}}$), translucent 16% component peak fills, vertical band-center guides & inline $I_D/I_G$ / $L_a$ callout, band intensity/area ratios, Cançado carbon $L_a$ crystallite sizing | 26-phase built-in RRUFF reference library + offline custom RRUFF `.txt` spectrum ingestion & cosine similarity matching |
| **FTIR Spectroscopy** | `.xy`, `.csv`, `.tsv`, `.txt`, JCAMP-DX `.jdx` / `.dx` | `%T` ↔ Absorbance conversion ($A = -\log_{10}(\%T/100)$), reversed wavenumber axis ($4000 \to 400\text{ cm}^{-1}$) with piecewise **Silent-Region Axis Breaks** (`4000 → 2700 // 1900 → 400 cm⁻¹`), vertical `90°` band labels, linear baseline, Savitzky-Golay smoothing, local band trough/peak FWHM & integrated absorbance area, material-family functional-group assignment rules | Live NIST Chemistry WebBook proxy (`/api/nist`) + offline JCAMP-DX `.jdx`/`.dx` reference overlays |
| **UV-Vis / Tauc** | `.xy`, `.csv`, `.tsv`, `.txt` (`%R`, `R`, `Abs`, `%T`) | Kubelka-Munk transform $F(R) = (1 - R)^2 / (2R)$, 4 Tauc exponents ($n = 2, \tfrac{1}{2}, \tfrac{2}{3}, \tfrac{1}{3}$), auto-detected absorption edge, standard ($y = 0$) & Makuła two-tangent bandgap ($E_g$) extrapolation, floating **Raw DRS/Abs (nm)** or **Urbach Tail** inset, inline $E_g$ callout & drop-line, sub-bandgap Urbach tail energy ($E_u$) with $h\nu < E_g$ enforcement | Multi-sample overlay comparison & 5 built-in semiconductor/photocatalyst presets ($\text{TiO}_2$ anatase/rutile, $\text{ZnO}$, $\text{g-C}_3\text{N}_4$, $\text{BiVO}_4$) |
| **BET Physisorption** | `.xy`, `.csv`, `.tsv`, `.txt` ($P/P_0$ vs. $V_{\text{ads}}$) | IUPAC 2015 isotherm & hysteresis classification (Types I–VI, H1–H5) with filled adsorption (`●`) / hollow desorption (`○`) publication markers, floating **BJH Pore Distribution** or **BET Linear** inset & textural summary box, ISO-9277 4-criterion Rouquerol consistency validator & auto-window finder, OLS BET linear regression ($S_{\text{BET}}, C, V_m$), Harkins-Jura $t$-Plot ($S_{\text{ext}}, V_{\text{micro}}$ with detection-limit guard), BJH mesopore distribution ($2\text{–}50\text{ nm}$) | Multi-isotherm comparison & 4 built-in mesoporous/microporous presets (SBA-15, ZSM-5, $\gamma\text{-Al}_2\text{O}_3$, non-porous carbon) |

---

## Workbench Features & Ergonomics

- **Single-Source-of-Truth Derived Store:** Every KPI strip, plot annotation, data table, export, and Sample Dossier section reads from one centralized `deriveAllWorkspaceResults` state pipeline—guaranteeing exact digit-for-digit numerical parity across views.
- **Interactive Publication Plotting:** Directly drag fit-window handles on the canvas, pan and scroll-zoom, snap hover crosshairs with dual physical units ($2\theta \leftrightarrow d\text{-spacing}$, $h\nu \leftrightarrow \lambda$), step through data points or peaks via `←` / `→` (`Shift` for peaks), and press `R` to reset zoom.
- **50,000-Point LTTB Display Optimization:** Automatically activates Largest-Triangle-Three-Buckets downsampling (`2,500` vertices) for display rendering on high-resolution synchrotron datasets while keeping 100% full-resolution arrays for all numerical fitting and regression math.
- **Desktop Instrument Ergonomics:** Global bounded 50-entry Undo/Redo (`Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`), fuzzy Command Palette (`Cmd/Ctrl+K`), keyboard shortcut reference (`?`), drag-and-drop smart file router anywhere on the canvas, and portable `.phaselab.json` (`schemaVersion: "1.0"`) session save/restore.
- **Cross-Module Publication Figure Studio & Sample Dossier Figure Pack:** Every module features 1-click **`Pub Mode`**, **`Figure Style`** journal presets (`ACS Single/Double`, `Nature`, `Elsevier`, `Poster`), **`Sync All 5 Tabs`**, **`Auto-Label (a)–(e)`**, 300 DPI PNG, **600 DPI Journal PNG** (exact physical pixel matrix), physically sized vector SVG (`in`/`mm`), and processed CSV exports. Compile all 5 characterization modules into a unified **Sample Characterization Dossier** with one-click **`Figure Pack`** batch export (all 5 panels in SVG or 600 DPI PNG), mixed-material provenance notices, Markdown copy, CSV export, and `@media print` PDF layout.
- **Installable Offline-First PWA:** Ships with a versioned Service Worker (`phaselab-static-v1.4.0`) that caches the application shell and static assets for offline lab use while keeping `/api/*` proxies strictly network-only with graceful offline fallback messaging.

---

## Module Gallery

| Raman Spectroscopy (ModPoly + Residual Sub-Axis) | FTIR Spectroscopy (Silica Band Assignments) |
| :---: | :---: |
| ![Raman Spectroscopy Module](docs/screenshots/raman.png) | ![FTIR Spectroscopy Module](docs/screenshots/ftir.png) |

| UV-Vis / Tauc & Sub-Bandgap Urbach Tail | BET Physisorption (IUPAC 2015 + ISO-9277 Rouquerol) |
| :---: | :---: |
| ![UV-Vis and Tauc Module](docs/screenshots/tauc.png) | ![BET Physisorption Module](docs/screenshots/bet.png) |

### Print-Ready Sample Characterization Dossier

![Sample Characterization Dossier Modal](docs/screenshots/dossier.png)

---

## Scientific Models & Verification

### Implemented Core Equations

- **Bragg & Scherrer (XRD):** $d = \lambda / (2\sin\theta)$, $D = K\lambda / (\beta_{\text{corr}}\cos\theta)$ with Gaussian ($\beta_{\text{corr}} = \sqrt{\beta_{\text{obs}}^2 - \beta_i^2}$) or Cauchy ($\beta_{\text{corr}} = \beta_{\text{obs}} - \beta_i$) instrumental broadening correction, and Williamson-Hall $\beta_{\text{corr}}\cos\theta = K\lambda / D + 4\varepsilon\sin\theta$.
- **Multi-Peak Profile Fitting (XRD & Raman):** Levenberg-Marquardt nonlinear least-squares optimization of Gaussian, Lorentzian, and Pseudo-Voigt profiles ($\eta L + (1-\eta) G$).
- **Cançado Nanographite Crystallite Size (Raman):** $L_a\text{ (nm)} = (2.4 \times 10^{-10})\,\lambda_L^4\,(I_D / I_G)^{-1}$.
- **Kubelka-Munk, Tauc & Urbach (UV-Vis):** $F(R) = (1-R)^2/(2R)$, $(F(R)h\nu)^n = A(h\nu - E_g)$, and $\ln F(R) = \ln F_0 + h\nu / E_u$ strictly constrained to $h\nu < E_g$.
- **BET, Harkins-Jura & BJH (Physisorption):** $\frac{1}{V(P_0/P - 1)} = \frac{C - 1}{V_m C}(P/P_0) + \frac{1}{V_m C}$ validated against all 4 ISO-9277 Rouquerol criteria, Harkins-Jura thickness $t = [13.99 / (0.034 - \log_{10}(P/P_0))]^{1/2}$, and Kelvin/BJH mesopore distribution ($2\text{–}50\text{ nm}$).

### Verified Quality Gates (v1.4.0)

| Verification Gate | Verified Result |
| :--- | :--- |
| **Numerical & Utility Unit Tests** (`npm test`) | **110 / 110 passing** (`0` failures) |
| **Cross-Module Numeric Parity** (`window.__phaselabVerify()`) | **67 / 67 passing** across all 5 tabs & Sample Dossier |
| **Accessibility Audit (`axe-core` WCAG 2.2 AA)** | **0 violations** (0 critical, 0 serious, 0 moderate, 0 minor) across all 5 tabs & modals |
| **Built-In Preset Smoke Test** | **20 / 20 presets** verified across all modules with `0` console/page errors |
| **50,000-Point LTTB Downsampling Benchmark** | **4.18 ms** (`50,000 → 2,500` vertices; budget `< 50 ms`) |

Additional engineering documentation:
- [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) — Semantic archival tokens, typography scale, layout geometry, and WCAG 2.2 AA contrast table
- [`AUDIT.md`](AUDIT.md) — Complete data-flow map and P0/P1/P2 scientific audit log
- [`CHANGELOG.md`](CHANGELOG.md) — Chronological engineering milestones through v1.4.0

---

## Tech Stack & Local Development

- **Frontend:** React 19, TypeScript 5.8, Vite 8, Tailwind CSS v4, Lucide Icons
- **Testing & QA:** Node built-in test runner (`node:test`) via `tsx`, `axe-core` WCAG 2.2 AA auditing, Playwright headless verification
- **Optional Live Search Proxies:** Stateless Vercel Serverless Functions (`api/cod.js` for Crystallography Open Database CIF lookup and `api/nist.js` for NIST Chemistry WebBook JCAMP-DX retrieval)

### Running Locally

```bash
# Install dependencies
npm install

# Start development server (http://localhost:3000)
npm run dev

# Run all 110 mathematical, parser, and workspace unit tests
npm test

# Type-check and build production bundle
npm run lint
npm run build
```

### Vercel Deployment Notes

Deploy directly to Vercel with zero environment variables required. The static SPA bundle is served from `dist/`, `vercel.json` sets `Cache-Control: no-cache, must-revalidate` for `/sw.js` and `/manifest.webmanifest`, and the two serverless proxies in `api/cod.js` and `api/nist.js` automatically mount at `/api/cod` and `/api/nist` to bypass upstream CORS restrictions.

---

## Roadmap (v2.0)

- **Cloud Accounts & Multi-Sample Workspace Sync:** Optional authenticated workspaces for organizing catalyst series, calcination temperatures, and multi-sample batch dossiers across devices.
- **Shareable Read-Only Dossier URLs:** Immutable permalink snapshots so collaborators and journal reviewers can inspect interactive plots and fit residuals directly in the browser.
- **Bulk-Indexed RRUFF & COD Offline Packs:** Optional downloadable WebAssembly/IndexedDB mineral and catalyst spectral packs plus Web Worker offloading for >100k-point preprocessing.
