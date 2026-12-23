/**
 * Publication-grade SVG & 300 DPI PNG export helpers for ScientificPlot.
 *
 * Ensures standalone exports have:
 *  - Explicit IBM Plex Sans / IBM Plex Mono font stacks embedded & inlined on <text> nodes
 *  - Optional solid white (#FFFFFF) or transparent background
 *  - Optional publication header (title + subtitle)
 *  - Clean inline vector legend row so figures are completely self-contained
 *  - Zero clipped labels or transient interactive crosshair artifacts
 */

import type { JournalPresetId } from './figureStyle';
import { getJournalExportDimensions } from './figureStyle';
export { getJournalExportDimensions };

export interface PlotExportOptions {
  background: 'white' | 'transparent';
  includeTitle: boolean;
}

export interface LegendExportEntry {
  label: string;
  color: string;
  type?: 'line' | 'scatter' | 'line-scatter' | 'sticks';
  dashed?: boolean;
  dashArray?: string;
  hollowMarkers?: boolean;
  markerRing?: boolean;
  strokeWidth?: number;
  opacity?: number;
}

export interface PublicationSvgConfig {
  width: number;
  height: number;
  title: string;
  subtitle?: string;
  legendItems: LegendExportEntry[];
  options?: PlotExportOptions;
  /** Optional journal preset for physical mm/in SVG dimensions on export */
  journalPreset?: JournalPresetId;
  /** Optional custom font stacks from Publication Figure Studio */
  fontFamilySans?: string;
  fontFamilyMono?: string;
  /** Suppress external top legend header when legend is rendered inside-box, right-inline, or hidden */
  hideLegendHeader?: boolean;
}

export const DEFAULT_PLOT_EXPORT_OPTIONS: PlotExportOptions = {
  background: 'white',
  includeTitle: true,
};

const UNICODE_SUB_SUP_MAP: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '', '⁻': '', '₊': '', '₋': '',
};

/**
 * Normalizes Unicode chemical subscripts/superscripts (e.g. LiCoO₂ -> LiCoO2, CO₃²⁻ -> CO32)
 * before producing clean ASCII export filenames without double or trailing underscores.
 */
export function normalizeUnicodeScriptChars(raw: string): string {
  return raw.replace(/[₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻₊₋]/g, (ch) => UNICODE_SUB_SUP_MAP[ch] ?? '');
}

export function sanitizeFilename(raw: string): string {
  const normalized = normalizeUnicodeScriptChars(raw).trim().toLowerCase();
  const slug = normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'phaselab_export';
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const FONT_SANS = '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const FONT_MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, monospace';

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | undefined> = {}
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined) el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Pure helper to wrap inline legend entries into rows that fit inside the export figure width.
 */
export function layoutExportLegendRows(
  items: LegendExportEntry[],
  maxWidth: number
): Array<Array<LegendExportEntry & { x: number; itemW: number }>> {
  if (items.length === 0) return [];
  const rows: Array<Array<LegendExportEntry & { x: number; itemW: number }>> = [];
  let currentRow: Array<LegendExportEntry & { x: number; itemW: number }> = [];
  let cursorX = 0;
  const gap = 16;

  for (const item of items) {
    const swatchW = item.type === 'scatter' ? 12 : item.type === 'sticks' ? 10 : 18;
    const textW = Math.ceil(item.label.length * 6.1) + 4;
    const itemW = swatchW + 5 + textW;

    if (currentRow.length > 0 && cursorX + itemW > maxWidth) {
      rows.push(currentRow);
      currentRow = [];
      cursorX = 0;
    }
    currentRow.push({ ...item, x: cursorX, itemW });
    cursorX += itemW + gap;
  }
  if (currentRow.length > 0) rows.push(currentRow);
  return rows;
}

export function buildPublicationSvg(
  svgEl: SVGSVGElement,
  config: PublicationSvgConfig
): { svg: string; width: number; height: number; svgWidthAttr: string; svgHeightAttr: string } {
  const opts: PlotExportOptions = {
    ...DEFAULT_PLOT_EXPORT_OPTIONS,
    ...(config.options ?? {}),
  };

  const fontSans = config.fontFamilySans ?? FONT_SANS;
  const fontMono = config.fontFamilyMono ?? FONT_MONO;

  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll('[data-export-ignore="true"]').forEach((n) => n.remove());

  if (opts.background === 'transparent') {
    clone.querySelectorAll('[data-plot-bg="true"]').forEach((n) => {
      n.setAttribute('fill', 'none');
    });
  }

  // Inline explicit font stacks onto every existing <text> node for Illustrator/Inkscape/Canvas fidelity
  clone.querySelectorAll('text').forEach((textNode) => {
    const existingFamily = textNode.getAttribute('font-family') ?? '';
    const cls = textNode.getAttribute('class') ?? '';
    const isMono =
      /mono/i.test(existingFamily) ||
      cls.includes('tick-label') ||
      textNode.getAttribute('data-font') === 'mono';
    textNode.setAttribute('font-family', isMono ? fontMono : fontSans);
  });

  const padX = 24;
  const legendMaxW = Math.max(240, config.width - padX * 2);
  const legendRows = config.hideLegendHeader
    ? []
    : layoutExportLegendRows(config.legendItems, legendMaxW);

  let headerOffsetY = 0;
  const titleBlockH = opts.includeTitle ? (config.subtitle ? 36 : 22) : 0;
  const legendBlockH = legendRows.length > 0 ? legendRows.length * 16 + 8 : 0;

  if (titleBlockH > 0 || legendBlockH > 0) {
    headerOffsetY = 10 + titleBlockH + legendBlockH;
  }

  const outWidth = config.width;
  const outHeight = headerOffsetY > 0 ? config.height + headerOffsetY + 4 : config.height;

  // Move non-<defs> children into a translated wrapper so the header + inline legend sit cleanly above the plot
  const contentGroup = createSvgEl('g', {
    transform: headerOffsetY > 0 ? `translate(0, ${headerOffsetY})` : undefined,
  });

  const childNodes = Array.from(clone.childNodes);
  let defsNode: Element | null = null;
  for (const child of childNodes) {
    if (child.nodeType === 1 && (child as Element).tagName.toLowerCase() === 'defs') {
      defsNode = child as Element;
      continue;
    }
    contentGroup.appendChild(child);
  }
  clone.appendChild(contentGroup);

  const physDims =
    config.journalPreset && config.journalPreset !== 'workbench'
      ? getJournalExportDimensions(config.journalPreset, 600, outWidth, outHeight)
      : null;

  const svgWidthAttr = physDims ? physDims.widthAttr : String(outWidth);
  const svgHeightAttr = physDims ? physDims.heightAttr : String(outHeight);

  clone.setAttribute('xmlns', SVG_NS);
  clone.setAttribute('width', svgWidthAttr);
  clone.setAttribute('height', svgHeightAttr);
  clone.setAttribute('viewBox', `0 0 ${outWidth} ${outHeight}`);
  if (physDims) {
    clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  }

  const styleEl = createSvgEl('style');
  styleEl.textContent = `
    text { font-family: ${fontSans}; }
    .tick-label { font-family: ${fontMono}; font-size: 10.5px; fill: #52524E; }
    .axis-title { font-family: ${fontSans}; font-size: 11.5px; font-weight: 600; fill: #141413; }
    .legend-text { font-family: ${fontSans}; font-size: 10.5px; fill: #141413; }
  `;

  const firstChild = clone.firstChild;
  clone.insertBefore(styleEl, firstChild);

  let insertAnchor: ChildNode | null = defsNode ? defsNode.nextSibling : styleEl.nextSibling;

  if (opts.background === 'white') {
    const bgRect = createSvgEl('rect', {
      x: 0,
      y: 0,
      width: outWidth,
      height: outHeight,
      fill: '#FFFFFF',
    });
    clone.insertBefore(bgRect, insertAnchor);
    insertAnchor = bgRect.nextSibling;
  }

  // Render optional title + subtitle and inline SVG legend header
  if (headerOffsetY > 0) {
    const headerGroup = createSvgEl('g', { 'data-export-header': 'true' });
    let cursorY = 20;

    if (opts.includeTitle) {
      const titleEl = createSvgEl('text', {
        x: padX,
        y: cursorY,
        'font-size': 13,
        'font-weight': 600,
        'font-family': fontSans,
        fill: '#141413',
      });
      titleEl.textContent = config.title;
      headerGroup.appendChild(titleEl);
      cursorY += 15;

      if (config.subtitle) {
        const subEl = createSvgEl('text', {
          x: padX,
          y: cursorY,
          'font-size': 10,
          'font-family': fontMono,
          fill: '#575753',
        });
        subEl.textContent = config.subtitle;
        headerGroup.appendChild(subEl);
        cursorY += 14;
      } else {
        cursorY += 3;
      }
    }

    if (legendRows.length > 0) {
      const legendStartY = opts.includeTitle ? cursorY + 2 : 18;
      legendRows.forEach((row, rowIdx) => {
        const ry = legendStartY + rowIdx * 16;
        for (const item of row) {
          const ix = padX + item.x;
          const swatchY = ry - 3.5;

          if (item.type === 'scatter') {
            headerGroup.appendChild(
              createSvgEl('circle', {
                cx: ix + 5,
                cy: swatchY,
                r: 3.2,
                fill: item.hollowMarkers ? '#FFFFFF' : item.color,
                stroke: item.markerRing ? '#FFFFFF' : item.color,
                'stroke-width': item.markerRing ? 1.2 : 1.4,
              })
            );
            if (item.markerRing) {
              headerGroup.appendChild(
                createSvgEl('circle', {
                  cx: ix + 5,
                  cy: swatchY,
                  r: 4.1,
                  fill: 'none',
                  stroke: item.color,
                  'stroke-width': 1,
                })
              );
            }
          } else if (item.type === 'line-scatter') {
            headerGroup.appendChild(
              createSvgEl('line', {
                x1: ix,
                y1: swatchY,
                x2: ix + 16,
                y2: swatchY,
                stroke: item.color,
                'stroke-width': item.strokeWidth ?? 1.6,
                'stroke-dasharray': item.dashArray ?? (item.dashed ? '4 2.5' : undefined),
                opacity: item.opacity ?? 1,
              })
            );
            headerGroup.appendChild(
              createSvgEl('circle', {
                cx: ix + 8,
                cy: swatchY,
                r: 2.8,
                fill: item.hollowMarkers ? '#FFFFFF' : item.color,
                stroke: item.color,
                'stroke-width': 1.3,
              })
            );
          } else if (item.type === 'sticks') {
            headerGroup.appendChild(
              createSvgEl('line', {
                x1: ix + 4,
                y1: swatchY + 4,
                x2: ix + 4,
                y2: swatchY - 5,
                stroke: item.color,
                'stroke-width': 2,
              })
            );
          } else {
            headerGroup.appendChild(
              createSvgEl('line', {
                x1: ix,
                y1: swatchY,
                x2: ix + 16,
                y2: swatchY,
                stroke: item.color,
                'stroke-width': item.strokeWidth ?? 1.75,
                'stroke-dasharray': item.dashArray ?? (item.dashed ? '4 2.5' : undefined),
                opacity: item.opacity ?? 1,
              })
            );
          }

          const labelOffset = item.type === 'scatter' ? 14 : item.type === 'sticks' ? 11 : 21;
          const lblEl = createSvgEl('text', {
            x: ix + labelOffset,
            y: ry,
            'font-size': 10.5,
            'font-weight': 500,
            'font-family': fontSans,
            fill: '#141413',
            class: 'legend-text',
          });
          lblEl.textContent = item.label;
          headerGroup.appendChild(lblEl);
        }
      });
    }

    clone.insertBefore(headerGroup, contentGroup);
  }

  const serializer = new XMLSerializer();
  const svgStr = '<?xml version="1.0" encoding="UTF-8"?>\n' + serializer.serializeToString(clone);
  return { svg: svgStr, width: outWidth, height: outHeight, svgWidthAttr, svgHeightAttr };
}

/**
 * Rasterize a standalone publication SVG to a 300 DPI or 600 DPI PNG Blob after awaiting webfont readiness.
 * When `targetPixelWidth` & `targetPixelHeight` are supplied (e.g. ACS 3.33 in @ 600 DPI -> 1998 × 1535 px),
 * updates the temporary SVG decode size to exact target pixels so Chromium rasterizes razor-sharp vectors.
 */
export async function renderSvgToPngBlob(
  svgStr: string,
  width: number,
  height: number,
  options?: {
    scale?: number;
    targetPixelWidth?: number;
    targetPixelHeight?: number;
    background?: 'white' | 'transparent';
  }
): Promise<{ blob: Blob; pixelWidth: number; pixelHeight: number }> {
  if (typeof document !== 'undefined' && 'fonts' in document && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed cleanly even if font API rejects in constrained environments
    }
  }

  const scale = options?.scale ?? 3;
  const background = options?.background ?? 'white';
  const pixelWidth = Math.max(1, Math.round(options?.targetPixelWidth ?? width * scale));
  const pixelHeight = Math.max(1, Math.round(options?.targetPixelHeight ?? height * scale));

  // Ensure crisp vector rasterization at exact target pixels on the root <svg> tag
  const rasterSvgStr = svgStr.replace(/<svg\b([^>]*)>/, (_match, attrs: string) => {
    const cleaned = attrs
      .replace(/\swidth="[^"]*"/g, '')
      .replace(/\sheight="[^"]*"/g, '');
    return `<svg${cleaned} width="${pixelWidth}" height="${pixelHeight}">`;
  });

  const canvas = document.createElement('canvas');
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const svgBlob = new Blob([rasterSvgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('SVG image decode failed'));
      el.src = url;
    });

    if (background === 'white') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, pixelWidth, pixelHeight);
    } else {
      ctx.clearRect(0, 0, pixelWidth, pixelHeight);
    }
    ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('PNG encoding failed'));
        },
        'image/png',
        1.0
      );
    });

    return { blob, pixelWidth, pixelHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}
