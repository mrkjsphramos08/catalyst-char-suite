import {
  FTIR_FUNCTIONAL_GROUPS,
  type FtirFunctionalGroup,
  type FtirMaterialFamily,
} from '../math/ftir';

const SILICA_GROUPS: FtirFunctionalGroup[] = [
  {
    id: 'oh',
    label: 'O–H silanol (3200–3650 cm⁻¹)',
    shortLabel: 'O–H silanol',
    minCm: 3200,
    maxCm: 3650,
    color: '#2563EB',
    description: 'Hydrogen-bonded surface silanol (Si–OH) and physisorbed water O–H stretching',
  },
  {
    id: 'cc-h2o',
    label: 'H–O–H bend (1600–1660 cm⁻¹)',
    shortLabel: 'H–O–H bend',
    minCm: 1600,
    maxCm: 1660,
    color: '#059669',
    description: 'Molecular bending mode of physisorbed H₂O on hydroxylated silica surfaces',
  },
  {
    id: 'co-sio',
    label: 'Si–O–Si asym. (1000–1250 cm⁻¹)',
    shortLabel: 'Si–O–Si asym.',
    minCm: 1000,
    maxCm: 1250,
    color: '#1E3A5F',
    description: 'Strong asymmetric Si–O–Si siloxane network stretching (TO/LO envelope)',
  },
  {
    id: 'sio-sym',
    label: 'Si–O–Si sym. (780–830 cm⁻¹)',
    shortLabel: 'Si–O–Si sym.',
    minCm: 780,
    maxCm: 830,
    color: '#0D9488',
    description: 'Symmetric Si–O–Si siloxane ring stretching vibration',
  },
  {
    id: 'mo-lattice',
    label: 'Si–O–Si bend (440–500 cm⁻¹)',
    shortLabel: 'Si–O–Si bend',
    minCm: 440,
    maxCm: 500,
    color: '#C81E1E',
    description: 'O–Si–O / Si–O–Si tetrahedral rocking and bending mode',
  },
];

const OXIDES_GROUPS: FtirFunctionalGroup[] = [
  {
    id: 'oh',
    label: 'O–H surface (3200–3650 cm⁻¹)',
    shortLabel: 'O–H surface',
    minCm: 3200,
    maxCm: 3650,
    color: '#2563EB',
    description: 'Surface hydroxyl (M–OH) and adsorbed water O–H stretching',
  },
  {
    id: 'cc-h2o',
    label: 'H–O–H bend (1580–1660 cm⁻¹)',
    shortLabel: 'H–O–H bend',
    minCm: 1580,
    maxCm: 1660,
    color: '#059669',
    description: 'Bending vibration of molecular water adsorbed on oxide surfaces',
  },
  {
    id: 'carbonate',
    label: 'Surface CO₃²⁻ (1350–1500 cm⁻¹)',
    shortLabel: 'Surface CO₃²⁻',
    minCm: 1350,
    maxCm: 1500,
    color: '#9333EA',
    description: 'Chemisorbed surface carbonate / bicarbonate species from ambient CO₂',
  },
  {
    id: 'mo-lattice',
    label: 'M–O lattice (400–750 cm⁻¹)',
    shortLabel: 'M–O lattice',
    minCm: 400,
    maxCm: 750,
    color: '#C81E1E',
    description: 'Transition-metal–oxygen lattice stretching and spinel/perovskite framework modes',
  },
];

const CARBON_GROUPS: FtirFunctionalGroup[] = [
  {
    id: 'oh',
    label: 'O–H stretch (3200–3650 cm⁻¹)',
    shortLabel: 'O–H',
    minCm: 3200,
    maxCm: 3650,
    color: '#2563EB',
    description: 'Broad hydroxyl / carboxyl O–H stretching in oxidized carbon frameworks',
  },
  {
    id: 'ch',
    label: 'C–H stretch (2850–3000 cm⁻¹)',
    shortLabel: 'C–H',
    minCm: 2850,
    maxCm: 3000,
    color: '#0D9488',
    description: 'Aliphatic sp³ C–H symmetric and asymmetric stretching',
  },
  {
    id: 'co-double',
    label: 'C=O stretch (1680–1760 cm⁻¹)',
    shortLabel: 'C=O',
    minCm: 1680,
    maxCm: 1760,
    color: '#D97706',
    description: 'Carboxylic acid, ketone, lactone, and ester carbonyl stretching',
  },
  {
    id: 'cc-h2o',
    label: 'Aromatic C=C (1580–1660 cm⁻¹)',
    shortLabel: 'Aromatic C=C',
    minCm: 1580,
    maxCm: 1660,
    color: '#059669',
    description: 'Graphitic sp² C=C skeletal vibration and overlapping H–O–H bend',
  },
  {
    id: 'carbonate',
    label: 'C–OH / C–H (1350–1500 cm⁻¹)',
    shortLabel: 'C–OH / C–H',
    minCm: 1350,
    maxCm: 1500,
    color: '#9333EA',
    description: 'C–OH bending, phenolic O–H deformation, and aliphatic CH₂/CH₃ scissoring',
  },
  {
    id: 'co-sio',
    label: 'C–O epoxy / alkoxy (1000–1250 cm⁻¹)',
    shortLabel: 'C–O epoxy',
    minCm: 1000,
    maxCm: 1250,
    color: '#1E3A5F',
    description: 'Epoxy (C–O–C) and alkoxy (C–O) stretching bands in graphene oxide / organics',
  },
];

const CARBONATES_GROUPS: FtirFunctionalGroup[] = [
  {
    id: 'oh',
    label: 'O–H (OH⁻) (3200–3650 cm⁻¹)',
    shortLabel: 'O–H (OH⁻)',
    minCm: 3200,
    maxCm: 3650,
    color: '#2563EB',
    description: 'Structural hydroxide (OH⁻) and interlayer water stretching',
  },
  {
    id: 'cc-h2o',
    label: 'H–O–H bend (1580–1660 cm⁻¹)',
    shortLabel: 'H–O–H bend',
    minCm: 1580,
    maxCm: 1660,
    color: '#059669',
    description: 'Interlayer or adsorbed water bending mode',
  },
  {
    id: 'carbonate',
    label: 'CO₃²⁻ (ν₃) (1350–1500 cm⁻¹)',
    shortLabel: 'CO₃²⁻ (ν₃)',
    minCm: 1350,
    maxCm: 1500,
    color: '#9333EA',
    description: 'Asymmetric C–O stretching mode (ν₃) of planar carbonate anions',
  },
  {
    id: 'co3-v2',
    label: 'CO₃²⁻ (ν₂) (840–900 cm⁻¹)',
    shortLabel: 'CO₃²⁻ (ν₂)',
    minCm: 840,
    maxCm: 900,
    color: '#0D9488',
    description: 'Sharp out-of-plane carbonate bending mode (ν₂)',
  },
  {
    id: 'co3-v4',
    label: 'CO₃²⁻ (ν₄) (680–760 cm⁻¹)',
    shortLabel: 'CO₃²⁻ (ν₄)',
    minCm: 680,
    maxCm: 760,
    color: '#D97706',
    description: 'In-plane carbonate deformation mode (ν₄)',
  },
  {
    id: 'mo-lattice',
    label: 'M–O / M–OH (400–650 cm⁻¹)',
    shortLabel: 'M–O / M–OH',
    minCm: 400,
    maxCm: 650,
    color: '#C81E1E',
    description: 'Metal–oxygen and metal–hydroxyl lattice translation / libration modes',
  },
];

/**
 * Returns the diagnostic FTIR functional-group overlay list tailored to the active Material Family.
 * Keeps plot top-brackets and dock toggle chips chemically consistent with the selected material.
 */
export function getFtirOverlayGroups(family: FtirMaterialFamily): FtirFunctionalGroup[] {
  switch (family) {
    case 'silica':
      return SILICA_GROUPS;
    case 'oxides':
      return OXIDES_GROUPS;
    case 'carbon':
      return CARBON_GROUPS;
    case 'carbonates':
      return CARBONATES_GROUPS;
    case 'auto':
    default:
      return FTIR_FUNCTIONAL_GROUPS;
  }
}

export function getDefaultActiveFtirGroupIds(family: FtirMaterialFamily): string[] {
  switch (family) {
    case 'silica':
      return SILICA_GROUPS.map((g) => g.id);
    case 'oxides':
      return ['oh', 'cc-h2o', 'carbonate', 'mo-lattice'];
    case 'carbon':
      return ['oh', 'ch', 'co-double', 'cc-h2o', 'co-sio'];
    case 'carbonates':
      return ['oh', 'carbonate', 'co3-v2', 'co3-v4', 'mo-lattice'];
    case 'auto':
    default:
      return ['oh', 'cc-h2o', 'co-sio', 'mo-lattice'];
  }
}
