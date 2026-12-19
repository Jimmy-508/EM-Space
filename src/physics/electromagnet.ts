export type CoreMaterial = 'none' | 'soft_iron' | 'copper';

export interface ElectromagnetConfig {
  switchClosed: boolean;
  /** Current magnitude (0.5 to 5.0 A) */
  currentAmp: number;
  /** Coil turns within the same fixed coil length (10 to 60 turns) */
  turns: number;
  /** Core inserted inside the coil */
  core: CoreMaterial;
  /** +1 => Left N / Right S, -1 => Right N / Left S */
  batteryPolarity: 1 | -1;
}

export const DEFAULT_ELECTROMAGNET_CONFIG: ElectromagnetConfig = {
  switchClosed: true,
  currentAmp: 2.5,
  turns: 30,
  core: 'soft_iron',
  batteryPolarity: 1,
};

export interface ElectromagnetResult {
  /** Dimensionless relative magnetic field strength index (0 to ~100) for teaching comparison */
  relativeStrength: number;
  /** Qualitative strength label in Traditional Chinese */
  strengthLevelZh: string;
  /** Simulated number of paperclips attracted (teaching simulation, NOT lab measurement) */
  simulatedPaperclips: number;
  /** Which end is N pole */
  nPoleEnd: 'left' | 'right' | 'none';
  sPoleEnd: 'left' | 'right' | 'none';
  /** Effective permeability multiplier */
  coreFactor: number;
}

export const CORE_LABELS_ZH: Record<CoreMaterial, string> = {
  none: '無鐵芯（空氣）',
  soft_iron: '軟鐵芯',
  copper: '銅棒（非磁性）',
};

const CORE_MULTIPLIER: Record<CoreMaterial, number> = {
  none: 1.0,
  copper: 1.0,
  soft_iron: 4.2,
};

/**
 * Computes relative magnetic strength and simulated paperclip attraction for an electromagnet.
 * Strictly obeys controlled-variable monotonic relationships:
 * - Higher current => stronger magnetic field
 * - More turns (same coil length) => stronger magnetic field
 * - Soft iron core => substantially stronger than air or copper
 * - Switch open => zero magnetic strength
 */
export function computeElectromagnet(cfg: ElectromagnetConfig): ElectromagnetResult {
  const coreFactor = CORE_MULTIPLIER[cfg.core];
  if (!cfg.switchClosed || cfg.currentAmp <= 0 || cfg.turns <= 0) {
    return {
      relativeStrength: 0,
      strengthLevelZh: '無磁性（斷路）',
      simulatedPaperclips: 0,
      nPoleEnd: 'none',
      sPoleEnd: 'none',
      coreFactor,
    };
  }

  // Normalized to roughly 0..100 across max (I=5, N=60, soft_iron=4.2 => 5*60*4.2 = 1260)
  const raw = cfg.currentAmp * cfg.turns * coreFactor;
  const relativeStrength = Math.round((raw / 1260) * 1000) / 10;

  // Monotonic simulated count of small iron clips (0..24), clearly tagged as teaching simulation in UI
  const simulatedPaperclips = Math.min(24, Math.max(0, Math.round(raw / 52)));

  let strengthLevelZh = '微弱';
  if (relativeStrength >= 60) strengthLevelZh = '極強';
  else if (relativeStrength >= 35) strengthLevelZh = '強';
  else if (relativeStrength >= 16) strengthLevelZh = '中等';
  else if (relativeStrength >= 5) strengthLevelZh = '偏弱';

  return {
    relativeStrength,
    strengthLevelZh,
    simulatedPaperclips,
    nPoleEnd: cfg.batteryPolarity === 1 ? 'left' : 'right',
    sPoleEnd: cfg.batteryPolarity === 1 ? 'right' : 'left',
    coreFactor,
  };
}

export type ComparisonPresetId = 'current' | 'turns' | 'core';

export interface ComparisonPreset {
  id: ComparisonPresetId;
  title: string;
  controlledNote: string;
  leftLabel: string;
  rightLabel: string;
  leftConfig: ElectromagnetConfig;
  rightConfig: ElectromagnetConfig;
}

export const ELECTROMAGNET_COMPARISONS: ComparisonPreset[] = [
  {
    id: 'current',
    title: '比較電流大小',
    controlledNote: '控制變因：相同線圈匝數（30匝）、相同軟鐵芯',
    leftLabel: 'A 組（較小電流）',
    rightLabel: 'B 組（較大電流）',
    leftConfig: {
      switchClosed: true,
      currentAmp: 1.5,
      turns: 30,
      core: 'soft_iron',
      batteryPolarity: 1,
    },
    rightConfig: {
      switchClosed: true,
      currentAmp: 4.0,
      turns: 30,
      core: 'soft_iron',
      batteryPolarity: 1,
    },
  },
  {
    id: 'turns',
    title: '比較線圈匝數',
    controlledNote: '控制變因：相同電流（2.5 A）、相同線圈長度與軟鐵芯',
    leftLabel: 'A 組（20 匝）',
    rightLabel: 'B 組（50 匝）',
    leftConfig: {
      switchClosed: true,
      currentAmp: 2.5,
      turns: 20,
      core: 'soft_iron',
      batteryPolarity: 1,
    },
    rightConfig: {
      switchClosed: true,
      currentAmp: 2.5,
      turns: 50,
      core: 'soft_iron',
      batteryPolarity: 1,
    },
  },
  {
    id: 'core',
    title: '比較鐵芯條件',
    controlledNote: '控制變因：相同電流（3.0 A）、相同匝數（40匝）',
    leftLabel: 'A 組（無鐵芯）',
    rightLabel: 'B 組（插入軟鐵芯）',
    leftConfig: {
      switchClosed: true,
      currentAmp: 3.0,
      turns: 40,
      core: 'none',
      batteryPolarity: 1,
    },
    rightConfig: {
      switchClosed: true,
      currentAmp: 3.0,
      turns: 40,
      core: 'soft_iron',
      batteryPolarity: 1,
    },
  },
];
