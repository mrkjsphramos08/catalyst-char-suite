export interface UnitCell {
  a: number;
  b: number;
  c: number;
  alpha: number; // degrees
  beta: number; // degrees
  gamma: number; // degrees
}

export interface AtomSite {
  element: string;
  x: number;
  y: number;
  z: number;
  occupancy: number;
}

export interface ParsedCif {
  formula: string;
  name: string;
  spaceGroup: string;
  codId?: string;
  cell: UnitCell;
  symops: string[];
  asymmetricSites: AtomSite[];
  expandedSites: AtomSite[];
}

export interface SimulatedStickPeak {
  d: number; // Angstrom
  intensity: number; // 0 to 100
  hkl: string; // e.g. "(104)"
  h: number;
  k: number;
  l: number;
}

export interface SimulatedCifPattern {
  parsed: ParsedCif;
  peaks: SimulatedStickPeak[];
  refLambda: number;
}

/**
 * Atomic numbers Z for elements H (1) through U (92).
 */
export const ELEMENT_Z: Record<string, number> = {
  H: 1, He: 2, Li: 3, Be: 4, B: 5, C: 6, N: 7, O: 8, F: 9, Ne: 10,
  Na: 11, Mg: 12, Al: 13, Si: 14, P: 15, S: 16, Cl: 17, Ar: 18,
  K: 19, Ca: 20, Sc: 21, Ti: 22, V: 23, Cr: 24, Mn: 25, Fe: 26, Co: 27, Ni: 28, Cu: 29, Zn: 30,
  Ga: 31, Ge: 32, As: 33, Se: 34, Br: 35, Kr: 36,
  Rb: 37, Sr: 38, Y: 39, Zr: 40, Nb: 41, Mo: 42, Tc: 43, Ru: 44, Rh: 45, Pd: 46, Ag: 47, Cd: 48,
  In: 49, Sn: 50, Sb: 51, Te: 52, I: 53, Xe: 54,
  Cs: 55, Ba: 56, La: 57, Ce: 58, Pr: 59, Nd: 60, Pm: 61, Sm: 62, Eu: 63, Gd: 64, Tb: 65, Dy: 66,
  Ho: 67, Er: 68, Tm: 69, Yb: 70, Lu: 71,
  Hf: 72, Ta: 73, W: 74, Re: 75, Os: 76, Ir: 77, Pt: 78, Au: 79, Hg: 80,
  Tl: 81, Pb: 82, Bi: 83, Po: 84, At: 85, Rn: 86,
  Fr: 87, Ra: 88, Ac: 89, Th: 90, Pa: 91, U: 92,
};

/**
 * Exponential atomic scattering factor approximation:
 * f_j(s) = Z_j * exp(-B_eff * s^2), where s = sin(theta) / lambda (A^-1), B_eff = 2.5 A^2.
 */
export const FORM_FACTOR_B_EFF = 2.5;

export function atomicScatteringFactor(element: string, s: number): number {
  const z = ELEMENT_Z[element] ?? 14; // Fallback to Si-like if unknown
  return z * Math.exp(-FORM_FACTOR_B_EFF * s * s);
}

/**
 * Strip CIF uncertainty parentheses like "3.812(4)" -> 3.812 and handle fractions like "1/3".
 */
export function parseCifNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '?') return null;

  // Strip trailing standard uncertainty e.g. 3.812(4) or 0.2500(12)
  const noUnc = cleaned.replace(/\([^)]*\)$/, '');

  if (noUnc.includes('/')) {
    const parts = noUnc.split('/');
    if (parts.length === 2) {
      const num = Number(parts[0]);
      const den = Number(parts[1]);
      if (Number.isFinite(num) && Number.isFinite(den) && Math.abs(den) > 1e-12) {
        return num / den;
      }
    }
  }

  const val = Number(noUnc);
  return Number.isFinite(val) ? val : null;
}

/**
 * Extract canonical element symbol (e.g. "Co2+" -> "Co", "O1" -> "O", "Fe_3" -> "Fe").
 */
export function extractElementSymbol(raw: string | undefined): string {
  if (!raw) return 'X';
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
  const match = cleaned.match(/^([A-Za-z]{1,2})/);
  if (!match) return 'X';
  const rawSym = match[1];
  const twoChar =
    rawSym.length === 2
      ? rawSym[0].toUpperCase() + rawSym[1].toLowerCase()
      : rawSym[0].toUpperCase();
  if (ELEMENT_Z[twoChar]) return twoChar;
  const oneChar = rawSym[0].toUpperCase();
  if (ELEMENT_Z[oneChar]) return oneChar;
  return twoChar;
}

/**
 * Tokenize CIF 1.1 text respecting comments (#), single/double quoted strings,
 * and semicolon-delimited multiline text blocks.
 */
export function tokenizeCif(text: string): string[] {
  const tokens: string[] = [];
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const len = src.length;
  let i = 0;

  while (i < len) {
    const ch = src[i];

    // Skip whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    // Semicolon-delimited multiline string (must be at start of line)
    if (ch === ';' && (i === 0 || src[i - 1] === '\n')) {
      i++; // skip opening ';'
      const start = i;
      while (i < len) {
        if (src[i] === ';' && src[i - 1] === '\n') {
          break;
        }
        i++;
      }
      tokens.push(src.slice(start, i).trim());
      if (i < len && src[i] === ';') i++;
      continue;
    }

    // Comment until end of line
    if (ch === '#') {
      while (i < len && src[i] !== '\n') i++;
      continue;
    }

    // Quoted string ('...' or "...")
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      const start = i;
      while (i < len) {
        if (
          src[i] === quote &&
          (i + 1 >= len ||
            src[i + 1] === ' ' ||
            src[i + 1] === '\t' ||
            src[i + 1] === '\n' ||
            src[i + 1] === '\r')
        ) {
          break;
        }
        i++;
      }
      tokens.push(src.slice(start, i));
      if (i < len && src[i] === quote) i++;
      continue;
    }

    // Regular unquoted token
    const start = i;
    while (
      i < len &&
      src[i] !== ' ' &&
      src[i] !== '\t' &&
      src[i] !== '\n' &&
      src[i] !== '\r'
    ) {
      i++;
    }
    tokens.push(src.slice(start, i));
  }

  return tokens;
}

interface AffineAxis {
  cx: number;
  cy: number;
  cz: number;
  trans: number;
}

function parseNumberOrFraction(s: string): number {
  if (!s || s === '+') return 1;
  if (s === '-') return -1;
  if (s.includes('/')) {
    const [n, d] = s.split('/');
    const num = Number(n);
    const den = Number(d);
    if (Number.isFinite(num) && Number.isFinite(den) && Math.abs(den) > 1e-12) {
      return num / den;
    }
    return 0;
  }
  const v = Number(s);
  return Number.isFinite(v) ? v : 0;
}

/**
 * Safely parse one component of an affine symmetry operation (e.g. "-x+1/2", "x-y+2/3") without eval().
 */
export function parseSymopAxis(expr: string): AffineAxis {
  const clean = expr.replace(/\s+/g, '').toLowerCase();
  const axis: AffineAxis = { cx: 0, cy: 0, cz: 0, trans: 0 };
  if (!clean) return axis;

  // Match signed terms like "+1/2", "-x", "2*y", "+2/3", "-0.5", "x"
  const termRegex = /[+-]?[^+-]+/g;
  const terms = clean.match(termRegex) ?? [];

  for (const term of terms) {
    const varMatch = term.match(/^([+-]?(?:\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?)?)\*?([xyz])$/);
    if (varMatch) {
      const coeff = parseNumberOrFraction(varMatch[1]);
      const v = varMatch[2];
      if (v === 'x') axis.cx += coeff;
      else if (v === 'y') axis.cy += coeff;
      else if (v === 'z') axis.cz += coeff;
    } else {
      axis.trans += parseNumberOrFraction(term);
    }
  }
  return axis;
}

function parseSymopTriplet(opStr: string): [AffineAxis, AffineAxis, AffineAxis] | null {
  const parts = opStr.split(',');
  if (parts.length !== 3) return null;
  return [
    parseSymopAxis(parts[0]),
    parseSymopAxis(parts[1]),
    parseSymopAxis(parts[2]),
  ];
}

function wrapUnit(v: number): number {
  let w = v - Math.floor(v);
  if (w < 0) w += 1;
  if (Math.abs(w - 1) < 1e-7 || Math.abs(w) < 1e-7) w = 0;
  return w;
}

function periodicDelta(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
}

/**
 * Expand asymmetric unit sites using affine symmetry operations and deduplicate within tol = 1e-3.
 */
export function expandSymmetrySites(
  sites: AtomSite[],
  symops: string[],
  tol = 1e-3
): AtomSite[] {
  const ops = (symops.length > 0 ? symops : ['x,y,z'])
    .map(parseSymopTriplet)
    .filter((o): o is [AffineAxis, AffineAxis, AffineAxis] => o !== null);

  const effectiveOps: Array<[AffineAxis, AffineAxis, AffineAxis]> =
    ops.length > 0 ? ops : [parseSymopTriplet('x,y,z')!];

  const expanded: AtomSite[] = [];

  for (const site of sites) {
    for (const [ax, ay, az] of effectiveOps) {
      const nx = wrapUnit(ax.cx * site.x + ax.cy * site.y + ax.cz * site.z + ax.trans);
      const ny = wrapUnit(ay.cx * site.x + ay.cy * site.y + ay.cz * site.z + ay.trans);
      const nz = wrapUnit(az.cx * site.x + az.cy * site.y + az.cz * site.z + az.trans);

      let duplicate = false;
      for (let i = 0; i < expanded.length; i++) {
        const ex = expanded[i];
        if (
          ex.element === site.element &&
          periodicDelta(ex.x, nx) < tol &&
          periodicDelta(ex.y, ny) < tol &&
          periodicDelta(ex.z, nz) < tol
        ) {
          duplicate = true;
          break;
        }
      }
      if (!duplicate) {
        expanded.push({
          element: site.element,
          x: nx,
          y: ny,
          z: nz,
          occupancy: site.occupancy,
        });
      }
    }
  }

  return expanded;
}

export function parseCif(cifText: string): ParsedCif {
  if (!cifText || !cifText.trim()) {
    throw new Error('CIF content is empty.');
  }

  const tokens = tokenizeCif(cifText);
  const scalars = new Map<string, string>();
  const loops: Array<{ tags: string[]; rows: string[][] }> = [];

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    const lower = tok.toLowerCase();

    if (lower.startsWith('data_')) {
      i++;
      continue;
    }

    if (lower === 'loop_') {
      i++;
      const tags: string[] = [];
      while (i < tokens.length && tokens[i].startsWith('_')) {
        tags.push(tokens[i].toLowerCase());
        i++;
      }
      const rows: string[][] = [];
      if (tags.length > 0) {
        while (i < tokens.length) {
          const nextLower = tokens[i].toLowerCase();
          if (
            tokens[i].startsWith('_') ||
            nextLower === 'loop_' ||
            nextLower.startsWith('data_') ||
            nextLower === 'stop_'
          ) {
            break;
          }
          if (i + tags.length > tokens.length) break;
          rows.push(tokens.slice(i, i + tags.length));
          i += tags.length;
        }
        loops.push({ tags, rows });
      }
      continue;
    }

    if (tok.startsWith('_')) {
      if (i + 1 < tokens.length) {
        scalars.set(lower, tokens[i + 1]);
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    i++;
  }

  const a = parseCifNumber(scalars.get('_cell_length_a'));
  const b = parseCifNumber(scalars.get('_cell_length_b'));
  const c = parseCifNumber(scalars.get('_cell_length_c'));
  const alpha = parseCifNumber(scalars.get('_cell_angle_alpha')) ?? 90;
  const beta = parseCifNumber(scalars.get('_cell_angle_beta')) ?? 90;
  const gamma = parseCifNumber(scalars.get('_cell_angle_gamma')) ?? 90;

  if (a === null || b === null || c === null || a <= 0 || b <= 0 || c <= 0) {
    throw new Error(
      'CIF is missing valid unit cell lengths (_cell_length_a, _cell_length_b, _cell_length_c).'
    );
  }
  if (
    alpha <= 0 || alpha >= 180 ||
    beta <= 0 || beta >= 180 ||
    gamma <= 0 || gamma >= 180
  ) {
    throw new Error('CIF unit cell angles must be strictly between 0° and 180°.');
  }

  // Extract symmetry operations
  const symops: string[] = [];
  for (const loop of loops) {
    const symIdx = loop.tags.findIndex(
      (t) =>
        t === '_space_group_symop_operation_xyz' ||
        t === '_symmetry_equiv_pos_as_xyz'
    );
    if (symIdx !== -1) {
      for (const row of loop.rows) {
        const op = row[symIdx]?.trim();
        if (op && op.includes(',')) symops.push(op);
      }
    }
  }
  if (symops.length === 0) {
    const singleSym =
      scalars.get('_space_group_symop_operation_xyz') ??
      scalars.get('_symmetry_equiv_pos_as_xyz');
    if (singleSym && singleSym.includes(',')) symops.push(singleSym);
  }
  if (symops.length === 0) {
    symops.push('x,y,z');
  }

  // Extract atomic sites
  const asymmetricSites: AtomSite[] = [];
  for (const loop of loops) {
    const xIdx = loop.tags.indexOf('_atom_site_fract_x');
    const yIdx = loop.tags.indexOf('_atom_site_fract_y');
    const zIdx = loop.tags.indexOf('_atom_site_fract_z');
    if (xIdx === -1 || yIdx === -1 || zIdx === -1) continue;

    const typeIdx = loop.tags.indexOf('_atom_site_type_symbol');
    const labelIdx = loop.tags.indexOf('_atom_site_label');
    const occIdx = loop.tags.indexOf('_atom_site_occupancy');

    for (const row of loop.rows) {
      const fx = parseCifNumber(row[xIdx]);
      const fy = parseCifNumber(row[yIdx]);
      const fz = parseCifNumber(row[zIdx]);
      if (fx === null || fy === null || fz === null) continue;

      const rawEl =
        (typeIdx !== -1 ? row[typeIdx] : undefined) ||
        (labelIdx !== -1 ? row[labelIdx] : undefined);
      const element = extractElementSymbol(rawEl);
      const occ = occIdx !== -1 ? parseCifNumber(row[occIdx]) ?? 1.0 : 1.0;

      asymmetricSites.push({
        element,
        x: fx,
        y: fy,
        z: fz,
        occupancy: Math.max(0, occ),
      });
    }
  }

  if (asymmetricSites.length === 0) {
    throw new Error(
      'CIF contains no valid atomic site coordinates (_atom_site_fract_x/y/z).'
    );
  }

  const expandedSites = expandSymmetrySites(asymmetricSites, symops, 1e-3);

  const formula =
    scalars.get('_chemical_formula_sum') ||
    scalars.get('_chemical_formula_structural') ||
    scalars.get('_chemical_formula_moiety') ||
    'Unknown Phase';

  const name =
    scalars.get('_chemical_name_mineral') ||
    scalars.get('_chemical_name_common') ||
    scalars.get('_chemical_name_systematic') ||
    formula;

  const spaceGroup =
    scalars.get('_space_group_name_h-m_alt') ||
    scalars.get('_symmetry_space_group_name_h-m') ||
    scalars.get('_space_group_name_hall') ||
    'P 1';

  const codId =
    scalars.get('_database_code_cod') ||
    scalars.get('_cod_database_code') ||
    undefined;

  return {
    formula: formula.trim(),
    name: name.trim(),
    spaceGroup: spaceGroup.trim(),
    codId: codId?.replace(/[^0-9]/g, '') || undefined,
    cell: { a, b, c, alpha, beta, gamma },
    symops,
    asymmetricSites,
    expandedSites,
  };
}

export interface ReciprocalMetric {
  invV2: number;
  s11: number;
  s22: number;
  s33: number;
  s12: number;
  s23: number;
  s13: number;
  volume: number;
}

/**
 * Exact general triclinic inverse metric tensor components for:
 * 1 / d(hkl)^2 = (1 / V^2) * (S11*h^2 + S22*k^2 + S33*l^2 + 2*S12*h*k + 2*S23*k*l + 2*S13*h*l)
 */
export function computeReciprocalMetric(cell: UnitCell): ReciprocalMetric {
  const { a, b, c } = cell;
  const al = (cell.alpha * Math.PI) / 180;
  const be = (cell.beta * Math.PI) / 180;
  const ga = (cell.gamma * Math.PI) / 180;

  const cosA = Math.cos(al);
  const cosB = Math.cos(be);
  const cosG = Math.cos(ga);
  const sinA = Math.sin(al);
  const sinB = Math.sin(be);
  const sinG = Math.sin(ga);

  const rad = 1 - cosA * cosA - cosB * cosB - cosG * cosG + 2 * cosA * cosB * cosG;
  if (rad <= 1e-12) {
    throw new Error('Degenerate unit cell volume (invalid combination of cell angles).');
  }

  const volume = a * b * c * Math.sqrt(rad);
  const invV2 = 1 / (volume * volume);

  return {
    invV2,
    s11: b * b * c * c * sinA * sinA,
    s22: a * a * c * c * sinB * sinB,
    s33: a * a * b * b * sinG * sinG,
    s12: a * b * c * c * (cosA * cosB - cosG),
    s23: a * a * b * c * (cosB * cosG - cosA),
    s13: a * b * b * c * (cosG * cosA - cosB),
    volume,
  };
}

export function computeTriclinicDSpacing(
  h: number,
  k: number,
  l: number,
  metric: ReciprocalMetric
): number | null {
  if (h === 0 && k === 0 && l === 0) return null;
  const invD2 =
    metric.invV2 *
    (metric.s11 * h * h +
      metric.s22 * k * k +
      metric.s33 * l * l +
      2 * metric.s12 * h * k +
      2 * metric.s23 * k * l +
      2 * metric.s13 * h * l);
  if (invD2 <= 1e-12) return null;
  return 1 / Math.sqrt(invD2);
}

export interface SimulateXrdOptions {
  lambdaAngstrom?: number; // Reference wavelength used to bound 2theta range (default Cu K-alpha 1.5406)
  twoThetaMin?: number; // default 10 deg
  twoThetaMax?: number; // default 80 deg
  minRelativeIntensityPct?: number; // default 0.5%
  mergeToleranceDeg?: number; // default 0.02 deg
}

export function simulatePowderXrdFromCif(
  cifText: string,
  options: SimulateXrdOptions = {}
): SimulatedCifPattern {
  const parsed = parseCif(cifText);
  const lambda = options.lambdaAngstrom ?? 1.5406;
  const twoThetaMin = options.twoThetaMin ?? 10;
  const twoThetaMax = options.twoThetaMax ?? 80;
  const minRelPct = options.minRelativeIntensityPct ?? 0.5;
  const mergeTolDeg = options.mergeToleranceDeg ?? 0.02;

  const metric = computeReciprocalMetric(parsed.cell);
  const sinThetaMax = Math.sin(((Math.min(170, twoThetaMax) * Math.PI) / 180) / 2);
  const sinThetaMin = Math.sin(((Math.max(1, twoThetaMin) * Math.PI) / 180) / 2);

  const dMin = lambda / (2 * sinThetaMax);
  const dMax = lambda / (2 * sinThetaMin);
  const invD2Max = 1 / (dMin * dMin);
  const invD2Min = 1 / (dMax * dMax);

  // Exact Cauchy-Schwarz upper bounds |h| <= a/dMin, capped safely for huge supercells
  let hMax = Math.min(40, Math.floor(parsed.cell.a / dMin) + 1);
  let kMax = Math.min(40, Math.floor(parsed.cell.b / dMin) + 1);
  let lMax = Math.min(40, Math.floor(parsed.cell.c / dMin) + 1);

  // Keep total HKL grid iterations fast (< ~180k) for responsive browser execution
  while ((hMax + 1) * (2 * kMax + 1) * (2 * lMax + 1) > 180000) {
    if (hMax >= kMax && hMax >= lMax && hMax > 6) hMax--;
    else if (kMax >= lMax && kMax > 6) kMax--;
    else if (lMax > 6) lMax--;
    else break;
  }

  const sites = parsed.expandedSites;
  const nSites = sites.length;
  const twoPi = 2 * Math.PI;

  // Pre-unpack site coordinates & atomic numbers for tight inner loop
  const xs = new Float64Array(nSites);
  const ys = new Float64Array(nSites);
  const zs = new Float64Array(nSites);
  const occs = new Float64Array(nSites);
  const zNums = new Float64Array(nSites);
  for (let i = 0; i < nSites; i++) {
    xs[i] = sites[i].x;
    ys[i] = sites[i].y;
    zs[i] = sites[i].z;
    occs[i] = sites[i].occupancy;
    zNums[i] = ELEMENT_Z[sites[i].element] ?? 14;
  }

  interface RawRefl {
    twoTheta: number;
    d: number;
    intensity: number;
    h: number;
    k: number;
    l: number;
  }

  const rawReflections: RawRefl[] = [];

  // Enumerate unique Friedel hemisphere: (h > 0), (h == 0 && k > 0), (h == 0 && k == 0 && l > 0)
  for (let h = 0; h <= hMax; h++) {
    const kStart = h === 0 ? 0 : -kMax;
    for (let k = kStart; k <= kMax; k++) {
      const lStart = h === 0 && k === 0 ? 1 : -lMax;
      for (let l = lStart; l <= lMax; l++) {
        const invD2 =
          metric.invV2 *
          (metric.s11 * h * h +
            metric.s22 * k * k +
            metric.s33 * l * l +
            2 * metric.s12 * h * k +
            2 * metric.s23 * k * l +
            2 * metric.s13 * h * l);

        if (invD2 > invD2Max || invD2 < invD2Min || invD2 <= 1e-12) continue;

        const d = 1 / Math.sqrt(invD2);
        const sinTheta = lambda / (2 * d);
        if (sinTheta >= 0.999999 || sinTheta <= 1e-6) continue;

        const theta = Math.asin(sinTheta);
        const twoTheta = (theta * 360) / Math.PI;
        if (twoTheta < twoThetaMin || twoTheta > twoThetaMax) continue;

        const s = sinTheta / lambda; // = 1 / (2 * d)
        const formDecay = Math.exp(-FORM_FACTOR_B_EFF * s * s);

        let re = 0;
        let im = 0;
        for (let j = 0; j < nSites; j++) {
          const weight = occs[j] * zNums[j] * formDecay;
          const phase = twoPi * (h * xs[j] + k * ys[j] + l * zs[j]);
          re += weight * Math.cos(phase);
          im += weight * Math.sin(phase);
        }

        const f2 = re * re + im * im;
        if (f2 < 1e-6) continue;

        const cosTheta = Math.cos(theta);
        const cos2Theta = Math.cos(2 * theta);
        const lp = (1 + cos2Theta * cos2Theta) / (sinTheta * sinTheta * cosTheta);
        // Factor of 2 accounts for the Friedel mate (-h, -k, -l)
        const intensity = 2 * f2 * lp;

        rawReflections.push({ twoTheta, d, intensity, h, k, l });
      }
    }
  }

  if (rawReflections.length === 0) {
    return { parsed, peaks: [], refLambda: lambda };
  }

  // Sort by 2theta ascending and merge reflections within mergeTolDeg (0.02 deg)
  rawReflections.sort((p1, p2) => p1.twoTheta - p2.twoTheta);

  interface MergedRefl {
    twoTheta: number;
    d: number;
    intensity: number;
    repH: number;
    repK: number;
    repL: number;
    repScore: number;
  }

  const merged: MergedRefl[] = [];
  for (const r of rawReflections) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(r.twoTheta - last.twoTheta) <= mergeTolDeg) {
      const totalI = last.intensity + r.intensity;
      // Intensity-weighted average d-spacing & 2theta
      last.twoTheta =
        (last.twoTheta * last.intensity + r.twoTheta * r.intensity) / totalI;
      last.d = (last.d * last.intensity + r.d * r.intensity) / totalI;
      last.intensity = totalI;
      // Prefer non-negative/cleanest representative (hkl) among highest intensity contributors
      const score =
        r.intensity *
        (r.h >= 0 && r.k >= 0 && r.l >= 0 ? 1.05 : 1.0);
      if (score > last.repScore) {
        last.repH = r.h;
        last.repK = r.k;
        last.repL = r.l;
        last.repScore = score;
      }
    } else {
      merged.push({
        twoTheta: r.twoTheta,
        d: r.d,
        intensity: r.intensity,
        repH: r.h,
        repK: r.k,
        repL: r.l,
        repScore:
          r.intensity * (r.h >= 0 && r.k >= 0 && r.l >= 0 ? 1.05 : 1.0),
      });
    }
  }

  const maxI = Math.max(...merged.map((m) => m.intensity));
  if (maxI <= 0) {
    return { parsed, peaks: [], refLambda: lambda };
  }

  const formatHkl = (h: number, k: number, l: number) => {
    const compact =
      Math.abs(h) < 10 && Math.abs(k) < 10 && Math.abs(l) < 10 && h >= 0 && k >= 0 && l >= 0;
    return compact ? `(${h}${k}${l})` : `(${h} ${k} ${l})`;
  };

  const peaks: SimulatedStickPeak[] = [];
  for (const m of merged) {
    const normI = (m.intensity / maxI) * 100;
    if (normI < minRelPct) continue;
    peaks.push({
      d: Number(m.d.toFixed(5)),
      intensity: Number(normI.toFixed(2)),
      hkl: formatHkl(m.repH, m.repK, m.repL),
      h: m.repH,
      k: m.repK,
      l: m.repL,
    });
  }

  return { parsed, peaks, refLambda: lambda };
}

/**
 * Convert stored { d, intensity, hkl } peak list to active radiation wavelength via Bragg's Law.
 */
export function projectSticksToWavelength(
  peaks: SimulatedStickPeak[],
  lambdaAngstrom: number,
  twoThetaMin = 0,
  twoThetaMax = 175
): Array<SimulatedStickPeak & { twoTheta: number }> {
  const out: Array<SimulatedStickPeak & { twoTheta: number }> = [];
  for (const pk of peaks) {
    if (pk.d <= 0) continue;
    const sinTheta = lambdaAngstrom / (2 * pk.d);
    if (sinTheta <= 0 || sinTheta >= 0.999999) continue;
    const twoTheta = (360 / Math.PI) * Math.asin(sinTheta);
    if (twoTheta >= twoThetaMin && twoTheta <= twoThetaMax) {
      out.push({ ...pk, twoTheta });
    }
  }
  out.sort((a, b) => a.twoTheta - b.twoTheta);
  return out;
}
