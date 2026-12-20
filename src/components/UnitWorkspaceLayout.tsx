import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, SlidersHorizontal } from 'lucide-react';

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
 * - Default state: collapsed (`open = false`) so the interactive 3D/2D model centers cleanly
 *   and maximizes available learning space on desktop, tablet, and mobile.
 * - Desktop & landscape: expands/collapses on the RIGHT side.
 * - Mobile portrait: expands/collapses cleanly from the BOTTOM (J-EM style), leaving
 *   the footer ConceptDrawer ("歸納" / "原理解說") completely independent underneath.
 * - Toggling open/closed preserves all experiment parameters, camera orientation, and animation state.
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
      <div className={`em-stage ${stageClassName}`}>{stage}</div>

      <aside
        className={`em-controls-shell ${controlsOpen ? 'is-open' : 'is-collapsed'}`}
        aria-label={controlsAriaLabel}
      >
        {/* Toggle handle: vertical right rail button on desktop/landscape, bottom bar handle on mobile portrait */}
        <button
          type="button"
          className="em-controls-toggle"
          aria-expanded={controlsOpen}
          aria-label={controlsOpen ? '收合操作選單' : '展開操作選單'}
          onClick={() => setControlsOpen((v) => !v)}
        >
          <span className="em-toggle-landscape-content">
            {controlsOpen ? (
              <>
                <SlidersHorizontal size={14} />
                <span>操作選單</span>
                <ChevronRight size={15} className="em-toggle-chevron-end" />
              </>
            ) : (
              <>
                <ChevronLeft size={15} />
                <SlidersHorizontal size={14} />
                <span className="em-vertical-label">操作選單</span>
              </>
            )}
          </span>
          <span className="em-toggle-portrait-content">
            <SlidersHorizontal size={14} />
            <span>{controlsOpen ? '收合選單' : '操作選單'}</span>
            {controlsOpen ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </span>
        </button>

        {/* Controls content kept mounted & independently scrollable when open */}
        <div className="em-controls" hidden={!controlsOpen}>
          {controls}
        </div>
      </aside>
    </div>
  );
};
