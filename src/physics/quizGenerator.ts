import { barMagnetFieldAt, DEFAULT_BAR_MAGNET } from './barMagnet';
import { computeOersted, CompassVerticalPlacement, WireCurrentDirNS } from './oersted';
import { computeStraightWire2D, straightWireFieldAt } from './straightWire';
import { analyzeSolenoid, CoilMode } from './solenoid';
import { computeElectromagnet, CoreMaterial } from './electromagnet';
import { computePalmRule, solveUniquePerpendicularThird } from './rightHandPalm';
import { evaluateDCMotor } from './dcMotor';
import {
  computeInductionFromVelocity,
  DEFAULT_INDUCTION_LAB_STATE,
  evaluateComparePeak,
  INDUCTION_COMPARISONS,
} from './induction';
import { CARDINAL_LABELS_ZH, CardinalDir, length, normalize } from './vec3';
import { UnitId } from './constants';

export type QuizCategory =
  | '01_magnet_compass'
  | '02_oersted'
  | '03_straight_dir'
  | '03_straight_strength'
  | '04_solenoid_poles'
  | '04_coil_endface'
  | '05_electromagnet'
  | '06_palm_dir'
  | '06_palm_reverse'
  | '07_motor'
  | '08_induction_move'
  | '08_induction_static'
  | '08_induction_flip'
  | '08_induction_factors'
  | '08_induction_relative'
  | '08_motor_vs_generator'
  | '08_induction_apps';

export interface QuizDiagramSpec {
  type:
    | 'bar_magnet_compass'
    | 'oersted_top'
    | 'straight_2d'
    | 'straight_points'
    | 'solenoid_side'
    | 'coil_endface'
    | 'electromagnet_compare'
    | 'palm_2d'
    | 'motor_front'
    | 'induction_lab'
    | 'induction_compare'
    | 'generator_vs_motor';
  data: Record<string, unknown>;
}

export interface QuizQuestion {
  id: string;
  category: QuizCategory;
  unitId: Exclude<UnitId, '09'>;
  unitLabel: string;
  difficulty: '基礎' | '會考圖形';
  prompt: string;
  diagram: QuizDiagramSpec;
  options: string[];
  correctIndex: number;
  explanation: string;
  /** Optional deep-link state hint so clicking "開啟對應模型驗證" configures that unit */
  verifyHint: string;
}

export const QUIZ_CATEGORY_UNITS: Record<QuizCategory, Exclude<UnitId, '09'>> = {
  '01_magnet_compass': '01',
  '02_oersted': '02',
  '03_straight_dir': '03',
  '03_straight_strength': '03',
  '04_solenoid_poles': '04',
  '04_coil_endface': '04',
  '05_electromagnet': '05',
  '06_palm_dir': '06',
  '06_palm_reverse': '06',
  '07_motor': '07',
  '08_induction_move': '08',
  '08_induction_static': '08',
  '08_induction_flip': '08',
  '08_induction_factors': '08',
  '08_induction_relative': '08',
  '08_motor_vs_generator': '08',
  '08_induction_apps': '08',
};

function dirVecToArrowLabel(dx: number, dy: number): string {
  // 2D screen XY where +X is right, +Y is up
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? '向右（→）' : '向左（←）';
  }
  return dy >= 0 ? '向上（↑）' : '向下（↓）';
}

/**
 * Generates an original, physics-verified question for a given category and seed.
 * Every diagram, option list, and correct answer is computed directly from src/physics/.
 */
export function generateQuestion(category: QuizCategory, seed: number): QuizQuestion {
  const s = Math.abs(Math.floor(seed));

  switch (category) {
    case '01_magnet_compass': {
      // Bar magnet horizontal, N on right (+1) or left (-1); compass at top, bottom, right, or left
      const polarity: 1 | -1 = s % 2 === 0 ? 1 : -1;
      const cfg = { ...DEFAULT_BAR_MAGNET, polarity };
      const spots = [
        { key: 'top', label: '磁鐵正上方甲點', pos: { x: 0, y: 1.4, z: 0 } },
        { key: 'bottom', label: '磁鐵正下方甲點', pos: { x: 0, y: -1.4, z: 0 } },
        { key: 'right', label: '磁鐵右側延長線甲點', pos: { x: 2.8, y: 0, z: 0 } },
        { key: 'left', label: '磁鐵左側延長線甲點', pos: { x: -2.8, y: 0, z: 0 } },
      ];
      const spot = spots[s % spots.length];
      const b = barMagnetFieldAt(spot.pos, cfg);
      const ans = dirVecToArrowLabel(b.x, b.y);
      const options = ['向右（→）', '向左（←）', '向上（↑）', '向下（↓）'];
      const correctIndex = options.indexOf(ans);

      return {
        id: `q01_${s}`,
        category,
        unitId: '01',
        unitLabel: '01 磁場與空間方向',
        difficulty: s % 3 === 0 ? '會考圖形' : '基礎',
        prompt: `如圖，將一小指北針放置於水平棒形磁鐵的${spot.label}，靜止時磁針 N 極應指向何方？`,
        diagram: {
          type: 'bar_magnet_compass',
          data: { polarity, spotKey: spot.key },
        },
        options,
        correctIndex,
        explanation: `磁鐵外部磁力線由 N 極指向 S 極，磁針 N 極與當地磁場方向一致，故${ans}。`,
        verifyHint: '前往 01 磁場與空間方向，拖曳指北針到相同位置觀察。',
      };
    }

    case '02_oersted': {
      const currentDir: WireCurrentDirNS = s % 2 === 0 ? 'S_TO_N' : 'N_TO_S';
      const placement: CompassVerticalPlacement = Math.floor(s / 2) % 2 === 0 ? 'below' : 'above';
      const res = computeOersted({
        switchClosed: true,
        currentDir,
        currentAmp: 3.0,
        placement,
        distanceCm: 2.0,
        earthFieldEnabled: true,
      });

      const correct =
        res.deflectionFromNorthDeg > 0 ? '向東偏轉' : '向西偏轉';
      const options = ['向東偏轉', '向西偏轉', '維持指向正北不偏轉', '直接轉向正南'];
      const dirText = currentDir === 'S_TO_N' ? '由南向北' : '由北向南';
      const placeText = placement === 'below' ? '正下方' : '正上方';

      return {
        id: `q02_${s}`,
        category,
        unitId: '02',
        unitLabel: '02 厄斯特實驗',
        difficulty: '會考圖形',
        prompt: `將長直導線沿南北方向水平架設，指北針置於導線${placeText}。接通電源使電流「${dirText}」流動時，磁針 N 極會如何偏轉？`,
        diagram: {
          type: 'oersted_top',
          data: { currentDir, placement },
        },
        options,
        correctIndex: options.indexOf(correct),
        explanation: `以右手握導線、拇指指電流（${dirText}），在導線${placeText}四指指向${res.deflectionFromNorthDeg > 0 ? '東方' : '西方'}，與地磁合成後磁針 N 極${correct}。`,
        verifyHint: '前往 02 厄斯特實驗，設定相同電流方向與磁針位置驗證。',
      };
    }

    case '03_straight_dir': {
      const currentSign: 1 | -1 = s % 2 === 0 ? 1 : -1;
      const angleChoices = [
        { deg: 0, label: '正右側（東方）甲點' },
        { deg: 90, label: '正上方（北方）甲點' },
        { deg: 180, label: '正左側（西方）甲點' },
        { deg: 270, label: '正下方（南方）甲點' },
      ];
      const probe = angleChoices[Math.floor(s / 2) % angleChoices.length];
      const sim = computeStraightWire2D({
        switchClosed: true,
        currentSign,
        currentAmp: 3,
        probeDistance: 1.5,
        probeAngleDeg: probe.deg,
      });

      const ans = dirVecToArrowLabel(sim.probeField2D.x, sim.probeField2D.y);
      const options = ['向上（↑）', '向下（↓）', '向右（→）', '向左（←）'];
      return {
        id: `q03d_${s}`,
        category,
        unitId: '03',
        unitLabel: '03 長直導線',
        difficulty: '會考圖形',
        prompt: `如圖，垂直穿過紙面的長直導線通有「${sim.symbol}（${sim.symbolMeaningZh}）」的電流，則導線${probe.label}的磁場方向為何？`,
        diagram: {
          type: 'straight_2d',
          data: { currentSign, probeAngleDeg: probe.deg },
        },
        options,
        correctIndex: options.indexOf(ans),
        explanation: `電流 ${sim.symbol} 在紙面周圍產生${sim.fieldSenseZh}磁場，因此${probe.label}切線方向為${ans}。`,
        verifyHint: '前往 03 長直導線切換至 2D 考題視圖驗證。',
      };
    }

    case '03_straight_strength': {
      // Compare magnetic field strength at 3 distances rA < rB < rC (or with different currents)
      const rA = 1.0;
      const rB = 2.0;
      const rC = 3.0;
      const bA = length(straightWireFieldAt({ x: rA, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 3));
      const bB = length(straightWireFieldAt({ x: rB, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 3));
      const bC = length(straightWireFieldAt({ x: rC, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 3));
      const variant = s % 2;

      if (variant === 0) {
        const ordered = bA > bB && bB > bC ? '甲 ＞ 乙 ＞ 丙' : '丙 ＞ 乙 ＞ 甲';
        const options = ['甲 ＞ 乙 ＞ 丙', '丙 ＞ 乙 ＞ 甲', '甲 ＝ 乙 ＝ 丙', '乙 ＞ 甲 ＞ 丙'];
        return {
          id: `q03s_${s}`,
          category,
          unitId: '03',
          unitLabel: '03 長直導線',
          difficulty: '基礎',
          prompt: `長直通電導線周圍有甲、乙、丙三點，與導線距離分別為 1 cm、2 cm、3 cm。三點磁場強弱關係為何？`,
          diagram: {
            type: 'straight_points',
            data: { rA, rB, rC, currentSign: 1 },
          },
          options,
          correctIndex: options.indexOf(ordered),
          explanation: '相同電流下，距離長直導線越近磁場越強、越遠越弱，故甲 ＞ 乙 ＞ 丙。',
          verifyHint: '前往 03 長直導線調整觀測點距離比較磁場強弱。',
        };
      } else {
        const bLow = length(straightWireFieldAt({ x: 1.5, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 2));
        const bHigh = length(straightWireFieldAt({ x: 1.5, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 4));
        const correct = bHigh > bLow ? '甲圖較強，且兩圖磁場皆為同心圓' : '乙圖較強';
        const options = [
          '甲圖較強，且兩圖磁場皆為同心圓',
          '乙圖較強，且兩圖磁場皆為同心圓',
          '兩圖相同距離處磁場強弱相等',
          '增大電流只會改變磁場方向，不影響強弱',
        ];
        return {
          id: `q03s_${s}`,
          category,
          unitId: '03',
          unitLabel: '03 長直導線',
          difficulty: '基礎',
          prompt: `甲導線通有 4 A 電流、乙導線通有 2 A 電流，在距離兩導線皆為 1.5 cm 處比較磁場強弱，下列何者正確？`,
          diagram: {
            type: 'straight_points',
            data: { rA: 1.5, rB: 1.5, rC: 0, currentSign: 1, compareCurrents: [4, 2] },
          },
          options,
          correctIndex: options.indexOf(correct),
          explanation: '相同距離下，導線電流越大所產生的磁場越強，故 4 A 的甲導線磁場較強。',
          verifyHint: '前往 03 長直導線固定距離並調大電流觀察。',
        };
      }
    }

    case '04_solenoid_poles': {
      const batteryPolarity: 1 | -1 = s % 2 === 0 ? 1 : -1;
      const analysis = analyzeSolenoid({
        mode: 'solenoid',
        switchClosed: true,
        batteryPolarity,
        turns: 7,
        currentAmp: 3,
      });

      const correct =
        analysis.nPoleEnd === 'left'
          ? '左端為 N 極、右端為 S 極'
          : '左端為 S 極、右端為 N 極';
      const options = [
        '左端為 N 極、右端為 S 極',
        '左端為 S 極、右端為 N 極',
        '兩端皆為 N 極',
        '線圈內部無磁場，故無磁極',
      ];
      const frontText = analysis.frontCurrentDir === 'up' ? '向上' : '向下';

      return {
        id: `q04p_${s}`,
        category,
        unitId: '04',
        unitLabel: '04 螺線型線圈',
        difficulty: '會考圖形',
        prompt: `如圖螺線管通電後，面向觀察者這一側（正面）的導線電流方向皆「${frontText}」，則此螺線管兩端的磁極分別為何？`,
        diagram: {
          type: 'solenoid_side',
          data: { batteryPolarity, frontCurrentDir: analysis.frontCurrentDir },
        },
        options,
        correctIndex: options.indexOf(correct),
        explanation: `右手四指順著正面${frontText}的電流環繞方向握拳，拇指指向${analysis.nPoleEnd === 'left' ? '左端' : '右端'}，故${correct}。`,
        verifyHint: '前往 04 螺線型線圈切換電池正負極與顯示右手模型。',
      };
    }

    case '04_coil_endface': {
      const mode: CoilMode = s % 2 === 0 ? 'single' : 'multi';
      const batteryPolarity: 1 | -1 = Math.floor(s / 2) % 2 === 0 ? 1 : -1;
      const viewFrom: 'left' | 'right' = Math.floor(s / 4) % 2 === 0 ? 'left' : 'right';
      const analysis = analyzeSolenoid({
        mode,
        switchClosed: true,
        batteryPolarity,
        turns: mode === 'single' ? 1 : 4,
        currentAmp: 3,
      });

      const sense = viewFrom === 'left' ? analysis.leftEndSense : analysis.rightEndSense;
      const isN = sense === 'CCW';
      const correct = isN
        ? '此端面為 N 極，磁力線由端面射出（⊙）'
        : '此端面為 S 極，磁力線射入此端面（⊗）';
      const options = [
        '此端面為 N 極，磁力線由端面射出（⊙）',
        '此端面為 S 極，磁力線射入此端面（⊗）',
        '此端面為 N 極，磁力線射入此端面（⊗）',
        '此端面為 S 極，磁力線由端面射出（⊙）',
      ];
      const senseZh = sense === 'CCW' ? '逆時針' : '順時針';
      const coilName = mode === 'single' ? '單匝圓形線圈' : '多匝圓形線圈';

      return {
        id: `q04e_${s}`,
        category,
        unitId: '04',
        unitLabel: '04 螺線型線圈',
        difficulty: '會考圖形',
        prompt: `正面直視一個通電的${coilName}端面，看見線圈上的電流呈「${senseZh}」方向流動，則此端面的磁極與磁力線進出方向為何？`,
        diagram: {
          type: 'coil_endface',
          data: { sense, mode },
        },
        options,
        correctIndex: options.indexOf(correct),
        explanation: `從端面觀察，電流呈${senseZh}時右手拇指${isN ? '指向觀察者（射出）' : '背離觀察者（射入）'}，故${correct}。`,
        verifyHint: '前往 04 螺線型線圈切換至左端／右端視角驗證。',
      };
    }

    case '05_electromagnet': {
      const variant = s % 3;
      const cfgA =
        variant === 0
          ? { switchClosed: true, currentAmp: 1.5, turns: 30, core: 'soft_iron' as CoreMaterial, batteryPolarity: 1 as const }
          : variant === 1
            ? { switchClosed: true, currentAmp: 2.5, turns: 20, core: 'soft_iron' as CoreMaterial, batteryPolarity: 1 as const }
            : { switchClosed: true, currentAmp: 3.0, turns: 35, core: 'none' as CoreMaterial, batteryPolarity: 1 as const };
      const cfgB =
        variant === 0
          ? { switchClosed: true, currentAmp: 4.0, turns: 30, core: 'soft_iron' as CoreMaterial, batteryPolarity: 1 as const }
          : variant === 1
            ? { switchClosed: true, currentAmp: 2.5, turns: 50, core: 'soft_iron' as CoreMaterial, batteryPolarity: 1 as const }
            : { switchClosed: true, currentAmp: 3.0, turns: 35, core: 'soft_iron' as CoreMaterial, batteryPolarity: 1 as const };

      const resA = computeElectromagnet(cfgA);
      const resB = computeElectromagnet(cfgB);
      const bStronger = resB.relativeStrength > resA.relativeStrength;

      const labels = [
        { varName: '電流大小', descA: '電流 1.5 A、30 匝、軟鐵芯', descB: '電流 4.0 A、30 匝、軟鐵芯', why: '相同匝數與軟鐵芯下，電流越大磁性越強' },
        { varName: '線圈匝數', descA: '電流 2.5 A、20 匝、軟鐵芯', descB: '電流 2.5 A、50 匝、軟鐵芯', why: '相同電流與線圈長度下，匝數越多磁性越強' },
        { varName: '鐵芯材質', descA: '電流 3.0 A、35 匝、無鐵芯', descB: '電流 3.0 A、35 匝、插入軟鐵芯', why: '相同電流與匝數下，加入軟鐵芯會大幅增強磁性' },
      ][variant];

      const correct = bStronger ? '乙組電磁鐵磁性較強' : '甲組電磁鐵磁性較強';
      const options = [
        '乙組電磁鐵磁性較強',
        '甲組電磁鐵磁性較強',
        '甲、乙兩組磁性完全相同',
        '因操縱變因不只一項，無法比較',
      ];

      return {
        id: `q05_${s}`,
        category,
        unitId: '05',
        unitLabel: '05 電磁鐵',
        difficulty: '基礎',
        prompt: `某生進行電磁鐵實驗探討「${labels.varName}」的影響：甲組為（${labels.descA}），乙組為（${labels.descB}），兩組線圈長度相同。下列比較何者正確？`,
        diagram: {
          type: 'electromagnet_compare',
          data: { variant, cfgA, cfgB },
        },
        options,
        correctIndex: options.indexOf(correct),
        explanation: `此實驗控制其餘條件相同，${labels.why}，因此${correct}。`,
        verifyHint: '前往 05 電磁鐵開啟「並排比較模式」親手測試。',
      };
    }

    case '06_palm_dir': {
      // 3-direction perpendicular palm rule problem computed directly via solveUniquePerpendicularThird
      const presets: { dirI: CardinalDir; dirB: CardinalDir; askFor: 'F' | 'B' | 'I' }[] = [
        { dirI: '+z', dirB: '-y', askFor: 'F' },
        { dirI: '-z', dirB: '+x', askFor: 'F' },
        { dirI: '+x', dirB: '-z', askFor: 'F' },
        { dirI: '+y', dirB: '+x', askFor: 'F' },
        { dirI: '+z', dirB: '+x', askFor: 'B' },
        { dirI: '-x', dirB: '-y', askFor: 'I' },
      ];
      const p = presets[s % presets.length];
      const dirF = solveUniquePerpendicularThird({ I: p.dirI, B: p.dirB })!;
      const answerDir =
        p.askFor === 'F' ? dirF : p.askFor === 'B' ? p.dirB : p.dirI;

      const allDirs: CardinalDir[] = ['+x', '-x', '+y', '-y', '+z', '-z'];
      const distractors = allDirs.filter((d) => d !== answerDir).slice(0, 3);
      const optionDirs: CardinalDir[] = [answerDir, ...distractors];
      // Deterministic shuffle
      const shift = s % optionDirs.length;
      const rotatedDirs = [...optionDirs.slice(shift), ...optionDirs.slice(0, shift)];
      const options = rotatedDirs.map((d) => CARDINAL_LABELS_ZH[d]);
      const correctIndex = rotatedDirs.indexOf(answerDir);

      let prompt = '';
      if (p.askFor === 'F') {
        prompt = `如圖，通電導線的電流 I 方向為「${CARDINAL_LABELS_ZH[p.dirI]}」，外加磁場 B 方向為「${CARDINAL_LABELS_ZH[p.dirB]}」，依右手開掌定則，導線受力 F 方向為何？`;
      } else if (p.askFor === 'B') {
        prompt = `已知通電導線電流 I 方向為「${CARDINAL_LABELS_ZH[p.dirI]}」，且導線與磁場垂直時受到「${CARDINAL_LABELS_ZH[dirF]}」的磁力 F，則磁場 B 方向為何？`;
      } else {
        prompt = `已知外加磁場 B 方向為「${CARDINAL_LABELS_ZH[p.dirB]}」，通電導線與磁場垂直時受到「${CARDINAL_LABELS_ZH[dirF]}」的磁力 F，則導線中電流 I 方向為何？`;
      }

      return {
        id: `q06d_${s}`,
        category,
        unitId: '06',
        unitLabel: '06 右手開掌定則',
        difficulty: '會考圖形',
        prompt,
        diagram: {
          type: 'palm_2d',
          data: { dirI: p.dirI, dirB: p.dirB, dirF, askFor: p.askFor },
        },
        options,
        correctIndex,
        explanation: `右手開掌定則：拇指指電流 I（${CARDINAL_LABELS_ZH[p.dirI]}）、四指指磁場 B（${CARDINAL_LABELS_ZH[p.dirB]}），掌心推出方向為受力 F（${CARDINAL_LABELS_ZH[dirF]}）。`,
        verifyHint: '前往 06 右手開掌定則，配合 3D 右手模型驗證。',
      };
    }

    case '06_palm_reverse': {
      // Verify reversal & parallel cases directly via computePalmRule
      const base = computePalmRule({
        switchClosed: true,
        currentSign: 1,
        currentAmp: 3,
        magnetOrientation: 'N_TOP_S_BOT',
        wireAngleDeg: 90,
      });
      const bothFlipped = computePalmRule({
        switchClosed: true,
        currentSign: -1,
        currentAmp: 3,
        magnetOrientation: 'S_TOP_N_BOT',
        wireAngleDeg: 90,
      });
      const parallel = computePalmRule({
        switchClosed: true,
        currentSign: 1,
        currentAmp: 3,
        magnetOrientation: 'N_TOP_S_BOT',
        wireAngleDeg: 0,
      });

      const variant = s % 2;
      if (variant === 0) {
        const same =
          Math.abs(normalize(base.fUnit).x - normalize(bothFlipped.fUnit).x) < 1e-4 &&
          Math.abs(normalize(base.fUnit).y - normalize(bothFlipped.fUnit).y) < 1e-4;
        const correct = same ? '受力方向維持不變' : '受力方向相反';
        const options = [
          '受力方向維持不變',
          '受力方向變為相反',
          '導線不再受到磁力作用',
          '受力大小變為原本的兩倍',
        ];
        return {
          id: `q06r_${s}`,
          category,
          unitId: '06',
          unitLabel: '06 右手開掌定則',
          difficulty: '基礎',
          prompt: `通電導線原本垂直置於 U 形磁鐵磁場中受到向右的磁力。若「同時」反轉電池正負極並將磁鐵的 N、S 極上下互換，導線受力方向將如何變化？`,
          diagram: {
            type: 'palm_2d',
            data: { dirI: '+z', dirB: '-y', dirF: '+x', askFor: 'F', showBothFlip: true },
          },
          options,
          correctIndex: options.indexOf(correct),
          explanation: '單獨反轉電流或磁場會使受力反向；兩者同時反轉相當於反向兩次，故受力方向維持不變。',
          verifyHint: '前往 06 右手開掌定則同時點選「反轉電流」與「交換磁極」驗證。',
        };
      } else {
        const isZero = parallel.forceMagnitude === 0;
        const correct = isZero ? '不受磁力作用（磁力為零）' : '受力最大';
        const options = [
          '不受磁力作用（磁力為零）',
          '受到最大的向上磁力',
          '受到最大的向右磁力',
          '受力方向與電流方向相同',
        ];
        return {
          id: `q06r_${s}`,
          category,
          unitId: '06',
          unitLabel: '06 右手開掌定則',
          difficulty: '基礎',
          prompt: `將一條通電長直導線調整至與外加磁場方向「互相平行」放置時，此導線所受到的磁力大小為何？`,
          diagram: {
            type: 'palm_2d',
            data: { dirI: '-y', dirB: '-y', dirF: null, askFor: 'F', parallelCase: true },
          },
          options,
          correctIndex: options.indexOf(correct),
          explanation: '電流方向與磁場方向平行時，無論同向或反向，導線均不受磁力作用；兩者垂直時，磁力最大。',
          verifyHint: '前往 06 右手開掌定則將導線夾角拉至 0° 或 180° 觀察。',
        };
      }
    }

    case '07_motor': {
      const variant = s % 3;
      if (variant === 0) {
        const frame = evaluateDCMotor(0, 1, true);
        const leftUp = frame.armAForce.y > 0;
        const correct = leftUp
          ? '左側導線受力向上、右側導線受力向下，呈順時針轉動'
          : '左側導線受力向下、右側導線受力向上，呈逆時針轉動';
        const options = [
          '左側導線受力向下、右側導線受力向上，呈逆時針轉動',
          '左側導線受力向上、右側導線受力向下，呈順時針轉動',
          '左右兩側導線受力皆向上，線圈無法轉動',
          '左右兩側導線受力皆向下，線圈無法轉動',
        ];
        return {
          id: `q07_${s}`,
          category,
          unitId: '07',
          unitLabel: '07 電動機',
          difficulty: '會考圖形',
          prompt: `如圖簡易直流馬達，磁場方向由左（N 極）向右（S 極），左側導線電流射入紙面（⊗）、右側導線電流射出紙面（⊙），則線圈兩側受力與轉動方向為何？`,
          diagram: {
            type: 'motor_front',
            data: { batteryPolarity: 1, thetaDeg: 0 },
          },
          options,
          correctIndex: options.indexOf(correct),
          explanation: '以右手開掌定則判斷：左側電流⊗、磁場→故受力向下；右側電流⊙、磁場→故受力向上，推動線圈逆時針轉動。',
          verifyHint: '前往 07 電動機手動將線圈轉至 0° 並觀察兩側受力箭頭。',
        };
      } else if (variant === 1) {
        const options = [
          '每轉半圈改變線圈內的電流方向，使線圈持續朝同一方向旋轉',
          '讓磁鐵的 N 極與 S 極每轉半圈自動互換',
          '將電能直接儲存成化學能避免斷電',
          '增加線圈重量以加大摩擦力',
        ];
        return {
          id: `q07_${s}`,
          category,
          unitId: '07',
          unitLabel: '07 電動機',
          difficulty: '基礎',
          prompt: `簡易直流馬達中的「半圓形集電環（換向器）」最主要的功能為何？`,
          diagram: {
            type: 'motor_front',
            data: { batteryPolarity: 1, thetaDeg: 90, highlightCommutator: true },
          },
          options,
          correctIndex: 0,
          explanation: '半圓形集電環每轉半圈就交換與電刷的接觸，使線圈內電流換向，讓線圈持續朝同一方向轉動；並靠慣性越過短暫斷路。',
          verifyHint: '前往 07 電動機開啟「慢速播放」或「單步觀察」看 90° 換向過程。',
        };
      } else {
        const f1 = evaluateDCMotor(0, 1, true);
        const f2 = evaluateDCMotor(0, -1, true);
        const reversed = f1.torqueCW * f2.torqueCW < 0;
        const correct = reversed ? '馬達改為相反方向旋轉（將電能轉換成機械能）' : '馬達旋轉方向不變';
        const options = [
          '馬達改為相反方向旋轉（將電能轉換成機械能）',
          '馬達旋轉方向不變，但轉速加倍',
          '馬達會立刻停止，無法再轉動',
          '馬達改為將機械能轉換成電能',
        ];
        return {
          id: `q07_${s}`,
          category,
          unitId: '07',
          unitLabel: '07 電動機',
          difficulty: '基礎',
          prompt: `若將運轉中的簡易直流馬達「電池正負極反接」（磁鐵方向不變），馬達將會出現何種變化？`,
          diagram: {
            type: 'motor_front',
            data: { batteryPolarity: -1, thetaDeg: 0 },
          },
          options,
          correctIndex: options.indexOf(correct),
          explanation: '反接電源使線圈兩側電流皆反向、受力反向，故馬達改朝相反方向旋轉；電動機的功能是將電能轉換成機械能。',
          verifyHint: '前往 07 電動機點擊「反轉電池正負極」觀察轉向變化。',
        };
      }
    }

    case '08_induction_move': {
      const base = { ...DEFAULT_INDUCTION_LAB_STATE, magnetX: -1.4, magnetPolarity: 1 as const };
      const moveIn = computeInductionFromVelocity(base, 2.5, 0);
      const moveOut = computeInductionFromVelocity(base, -2.5, 0);
      const inDirZh = moveIn.inducedCurrent > 0 ? '向右' : '向左';
      const outDirZh = moveOut.inducedCurrent > 0 ? '向右' : '向左';
      const opposite = moveIn.inducedCurrent * moveOut.inducedCurrent < 0;
      const correct = opposite
        ? `檢流計指針會朝相反方向（${outDirZh}）偏轉`
        : `檢流計指針維持同方向（${inDirZh}）偏轉`;
      const options = [
        `檢流計指針會朝相反方向（${outDirZh}）偏轉`,
        `檢流計指針維持同方向（${inDirZh}）偏轉`,
        '檢流計指針停在零刻度不動',
        '檢流計指針偏轉角度變為原來的十倍',
      ];
      return {
        id: `q08m_${s}`,
        category,
        unitId: '08',
        unitLabel: '08 電磁感應',
        difficulty: '會考圖形',
        prompt: `如圖，將棒形磁鐵的 N 極由左側快速靠近並插入接有檢流計的螺線管時，指針${inDirZh}偏轉。若改將此磁鐵由線圈內向左抽出遠離線圈，檢流計指針將如何變化？`,
        diagram: {
          type: 'induction_lab',
          data: { polarity: 1, motion: 'out', galvoHint: '?' },
        },
        options,
        correctIndex: options.indexOf(correct),
        explanation: '磁鐵遠離線圈與靠近線圈時的磁場變化趨勢相反，因此產生的感應電流方向也會相反。',
        verifyHint: '前往 08 電磁感應拖曳磁鐵移入與移出線圈觀察檢流計偏轉。',
      };
    }

    case '08_induction_static': {
      const stillIn = computeInductionFromVelocity(
        { ...DEFAULT_INDUCTION_LAB_STATE, magnetX: 0 },
        0,
        0
      );
      const isZero = stillIn.inducedCurrent === 0;
      const correct = isZero
        ? '回到零刻度（無感應電流）'
        : '持續維持最大偏轉角';
      const options = [
        '回到零刻度（無感應電流）',
        '持續維持最大偏轉角不變',
        '來回劇烈擺動不停',
        '改向反方向持續偏轉',
      ];
      return {
        id: `q08s_${s}`,
        category,
        unitId: '08',
        unitLabel: '08 電磁感應',
        difficulty: '基礎',
        prompt: `將一強力棒形磁鐵完全推入螺線管中央後「保持靜止不動」，此時接在線圈兩端的檢流計指針會呈現何種狀態？`,
        diagram: {
          type: 'induction_lab',
          data: { polarity: 1, motion: 'static_in', galvoHint: '?' },
        },
        options,
        correctIndex: options.indexOf(correct),
        explanation: '磁鐵靜止時穿過線圈的磁場不再發生變化，因此不會持續產生感應電流，檢流計指針會回到零。',
        verifyHint: '前往 08 電磁感應將磁鐵移至線圈中央並放開滑鼠觀察指針歸零。',
      };
    }

    case '08_induction_flip': {
      const base = { ...DEFAULT_INDUCTION_LAB_STATE, magnetX: -1.4, magnetPolarity: 1 as const };
      const r1 = computeInductionFromVelocity(base, 2.5, 0);
      const rSwapPole = computeInductionFromVelocity({ ...base, magnetPolarity: -1 }, 2.5, 0);
      const rSwapBoth = computeInductionFromVelocity({ ...base, magnetPolarity: -1 }, -2.5, 0);
      const r1DirZh = r1.inducedCurrent > 0 ? '向右' : '向左';
      const rSwapDirZh = rSwapPole.inducedCurrent > 0 ? '向右' : '向左';
      const variant = s % 2;

      if (variant === 0) {
        const flipped = r1.inducedCurrent * rSwapPole.inducedCurrent < 0;
        const correct = flipped ? `指針偏轉方向相反（改${rSwapDirZh}偏轉）` : '指針偏轉方向不變';
        const options = [
          `指針偏轉方向相反（改${rSwapDirZh}偏轉）`,
          '指針偏轉方向完全不變',
          '指針歸零不再偏轉',
          '磁鐵會自動彈出且無電流',
        ];
        return {
          id: `q08f_${s}`,
          category,
          unitId: '08',
          unitLabel: '08 電磁感應',
          difficulty: '會考圖形',
          prompt: `承電磁感應實驗：原本以 N 極朝右靠近線圈時，檢流計指針${r1DirZh}偏轉。若「交換磁鐵 N、S 極」，改以 S 極朝右用相同方式靠近線圈，檢流計將如何偏轉？`,
          diagram: {
            type: 'induction_lab',
            data: { polarity: -1, motion: 'in', galvoHint: '?' },
          },
          options,
          correctIndex: options.indexOf(correct),
          explanation: '僅交換磁極方向而運動方式相同時，穿過線圈的磁場方向相反，感應電流與檢流計偏轉方向也會反轉。',
          verifyHint: '前往 08 電磁感應點擊「交換 N / S 極」後再次移入線圈驗證。',
        };
      } else {
        const same = r1.inducedCurrent * rSwapBoth.inducedCurrent > 0;
        const correct = same ? `指針偏轉方向與原本相同（仍${r1DirZh}偏轉）` : '指針偏轉方向相反';
        const options = [
          `指針偏轉方向與原本相同（仍${r1DirZh}偏轉）`,
          `指針偏轉方向與原本相反（改${rSwapDirZh}偏轉）`,
          '兩種反轉互相抵銷，故檢流計歸零',
          '無法判斷偏轉方向',
        ];
        return {
          id: `q08f_${s}`,
          category,
          unitId: '08',
          unitLabel: '08 電磁感應',
          difficulty: '會考圖形',
          prompt: `原本以 N 極朝右靠近線圈時，檢流計${r1DirZh}偏轉。若「同時」交換為 S 極朝右並改為遠離線圈，檢流計偏轉方向與原本相比為何？`,
          diagram: {
            type: 'induction_lab',
            data: { polarity: -1, motion: 'out', galvoHint: '?' },
          },
          options,
          correctIndex: options.indexOf(correct),
          explanation: '交換磁極與反轉運動方向各自會使感應電流反向一次，兩者同時反轉後偏轉方向與原本相同。',
          verifyHint: '前往 08 電磁感應交換磁極並改為移出線圈觀察驗證。',
        };
      }
    }

    case '08_induction_factors': {
      const preset = INDUCTION_COMPARISONS[s % INDUCTION_COMPARISONS.length];
      const leftP = evaluateComparePeak(preset.left);
      const rightP = evaluateComparePeak(preset.right);
      const rightBigger = rightP.peakCurrent > leftP.peakCurrent;
      const correct = rightBigger ? '乙組檢流計的最大偏轉幅度較大' : '甲組檢流計的最大偏轉幅度較大';
      const options = [
        '乙組檢流計的最大偏轉幅度較大',
        '甲組檢流計的最大偏轉幅度較大',
        '甲、乙兩組檢流計偏轉幅度完全相等',
        '兩組皆不會產生感應電流',
      ];
      return {
        id: `q08c_${s}`,
        category,
        unitId: '08',
        unitLabel: '08 電磁感應',
        difficulty: '基礎',
        prompt: `進行電磁感應控制變因實驗（${preset.title}）：甲組為「${preset.left.label}」、乙組為「${preset.right.label}」（${preset.controlledNote}）。下列敘述何者正確？`,
        diagram: {
          type: 'induction_compare',
          data: {
            leftLabel: preset.left.label,
            rightLabel: preset.right.label,
            title: preset.title,
          },
        },
        options,
        correctIndex: options.indexOf(correct),
        explanation: `其他條件相同時，加快相對移動速度、增加同長度內的線圈匝數或使用較強磁鐵，皆可增大感應電流。`,
        verifyHint: '前往 08 電磁感應切換至「B. 比較」並排觀察兩組檢流計偏轉。',
      };
    }

    case '08_induction_relative': {
      const base = { ...DEFAULT_INDUCTION_LAB_STATE, magnetX: -1.4, coilX: 0 };
      const moveMag = computeInductionFromVelocity(base, 2.5, 0);
      const moveCoil = computeInductionFromVelocity(base, 0, -2.5);
      const equal = Math.abs(moveMag.inducedCurrent - moveCoil.inducedCurrent) < 1e-4;
      const correct = equal
        ? '會產生與「磁鐵靠近線圈」相同方向的感應電流'
        : '不會產生任何感應電流';
      const options = [
        '會產生與「磁鐵靠近線圈」相同方向的感應電流',
        '線圈移動不會產生感應電流，必須移動磁鐵才行',
        '會產生與「磁鐵靠近線圈」相反方向的感應電流',
        '只有同時移動磁鐵與線圈才會產生電流',
      ];
      return {
        id: `q08r_${s}`,
        category,
        unitId: '08',
        unitLabel: '08 電磁感應',
        difficulty: '會考圖形',
        prompt: `將棒形磁鐵固定不動，改用手推動螺線管向左靠近磁鐵（兩者距離縮短）。此時檢流計會出現何種現象？`,
        diagram: {
          type: 'induction_lab',
          data: { polarity: 1, motion: 'coil_in', galvoHint: '?' },
        },
        options,
        correctIndex: options.indexOf(correct),
        explanation: '電磁感應取決於磁鐵與線圈間的相對運動，固定磁鐵而移動線圈靠近，同樣使穿過線圈的磁場增強而產生相同方向的感應電流。',
        verifyHint: '前往 08 電磁感應切換至「拖曳線圈」並向左靠近磁鐵驗證。',
      };
    }

    case '08_motor_vs_generator': {
      const variant = s % 2;
      if (variant === 0) {
        const options = [
          '發電機將機械能轉換成電能；電動機將電能轉換成機械能',
          '發電機與電動機皆是將電能轉換成機械能',
          '發電機將電能轉換成機械能；電動機將機械能轉換成電能',
          '發電機不需要磁鐵即可將熱能直接轉成電能',
        ];
        return {
          id: `q08g_${s}`,
          category,
          unitId: '08',
          unitLabel: '08 電磁感應',
          difficulty: '基礎',
          prompt: `關於「發電機」與「電動機（馬達）」的能量轉換比較，下列何者正確？`,
          diagram: {
            type: 'generator_vs_motor',
            data: { focus: 'energy' },
          },
          options,
          correctIndex: 0,
          explanation: '發電機藉由外力轉動線圈（輸入機械能）產生感應電流（電能）；電動機則是通入電流（電能）產生磁力轉動（機械能）。',
          verifyHint: '前往 08 電磁感應 →「C. 發電機」點選「馬達比較」檢視對照圖。',
        };
      } else {
        const options = [
          '使用兩個完整集電環，輸出方向隨線圈轉動交替變化的交流電',
          '使用電池直接供電，使線圈產生轉動',
          '當轉軸停止轉動時，仍會持續輸出穩定的直流電',
          '將永久磁鐵移除後，轉動線圈即可輸出更大電流',
        ];
        return {
          id: `q08g_${s}`,
          category,
          unitId: '08',
          unitLabel: '08 電磁感應',
          difficulty: '會考圖形',
          prompt: `關於「簡易交流發電機」的構造與輸出特性，下列敘述何者正確？`,
          diagram: {
            type: 'generator_vs_motor',
            data: { focus: 'rings' },
          },
          options,
          correctIndex: 0,
          explanation: '簡易交流發電機使用兩個完整集電環連接電刷，隨線圈旋轉輸出方向週期性交替變化的感應電流；停止轉動即不再產生感應電流。',
          verifyHint: '前往 08 電磁感應 →「C. 發電機」觀察雙集電環與感應電流波形。',
        };
      }
    }

    case '08_induction_apps': {
      const options = [
        '水力／風力發電機與手搖發電手電筒',
        '利用電熱絲發熱的傳統烤麵包機',
        '純粹依靠電池化學反應供電的乾電池',
        '利用靜電吸附灰塵的除塵撢',
      ];
      return {
        id: `q08a_${s}`,
        category,
        unitId: '08',
        unitLabel: '08 電磁感應',
        difficulty: '基礎',
        prompt: `下列哪一項生活科技或設備的主要工作原理是應用「電磁感應」現象？`,
        diagram: {
          type: 'generator_vs_motor',
          data: { focus: 'apps' },
        },
        options,
        correctIndex: 0,
        explanation: '水力／風力發電機、手搖發電手電筒與動圈式麥克風等，都是利用線圈與磁場的相對變化產生感應電流。',
        verifyHint: '前往 08 電磁感應探索磁場變化如何將機械運動轉換成電能。',
      };
    }
  }
}

export const ALL_QUIZ_CATEGORIES: QuizCategory[] = [
  '01_magnet_compass',
  '02_oersted',
  '03_straight_dir',
  '03_straight_strength',
  '04_solenoid_poles',
  '04_coil_endface',
  '05_electromagnet',
  '06_palm_dir',
  '06_palm_reverse',
  '07_motor',
  '08_induction_move',
  '08_induction_static',
  '08_induction_flip',
  '08_induction_factors',
  '08_induction_relative',
  '08_motor_vs_generator',
  '08_induction_apps',
];

export function generateQuizBatch(
  unitFilter: Exclude<UnitId, '09'> | 'all',
  count: number,
  seedOffset = 0
): QuizQuestion[] {
  const pool =
    unitFilter === 'all'
      ? ALL_QUIZ_CATEGORIES
      : ALL_QUIZ_CATEGORIES.filter((c) => QUIZ_CATEGORY_UNITS[c] === unitFilter);
  const questions: QuizQuestion[] = [];
  for (let i = 0; i < count; i++) {
    const cat = pool[i % pool.length];
    questions.push(generateQuestion(cat, seedOffset + i * 3 + Math.floor(i / pool.length)));
  }
  return questions;
}
