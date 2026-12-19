import React from 'react';
import { Eye } from 'lucide-react';
import { PredictionState } from '../types/app';

interface PredictionOverlayProps {
  prediction: PredictionState;
  label: string;
  onReveal: () => void;
}

export const PredictionOverlay: React.FC<PredictionOverlayProps> = ({
  prediction,
  label,
  onReveal,
}) => {
  if (!prediction.enabled || prediction.revealed) return null;
  return (
    <div className="em-predict-mask-badge">
      <span>預測中：{label}已隱藏</span>
      <button type="button" className="em-icon-btn is-warn" onClick={onReveal}>
        <Eye size={14} />
        <span>揭曉</span>
      </button>
    </div>
  );
};
