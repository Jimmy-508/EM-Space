import React from 'react';
import { PHYSICS_COLORS } from '../physics/constants';
import { QuizDiagramSpec } from '../physics/quizGenerator';
import { CardinalDir } from '../physics/vec3';

interface QuizDiagramSVGProps {
  diagram: QuizDiagramSpec;
}

const drawVec = (
  cx: number,
  cy: number,
  dir: CardinalDir,
  color: string,
  label: string,
  len = 56
) => {
  if (dir === '+z' || dir === '-z') {
    return (
      <g>
        <circle cx={cx} cy={cy} r={16} fill="var(--bg-elevated)" stroke={color} strokeWidth={3} />
        {dir === '+z' ? (
          <circle cx={cx} cy={cy} r={5} fill={color} />
        ) : (
          <g stroke={color} strokeWidth={2.8}>
            <line x1={cx - 8} y1={cy - 8} x2={cx + 8} y2={cy + 8} />
            <line x1={cx + 8} y1={cy - 8} x2={cx - 8} y2={cy + 8} />
          </g>
        )}
        <text x={cx + 22} y={cy - 14} fill={color} fontWeight={800} fontSize={13}>
          {label} ({dir === '+z' ? '⊙' : '⊗'})
        </text>
      </g>
    );
  }
  const dx = dir === '+x' ? 1 : dir === '-x' ? -1 : 0;
  const dy = dir === '+y' ? -1 : dir === '-y' ? 1 : 0;
  const x2 = cx + dx * len;
  const y2 = cy + dy * len;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <g>
      <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={color} strokeWidth={4} strokeLinecap="round" />
      <polygon points="10,0 -5,-6 -5,6" fill={color} transform={`translate(${x2},${y2}) rotate(${ang})`} />
      <text x={x2 + dx * 16} y={y2 + dy * 16 + 4} textAnchor="middle" fill={color} fontWeight={800} fontSize={14}>
        {label}
      </text>
    </g>
  );
};

export const QuizDiagramSVG: React.FC<QuizDiagramSVGProps> = ({ diagram }) => {
  const { type, data } = diagram;

  switch (type) {
    case 'bar_magnet_compass': {
      const polarity = data.polarity as 1 | -1;
      const spotKey = data.spotKey as string;
      const spots: Record<string, [number, number]> = {
        top: [160, 52],
        bottom: [160, 188],
        right: [278, 120],
        left: [42, 120],
      };
      const [sx, sy] = spots[spotKey] ?? [160, 52];
      return (
        <svg viewBox="0 0 320 240">
          <rect x={polarity === 1 ? 160 : 84} y={96} width={76} height={48} rx={4} fill={PHYSICS_COLORS.poleN} />
          <rect x={polarity === 1 ? 84 : 160} y={96} width={76} height={48} rx={4} fill={PHYSICS_COLORS.poleS} />
          <text x={polarity === 1 ? 198 : 122} y={128} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={22}>N</text>
          <text x={polarity === 1 ? 122 : 198} y={128} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={22}>S</text>
          <circle cx={sx} cy={sy} r={18} fill="var(--bg-elevated)" stroke="#94a3b8" strokeWidth={2.5} />
          <text x={sx} y={sy + 5} textAnchor="middle" fill="#fbbf24" fontWeight={800} fontSize={15}>甲?</text>
        </svg>
      );
    }

    case 'oersted_top': {
      const currentDir = data.currentDir as 'S_TO_N' | 'N_TO_S';
      const placement = data.placement as 'below' | 'above';
      const arrowUp = currentDir === 'S_TO_N';
      return (
        <svg viewBox="0 0 320 240">
          <text x={160} y={24} textAnchor="middle" fill="#FCA5A5" fontWeight={700} fontSize={14}>北 N</text>
          <text x={160} y={228} textAnchor="middle" fill="var(--text-secondary)" fontWeight={700} fontSize={14}>南 S</text>
          <text x={286} y={125} textAnchor="middle" fill="var(--text-secondary)" fontWeight={700} fontSize={14}>東 E</text>
          <text x={34} y={125} textAnchor="middle" fill="var(--text-secondary)" fontWeight={700} fontSize={14}>西 W</text>
          <circle cx={160} cy={120} r={54} fill="var(--bg-elevated)" stroke="#64748b" strokeWidth={2.5} />
          {/* Wire */}
          <line
            x1={160}
            y1={36}
            x2={160}
            y2={204}
            stroke={PHYSICS_COLORS.current}
            strokeWidth={5}
            strokeDasharray={placement === 'above' ? '6 5' : undefined}
          />
          <polygon
            points="0,-10 -7,6 7,6"
            fill={PHYSICS_COLORS.current}
            transform={`translate(160,${arrowUp ? 58 : 182}) rotate(${arrowUp ? 0 : 180})`}
          />
          <text x={228} y={54} fill={PHYSICS_COLORS.current} fontWeight={800} fontSize={13}>
            I（{arrowUp ? '南→北' : '北→南'}）
          </text>
          <text x={160} y={126} textAnchor="middle" fill="#fbbf24" fontWeight={700} fontSize={13}>
            磁針在導線{placement === 'below' ? '下方' : '上方'}
          </text>
        </svg>
      );
    }

    case 'straight_2d': {
      const currentSign = data.currentSign as 1 | -1;
      const deg = data.probeAngleDeg as number;
      const rad = (deg * Math.PI) / 180;
      const px = 160 + 78 * Math.cos(rad);
      const py = 120 - 78 * Math.sin(rad);
      return (
        <svg viewBox="0 0 320 240">
          <circle cx={160} cy={120} r={78} fill="none" stroke="var(--border-strong)" strokeDasharray="5 5" strokeWidth={2} />
          <circle cx={160} cy={120} r={20} fill="var(--bg-elevated)" stroke={PHYSICS_COLORS.current} strokeWidth={3.5} />
          {currentSign === 1 ? (
            <circle cx={160} cy={120} r={6} fill={PHYSICS_COLORS.current} />
          ) : (
            <g stroke={PHYSICS_COLORS.current} strokeWidth={3.2}>
              <line x1={150} y1={110} x2={170} y2={130} />
              <line x1={170} y1={110} x2={150} y2={130} />
            </g>
          )}
          <text x={160} y={156} textAnchor="middle" fill={PHYSICS_COLORS.current} fontWeight={800} fontSize={13}>
            I {currentSign === 1 ? '⊙' : '⊗'}
          </text>
          <circle cx={px} cy={py} r={12} fill={PHYSICS_COLORS.field} />
          <text x={px} y={py + 4} textAnchor="middle" fill="#020617" fontWeight={800} fontSize={12}>甲</text>
        </svg>
      );
    }

    case 'straight_points': {
      const compareCurrents = data.compareCurrents as [number, number] | undefined;
      if (compareCurrents) {
        return (
          <svg viewBox="0 0 320 200">
            <g transform="translate(88,100)">
              <circle r={18} fill="var(--bg-elevated)" stroke={PHYSICS_COLORS.current} strokeWidth={3.5} />
              <circle r={5.5} fill={PHYSICS_COLORS.current} />
              <text y={38} textAnchor="middle" fill={PHYSICS_COLORS.current} fontWeight={800} fontSize={14}>甲：I = 4 A</text>
            </g>
            <g transform="translate(232,100)">
              <circle r={18} fill="var(--bg-elevated)" stroke={PHYSICS_COLORS.current} strokeWidth={3.5} />
              <circle r={5.5} fill={PHYSICS_COLORS.current} />
              <text y={38} textAnchor="middle" fill={PHYSICS_COLORS.current} fontWeight={800} fontSize={14}>乙：I = 2 A</text>
            </g>
          </svg>
        );
      }
      return (
        <svg viewBox="0 0 320 200">
          <circle cx={60} cy={100} r={18} fill="var(--bg-elevated)" stroke={PHYSICS_COLORS.current} strokeWidth={3.5} />
          <circle cx={60} cy={100} r={5.5} fill={PHYSICS_COLORS.current} />
          <line x1={78} y1={100} x2={290} y2={100} stroke="#64748b" strokeDasharray="4 4" />
          {[
            { x: 120, lbl: '甲 (1cm)' },
            { x: 190, lbl: '乙 (2cm)' },
            { x: 265, lbl: '丙 (3cm)' },
          ].map((p) => (
            <g key={p.lbl}>
              <circle cx={p.x} cy={100} r={7} fill={PHYSICS_COLORS.field} />
              <text x={p.x} y={128} textAnchor="middle" fill="var(--text-primary)" fontWeight={700} fontSize={12}>
                {p.lbl}
              </text>
            </g>
          ))}
        </svg>
      );
    }

    case 'solenoid_side': {
      const frontUp = data.frontCurrentDir === 'up';
      return (
        <svg viewBox="0 0 320 200">
          <rect x={64} y={64} width={192} height={72} rx={8} fill="var(--bg-elevated)" stroke="#64748b" strokeWidth={2} />
          {[88, 124, 160, 196, 232].map((x) => (
            <g key={x}>
              <line x1={x} y1={58} x2={x} y2={142} stroke={PHYSICS_COLORS.current} strokeWidth={5} strokeLinecap="round" />
              <polygon
                points="0,-9 -6,5 6,5"
                fill="#FEF08A"
                transform={`translate(${x},100) rotate(${frontUp ? 0 : 180})`}
              />
            </g>
          ))}
          <text x={32} y={106} textAnchor="middle" fill="#fbbf24" fontWeight={800} fontSize={18}>左?</text>
          <text x={288} y={106} textAnchor="middle" fill="#fbbf24" fontWeight={800} fontSize={18}>右?</text>
          <text x={160} y={176} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
            正面導線電流方向皆「{frontUp ? '向上 ↑' : '向下 ↓'}」
          </text>
        </svg>
      );
    }

    case 'coil_endface': {
      const isCCW = data.sense === 'CCW';
      return (
        <svg viewBox="0 0 320 220">
          <circle cx={160} cy={106} r={66} fill="none" stroke={PHYSICS_COLORS.current} strokeWidth={6} />
          <polygon
            points="9,0 -6,-6 -6,6"
            fill="#FEF08A"
            transform={`translate(226,106) rotate(${isCCW ? -90 : 90})`}
          />
          <polygon
            points="9,0 -6,-6 -6,6"
            fill="#FEF08A"
            transform={`translate(94,106) rotate(${isCCW ? 90 : -90})`}
          />
          <text x={160} y={112} textAnchor="middle" fill="#fbbf24" fontWeight={800} fontSize={18}>
            {isCCW ? '逆時針 I' : '順時針 I'}
          </text>
          <text x={160} y={200} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
            正面直視線圈端面
          </text>
        </svg>
      );
    }

    case 'electromagnet_compare': {
      const cfgA = data.cfgA as { currentAmp: number; turns: number; core: string };
      const cfgB = data.cfgB as { currentAmp: number; turns: number; core: string };
      const coreLabel = (c: string) => (c === 'soft_iron' ? '軟鐵芯' : '無鐵芯');
      return (
        <svg viewBox="0 0 320 200">
          <rect x={16} y={24} width={136} height={152} rx={8} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
          <text x={84} y={50} textAnchor="middle" fill="var(--text-primary)" fontWeight={800} fontSize={15}>甲組</text>
          <text x={84} y={84} textAnchor="middle" fill={PHYSICS_COLORS.current} fontSize={13}>電流 {cfgA.currentAmp} A</text>
          <text x={84} y={110} textAnchor="middle" fill="var(--text-secondary)" fontSize={13}>匝數 {cfgA.turns} 匝</text>
          <text x={84} y={136} textAnchor="middle" fill={PHYSICS_COLORS.field} fontSize={13}>{coreLabel(cfgA.core)}</text>

          <rect x={168} y={24} width={136} height={152} rx={8} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
          <text x={236} y={50} textAnchor="middle" fill="var(--text-primary)" fontWeight={800} fontSize={15}>乙組</text>
          <text x={236} y={84} textAnchor="middle" fill={PHYSICS_COLORS.current} fontSize={13}>電流 {cfgB.currentAmp} A</text>
          <text x={236} y={110} textAnchor="middle" fill="var(--text-secondary)" fontSize={13}>匝數 {cfgB.turns} 匝</text>
          <text x={236} y={136} textAnchor="middle" fill={PHYSICS_COLORS.field} fontSize={13}>{coreLabel(cfgB.core)}</text>
        </svg>
      );
    }

    case 'palm_2d': {
      const dirI = data.dirI as CardinalDir;
      const dirB = data.dirB as CardinalDir;
      const dirF = data.dirF as CardinalDir | null;
      const askFor = data.askFor as 'F' | 'B' | 'I';
      const parallelCase = Boolean(data.parallelCase);
      return (
        <svg viewBox="0 0 320 220">
          {askFor !== 'B' && drawVec(160, 110, dirB, PHYSICS_COLORS.field, 'B')}
          {askFor !== 'F' && dirF && drawVec(160, 110, dirF, PHYSICS_COLORS.force, 'F')}
          {askFor !== 'I' &&
            drawVec(parallelCase ? 132 : 160, 110, dirI, PHYSICS_COLORS.current, 'I')}
          <text x={160} y={204} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>
            {parallelCase ? '導線電流 I 與磁場 B 互相平行' : `已知兩方向，求「${askFor}」方向`}
          </text>
        </svg>
      );
    }

    case 'motor_front': {
      const polarity = data.batteryPolarity as 1 | -1;
      const highlightComm = Boolean(data.highlightCommutator);
      return (
        <svg viewBox="0 0 320 220">
          <rect x={18} y={56} width={38} height={108} rx={5} fill={PHYSICS_COLORS.poleN} />
          <text x={37} y={118} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={20}>N</text>
          <rect x={264} y={56} width={38} height={108} rx={5} fill={PHYSICS_COLORS.poleS} />
          <text x={283} y={118} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={20}>S</text>

          {/* B arrow */}
          <line x1={74} y1={42} x2={240} y2={42} stroke={PHYSICS_COLORS.field} strokeWidth={3} />
          <polygon points="8,0 -5,-5 -5,5" fill={PHYSICS_COLORS.field} transform="translate(242,42)" />
          <text x={160} y={32} textAnchor="middle" fill={PHYSICS_COLORS.field} fontWeight={800} fontSize={13}>B 磁場</text>

          {highlightComm ? (
            <g transform="translate(160,115)">
              <path d="M -32,-6 A 34,34 0 0,0 -32,6" fill="none" stroke="#f97316" strokeWidth={8} />
              <path d="M 32,-6 A 34,34 0 0,1 32,6" fill="none" stroke="#06b6d4" strokeWidth={8} />
              <circle r={34} fill="none" stroke="#f59e0b" strokeDasharray="38 14" strokeWidth={6} />
              <text y={60} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>半圓形集電環（換向器）</text>
            </g>
          ) : (
            <>
              <line x1={104} y1={115} x2={216} y2={115} stroke="#94a3b8" strokeWidth={4} />
              {/* Left arm current */}
              <circle cx={104} cy={115} r={16} fill="var(--bg-elevated)" stroke={PHYSICS_COLORS.current} strokeWidth={3} />
              {polarity === 1 ? (
                <g stroke={PHYSICS_COLORS.current} strokeWidth={3}>
                  <line x1={96} y1={107} x2={112} y2={123} />
                  <line x1={112} y1={107} x2={96} y2={123} />
                </g>
              ) : (
                <circle cx={104} cy={115} r={5} fill={PHYSICS_COLORS.current} />
              )}
              {/* Right arm current */}
              <circle cx={216} cy={115} r={16} fill="var(--bg-elevated)" stroke={PHYSICS_COLORS.current} strokeWidth={3} />
              {polarity === 1 ? (
                <circle cx={216} cy={115} r={5} fill={PHYSICS_COLORS.current} />
              ) : (
                <g stroke={PHYSICS_COLORS.current} strokeWidth={3}>
                  <line x1={208} y1={107} x2={224} y2={123} />
                  <line x1={224} y1={107} x2={208} y2={123} />
                </g>
              )}
              <text x={104} y={150} textAnchor="middle" fill={PHYSICS_COLORS.current} fontSize={12} fontWeight={700}>
                左：{polarity === 1 ? '⊗' : '⊙'}
              </text>
              <text x={216} y={150} textAnchor="middle" fill={PHYSICS_COLORS.current} fontSize={12} fontWeight={700}>
                右：{polarity === 1 ? '⊙' : '⊗'}
              </text>
            </>
          )}
        </svg>
      );
    }

    case 'induction_lab': {
      const polarity = (data.polarity as 1 | -1) ?? 1;
      const motion = (data.motion as string) ?? 'in';
      const isStaticIn = motion === 'static_in';
      const magX = isStaticIn ? 196 : 82;
      return (
        <svg viewBox="0 0 320 220">
          {/* Coil */}
          <rect x={156} y={48} width={96} height={58} rx={7} fill="var(--bg-elevated)" stroke="var(--border-strong)" strokeWidth={2} />
          {/* Bar Magnet */}
          <g transform={`translate(${magX},77)`}>
            <rect x={polarity === 1 ? 0 : -46} y={-16} width={46} height={32} rx={3} fill={PHYSICS_COLORS.poleN} />
            <rect x={polarity === 1 ? -46 : 0} y={-16} width={46} height={32} rx={3} fill={PHYSICS_COLORS.poleS} />
            <text x={polarity === 1 ? 23 : -23} y={6} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={15}>N</text>
            <text x={polarity === 1 ? -23 : 23} y={6} textAnchor="middle" fill="#fff" fontWeight={800} fontSize={15}>S</text>
          </g>
          {/* Coil front windings */}
          {[168, 184, 200, 216, 232, 244].map((x) => (
            <line key={x} x1={x} y1={44} x2={x} y2={110} stroke={PHYSICS_COLORS.copper} strokeWidth={4} strokeLinecap="round" />
          ))}
          {/* Motion Arrow */}
          {motion === 'in' && (
            <g>
              <line x1={52} y1={32} x2={116} y2={32} stroke={PHYSICS_COLORS.force} strokeWidth={3.5} />
              <polygon points="8,0 -5,-5 -5,5" fill={PHYSICS_COLORS.force} transform="translate(118,32)" />
              <text x={85} y={22} textAnchor="middle" fill={PHYSICS_COLORS.force} fontSize={12} fontWeight={700}>磁鐵移入</text>
            </g>
          )}
          {motion === 'out' && (
            <g>
              <line x1={118} y1={32} x2={54} y2={32} stroke={PHYSICS_COLORS.force} strokeWidth={3.5} />
              <polygon points="8,0 -5,-5 -5,5" fill={PHYSICS_COLORS.force} transform="translate(52,32) rotate(180)" />
              <text x={85} y={22} textAnchor="middle" fill={PHYSICS_COLORS.force} fontSize={12} fontWeight={700}>磁鐵抽出</text>
            </g>
          )}
          {motion === 'coil_in' && (
            <g>
              <line x1={238} y1={30} x2={172} y2={30} stroke={PHYSICS_COLORS.force} strokeWidth={3.5} />
              <polygon points="8,0 -5,-5 -5,5" fill={PHYSICS_COLORS.force} transform="translate(170,30) rotate(180)" />
              <text x={204} y={20} textAnchor="middle" fill={PHYSICS_COLORS.force} fontSize={12} fontWeight={700}>線圈向左靠近</text>
            </g>
          )}
          {motion === 'static_in' && (
            <text x={204} y={26} textAnchor="middle" fill="#fbbf24" fontSize={12} fontWeight={700}>磁鐵靜止於線圈內（v = 0）</text>
          )}
          {/* Wires + Galvanometer */}
          <path d="M 168 110 L 168 166 L 176 166 M 244 110 L 244 166 L 236 166" fill="none" stroke={PHYSICS_COLORS.copper} strokeWidth={2.5} />
          <rect x={164} y={136} width={84} height={62} rx={7} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={2} />
          <text x={206} y={154} textAnchor="middle" fill="var(--text-secondary)" fontSize={11} fontWeight={700}>檢流計 G</text>
          <text x={206} y={182} textAnchor="middle" fill="#fbbf24" fontSize={18} fontWeight={800}>?</text>
        </svg>
      );
    }

    case 'induction_compare': {
      const leftLabel = String(data.leftLabel ?? '甲組');
      const rightLabel = String(data.rightLabel ?? '乙組');
      const title = String(data.title ?? '控制變因比較');
      return (
        <svg viewBox="0 0 320 200">
          <text x={160} y={26} textAnchor="middle" fill="var(--text-primary)" fontWeight={800} fontSize={14}>{title}</text>
          <rect x={14} y={42} width={138} height={138} rx={8} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
          <text x={83} y={70} textAnchor="middle" fill="var(--text-primary)" fontWeight={800} fontSize={14}>甲組</text>
          <text x={83} y={106} textAnchor="middle" fill={PHYSICS_COLORS.current} fontSize={12} fontWeight={700}>{leftLabel}</text>
          <text x={83} y={148} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>檢流計偏轉？</text>

          <rect x={168} y={42} width={138} height={138} rx={8} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
          <text x={237} y={70} textAnchor="middle" fill="var(--text-primary)" fontWeight={800} fontSize={14}>乙組</text>
          <text x={237} y={106} textAnchor="middle" fill={PHYSICS_COLORS.field} fontSize={12} fontWeight={700}>{rightLabel}</text>
          <text x={237} y={148} textAnchor="middle" fill="var(--text-secondary)" fontSize={12}>檢流計偏轉？</text>
        </svg>
      );
    }

    case 'generator_vs_motor': {
      return (
        <svg viewBox="0 0 320 200">
          <rect x={14} y={26} width={138} height={148} rx={8} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
          <text x={83} y={54} textAnchor="middle" fill={PHYSICS_COLORS.force} fontWeight={800} fontSize={14}>直流電動機</text>
          <text x={83} y={84} textAnchor="middle" fill="var(--text-primary)" fontSize={12}>接電池（電能）</text>
          <text x={83} y={108} textAnchor="middle" fill="var(--text-secondary)" fontSize={13}>↓</text>
          <text x={83} y={132} textAnchor="middle" fill="var(--text-primary)" fontSize={12}>線圈轉動</text>
          <text x={83} y={158} textAnchor="middle" fill="var(--text-muted)" fontSize={11}>半圓形分裂環</text>

          <rect x={168} y={26} width={138} height={148} rx={8} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
          <text x={237} y={54} textAnchor="middle" fill={PHYSICS_COLORS.current} fontWeight={800} fontSize={14}>交流發電機</text>
          <text x={237} y={84} textAnchor="middle" fill="var(--text-primary)" fontSize={12}>轉動轉軸（機械）</text>
          <text x={237} y={108} textAnchor="middle" fill="var(--text-secondary)" fontSize={13}>↓</text>
          <text x={237} y={132} textAnchor="middle" fill="var(--text-primary)" fontSize={12}>感應電流輸出</text>
          <text x={237} y={158} textAnchor="middle" fill="var(--text-muted)" fontSize={11}>兩個完整集電環</text>
        </svg>
      );
    }
  }
};
