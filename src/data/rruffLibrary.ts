import type { RruffReferencePeak } from '../math/rruff';

export type RruffCategory =
  | 'Oxide'
  | 'Battery / Layered'
  | 'Carbon'
  | 'Support / Mineral'
  | 'Carbonate / Sulfide'
  | 'Custom';

export interface RruffReferencePhase {
  id: string;
  name: string;
  formula: string;
  spaceGroup: string;
  category: RruffCategory;
  rruffId?: string;
  laserNm?: number | null;
  locality?: string;
  isCustom?: boolean;
  peaks: RruffReferencePeak[];
}

export const RRUFF_BUILTIN_LIBRARY: RruffReferencePhase[] = [
  {
    id: 'rruff-licoo2',
    name: 'LiCoO2 (Layered)',
    formula: 'LiCoO2',
    spaceGroup: 'R-3m',
    category: 'Battery / Layered',
    peaks: [
      { shift: 486, relIntensity: 55, mode: 'Eg' },
      { shift: 596, relIntensity: 100, mode: 'A1g' },
    ],
  },
  {
    id: 'rruff-co3o4',
    name: 'Co3O4 (Spinel)',
    formula: 'Co3O4',
    spaceGroup: 'Fd-3m',
    category: 'Oxide',
    peaks: [
      { shift: 194, relIntensity: 35, mode: 'F2g' },
      { shift: 482, relIntensity: 45, mode: 'Eg' },
      { shift: 521, relIntensity: 25, mode: 'F2g' },
      { shift: 618, relIntensity: 20, mode: 'F2g' },
      { shift: 691, relIntensity: 100, mode: 'A1g' },
    ],
  },
  {
    id: 'rruff-coooh',
    name: 'CoOOH (Heterogenite)',
    formula: 'CoOOH',
    spaceGroup: 'R-3m',
    category: 'Battery / Layered',
    peaks: [
      { shift: 503, relIntensity: 100, mode: 'Eg' },
      { shift: 605, relIntensity: 35, mode: 'A1g' },
    ],
  },
  {
    id: 'rruff-limn2o4',
    name: 'LiMn2O4 (Spinel)',
    formula: 'LiMn2O4',
    spaceGroup: 'Fd-3m',
    category: 'Battery / Layered',
    peaks: [
      { shift: 483, relIntensity: 25, mode: 'F2g' },
      { shift: 580, relIntensity: 45, mode: 'F2g' },
      { shift: 625, relIntensity: 100, mode: 'A1g' },
    ],
  },
  {
    id: 'rruff-lifepo4',
    name: 'LiFePO4 (Olivine)',
    formula: 'LiFePO4',
    spaceGroup: 'Pnma',
    category: 'Battery / Layered',
    peaks: [
      { shift: 445, relIntensity: 15, mode: 'ν2 PO4' },
      { shift: 630, relIntensity: 20, mode: 'ν4 PO4' },
      { shift: 950, relIntensity: 100, mode: 'ν1 PO4' },
      { shift: 1065, relIntensity: 20, mode: 'ν3 PO4' },
    ],
  },
  {
    id: 'rruff-nio',
    name: 'NiO (Bunsenite)',
    formula: 'NiO',
    spaceGroup: 'Fm-3m',
    category: 'Oxide',
    peaks: [
      { shift: 515, relIntensity: 100, mode: '1P LO' },
      { shift: 730, relIntensity: 30, mode: '2P TO' },
      { shift: 906, relIntensity: 25, mode: 'TO+LO' },
      { shift: 1090, relIntensity: 60, mode: '2P LO' },
    ],
  },
  {
    id: 'rruff-beta-nioh2',
    name: 'β-Ni(OH)2 (Theophrastite)',
    formula: 'Ni(OH)2',
    spaceGroup: 'P-3m1',
    category: 'Battery / Layered',
    peaks: [
      { shift: 312, relIntensity: 50, mode: 'A1g' },
      { shift: 449, relIntensity: 100, mode: 'Eg' },
      { shift: 3581, relIntensity: 85, mode: 'O-H' },
    ],
  },
  {
    id: 'rruff-tio2-anatase',
    name: 'TiO2 (Anatase)',
    formula: 'TiO2',
    spaceGroup: 'I41/amd',
    category: 'Oxide',
    peaks: [
      { shift: 144, relIntensity: 100, mode: 'Eg' },
      { shift: 197, relIntensity: 12, mode: 'Eg' },
      { shift: 399, relIntensity: 25, mode: 'B1g' },
      { shift: 516, relIntensity: 25, mode: 'A1g/B1g' },
      { shift: 639, relIntensity: 30, mode: 'Eg' },
    ],
  },
  {
    id: 'rruff-tio2-rutile',
    name: 'TiO2 (Rutile)',
    formula: 'TiO2',
    spaceGroup: 'P42/mnm',
    category: 'Oxide',
    peaks: [
      { shift: 143, relIntensity: 12, mode: 'B1g' },
      { shift: 235, relIntensity: 35, mode: 'Multi' },
      { shift: 447, relIntensity: 100, mode: 'Eg' },
      { shift: 612, relIntensity: 95, mode: 'A1g' },
    ],
  },
  {
    id: 'rruff-ceo2',
    name: 'CeO2 (Cerianite)',
    formula: 'CeO2',
    spaceGroup: 'Fm-3m',
    category: 'Oxide',
    peaks: [
      { shift: 465, relIntensity: 100, mode: 'F2g' },
      { shift: 595, relIntensity: 18, mode: 'D-defect' },
    ],
  },
  {
    id: 'rruff-alpha-fe2o3',
    name: 'α-Fe2O3 (Hematite)',
    formula: 'Fe2O3',
    spaceGroup: 'R-3c',
    category: 'Oxide',
    peaks: [
      { shift: 225, relIntensity: 75, mode: 'A1g' },
      { shift: 293, relIntensity: 100, mode: 'Eg' },
      { shift: 411, relIntensity: 55, mode: 'Eg' },
      { shift: 498, relIntensity: 25, mode: 'A1g' },
      { shift: 612, relIntensity: 30, mode: 'Eg' },
      { shift: 1320, relIntensity: 40, mode: '2LO' },
    ],
  },
  {
    id: 'rruff-fe3o4',
    name: 'Fe3O4 (Magnetite)',
    formula: 'Fe3O4',
    spaceGroup: 'Fd-3m',
    category: 'Oxide',
    peaks: [
      { shift: 306, relIntensity: 20, mode: 'T2g' },
      { shift: 538, relIntensity: 35, mode: 'T2g' },
      { shift: 668, relIntensity: 100, mode: 'A1g' },
    ],
  },
  {
    id: 'rruff-cuo',
    name: 'CuO (Tenorite)',
    formula: 'CuO',
    spaceGroup: 'C2/c',
    category: 'Oxide',
    peaks: [
      { shift: 296, relIntensity: 100, mode: 'Ag' },
      { shift: 345, relIntensity: 35, mode: 'Bg' },
      { shift: 630, relIntensity: 40, mode: 'Bg' },
    ],
  },
  {
    id: 'rruff-cu2o',
    name: 'Cu2O (Cuprite)',
    formula: 'Cu2O',
    spaceGroup: 'Pn-3m',
    category: 'Oxide',
    peaks: [
      { shift: 148, relIntensity: 45, mode: 'T2g' },
      { shift: 218, relIntensity: 100, mode: '2Eu' },
      { shift: 515, relIntensity: 20, mode: 'T2g' },
      { shift: 635, relIntensity: 40, mode: 'T1u' },
    ],
  },
  {
    id: 'rruff-zno',
    name: 'ZnO (Wurtzite)',
    formula: 'ZnO',
    spaceGroup: 'P63mc',
    category: 'Oxide',
    peaks: [
      { shift: 99, relIntensity: 60, mode: 'E2-low' },
      { shift: 332, relIntensity: 20, mode: 'Multi' },
      { shift: 438, relIntensity: 100, mode: 'E2-high' },
      { shift: 574, relIntensity: 25, mode: 'A1-LO' },
    ],
  },
  {
    id: 'rruff-mno2',
    name: 'MnO2 (Pyrolusite / β)',
    formula: 'MnO2',
    spaceGroup: 'P42/mnm',
    category: 'Oxide',
    peaks: [
      { shift: 538, relIntensity: 35, mode: 'Mn-O' },
      { shift: 665, relIntensity: 100, mode: 'A1g' },
    ],
  },
  {
    id: 'rruff-zro2',
    name: 'ZrO2 (Baddeleyite, Monoclinic)',
    formula: 'ZrO2',
    spaceGroup: 'P21/c',
    category: 'Oxide',
    peaks: [
      { shift: 178, relIntensity: 85 },
      { shift: 190, relIntensity: 80 },
      { shift: 334, relIntensity: 45 },
      { shift: 382, relIntensity: 45 },
      { shift: 476, relIntensity: 100 },
      { shift: 616, relIntensity: 55 },
      { shift: 638, relIntensity: 65 },
    ],
  },
  {
    id: 'rruff-alpha-al2o3',
    name: 'α-Al2O3 (Corundum)',
    formula: 'Al2O3',
    spaceGroup: 'R-3c',
    category: 'Support / Mineral',
    peaks: [
      { shift: 378, relIntensity: 45, mode: 'Eg' },
      { shift: 417, relIntensity: 100, mode: 'A1g' },
      { shift: 430, relIntensity: 20, mode: 'Eg' },
      { shift: 645, relIntensity: 35, mode: 'A1g' },
      { shift: 750, relIntensity: 35, mode: 'Eg' },
    ],
  },
  {
    id: 'rruff-alpha-sio2',
    name: 'α-SiO2 (Quartz)',
    formula: 'SiO2',
    spaceGroup: 'P3121',
    category: 'Support / Mineral',
    peaks: [
      { shift: 128, relIntensity: 25 },
      { shift: 206, relIntensity: 35 },
      { shift: 464, relIntensity: 100, mode: 'A1' },
    ],
  },
  {
    id: 'rruff-silicon',
    name: 'Silicon Wafer (Calibration Std)',
    formula: 'Si',
    spaceGroup: 'Fd-3m',
    category: 'Support / Mineral',
    peaks: [
      { shift: 303, relIntensity: 15, mode: '2TA' },
      { shift: 520.7, relIntensity: 100, mode: 'T2g' },
      { shift: 965, relIntensity: 20, mode: '2TO' },
    ],
  },
  {
    id: 'rruff-graphite',
    name: 'Graphite (HOPG)',
    formula: 'C',
    spaceGroup: 'P63/mmc',
    category: 'Carbon',
    peaks: [
      { shift: 1582, relIntensity: 100, mode: 'G' },
      { shift: 2720, relIntensity: 45, mode: '2D' },
    ],
  },
  {
    id: 'rruff-rgo',
    name: 'Disordered Carbon / rGO',
    formula: 'C',
    spaceGroup: 'sp2/sp3',
    category: 'Carbon',
    peaks: [
      { shift: 1350, relIntensity: 95, mode: 'D' },
      { shift: 1585, relIntensity: 100, mode: 'G' },
      { shift: 1620, relIntensity: 25, mode: "D'" },
      { shift: 2690, relIntensity: 30, mode: '2D' },
    ],
  },
  {
    id: 'rruff-diamond',
    name: 'Diamond',
    formula: 'C',
    spaceGroup: 'Fd-3m',
    category: 'Carbon',
    peaks: [{ shift: 1332, relIntensity: 100, mode: 'T2g' }],
  },
  {
    id: 'rruff-li2co3',
    name: 'Li2CO3 (Surface Carbonate)',
    formula: 'Li2CO3',
    spaceGroup: 'C2/c',
    category: 'Carbonate / Sulfide',
    peaks: [
      { shift: 156, relIntensity: 30, mode: 'Lattice' },
      { shift: 193, relIntensity: 25, mode: 'Lattice' },
      { shift: 1090, relIntensity: 100, mode: 'ν1 CO3' },
    ],
  },
  {
    id: 'rruff-caco3',
    name: 'CaCO3 (Calcite)',
    formula: 'CaCO3',
    spaceGroup: 'R-3c',
    category: 'Carbonate / Sulfide',
    peaks: [
      { shift: 156, relIntensity: 25, mode: 'Lattice' },
      { shift: 282, relIntensity: 40, mode: 'Lattice' },
      { shift: 712, relIntensity: 20, mode: 'ν4' },
      { shift: 1086, relIntensity: 100, mode: 'ν1 CO3' },
    ],
  },
  {
    id: 'rruff-2h-mos2',
    name: '2H-MoS2 (Molybdenite)',
    formula: 'MoS2',
    spaceGroup: 'P63/mmc',
    category: 'Carbonate / Sulfide',
    peaks: [
      { shift: 383, relIntensity: 85, mode: 'E2g1' },
      { shift: 408, relIntensity: 100, mode: 'A1g' },
    ],
  },
];

export const CUSTOM_RRUFF_STORAGE_KEY = 'phaselab_custom_rruff_library_v1';

export function loadCustomRruffLibrary(): RruffReferencePhase[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_RRUFF_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RruffReferencePhase =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Array.isArray(item.peaks) &&
          item.peaks.length > 0
      )
      .map((item) => ({
        ...item,
        category: 'Custom' as const,
        isCustom: true,
      }));
  } catch {
    return [];
  }
}

export function saveCustomRruffLibrary(entries: RruffReferencePhase[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CUSTOM_RRUFF_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota or private-browsing failures silently
  }
}
