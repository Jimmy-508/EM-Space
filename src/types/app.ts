import { UnitId } from '../physics/constants';

export type ThemeMode = 'cosmic' | 'dark' | 'light';
export type FontSizeMode = 'sm' | 'md' | 'lg';

export interface PredictionState {
  enabled: boolean;
  revealed: boolean;
  hideField: boolean;
  hidePoles: boolean;
  hideForce: boolean;
}

export interface UnitCommonProps {
  theme: ThemeMode;
  paused: boolean;
  showLabels?: boolean;
  resetSignal: number;
  prediction: PredictionState;
  onRevealPrediction: () => void;
  onRequestReset?: () => void;
  onNavigateUnit?: (unitId: UnitId) => void;
}
