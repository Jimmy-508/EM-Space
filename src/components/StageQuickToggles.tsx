import React from 'react';
import { Hand, Power } from 'lucide-react';

interface StageQuickTogglesProps {
  /** Show the hand-model quick toggle (top of the stack) */
  handActive?: boolean;
  onToggleHand?: () => void;
  handLabel?: string;
  /** Show the power quick toggle (bottom of the stack) */
  powerActive?: boolean;
  onTogglePower?: () => void;
  powerLabel?: string;
}

/**
 * Floating circular icon buttons in a horizontal row at the bottom-right of
 * the 3D stage: hand model on the left, power on the right. Both bind to the
 * exact same state/setter as the side-panel controls, so the two UIs always
 * stay in sync.
 */
export const StageQuickToggles: React.FC<StageQuickTogglesProps> = ({
  handActive,
  onToggleHand,
  handLabel = '右手模型',
  powerActive,
  onTogglePower,
  powerLabel = '通電開關',
}) => {
  if (!onToggleHand && !onTogglePower) return null;
  return (
    <div className="em-stage-quick-stack">
      {onToggleHand && (
        <button
          type="button"
          className={`em-quick-btn ${handActive ? 'is-active' : ''}`}
          aria-label={handLabel}
          aria-pressed={!!handActive}
          title={handLabel}
          onClick={onToggleHand}
        >
          <Hand size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
      {onTogglePower && (
        <button
          type="button"
          className={`em-quick-btn ${powerActive ? 'is-active' : ''}`}
          aria-label={powerLabel}
          aria-pressed={!!powerActive}
          title={powerLabel}
          onClick={onTogglePower}
        >
          <Power size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
