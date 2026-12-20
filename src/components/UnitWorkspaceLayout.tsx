import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';

interface UnitWorkspaceLayoutProps {
  /** Interactive 3D / 2D stage content (never unmounted when drawer toggles) */
  stage: React.ReactNode;
  /** Controls placed inside the collapsible side/bottom panel */
  controls: React.ReactNode;
  /** Accessible label for the controls region */
  controlsAriaLabel: string;
  /** Extra class on the .em-stage container if needed */
  stageClassName?: string;
}

/**
 * Unified collapsible interactive workspace for Units 01–08 (not used in Unit 09 Quiz).
 * - Adopts J-EM's clean floating edge-tab design: single directional chevron + short label,
 *   no redundant menu icon, rounded edge tab with soft shadow in the active theme palette.
 * - Default state: collapsed (`open = false`) so the 2D/3D model centers cleanly in the
 *   full available stage area on desktop, tablet, and mobile.
 * - Desktop & landscape: floating vertical tab centered on the right edge of the stage.
 * - Mobile portrait: floating horizontal tab centered cleanly beneath the stage, leaving
 *   the footer ConceptDrawer ("歸納" / "原理解說") completely independent underneath.
 * - Toggling open/closed never resets experiment parameters, camera angle, or animation state.
 */
export const UnitWorkspaceLayout: React.FC<UnitWorkspaceLayoutProps> = ({
  stage,
  controls,
  controlsAriaLabel,
  stageClassName = '',
}) => {
  const [controlsOpen, setControlsOpen] = useState(false);

  return (
    <div
      className={`em-workspace has-collapsible-controls ${
        controlsOpen ? 'is-controls-open' : 'is-controls-collapsed'
      }`}
    >
      <div className={`em-stage ${stageClassName}`}>
        {stage}

        {/* Desktop & Landscape floating edge tab: vertically centered on the right edge of the stage */}
        <button
          type="button"
          className="em-edge-tab em-edge-tab-landscape"
          aria-expanded={controlsOpen}
          aria-label={controlsOpen ? '收合操作選單' : '展開操作選單'}
          onClick={() => setControlsOpen((v) => !v)}
        >
          <span className="em-edge-tab-label">{controlsOpen ? '收合選單' : '操作選單'}</span>
          {controlsOpen ? (
            <ChevronRight size={17} strokeWidth={2.5} className="em-edge-tab-chev" aria-hidden="true" />
          ) : (
            <ChevronLeft size={17} strokeWidth={2.5} className="em-edge-tab-chev" aria-hidden="true" />
          )}
        </button>
      </div>

      <aside
        className={`em-controls-shell ${controlsOpen ? 'is-open' : 'is-collapsed'}`}
        aria-label={controlsAriaLabel}
      >
        {/* Mobile Portrait floating edge tab: horizontally centered below the interactive stage */}
        <button
          type="button"
          className="em-edge-tab em-edge-tab-portrait"
          aria-expanded={controlsOpen}
          aria-label={controlsOpen ? '收合操作選單' : '展開操作選單'}
          onClick={() => setControlsOpen((v) => !v)}
        >
          <span className="em-edge-tab-label">{controlsOpen ? '收合選單' : '操作選單'}</span>
          {controlsOpen ? (
            <ChevronDown size={17} strokeWidth={2.5} className="em-edge-tab-chev" aria-hidden="true" />
          ) : (
            <ChevronUp size={17} strokeWidth={2.5} className="em-edge-tab-chev" aria-hidden="true" />
          )}
        </button>

        {/* Controls content kept mounted & independently scrollable when open */}
        <div className="em-controls" hidden={!controlsOpen}>
          {controls}
        </div>
      </aside>
    </div>
  );
};
