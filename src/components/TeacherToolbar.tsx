import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tag,
  Type,
} from 'lucide-react';
import { FontSizeMode, PredictionState, ThemeMode } from '../types/app';

interface TeacherToolbarProps {
  theme: ThemeMode;
  onThemeChange: (t: ThemeMode) => void;
  fontSize: FontSizeMode;
  onCycleFontSize: () => void;
  showLabels: boolean;
  onToggleShowLabels: () => void;
  paused: boolean;
  onTogglePause: () => void;
  onResetUnit: () => void;
  prediction: PredictionState;
  onTogglePrediction: () => void;
  onUpdatePrediction: (patch: Partial<PredictionState>) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  toolbarCollapsed: boolean;
  onToggleToolbarCollapsed: () => void;
  headerCollapsedMobile: boolean;
  onToggleHeaderCollapsedMobile: () => void;
}

const THEME_LABELS: Record<ThemeMode, string> = {
  cosmic: '宇宙黑',
  dark: '深色',
  light: '淺色',
};

const FONT_LABELS: Record<FontSizeMode, string> = {
  sm: '小',
  md: '中',
  lg: '大',
};

export const TeacherToolbar: React.FC<TeacherToolbarProps> = ({
  theme,
  onThemeChange,
  fontSize,
  onCycleFontSize,
  showLabels,
  onToggleShowLabels,
  paused,
  onTogglePause,
  onResetUnit,
  prediction,
  onTogglePrediction,
  onUpdatePrediction,
  isFullscreen,
  onToggleFullscreen,
  toolbarCollapsed,
  onToggleToolbarCollapsed,
  headerCollapsedMobile,
  onToggleHeaderCollapsedMobile,
}) => {
  const nextTheme = (): ThemeMode => {
    if (theme === 'cosmic') return 'dark';
    if (theme === 'dark') return 'light';
    return 'cosmic';
  };

  return (
    <>
      <header className={`em-header ${headerCollapsedMobile ? 'is-compact' : ''}`}>
        <div className="em-brand">
          <h1 className="em-brand-title">EM-Space</h1>
          <span className="em-brand-sub">電磁空間｜電流、磁場與電磁力互動實驗室</span>
        </div>

        <div className="em-header-actions">
          {!toolbarCollapsed && !headerCollapsedMobile && (
            <div className="em-toolbar" role="toolbar" aria-label="教學控制工具列">
              <button
                type="button"
                className={`em-icon-btn ${prediction.enabled ? 'is-warn' : ''}`}
                onClick={onTogglePrediction}
                title="預測模式（可隱藏結果並隨時揭曉）"
              >
                {prediction.enabled ? <EyeOff size={15} /> : <Eye size={15} />}
                <span>預測</span>
              </button>

              <button
                type="button"
                className={`em-icon-btn ${paused ? 'is-active' : ''}`}
                onClick={onTogglePause}
                title={paused ? '繼續動畫' : '暫停動畫'}
              >
                {paused ? <Play size={15} /> : <Pause size={15} />}
                <span>{paused ? '繼續' : '暫停'}</span>
              </button>

              <button
                type="button"
                className="em-icon-btn"
                onClick={onResetUnit}
                title="重設目前實驗"
              >
                <RotateCcw size={15} />
                <span>重設</span>
              </button>

              <button
                type="button"
                className={`em-icon-btn ${showLabels ? 'is-active' : ''}`}
                onClick={onToggleShowLabels}
                title={showLabels ? '隱藏浮動輔助標籤（保留模型、箭頭與必要符號）' : '顯示 3D 智慧避讓標籤'}
                aria-pressed={showLabels}
              >
                <Tag size={15} />
                <span>{showLabels ? '顯示標籤' : '隱藏標籤'}</span>
              </button>

              <button
                type="button"
                className="em-icon-btn"
                onClick={onCycleFontSize}
                title="調整字級"
              >
                <Type size={15} />
                <span>字級 {FONT_LABELS[fontSize]}</span>
              </button>

              <button
                type="button"
                className="em-icon-btn"
                onClick={() => onThemeChange(nextTheme())}
                title="切換主題（宇宙黑／深色／淺色）"
              >
                {theme === 'cosmic' ? (
                  <Sparkles size={15} />
                ) : theme === 'dark' ? (
                  <Moon size={15} />
                ) : (
                  <Sun size={15} />
                )}
                <span>{THEME_LABELS[theme]}</span>
              </button>

              <button
                type="button"
                className="em-icon-btn"
                onClick={onToggleFullscreen}
                title={isFullscreen ? '退出全螢幕' : '全螢幕模式'}
              >
                {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
              </button>
            </div>
          )}

          <button
            type="button"
            className="em-icon-btn"
            onClick={onToggleToolbarCollapsed}
            title={toolbarCollapsed ? '展開工具列' : '收合工具列'}
            aria-label={toolbarCollapsed ? '展開工具列' : '收合工具列'}
          >
            <SlidersHorizontal size={15} />
          </button>

          <button
            type="button"
            className="em-icon-btn em-mobile-only"
            onClick={onToggleHeaderCollapsedMobile}
            title={headerCollapsedMobile ? '展開頁首' : '收合頁首'}
            aria-label={headerCollapsedMobile ? '展開頁首' : '收合頁首'}
          >
            {headerCollapsedMobile ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      </header>

      {prediction.enabled && (
        <div className="em-prediction-bar" role="region" aria-label="預測模式設定">
          <div className="em-prediction-toggles">
            <strong>預測模式</strong>
            <label>
              <input
                type="checkbox"
                checked={prediction.hideField}
                onChange={(e) => onUpdatePrediction({ hideField: e.target.checked, revealed: false })}
              />
              隱藏磁場／偏轉
            </label>
            <label>
              <input
                type="checkbox"
                checked={prediction.hidePoles}
                onChange={(e) => onUpdatePrediction({ hidePoles: e.target.checked, revealed: false })}
              />
              隱藏 N/S 磁極
            </label>
            <label>
              <input
                type="checkbox"
                checked={prediction.hideForce}
                onChange={(e) => onUpdatePrediction({ hideForce: e.target.checked, revealed: false })}
              />
              隱藏受力 F
            </label>
          </div>
          <div className="em-header-actions">
            <button
              type="button"
              className={`em-icon-btn ${prediction.revealed ? 'is-active' : 'is-warn'}`}
              onClick={() => onUpdatePrediction({ revealed: !prediction.revealed })}
            >
              {prediction.revealed ? <EyeOff size={14} /> : <Eye size={14} />}
              <span>{prediction.revealed ? '重新隱藏' : '揭曉答案'}</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
};
