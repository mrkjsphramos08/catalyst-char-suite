# PhaseLab Codebase Audit — Scientific Integrity & Data-Flow Architecture

**Audit Scope:** All 5 characterization modules (`XRD`, `Raman`, `FTIR`, `UV-Vis / Tauc`, `BET Physisorption`), shared workspace state (`WorkspaceContext.tsx`, `workspace.ts`), and `SampleDossierModal.tsx`.  
**Baseline Measurement Date:** 2026-12-15 (pre-Phase 1 refactor).

---

## 1. Data-Flow Map

Currently, **every module computes its math twice in parallel** — once inside its React component (`useMemo` hooks) and once inside `src/utils/workspace.ts` (`compute*KpisFromState`) during hydration/export, with React `useEffect(() => publish*Kpis(...))` asynchronously synchronizing partial KPI snapshots back to `WorkspaceContext` after render.

| Module | Math / Analysis Engine (`src/math/*`) | UI Component Computation (`src/modules/*`) | KPI / Dossier Computation (`src/utils/workspace.ts` & `SampleDossierModal.tsx`) | Chart Annotations & Tables |
| :--- | :--- | :--- | :--- | :--- |
| **XRD** | `src/math/xrd.ts`: `convertPatternWavelength`, `applySavitzkyGolaySmoothing`, `stripKAlpha2Rachinger`, `subtractPiecewiseLinearBaseline`, `analyzePeakWindow` (`:400`), `deconvolveXrdWindow`, `detectXrdPeaks` (`:895`), `computeCrystallinityIndex`, `computeWilliamsonHall`, `refineLatticeParameters`, `computePeakRatio` | `src/modules/XrdModule.tsx`: `processedDatasets` (`:218`), `peakAnalysis` (`:287`), `deconvolution` (`:303`), `detectedPeaks` (`:323`), `crystallinity` (`:344`), `whResult` (`:360`), `latticeRefinement` (`:370`), `kpiItems` (`:944–989`), `publishXrdKpis` (`:907–942`) | `src/utils/workspace.ts`: `computeXrdKpisFromState` (`:512–563`) independently re-runs preprocessing, `analyzePeakWindow`, `computeCrystallinityIndex`, `computeWilliamsonHall`, `refineLatticeParameters`; `buildDossierRows` (`:1203–1294`) formats via private `fmt()` (`:1191`) | Main plot `2θ₀` annotation (`XrdModule.tsx:2031`), Deconvolution table (`:1431–1493`), Detected Reflections table (`:1526–1575`), Peak Ratio (`:1580–1650`), W-H table/summary (`:1710–1810`), `LatticeRefinementCard.tsx` (`:33–39`, `:109–212`) |
| **Raman** | `src/math/raman.ts`: `preprocessRamanSpectrum`, `detectRamanPeaks`, `deconvolveRamanWindow`, `computeRamanBandRatio`, `computeCancadoLaNm`; `src/math/rruff.ts`: `rankRruffReferences` | `src/modules/RamanModule.tsx`: `processedSlots`, `detectedPeaks`, `deconv`, `bandRatio`, `rruffMatches`, `kpiItems` (`:636–685`), `publishRamanKpis` | `src/utils/workspace.ts`: `computeRamanKpisFromState` (`:565–637`) independently re-runs preprocessing, peak detection, deconvolution, band ratio, and RRUFF ranking (without user `customLibrary`!); `buildDossierRows` (`:1296–1354`) | Main plot center annotation (`RamanModule.tsx:1399`), Deconvolution table (`:1060–1129`), Band Ratio & Cançado card (`:1138–1220`), Detected Peaks table (`:1234–1287`) |
| **FTIR** | `src/math/ftir.ts`: `preprocessFtirSpectrum`, `detectFtirBands`, `analyzeFtirBandWindow`, `suggestFtirFunctionalGroup` (`:116–137`), `FTIR_FUNCTIONAL_GROUPS` (`:61–114`) | `src/modules/FtirModule.tsx`: `processedSlots` (`:81`), `detectedBands` (`:124`), `bandAnalysis` (`:135`), `kpiItems` (`:423–465`), `publishFtirKpis` (`:396–421`) | `src/utils/workspace.ts`: `computeFtirKpisFromState` (`:639–684`) re-runs preprocessing, band detection, and band window integration; `buildDossierRows` (`:1356–1406`) | Main plot band center annotation (`FtirModule.tsx:1002`), Functional-group overlay library (`:764–797`), Detected Bands table (`:823–886`) |
| **UV-Vis / Tauc** | `src/math/tauc.ts`: `analyzeTaucPlot`, `analyzeUrbachTail` (`:609`), `suggestUrbachWindow` (`:595`), `autoDetectTaucEdge` | `src/modules/TaucModule.tsx`: `analysis` (`:117`), `urbach` (`:127`), `comparisonAnalyses` (`:142`), `kpiItems` (`:502–537`), `publishTaucKpis` (`:478–500`) | `src/utils/workspace.ts`: `computeTaucKpisFromState` (`:686–720`) re-runs `analyzeTaucPlot` & `analyzeUrbachTail`; `buildDossierRows` (`:1408–1466`) | Tauc tangent legend & `Eg` annotation (`TaucModule.tsx:325`, `:456`), Urbach plot (`:920–960`), Comparison table (`:979–1045`) |
| **BET** | `src/math/bet.ts`: `analyzeBetIsotherm`, `classifyIupacIsotherm`, `analyzeTPlot` (`:638`), `computeBjhDistribution`, `findOptimalRouquerolWindow` | `src/modules/BetModule.tsx`: `analysis` (`:103`), `iupac` (`:108`), `tPlot` (`:113`), `bjh` (`:118`), `comparisonMetrics` (`:130`), `kpiItems` (`:435–489`), `publishBetKpis` (`:408–433`) | `src/utils/workspace.ts`: `computeBetKpisFromState` (`:722–777`) re-runs BET, IUPAC, t-Plot, and BJH; `buildDossierRows` (`:1468–1551`) | BET linear fit legend (`BetModule.tsx:329`), Regression card (`:824–849`), Rouquerol checklist (`:523–556`), t-Plot bar & legend (`:356`, `:903–927`), BJH bar & guide (`:995–1038`), Comparison table (`:1066–1142`) |
| **Sample Dossier** | — | `src/components/SampleDossierModal.tsx`: reads `kpis` from `useWorkspace()` (`:22`) and calls `buildDossierRows(kpis)` (`:36`), `formatDossierMarkdown`, `formatDossierCsv` | `src/utils/workspace.ts`: `buildDossierRows` (`:1196–1552`), `formatDossierMarkdown` (`:1554–1592`), `formatDossierCsv` (`:1594–1632`) | Modal table (`SampleDossierModal.tsx:222–288`), Markdown copy, CSV download, print view |

---

## 2. Discrepancy Log

### P0 — Scientific Integrity & Numeric Trustworthiness Defects

1. **Duplicate Computation Split & Asynchronous KPI Publishing (Root Cause of Drift)**
   - **Locations:** `src/utils/workspace.ts:512–777`, `src/context/WorkspaceContext.tsx:48–178`, `src/modules/XrdModule.tsx:907–942`, `src/modules/RamanModule.tsx`, `src/modules/FtirModule.tsx:396–421`, `src/modules/TaucModule.tsx:478–500`, `src/modules/BetModule.tsx:408–433`.
   - **Defect:** Every module runs its own local `useMemo` computations and pushes partial numeric summaries into `WorkspaceContext` via `useEffect`, while `workspace.ts` maintains a second parallel copy (`compute*KpisFromState`) that can drift (for example, `computeRamanKpisFromState` ignores `customLibrary` stored in `RamanModule` local state, and `XrdKpis` omits `fwhmObsDeg`, `fwhmCorrDeg`, and `fitRSquared`).
   - **Impact:** Values shown in a module's KPI strip, bottom dock, and Sample Dossier are computed and formatted in 3+ disconnected places.

2. **BET `R²` Rounded Up to `1.0000` (False Perfection & Internal Contradiction)**
   - **Locations:** `src/modules/BetModule.tsx:440–442` (KPI uses `.toFixed(4)`), `src/modules/BetModule.tsx:554` (Rouquerol uses `.toFixed(5)`), `src/modules/BetModule.tsx:840` (Regression card uses `.toFixed(5)`), `src/modules/BetModule.tsx:329` (Plot legend uses `formatNum(..., 5)`), `src/modules/BetModule.tsx:925` (t-Plot uses `.toFixed(4)`).
   - **Measured Values (Before):**
     - `SBA-15 Silica`: exact `R² = 0.9999591` → KPI displays **`R² = 1.0000`** while Regression card & Rouquerol display **`0.99996`**.
     - `Commercial SiO₂`: exact `R² = 0.9999636` → KPI displays **`R² = 1.0000`** while Regression card displays **`0.99996`**.
     - `Activated Carbon`: exact `R² = 0.9999981` → **even `.toFixed(5)` rounds to `1.00000`**!
   - **Fix Required:** Centralized `formatR2(r2)` that NEVER rounds `r2 < 1` up to `1.0000` / `1.00000` (`>= 0.9999` → 5 decimals, `>= 0.999995` → 6 decimals / capped below 1 unless `1 - r2 < 1e-9`).

3. **BET Contradictory `S_micro > 0` with `V_micro = 0.000 cm³/g` & Precision Drift**
   - **Locations:** `src/math/bet.ts:670–673`, `src/modules/BetModule.tsx:446–458` (`.toFixed(0)` in KPI), `src/modules/BetModule.tsx:907,921` (`.toFixed(1)` in t-Plot bar), `src/utils/workspace.ts:1495–1537` (`.toFixed(1)` for `S_ext/S_micro`, `.toFixed(2)` for `Avg / BJH Peak Pore` vs `.toFixed(1)` in `BetModule.tsx:473–474`).
   - **Measured Values (Before):**
     - `SBA-15 Silica` (pure mesoporous, negative Harkins-Jura intercept `-0.7717`): `V_micro = 0.000 cm³/g`, yet `S_micro = S_BET − S_ext = 299.46 − 297.05 = 2.41 m²/g`. KPI shows `297 / 2 m²/g` beside `V_micro = 0.000 cm³/g`; t-Plot bar shows `297.1 / 2.4 m²/g`; Dossier shows `297.1 / 2.4 m²/g`.
     - `Layered Oxide`: `V_micro = 0.00001 cm³/g`, yet `S_micro = 0.65 m²/g`.
     - `Commercial SiO₂`: `V_micro = 0.00044 cm³/g`, yet `S_micro = 9.09 m²/g`.
   - **Fix Required:** When `V_micro < 0.002 cm³/g`, flag `isMicroporeNegligible = true`, report `S_micro = 0 m²/g (negligible)` consistently across KPI strip, t-Plot summary bar, comparison table, and Dossier, clamp `S_ext` cleanly against `S_BET`, and align decimal precision everywhere.

4. **FTIR Context-Blind Functional-Group Assignments (Misassigns Pure Silica Bands)**
   - **Locations:** `src/math/ftir.ts:61–137`, `src/modules/FtirModule.tsx:124–143, 455–464, 842–879`, `src/utils/workspace.ts:639–684, 1372–1406`.
   - **Measured Values (Before) on `Hydroxylated Silica (SiO₂)`:**
     - `1096 cm⁻¹` → labeled `C–O / Si–O–Si` (implies organic `C–O` in pure `SiO₂`; should be `Si–O–Si asym. stretch`)
     - `1628 cm⁻¹` → labeled `C=C / H₂O` (implies alkene `C=C`; should be `H–O–H bend (adsorbed H₂O)`)
     - `468 cm⁻¹` → labeled `M–O` (implies transition metal oxide; should be `Si–O–Si rock / bend`)
     - `3428 cm⁻¹` → labeled `O–H` (under Silica should be `O–H stretch (silanol / H₂O)`)
     - `804 cm⁻¹` → labeled `Si–O–Si sym.` (under Silica should be `Si–O–Si sym. stretch`)
   - **Fix Required:** Add persistent `materialFamily` selector (`Auto / General`, `Silica / Silicates`, `Transition-Metal Oxides`, `Carbon / Organics`, `Carbonates / Hydroxides`) defaulting cleanly per preset (`silica-sio2` → `silica`, `co3o4-spinel-ftir` → `oxides`, `graphene-oxide-go` → `carbon`) and wire it into `detectFtirBands`, `analyzeFtirBandWindow`, and `DerivedFtirResults` so KPI, Detected Bands table, and Dossier match identically.

5. **UV-Vis / Tauc Urbach Window Extends Above `Eg` & Hardcoded `ln(α)` Subtitle Contradiction**
   - **Locations:**
     - `src/data/presets.ts`: `tio2` preset has `defaultUrbachWindowEv: [2.94, 3.18]` while computed `Eg = 3.1670 eV` (`3.18 >= 3.1670`, violates `hν < Eg`!). `g-c3n4` preset has `defaultUrbachWindowEv: [2.42, 2.68]` while computed `Eg = 2.6694 eV` (`2.68 >= 2.6694`!).
     - `src/math/tauc.ts:595` (`suggestUrbachWindow`): sets `hi = bandGapEv - 0.02`, `lo = hi - 0.24` instead of `[Eg - 0.30, Eg - 0.05]`.
     - `src/math/tauc.ts:609` (`analyzeUrbachTail`): no check for `urbachMaxEv >= bandGapEv`; silently accepts windows extending into/above the band gap while UI header (`TaucModule.tsx:858`) claims `Urbach Window (hν < Eg)`.
     - `src/modules/TaucModule.tsx:922`: hardcodes `subtitle={`${activeName} · ln(α) vs. hν · Eu = (1 / slope) × 1000`}` even in diffuse reflectance (`%R`/`R`) modes where legend (`:412`) and Y-axis (`:927`) display `ln(F(R))`, and in absorbance/`%T` modes where legend & Y-axis display `ln(A)`!
   - **Fix Required:** Pass `bandGapEv` into `analyzeUrbachTail` to flag `exceedsBandGap` with an inline warning (`Window extends at or above Eg`), update `suggestUrbachWindow` to `[Eg - 0.30, Eg - 0.05]`, update `tio2` and `g-c3n4` preset default Urbach windows strictly below `Eg`, and derive Urbach subtitle/legend/Y-axis from one shared optical quantity label (`ln(F(R))` vs `ln(A)`).

6. **XRD Unlabeled FWHM Discrepancy Between Active Peak Fit & Detected Reflections Table, Plus Missing Dossier Fields**
   - **Locations:** `src/modules/XrdModule.tsx:964` (`Observed FWHM (β_obs)`), `src/modules/XrdModule.tsx:1533` (`FWHM (°)`), `src/math/xrd.ts:400` vs `:895`, `src/utils/workspace.ts:1224–1294`.
   - **Measured Values (Before) on default `LiCoO₂` (`18.92°`):**
     - Active Peak Fit Window `[17.40°, 20.40°]`: `β_obs = 0.245°`, `β_corr = 0.232°`, `D = 34.8 nm`, `R² = 0.9993`.
     - Detected Reflections auto-window `[18.25°, 19.60°]`: `FWHM = 0.238°`, `β_corr = 0.225°`, `D = 35.9 nm`.
     - Both were unlabeled `FWHM` with no distinction between active profile fit (`Fit FWHM`) and quick auto-window estimate (`Est. FWHM`), and Sample Dossier omitted `β_obs` / `β_corr` / `Fit R²` altogether.
   - **Fix Required:** Label active KPI `Fit FWHM (β_obs)` and Detected Reflections header `Est. FWHM (°)` with explanatory tooltip; publish `fwhmObsDeg`, `fwhmCorrDeg`, and `fitRSquared` into `DerivedXrdResults` / `XrdKpis` and display them identically in KPI strip, Peak Fit, and Sample Dossier.

---

### P1 — Precision, Formatting & Negative-Sign Inconsistencies

1. **Fragmented Number Formatting Helpers & ASCII Minus (`-`) Instead of True Unicode Minus (`−`)**
   - `src/utils/workspace.ts:1191` defines a private `fmt(val, digits)` helper.
   - `src/math/regression.ts:141` defines `formatNum(value, digits, fallback)`.
   - `src/components/LatticeRefinementCard.tsx:33–39` defines a private `formatParamWithError` using ASCII `-` and `.toFixed(4)`.
   - All 5 module JSX files call `.toFixed(...)` directly in 70+ places (e.g., `TaucModule.tsx:1000,1033`, `BetModule.tsx:441,449,473,828,840,907,921,925,999,1013,1086–1137`, `XrdModule.tsx:961,970,1444,1478–1486,1557–1566,1743–1803`, `RamanModule.tsx:653,1074,1113–1122,1210,1272–1277`, `FtirModule.tsx:860–865`).
   - Negative deltas (e.g., `TaucModule.tsx:1033` `ΔEg`, `LatticeRefinementCard.tsx:200` `Δ2θ`, `XrdModule.tsx:1778` microstrain `ε`) render ASCII hyphen `-` instead of typographic Unicode minus `−` (`\u2212`).

2. **Cross-View Decimal Precision Drift**
   - **Tauc `Eg`:** KPI strip (`TaucModule.tsx:505`) and Dossier (`workspace.ts:1438`) format `Eg` to 2 decimals (`3.17 eV`), whereas Sample Comparison table (`TaucModule.tsx:1000,1030`) formats to 3 decimals (`3.167 eV`).
   - **BET `S_ext / S_micro`:** KPI (`BetModule.tsx:449–450`) rounds to 0 decimals (`297 / 2`), whereas t-Plot bar (`:907,921`), Comparison table (`:1089`), and Dossier (`workspace.ts:1514`) round to 1 decimal (`297.1 / 2.4`).
   - **BET `D_avg / D_peak`:** KPI (`BetModule.tsx:473–474`) rounds to 1 decimal (`9.8 / 6.1 nm`), whereas BJH bar (`:999,1013`), Comparison table (`:1103`), and Dossier (`workspace.ts:1534`) round to 2 decimals (`9.84 / 6.13 nm`).
   - **Raman Dossier Gaps:** `RamanKpis` computes `dominantFwhmCm`, `fitRSquared`, and `bandRatioArea`, yet `buildDossierRows` (`workspace.ts:1296–1354`) omits `dominantFwhmCm` and `fitRSquared` and omits `customLibrary` matches computed in `RamanModule.tsx`.

3. **BET `R²` Omitted from `BetKpis` & Sample Dossier**
   - `BetKpis` (`workspace.ts:109–123`) did not store `rSquared` or `isMicroporeNegligible`, preventing Sample Dossier from reporting BET linearity `R²` alongside `S_BET` and `C`.

---

### P2 — Structural & Module-Chrome Notes (Deferred to Phase 2)

1. **Hard-Coded Hex Tokens Repeated Across Modules:** `#141413`, `#575753`, `#8A8A84`, `#E4E4E0`, `#D4D4CE`, `#FAFAF9`, `#18181B`, `#1E3A5F`, `#C81E1E`, `#0F766E`, `#B45309`, `#6D28D9` are inlined across `XrdModule.tsx`, `RamanModule.tsx`, `FtirModule.tsx`, `TaucModule.tsx`, `BetModule.tsx`, `LatticeRefinementCard.tsx`, and `SampleDossierModal.tsx`.
2. **Table Header Typography Divergence:** `XrdModule.tsx:1455,1528`, `TaucModule.tsx:981`, `BetModule.tsx:1068` use mixed-case `text-[10.5px] tracking-[0.02em] text-[#575753]`, whereas `RamanModule.tsx:1244`, `FtirModule.tsx:825`, and `LatticeRefinementCard.tsx:178` use `text-[10px] uppercase tracking-wider text-[#8A8A84]`.
3. **Dock Empty States & Card Borders:** `RamanModule.tsx:1234` and `FtirModule.tsx:811` wrap tables in bordered cards inside padded dock tabs, while `XrdModule.tsx:1428` uses `flush: true` edge-to-edge tables.
*(All P2 styling/chrome items are intentionally untouched during Phase 1 per instructions.)*

---

## 3. Phase 1 Refactor Plan

1. **Create `src/utils/formatters.ts`** — Central scientific formatting utilities (`formatFixed`, `formatSigFigs`, `formatR2`, `formatUncertainty`, `formatSignedDelta`) with true Unicode minus (`−`, `\u2212`) and strict `R² < 1` rounding guard.
2. **Patch P0 Math Edge Cases (preserving core numerical algorithms):**
   - `src/math/ftir.ts`: Add `FtirMaterialFamily` (`'auto' | 'silica' | 'oxides' | 'carbon' | 'carbonates'`), preset defaults, and material-aware `suggestFtirFunctionalGroup(wn, family)`.
   - `src/math/bet.ts`: Add `MICROPORE_VOLUME_DETECTION_LIMIT = 0.002` cm³/g, `isMicroporeNegligible`, and consistent `S_micro = 0` / clamped `S_ext` when `V_micro < 0.002`.
   - `src/math/tauc.ts` & `src/data/presets.ts`: Update `suggestUrbachWindow` to `[Eg - 0.30, Eg - 0.05]`, validate `urbachMax >= Eg` in `analyzeUrbachTail` (`exceedsBandGap` warning), and ensure all 5 `TAUC_PRESETS` default Urbach windows are strictly `< Eg`.
3. **Create `src/utils/derivedResults.ts`** — Pure single-source-of-truth selectors (`deriveXrdResults`, `deriveRamanResults`, `deriveFtirResults`, `deriveTaucResults`, `deriveBetResults`, `deriveAllWorkspaceResults`) producing full analysis objects, canonical `kpis`, and pre-formatted display strings.
4. **Refactor `src/context/WorkspaceContext.tsx`, `src/utils/workspace.ts`, and `src/components/SampleDossierModal.tsx`:**
   - Compute `derived` via memoized per-module selectors inside `WorkspaceProvider`; derive `kpis` directly from `derived` (eliminating `publish*Kpis` effects and duplicate `compute*KpisFromState` implementations).
   - Lift `customRamanLibrary` into `WorkspaceContext` so Raman RRUFF matching is unified between `RamanModule` and Dossier.
   - Add `materialFamily` to `FtirWorkspaceState` with backwards-compatible hydration.
   - Route all `buildDossierRows` values through `src/utils/formatters.ts` and `derived` display strings.
5. **Refactor all 5 modules (`XrdModule`, `RamanModule`, `FtirModule`, `TaucModule`, `BetModule`) & `LatticeRefinementCard`:**
   - Consume `derived.<module>` exclusively (zero duplicate `useMemo` math pipelines, zero `publish*Kpis` calls).
   - Apply all P0 UI fixes (XRD `Fit FWHM` vs `Est. FWHM`, FTIR `Material Family` selector, BET `formatR2` + negligible micropore indicator, Tauc Urbach validation warning + dynamic `ln(F(R))` / `ln(A)` subtitle).
6. **Create `src/utils/integrityCheck.ts` & `src/utils/integrity.test.ts`:**
   - Export `verifyWorkspaceIntegrity(modules, customRamanLibrary)` asserting `tabDisplayValue === dossierDisplayValue` for every shared parameter, `formatR2(r2 < 1)` never returning `"1.0000"`, BET `V_micro < 0.002` never reporting `S_micro > 0`, and Tauc Urbach window validation.
   - Attach `window.__phaselabVerify` in `WorkspaceContext` for runtime console/Playwright verification.
