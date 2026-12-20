import React, { useEffect, useState } from 'react';
import { UnitId, UNITS } from './physics/constants';
import { FontSizeMode, PredictionState, ThemeMode } from './types/app';
import { DisplaySettingsProvider } from './context/DisplayContext';
import { TeacherToolbar } from './components/TeacherToolbar';
import { ConceptDrawer } from './components/ConceptDrawer';
import { Unit01MagnetField } from './units/Unit01MagnetField';
import { Unit02Oersted } from './units/Unit02Oersted';
import { Unit03StraightWire } from './units/Unit03StraightWire';
import { Unit04Solenoid } from './units/Unit04Solenoid';
import { Unit05Electromagnet } from './units/Unit05Electromagnet';
import { Unit06RightHandPalm } from './units/Unit06RightHandPalm';
import { Unit07DCMotor } from './units/Unit07DCMotor';
import { Unit08Induction } from './units/Unit08Induction';
import { Unit09Quiz } from './units/Unit09Quiz';

const STORAGE_THEME = 'em-space-theme';
const STORAGE_FONT = 'em-space-font';
const STORAGE_LABELS = 'em-space-show-labels';

function readStoredLabels(): boolean {
  try {
    const v = localStorage.getItem(STORAGE_LABELS);
    if (v === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

function readStoredTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(STORAGE_THEME);
    if (v === 'cosmic' || v === 'dark' || v === 'light') return v;
  } catch {
    // ignore storage errors
  }
  return 'cosmic';
}

function readStoredFont(): FontSizeMode {
  try {
    const v = localStorage.getItem(STORAGE_FONT);
    if (v === 'sm' || v === 'md' || v === 'lg') return v;
  } catch {
    // ignore storage errors
  }
  return 'md';
}

export const App: React.FC = () => {
  const [activeUnit, setActiveUnit] = useState<UnitId>('01');
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  const [fontSize, setFontSize] = useState<FontSizeMode>(readStoredFont);
  const [showLabels, setShowLabels] = useState<boolean>(readStoredLabels);
  const [paused, setPaused] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(true);
  const [headerCollapsedMobile, setHeaderCollapsedMobile] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [prediction, setPrediction] = useState<PredictionState>({
    enabled: false,
    revealed: false,
    hideField: true,
    hidePoles: true,
    hideForce: true,
  });

  // Sync theme & font size to <html> and persist locally
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(STORAGE_THEME, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-font-size', fontSize);
    try {
      localStorage.setItem(STORAGE_FONT, fontSize);
    } catch {
      // ignore
    }
  }, [fontSize]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LABELS, String(showLabels));
    } catch {
      // ignore
    }
  }, [showLabels]);

  // Listen for fullscreen changes
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be unsupported on some mobile browsers
    }
  };

  const cycleFontSize = () => {
    setFontSize((f) => (f === 'sm' ? 'md' : f === 'md' ? 'lg' : 'sm'));
  };

  const handleSelectUnit = (id: UnitId) => {
    setActiveUnit(id);
    // Reset reveal state when entering a new unit during prediction mode
    if (prediction.enabled) {
      setPrediction((p) => ({ ...p, revealed: false }));
    }
  };

  const currentUnitMeta = UNITS.find((u) => u.id === activeUnit) ?? UNITS[0];

  const commonProps = {
    theme,
    paused,
    showLabels,
    resetSignal,
    prediction,
    onRevealPrediction: () => setPrediction((p) => ({ ...p, revealed: true })),
    onRequestReset: () => setResetSignal((s) => s + 1),
    onNavigateUnit: handleSelectUnit,
  };

  return (
    <DisplaySettingsProvider showLabels={showLabels}>
      <div className="em-app">
        <TeacherToolbar
          theme={theme}
          onThemeChange={setTheme}
          fontSize={fontSize}
          onCycleFontSize={cycleFontSize}
          showLabels={showLabels}
          onToggleShowLabels={() => setShowLabels((v) => !v)}
          paused={paused}
        onTogglePause={() => setPaused((p) => !p)}
        onResetUnit={() => setResetSignal((s) => s + 1)}
        prediction={prediction}
        onTogglePrediction={() =>
          setPrediction((p) => ({ ...p, enabled: !p.enabled, revealed: false }))
        }
        onUpdatePrediction={(patch) => setPrediction((p) => ({ ...p, ...patch }))}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        toolbarCollapsed={toolbarCollapsed}
        onToggleToolbarCollapsed={() => setToolbarCollapsed((c) => !c)}
        headerCollapsedMobile={headerCollapsedMobile}
        onToggleHeaderCollapsedMobile={() => setHeaderCollapsedMobile((c) => !c)}
      />

      {/* Horizontal 8-Unit Tab Navigation */}
      <nav className="em-nav-bar" aria-label="教學單元切換">
        {UNITS.map((u) => (
          <button
            key={u.id}
            type="button"
            className={`em-tab ${activeUnit === u.id ? 'is-active' : ''}`}
            aria-current={activeUnit === u.id ? 'page' : undefined}
            onClick={() => handleSelectUnit(u.id)}
          >
            <span className="em-tab-num">{u.id}</span>
            <span>{u.shortTitle}</span>
          </button>
        ))}
      </nav>

      {/* Active Unit Workspace (clean unmount disposes Three.js resources on switch) */}
      <main style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {activeUnit === '01' && <Unit01MagnetField {...commonProps} />}
        {activeUnit === '02' && <Unit02Oersted {...commonProps} />}
        {activeUnit === '03' && <Unit03StraightWire {...commonProps} />}
        {activeUnit === '04' && <Unit04Solenoid {...commonProps} />}
        {activeUnit === '05' && <Unit05Electromagnet {...commonProps} />}
        {activeUnit === '06' && <Unit06RightHandPalm {...commonProps} />}
        {activeUnit === '07' && <Unit07DCMotor {...commonProps} />}
        {activeUnit === '08' && <Unit08Induction {...commonProps} />}
        {activeUnit === '09' && <Unit09Quiz {...commonProps} />}
      </main>

      <ConceptDrawer unit={currentUnitMeta} />
    </div>
    </DisplaySettingsProvider>
  );
};
export default App;
