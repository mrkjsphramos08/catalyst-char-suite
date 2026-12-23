/**
 * Standalone multi-panel Publication Figure Pack generator for Sample Dossier.
 *
 * Produces journal-ready standalone vector SVGs (with physical mm/in attributes)
 * and 600 DPI PNGs for all 5 characterization modules (XRD, Raman, FTIR, UV-Vis/Tauc, BET)
 * directly from the single-source-of-truth derived workspace state + each module's active
 * ModuleFigureStyle, without requiring all 5 module tabs to be mounted simultaneously.
 */

import type { Point2D } from '../math/regression';
import { TAUC_TRANSITIONS } from '../math/tauc';
import {
  ALL_FIGURE_MODULES,
  createBrokenAxisMapper,
  createDefaultModuleFigureStyle,
  getJournalExportDimensions,
  getPaletteStroke,
  resolveFigureTypography,
  type AllModuleFigureStyles,
  type FigureModuleId,
  type JournalPresetId,
  type ModuleFigureStyle,
} from './figureStyle';
import { renderSvgToPngBlob } from './plotExport';
import type { DerivedWorkspaceResults } from './derivedResults';
import type { WorkspaceModulesState } from './workspace';

const PANEL_LETTERS: Record<FigureModuleId, string> = {
  xrd: 'a',
  raman: 'b',
  ftir: 'c',
  tauc: 'd',
  bet: 'e',
};

const MODULE_SLUGS: Record<FigureModuleId, string> = {
  xrd: 'xrd',
  raman: 'raman',
  ftir: 'ftir',
  tauc: 'tauc',
  bet: 'bet',
};

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [min || 0];
  const rawStep = (max - min) / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let niceStep = mag;
  if (norm >= 7.5) niceStep = 10 * mag;
  else if (norm >= 3.5) niceStep = 5 * mag;
  else if (norm >= 1.5) niceStep = 2 * mag;
  const start = Math.ceil((min - 1e-9) / niceStep) * niceStep;
  const ticks: number[] = [];
  for (let v = start; v <= max + 1e-9 && ticks.length < 12; v += niceStep) {
    ticks.push(Number(v.toPrecision(6)));
  }
  return ticks.length >= 2 ? ticks : [min, max];
}

function fmtTick(v: number, span: number): string {
  if (Math.abs(v) < 1e-12) return '0';
  if (span >= 100) return String(Math.round(v));
  if (span >= 10) return v.toFixed(1).replace(/\.0$/, '');
  if (span >= 1) return v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return v.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

interface PackSeries {
  label: string;
  points: Point2D[];
  color: string;
  strokeWidth?: number;
  dashed?: boolean;
  dashArray?: string;
  areaFillOpacity?: number;
  baselineY?: number;
  markers?: 'filled' | 'hollow' | 'none';
  markerRadius?: number;
}

interface PackInsetSpec {
  title: string;
  xLabel: string;
  yLabel: string;
  corner: 'top-left' | 'top-right' | 'bottom-right';
  series: PackSeries[];
  xScale?: 'linear' | 'log';
}

interface PackFigureSpec {
  title: string;
  xLabel: string;
  yLabel: string;
  series: PackSeries[];
  reverseX?: boolean;
  xDomain?: [number, number];
  yDomain?: [number, number];
  guides?: Array<{ axis: 'x' | 'y'; value: number; color: string; dashed?: boolean }>;
  callout?: { title?: string; lines: string[]; corner: 'top-left' | 'top-right' | 'bottom-right' };
  inset?: PackInsetSpec;
}

function buildModuleSpec(
  moduleId: FigureModuleId,
  modules: WorkspaceModulesState,
  derived: DerivedWorkspaceResults,
  style: ModuleFigureStyle
): PackFigureSpec {
  const pal0 = getPaletteStroke(style.palette, 0);
  const pal1 = getPaletteStroke(style.palette, 1);
  const pal2 = getPaletteStroke(style.palette, 2);
  const strokeW = style.strokeWidth || 1.5;

  if (moduleId === 'xrd') {
    const xrd = derived.xrd;
    const series: PackSeries[] = xrd.processedSlots
      .filter((s) => s.visible && s.displayPts.length > 1)
      .map((s, idx) => {
        const pal = getPaletteStroke(style.palette, idx);
        return {
          label: s.slot.label,
          points: s.displayPts,
          color: pal.color,
          strokeWidth: strokeW,
          dashArray: pal.dashArray,
          areaFillOpacity: style.waterfallAreaFill ? 0.12 : undefined,
        };
      });
    if (modules.xrd.showPeakFitOverlay !== false) {
      if (modules.xrd.deconvPeakCount > 1 && xrd.deconvolution?.valid) {
        series.push({
          label: `Composite (${modules.xrd.deconvPeakCount}-Peak Fit)`,
          points: xrd.deconvolution.compositeCurve,
          color: style.palette === 'grayscale' ? '#000000' : '#C81E1E',
          strokeWidth: 1.7,
          dashArray: style.palette === 'grayscale' ? '5 3' : undefined,
        });
      } else if (xrd.peakAnalysis.valid && xrd.peakAnalysis.fittedCurve.length > 1) {
        const profileLabel =
          modules.xrd.profileModel === 'gaussian'
            ? 'Gaussian'
            : modules.xrd.profileModel === 'lorentzian'
            ? 'Lorentzian'
            : modules.xrd.profileModel === 'split-pseudo-voigt'
            ? `Split P-Voigt (η=${modules.xrd.eta.toFixed(2)})`
            : `P-Voigt (η=${modules.xrd.eta.toFixed(2)})`;
        series.push({
          label: `${profileLabel} Fit`,
          points: xrd.peakAnalysis.fittedCurve,
          color: style.palette === 'grayscale' ? '#000000' : '#C81E1E',
          strokeWidth: 1.7,
          dashArray: style.palette === 'grayscale' ? '5 3' : undefined,
        });
      }
    }
    return {
      title: `XRD — ${xrd.primarySlot.label}`,
      xLabel: '2θ (°)',
      yLabel: style.hideYNumbers ? 'Intensity (a.u.)' : xrd.yAxisLabel,
      series,
    };
  }

  if (moduleId === 'raman') {
    const raman = derived.raman;
    const series: PackSeries[] = raman.processedSlots.map((item, idx) => {
      const pal = getPaletteStroke(style.palette, idx);
      return {
        label: item.slot.label,
        points: item.displayPts,
        color: pal.color,
        strokeWidth: strokeW,
        dashArray: pal.dashArray,
      };
    });
    if (raman.deconv.valid) {
      const localBaseY =
        raman.deconv.baselineCurve.length > 0
          ? Math.min(...raman.deconv.baselineCurve.map((p) => p.y))
          : 0;
      if (raman.deconv.peakCount > 1) {
        raman.deconv.components.forEach((comp, idx) => {
          const pal = getPaletteStroke(style.palette, idx + 1);
          series.push({
            label: `Band ${comp.index} (${comp.shift0.toFixed(0)} cm⁻¹)`,
            points: comp.curve,
            color: pal.color,
            strokeWidth: 1.25,
            dashed: !style.ramanComponentFills,
            baselineY: style.ramanComponentFills ? localBaseY : undefined,
            areaFillOpacity: style.ramanComponentFills ? 0.16 : undefined,
          });
        });
      }
      series.push({
        label: 'Composite Fit',
        points: raman.deconv.compositeCurve,
        color: style.palette === 'grayscale' ? '#000000' : '#C81E1E',
        strokeWidth: 1.7,
        dashArray: style.palette === 'grayscale' ? '5 3' : undefined,
      });
    }
    const calloutLines: string[] = [];
    if (style.ramanMetricsCallout) {
      if (raman.bandRatio.isCarbonDGRatio && raman.bandRatio.valid) {
        calloutLines.push(`I_D / I_G = ${raman.display.bandRatioHeight}`);
        if (raman.bandRatio.laNm !== null) calloutLines.push(`L_a = ${raman.display.carbonLa} nm`);
      }
      if (raman.deconv.valid) calloutLines.push(`R² = ${raman.display.fitR2}`);
    }
    return {
      title: `Raman — ${raman.primarySlot.label}`,
      xLabel: 'Raman Shift (cm⁻¹)',
      yLabel: style.hideYNumbers ? 'Intensity (a.u.)' : 'Intensity (counts)',
      series,
      callout:
        calloutLines.length > 0
          ? { title: 'Raman Fit', lines: calloutLines, corner: 'top-left' }
          : undefined,
    };
  }

  if (moduleId === 'ftir') {
    const ftir = derived.ftir;
    const series: PackSeries[] = ftir.processedSlots.map((item, idx) => {
      const pal = getPaletteStroke(style.palette, idx);
      return {
        label: item.slot.label,
        points: item.shiftedDisplayPts,
        color: pal.color,
        strokeWidth: strokeW,
        dashArray: pal.dashArray,
      };
    });
    return {
      title: `FTIR — ${ftir.primarySlot.label}`,
      xLabel: 'Wavenumber (cm⁻¹)',
      yLabel:
        style.hideYNumbers
          ? modules.ftir.displayMode === 'transmittance'
            ? 'Transmittance (a.u.)'
            : 'Absorbance (a.u.)'
          : modules.ftir.displayMode === 'transmittance'
            ? 'Transmittance (%T)'
            : 'Absorbance (a.u.)',
      series,
      reverseX: modules.ftir.reverseAxis,
    };
  }

  if (moduleId === 'tauc') {
    const tauc = derived.tauc;
    const series: PackSeries[] = [
      {
        label: tauc.activeName,
        points: tauc.analysis.points.map((p) => ({ x: p.hv, y: p.taucY })),
        color: pal0.color,
        strokeWidth: strokeW,
        dashArray: pal0.dashArray,
      },
    ];
    if (tauc.analysis.valid && tauc.analysis.tangentLine.length === 2) {
      series.push({
        label: `Eg = ${tauc.display.bandGapEv} eV`,
        points: tauc.analysis.tangentLine,
        color: style.palette === 'grayscale' ? '#000000' : '#C81E1E',
        strokeWidth: 1.5,
        dashed: true,
      });
    }
    const guides: PackFigureSpec['guides'] = [{ axis: 'y', value: 0, color: '#8A8A84', dashed: false }];
    if (style.taucDropLine && tauc.analysis.valid && tauc.analysis.bandGapEv !== null) {
      guides.push({
        axis: 'x',
        value: tauc.analysis.bandGapEv,
        color: style.palette === 'grayscale' ? '#222222' : '#C81E1E',
        dashed: true,
      });
    }
    let inset: PackInsetSpec | undefined;
    if (style.taucInsetMode === 'raw-drs' && tauc.analysis.smoothedRaw.length >= 2) {
      inset = {
        title: 'UV-Vis / DRS',
        xLabel: 'λ (nm)',
        yLabel: modules.tauc.inputMode === 'absorbance' ? 'Abs' : '%R',
        corner: style.taucInsetCorner,
        series: [
          {
            label: 'DRS',
            points: tauc.analysis.smoothedRaw,
            color: pal0.color,
            strokeWidth: 1.25,
          },
        ],
      };
    } else if (style.taucInsetMode === 'urbach' && tauc.urbach.points.length >= 2) {
      inset = {
        title: `Urbach (Eu=${tauc.display.urbachEnergyMev} meV)`,
        xLabel: 'hν (eV)',
        yLabel: 'ln F(R)',
        corner: style.taucInsetCorner,
        series: [
          {
            label: 'Urbach',
            points: tauc.urbach.points.map((p) => ({ x: p.hv, y: p.lnAlpha })),
            color: pal0.color,
            strokeWidth: 1.25,
          },
        ],
      };
    }
    const exp = TAUC_TRANSITIONS[modules.tauc.transition].formulaLabel;
    const base =
      modules.tauc.inputMode === 'absorbance' || modules.tauc.inputMode === 'transmittance-pct'
        ? 'A·hν'
        : 'F(R)·hν';
    return {
      title: `UV-Vis / Tauc — ${tauc.activeName}`,
      xLabel: 'Photon Energy hν (eV)',
      yLabel: `(${base})^(${exp}) (a.u.)`,
      series,
      guides,
      inset,
      callout:
        style.taucInlineEgCallout && tauc.analysis.valid && tauc.analysis.bandGapEv !== null
          ? {
              title: 'Band Gap',
              lines: [
                `E_g = ${tauc.display.bandGapEv} eV`,
                `λ_onset = ${tauc.display.absorptionOnsetNm} nm`,
                `R² = ${tauc.display.rSquared}`,
              ],
              corner:
                inset && inset.corner === 'top-left' ? 'bottom-right' : 'top-left',
            }
          : undefined,
    };
  }

  // BET Physisorption
  const bet = derived.bet;
  const sortedAds = [...bet.adsorptionPts].sort((a, b) => a.x - b.x);
  const sortedDes = [...bet.desorptionPts].sort((a, b) => b.x - a.x);
  const series: PackSeries[] = [
    {
      label: `${bet.activeName} (Ads.)`,
      points: sortedAds,
      color: pal0.color,
      strokeWidth: strokeW,
      dashArray: pal0.dashArray,
      markers: style.betIupacMarkers ? 'filled' : 'none',
      markerRadius: 2.8,
    },
  ];
  if (modules.bet.showDesorption && sortedDes.length > 0) {
    series.push({
      label: `${bet.activeName} (Des.)`,
      points: sortedDes,
      color: style.betIupacMarkers ? pal0.color : pal1.color,
      strokeWidth: Math.max(1.1, strokeW - 0.15),
      dashed: !style.betIupacMarkers,
      markers: 'hollow',
      markerRadius: 2.8,
    });
  }
  bet.comparisonMetrics.forEach((cm, idx) => {
    const cPal = idx === 0 ? pal1 : pal2;
    series.push({
      label: cm.cmp.name,
      points: [...cm.cmp.adsorption].sort((a, b) => a.x - b.x),
      color: cPal.color,
      strokeWidth: Math.max(1.1, strokeW - 0.15),
      dashArray: cPal.dashArray,
      markers: style.betIupacMarkers ? 'filled' : 'none',
      markerRadius: 2.4,
    });
  });
  let inset: PackInsetSpec | undefined;
  if (style.betInsetMode === 'bjh' && bet.bjh.valid && bet.bjh.points.length >= 2) {
    inset = {
      title:
        bet.bjh.peakDiameterNm !== null
          ? `BJH (D_p=${bet.display.bjhPeakDiameter} nm)`
          : 'BJH Pore Dist.',
      xLabel: 'Pore Width (nm)',
      yLabel: modules.bet.bjhYMode === 'dVdLogD' ? 'dV/d(log D)' : 'dV/dD',
      corner: style.betInsetCorner,
      xScale: modules.bet.bjhXScale,
      series: [
        {
          label: 'BJH',
          points: bet.bjh.points.map((b) => ({
            x: b.diameterNm,
            y: modules.bet.bjhYMode === 'dVdLogD' ? b.dVdLogD : b.dVdD,
          })),
          color: pal0.color,
          strokeWidth: 1.25,
          areaFillOpacity: 0.15,
        },
      ],
    };
  } else if (style.betInsetMode === 'bet-linear' && bet.analysis.transformPoints.length >= 2) {
    inset = {
      title: `BET Linear (R²=${bet.display.rSquared})`,
      xLabel: 'P/P₀',
      yLabel: '1/[V(P₀/P−1)]',
      corner: style.betInsetCorner,
      series: [
        {
          label: 'BET',
          points: bet.analysis.fitLine.length === 2
            ? bet.analysis.fitLine
            : bet.analysis.transformPoints.slice(0, 12).map((p) => ({ x: p.pRel, y: p.betY })),
          color: pal0.color,
          strokeWidth: 1.3,
        },
      ],
    };
  }
  return {
    title: `BET Isotherm — ${bet.activeName}`,
    xLabel: 'Relative Pressure (P / P₀)',
    yLabel: style.hideYNumbers ? 'Volume Adsorbed (a.u.)' : 'Volume Adsorbed (cm³ g⁻¹ STP)',
    series,
    xDomain: [0, 1.02],
    inset,
    callout:
      style.betSummaryCallout && bet.analysis.valid
        ? {
            title: 'Textural Summary',
            lines: [
              `S_BET = ${bet.display.betSurfaceArea} m²/g`,
              `V_p = ${bet.display.totalPoreVolume} cm³/g`,
              `D_peak = ${bet.display.bjhPeakDiameter} nm`,
              bet.iupac.badge,
            ],
            corner: inset && inset.corner === 'top-left' ? 'bottom-right' : 'top-left',
          }
        : undefined,
  };
}

/**
 * Generates a standalone, publication-grade SVG string with exact physical journal dimensions
 * for any of the 5 PhaseLab characterization modules.
 */
export function buildDossierFigureSvg(
  moduleId: FigureModuleId,
  modules: WorkspaceModulesState,
  derived: DerivedWorkspaceResults,
  figureStyles: AllModuleFigureStyles
): {
  svg: string;
  filenameBase: string;
  viewWidth: number;
  viewHeight: number;
  pixelWidth600: number;
  pixelHeight600: number;
  svgWidthAttr: string;
  svgHeightAttr: string;
} {
  const style = figureStyles[moduleId] ?? createDefaultModuleFigureStyle(moduleId);
  const spec = buildModuleSpec(moduleId, modules, derived, style);
  const typo = resolveFigureTypography(style.fontFamily, style.fontScale);
  const strokeW = style.strokeWidth || 1.5;
  const tickPx = Number((10 * typo.scaleFactor).toFixed(1));
  const axisTitlePx = Number((11.5 * typo.scaleFactor).toFixed(1));
  const panelLabelPx = Number((14 * typo.scaleFactor).toFixed(1));

  // Always enforce physical journal export sizing (defaulting to ACS Single 3.33x2.56 in if module is in Workbench)
  const effectiveExportPreset: JournalPresetId =
    style.preset === 'workbench' ? 'acs-single' : style.preset;
  const phys = getJournalExportDimensions(effectiveExportPreset, 600);

  const viewWidth = phys.logicalWidth;
  const viewHeight = phys.logicalHeight;
  const padL = style.hideYNumbers ? 36 : 62;
  const padR = 22;
  const padT = style.panelLabel && style.panelLabelPlacement === 'outside' ? 30 : 22;
  const padB = 48;
  const plotW = viewWidth - padL - padR;
  const plotH = viewHeight - padT - padB;

  const allPts = spec.series.flatMap((s) => s.points).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const rawXMin = spec.xDomain ? spec.xDomain[0] : allPts.length ? Math.min(...allPts.map((p) => p.x)) : 0;
  const rawXMax = spec.xDomain ? spec.xDomain[1] : allPts.length ? Math.max(...allPts.map((p) => p.x)) : 1;
  const rawYMin0 = spec.yDomain ? spec.yDomain[0] : allPts.length ? Math.min(...allPts.map((p) => p.y)) : 0;
  const rawYMax0 = spec.yDomain ? spec.yDomain[1] : allPts.length ? Math.max(...allPts.map((p) => p.y)) : 1;
  const ySpan0 = Math.max(1e-9, rawYMax0 - rawYMin0);
  const yMin = spec.yDomain ? rawYMin0 : rawYMin0 - ySpan0 * 0.05;
  const yMax = spec.yDomain ? rawYMax0 : rawYMax0 + ySpan0 * 0.1;

  const mapper = createBrokenAxisMapper({
    domainMin: rawXMin,
    domainMax: rawXMax,
    plotLeft: padL,
    plotWidth: plotW,
    breaks: style.axisBreaksEnabled ? style.axisBreaks : [],
    reverseX: Boolean(spec.reverseX),
  });

  const mapY = (y: number) => padT + plotH - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;
  const frameStroke = style.frameStrokeWidth || 1.25;
  const isClosedBox = style.axisBox === 'closed-box';
  const tickDir = style.tickDirection === 'inward' ? -1 : 1;
  const majorTickLen = 5;

  const xTicks: number[] = [];
  for (const seg of mapper.segments) {
    const segSpan = seg.dataEnd - seg.dataStart;
    const pxSpan = Math.max(1, seg.pxEnd - seg.pxStart);
    const count = Math.max(2, Math.round((pxSpan / plotW) * 6));
    for (const tv of niceTicks(seg.dataStart, seg.dataEnd, count)) {
      if (tv >= seg.dataStart - segSpan * 0.001 && tv <= seg.dataEnd + segSpan * 0.001) {
        xTicks.push(tv);
      }
    }
  }
  const yTicks = niceTicks(yMin, yMax, 5);

  const parts: string[] = [];

  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${phys.widthAttr}" height="${phys.heightAttr}" viewBox="0 0 ${viewWidth} ${viewHeight}" preserveAspectRatio="xMidYMid meet">`
  );
  parts.push(
    `<defs><clipPath id="pack-clip-${moduleId}"><rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}"/></clipPath></defs>`
  );
  parts.push(`<rect x="0" y="0" width="${viewWidth}" height="${viewHeight}" fill="#FFFFFF"/>`);

  // Subtle gridlines
  if (style.gridlines === 'subtle') {
    parts.push(`<g stroke="#E4E4E0" stroke-width="0.7" opacity="0.75">`);
    for (const xv of xTicks) {
      const px = mapper.mapX(xv);
      if (px !== null) {
        parts.push(`<line x1="${px.toFixed(2)}" y1="${padT}" x2="${px.toFixed(2)}" y2="${padT + plotH}"/>`);
      }
    }
    if (!style.hideYNumbers) {
      for (const yv of yTicks) {
        const py = mapY(yv);
        parts.push(`<line x1="${padL}" y1="${py.toFixed(2)}" x2="${padL + plotW}" y2="${py.toFixed(2)}"/>`);
      }
    }
    parts.push(`</g>`);
  }

  // Guides
  if (spec.guides && spec.guides.length > 0) {
    parts.push(`<g clip-path="url(#pack-clip-${moduleId})">`);
    for (const g of spec.guides) {
      if (g.axis === 'x') {
        const px = mapper.mapX(g.value);
        if (px !== null) {
          parts.push(
            `<line x1="${px.toFixed(2)}" y1="${padT}" x2="${px.toFixed(2)}" y2="${padT + plotH}" stroke="${g.color}" stroke-width="1.1" ${g.dashed ? 'stroke-dasharray="4 3"' : ''}/>`
          );
        }
      } else {
        const py = mapY(g.value);
        parts.push(
          `<line x1="${padL}" y1="${py.toFixed(2)}" x2="${padL + plotW}" y2="${py.toFixed(2)}" stroke="${g.color}" stroke-width="1" ${g.dashed ? 'stroke-dasharray="4 3"' : ''}/>`
        );
      }
    }
    parts.push(`</g>`);
  }

  // Series curves & markers
  parts.push(`<g clip-path="url(#pack-clip-${moduleId})">`);
  for (const s of spec.series) {
    const segPaths: string[] = [];
    const fillPaths: string[] = [];
    let curSeg: Array<{ x: number; y: number }> = [];

    const flushSeg = () => {
      if (curSeg.length < 2) {
        curSeg = [];
        return;
      }
      const d = curSeg
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(2)},${pt.y.toFixed(2)}`)
        .join(' ');
      segPaths.push(d);
      if (s.areaFillOpacity && s.areaFillOpacity > 0) {
        const baseY = mapY(s.baselineY ?? yMin);
        fillPaths.push(
          `${d} L${curSeg[curSeg.length - 1].x.toFixed(2)},${baseY.toFixed(2)} L${curSeg[0].x.toFixed(2)},${baseY.toFixed(2)} Z`
        );
      }
      curSeg = [];
    };

    for (const pt of s.points) {
      const px = mapper.mapX(pt.x);
      if (px === null || !Number.isFinite(pt.y)) {
        flushSeg();
        continue;
      }
      curSeg.push({ x: px, y: mapY(pt.y) });
    }
    flushSeg();

    for (const fp of fillPaths) {
      parts.push(`<path d="${fp}" fill="${s.color}" fill-opacity="${s.areaFillOpacity}" stroke="none"/>`);
    }
    const dashAttr = s.dashArray
      ? ` stroke-dasharray="${s.dashArray}"`
      : s.dashed
        ? ` stroke-dasharray="5 3"`
        : '';
    for (const d of segPaths) {
      parts.push(
        `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.strokeWidth ?? strokeW}"${dashAttr} stroke-linejoin="round" stroke-linecap="round"/>`
      );
    }

    if (s.markers && s.markers !== 'none') {
      const r = s.markerRadius ?? 2.8;
      const fill = s.markers === 'hollow' ? '#FFFFFF' : s.color;
      const step = Math.max(1, Math.ceil(s.points.length / 80));
      for (let i = 0; i < s.points.length; i += step) {
        const px = mapper.mapX(s.points[i].x);
        if (px === null || !Number.isFinite(s.points[i].y)) continue;
        parts.push(
          `<circle cx="${px.toFixed(2)}" cy="${mapY(s.points[i].y).toFixed(2)}" r="${r}" fill="${fill}" stroke="${s.color}" stroke-width="1.2"/>`
        );
      }
    }
  }
  parts.push(`</g>`);

  // Floating Inset (Tauc DRS/Urbach or BET BJH/BET Linear)
  if (spec.inset && spec.inset.series.length > 0) {
    const insW = Math.round(plotW * 0.37);
    const insH = Math.round(plotH * 0.36);
    const insX =
      spec.inset.corner === 'top-left' ? padL + 12 : padL + plotW - insW - 10;
    const insY =
      spec.inset.corner === 'bottom-right' ? padT + plotH - insH - 12 : padT + 10;
    const ipL = insX + 26;
    const ipR = insX + insW - 8;
    const ipT = insY + 18;
    const ipB = insY + insH - 20;
    const ipW = Math.max(20, ipR - ipL);
    const ipH = Math.max(20, ipB - ipT);
    const iPts = spec.inset.series.flatMap((s) => s.points).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (iPts.length >= 2) {
      const ixMin = Math.min(...iPts.map((p) => p.x));
      const ixMax = Math.max(...iPts.map((p) => p.x));
      const iyMin = Math.min(...iPts.map((p) => p.y));
      const iyMax = Math.max(...iPts.map((p) => p.y));
      const isLog = spec.inset.xScale === 'log' && ixMin > 0;
      const mapIX = (x: number) =>
        isLog
          ? ipL + ((Math.log10(Math.max(1e-6, x)) - Math.log10(ixMin)) / Math.max(1e-6, Math.log10(ixMax) - Math.log10(ixMin))) * ipW
          : ipL + ((x - ixMin) / Math.max(1e-9, ixMax - ixMin)) * ipW;
      const mapIY = (y: number) => ipB - ((y - iyMin) / Math.max(1e-9, iyMax - iyMin)) * ipH;

      parts.push(`<g data-pack-inset="true">`);
      parts.push(`<rect x="${insX}" y="${insY}" width="${insW}" height="${insH}" fill="#FFFFFF" fill-opacity="0.96" stroke="#18181B" stroke-width="1"/>`);
      parts.push(
        `<text x="${insX + insW / 2}" y="${insY + 12}" text-anchor="middle" font-family="${escXml(typo.sansStack)}" font-size="9" font-weight="600" fill="#141413">${escXml(spec.inset.title)}</text>`
      );
      parts.push(`<rect x="${ipL}" y="${ipT}" width="${ipW}" height="${ipH}" fill="none" stroke="#3F3F46" stroke-width="0.8"/>`);
      for (const is of spec.inset.series) {
        const d = is.points
          .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${mapIX(p.x).toFixed(2)},${mapIY(p.y).toFixed(2)}`)
          .join(' ');
        if (d) {
          if (is.areaFillOpacity) {
            const first = is.points[0];
            const last = is.points[is.points.length - 1];
            parts.push(
              `<path d="${d} L${mapIX(last.x).toFixed(2)},${ipB.toFixed(2)} L${mapIX(first.x).toFixed(2)},${ipB.toFixed(2)} Z" fill="${is.color}" fill-opacity="${is.areaFillOpacity}" stroke="none"/>`
            );
          }
          parts.push(`<path d="${d}" fill="none" stroke="${is.color}" stroke-width="${is.strokeWidth ?? 1.2}"/>`);
        }
      }
      parts.push(
        `<text x="${(ipL + ipR) / 2}" y="${insY + insH - 5}" text-anchor="middle" font-family="${escXml(typo.sansStack)}" font-size="8.5" fill="#141413">${escXml(spec.inset.xLabel)}</text>`
      );
      parts.push(`</g>`);
    }
  }

  // Metrics Callout Box
  if (spec.callout && spec.callout.lines.length > 0) {
    const maxLen = Math.max(
      spec.callout.title?.length ?? 0,
      ...spec.callout.lines.map((l) => l.length)
    );
    const boxW = Math.min(220, Math.max(125, maxLen * 6.1 + 18));
    const lineH = 13;
    const boxH = (spec.callout.title ? 14 : 0) + spec.callout.lines.length * lineH + 10;
    const cx =
      spec.callout.corner === 'top-left' ? padL + 12 : padL + plotW - boxW - 10;
    const cy =
      spec.callout.corner === 'bottom-right' ? padT + plotH - boxH - 10 : padT + 12;
    parts.push(`<g data-pack-callout="true">`);
    parts.push(`<rect x="${cx}" y="${cy}" width="${boxW}" height="${boxH}" rx="2" fill="#FFFFFF" fill-opacity="0.94" stroke="#A1A1AA" stroke-width="0.9"/>`);
    let ty = cy + 13;
    if (spec.callout.title) {
      parts.push(
        `<text x="${cx + 8}" y="${ty}" font-family="${escXml(typo.sansStack)}" font-size="9" font-weight="700" fill="#141413">${escXml(spec.callout.title)}</text>`
      );
      ty += 13;
    }
    for (const line of spec.callout.lines) {
      parts.push(
        `<text x="${cx + 8}" y="${ty}" font-family="${escXml(typo.monoStack)}" font-size="9.5" fill="#141413">${escXml(line)}</text>`
      );
      ty += lineH;
    }
    parts.push(`</g>`);
  }

  // Axis Frame
  parts.push(`<g stroke="#18181B" stroke-width="${frameStroke}">`);
  if (isClosedBox) {
    parts.push(`<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none"/>`);
  } else {
    parts.push(`<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}"/>`);
    parts.push(`<line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}"/>`);
  }
  // X Ticks
  for (const xv of xTicks) {
    const px = mapper.mapX(xv);
    if (px === null) continue;
    const yEnd = padT + plotH + tickDir * majorTickLen;
    parts.push(`<line x1="${px.toFixed(2)}" y1="${padT + plotH}" x2="${px.toFixed(2)}" y2="${yEnd.toFixed(2)}"/>`);
    if (isClosedBox && style.mirroredTicks) {
      parts.push(
        `<line x1="${px.toFixed(2)}" y1="${padT}" x2="${px.toFixed(2)}" y2="${(padT - tickDir * majorTickLen).toFixed(2)}"/>`
      );
    }
  }
  // Y Ticks
  if (!style.hideYNumbers) {
    for (const yv of yTicks) {
      const py = mapY(yv);
      const xEnd = padL - tickDir * majorTickLen;
      parts.push(`<line x1="${padL}" y1="${py.toFixed(2)}" x2="${xEnd.toFixed(2)}" y2="${py.toFixed(2)}"/>`);
      if (isClosedBox && style.mirroredTicks) {
        parts.push(
          `<line x1="${padL + plotW}" y1="${py.toFixed(2)}" x2="${(padL + plotW + tickDir * majorTickLen).toFixed(2)}" y2="${py.toFixed(2)}"/>`
        );
      }
    }
  }
  parts.push(`</g>`);

  // Axis break slashes (//)
  for (const gx of mapper.breakCentersPx) {
    const by = padT + plotH;
    parts.push(
      `<g data-pack-break="true"><rect x="${(gx - 5).toFixed(1)}" y="${by - 5}" width="10" height="10" fill="#FFFFFF"/><line x1="${(gx - 4).toFixed(1)}" y1="${by + 5}" x2="${(gx - 1).toFixed(1)}" y2="${by - 5}" stroke="#18181B" stroke-width="1.2"/><line x1="${(gx + 1).toFixed(1)}" y1="${by + 5}" x2="${(gx + 4).toFixed(1)}" y2="${by - 5}" stroke="#18181B" stroke-width="1.2"/></g>`
    );
  }

  // Tick Labels
  const xSpan = Math.abs(rawXMax - rawXMin);
  for (const xv of xTicks) {
    const px = mapper.mapX(xv);
    if (px === null) continue;
    parts.push(
      `<text x="${px.toFixed(2)}" y="${padT + plotH + 17}" text-anchor="middle" font-family="${escXml(typo.monoStack)}" font-size="${tickPx}" fill="#141413">${escXml(fmtTick(xv, xSpan))}</text>`
    );
  }
  if (!style.hideYNumbers) {
    const ySpan = Math.abs(yMax - yMin);
    for (const yv of yTicks) {
      const py = mapY(yv);
      parts.push(
        `<text x="${padL - 8}" y="${(py + 3.5).toFixed(2)}" text-anchor="end" font-family="${escXml(typo.monoStack)}" font-size="${tickPx}" fill="#141413">${escXml(fmtTick(yv, ySpan))}</text>`
      );
    }
  }

  // Axis Titles
  parts.push(
    `<text x="${(padL + plotW / 2).toFixed(1)}" y="${viewHeight - 10}" text-anchor="middle" font-family="${escXml(typo.sansStack)}" font-size="${axisTitlePx}" font-weight="600" fill="#141413">${escXml(spec.xLabel)}</text>`
  );
  parts.push(
    `<text x="16" y="${(padT + plotH / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 16 ${(padT + plotH / 2).toFixed(1)})" font-family="${escXml(typo.sansStack)}" font-size="${axisTitlePx}" font-weight="600" fill="#141413">${escXml(spec.yLabel)}</text>`
  );

  // Panel Label (a)–(e)
  if (style.panelLabel && style.panelLabel.trim().length > 0) {
    const px = style.panelLabelPlacement === 'outside' ? 8 : padL + 10;
    const py = style.panelLabelPlacement === 'outside' ? 18 : padT + 18;
    parts.push(
      `<text x="${px}" y="${py}" font-family="${escXml(typo.sansStack)}" font-size="${panelLabelPx}" font-weight="700" fill="#141413">${escXml(style.panelLabel.trim())}</text>`
    );
  }

  parts.push(`</svg>`);

  const filenameBase = `phaselab_fig_${PANEL_LETTERS[moduleId]}_${MODULE_SLUGS[moduleId]}`;

  return {
    svg: parts.join('\n'),
    filenameBase,
    viewWidth,
    viewHeight,
    pixelWidth600: phys.pixelWidth,
    pixelHeight600: phys.pixelHeight,
    svgWidthAttr: phys.svgWidthAttr,
    svgHeightAttr: phys.svgHeightAttr,
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportPublicationFigurePack(
  format: 'svg' | 'png600',
  modules: WorkspaceModulesState,
  derived: DerivedWorkspaceResults,
  figureStyles: AllModuleFigureStyles,
  _sampleName?: string
): Promise<string[]> {
  void _sampleName;
  const exportedFiles: string[] = [];

  for (const moduleId of ALL_FIGURE_MODULES) {
    const fig = buildDossierFigureSvg(moduleId, modules, derived, figureStyles);
    if (format === 'svg') {
      const filename = `${fig.filenameBase}.svg`;
      const blob = new Blob([fig.svg], { type: 'image/svg+xml;charset=utf-8' });
      triggerBlobDownload(blob, filename);
      exportedFiles.push(filename);
    } else {
      const filename = `${fig.filenameBase}_600dpi.png`;
      const { blob } = await renderSvgToPngBlob(fig.svg, fig.viewWidth, fig.viewHeight, {
        targetPixelWidth: fig.pixelWidth600,
        targetPixelHeight: fig.pixelHeight600,
        background: 'white',
      });
      triggerBlobDownload(blob, filename);
      exportedFiles.push(filename);
    }
    // Slight stagger prevents browsers from coalescing simultaneous rapid downloads
    await new Promise((r) => window.setTimeout(r, 120));
  }

  return exportedFiles;
}
