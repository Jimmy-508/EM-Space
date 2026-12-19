import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, ExternalLink, RotateCcw, XCircle } from 'lucide-react';
import { UnitId, UNITS } from '../physics/constants';
import { generateQuizBatch, QuizQuestion } from '../physics/quizGenerator';
import { QuizDiagramSVG } from '../components/QuizDiagramSVG';
import { UnitCommonProps } from '../types/app';

const OPT_LABELS = ['A', 'B', 'C', 'D'];

export const Unit09Quiz: React.FC<UnitCommonProps> = ({
  resetSignal,
  onNavigateUnit,
}) => {
  const [filterUnit, setFilterUnit] = useState<Exclude<UnitId, '09'> | 'all'>('all');
  const [seedOffset, setSeedOffset] = useState(0);
  const [questions, setQuestions] = useState<QuizQuestion[]>(() =>
    generateQuizBatch('all', 12, 0)
  );
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [stats, setStats] = useState({ correct: 0, wrong: 0 });

  const startBatch = (unit: Exclude<UnitId, '09'> | 'all', nextSeed: number) => {
    setFilterUnit(unit);
    setSeedOffset(nextSeed);
    setQuestions(generateQuizBatch(unit, unit === 'all' ? 12 : 7, nextSeed));
    setIndex(0);
    setSelected(null);
  };

  useEffect(() => {
    if (resetSignal === 0) return;
    setStats({ correct: 0, wrong: 0 });
    startBatch('all', seedOffset + 7);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  const currentQ = questions[index];
  const answered = selected !== null;
  const isCorrect = answered && selected === currentQ.correctIndex;
  const totalAnswered = stats.correct + stats.wrong;
  const accuracy = totalAnswered > 0 ? Math.round((stats.correct / totalAnswered) * 100) : 0;

  const handleChoose = (optIdx: number) => {
    if (answered) return;
    setSelected(optIdx);
    setStats((s) =>
      optIdx === currentQ.correctIndex
        ? { ...s, correct: s.correct + 1 }
        : { ...s, wrong: s.wrong + 1 }
    );
  };

  const handleNext = () => {
    if (index + 1 < questions.length) {
      setIndex((i) => i + 1);
      setSelected(null);
    } else {
      startBatch(filterUnit, seedOffset + 11);
    }
  };

  return (
    <div className="em-workspace is-full-stage">
      <div className="em-quiz-shell">
        {/* Top bar: Single-row horizontally scrollable filter strip + live score */}
        <div className="em-quiz-top">
          <div className="em-quiz-filter-strip" role="tablist" aria-label="篩選挑戰單元">
            <button
              type="button"
              className={`em-cam-btn ${filterUnit === 'all' ? 'is-active' : ''}`}
              onClick={() => startBatch('all', seedOffset + 3)}
            >
              隨機綜合挑戰
            </button>
            {UNITS.filter((u) => u.id !== '09').map((u) => (
              <button
                key={u.id}
                type="button"
                className={`em-cam-btn ${filterUnit === u.id ? 'is-active' : ''}`}
                onClick={() => startBatch(u.id as Exclude<UnitId, '09'>, seedOffset + 2)}
              >
                {u.id} {u.shortTitle}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="em-legend-chip em-chip-f">答對 {stats.correct}</span>
            <span className="em-legend-chip em-chip-n">答錯 {stats.wrong}</span>
            <span className="em-legend-chip em-chip-b">正確率 {accuracy}%</span>
            <button
              type="button"
              className="em-icon-btn"
              onClick={() => {
                setStats({ correct: 0, wrong: 0 });
                startBatch(filterUnit, seedOffset + 5);
              }}
              title="重新出題並歸零統計"
            >
              <RotateCcw size={14} />
              <span>新回合</span>
            </button>
          </div>
        </div>

        {/* Question Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="em-concept-badge">
            第 {index + 1} / {questions.length} 題
          </span>
          <span className="em-legend-chip">{currentQ.unitLabel}</span>
          <span className="em-legend-chip em-chip-i">{currentQ.difficulty}</span>
        </div>

        <p style={{ margin: 0, fontSize: '1.08em', fontWeight: 700, lineHeight: 1.55 }}>
          {currentQ.prompt}
        </p>

        {/* Main Quiz Body: Generated Diagram + Options */}
        <div className="em-quiz-body">
          <div className="em-quiz-diagram">
            <QuizDiagramSVG diagram={currentQ.diagram} />
          </div>

          <div className="em-quiz-options">
            {currentQ.options.map((opt, idx) => {
              let cls = 'em-quiz-opt';
              if (answered) {
                if (idx === currentQ.correctIndex) cls += ' is-correct';
                else if (idx === selected) cls += ' is-wrong';
              }
              return (
                <button
                  key={idx}
                  type="button"
                  className={cls}
                  disabled={answered}
                  onClick={() => handleChoose(idx)}
                >
                  <span className="em-concept-badge">{OPT_LABELS[idx]}</span>
                  <span>{opt}</span>
                </button>
              );
            })}

            {answered && (
              <div className="em-quiz-feedback" role="status">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800 }}>
                  {isCorrect ? (
                    <>
                      <CheckCircle2 size={18} color="#22C55E" />
                      <span style={{ color: '#22C55E' }}>回答正確！</span>
                    </>
                  ) : (
                    <>
                      <XCircle size={18} color="#EF4444" />
                      <span style={{ color: '#EF4444' }}>
                        正確答案為 ({OPT_LABELS[currentQ.correctIndex]})
                      </span>
                    </>
                  )}
                </div>

                <p style={{ margin: 0, color: 'var(--text-primary)' }}>{currentQ.explanation}</p>

                <div className="em-btn-row" style={{ marginTop: 4 }}>
                  {onNavigateUnit && (
                    <button
                      type="button"
                      className="em-btn is-active"
                      onClick={() => onNavigateUnit(currentQ.unitId)}
                    >
                      <ExternalLink size={15} />
                      <span>開啟對應模型驗證（{currentQ.unitId}）</span>
                    </button>
                  )}
                  <button type="button" className="em-btn is-primary" onClick={handleNext}>
                    <span>{index + 1 < questions.length ? '下一題' : '再來一輪'}</span>
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
