export const PHYSICS_COLORS = {
  current: '#F59E0B',      // 金色：電流 I
  currentHex: 0xf59e0b,
  currentLight: '#FBBF24',
  field: '#38BDF8',        // 藍色：磁場 B
  fieldHex: 0x38bdf8,
  fieldDark: '#0284C7',
  force: '#22C55E',        // 綠色：受力 F
  forceHex: 0x22c55e,
  forceDark: '#16A34A',
  poleN: '#EF4444',        // 紅色：N 極
  poleNHex: 0xef4444,
  poleS: '#3B82F6',        // 藍色：S 極
  poleSHex: 0x3b82f6,
  copper: '#D97706',
  copperHex: 0xd97706,
  iron: '#94A3B8',
  ironHex: 0x94a3b8,
} as const;

export const PHYSICS_LABELS = {
  I: { symbol: 'I', zh: '電流', full: '電流 I' },
  B: { symbol: 'B', zh: '磁場', full: '磁場 B' },
  F: { symbol: 'F', zh: '受力', full: '受力 F' },
  N: { symbol: 'N', zh: 'N極', full: 'N 極' },
  S: { symbol: 'S', zh: 'S極', full: 'S 極' },
} as const;

export type UnitId =
  | '01'
  | '02'
  | '03'
  | '04'
  | '05'
  | '06'
  | '07'
  | '08';

export interface UnitMeta {
  id: UnitId;
  shortTitle: string;
  fullTitle: string;
  chapter: string;
  coreTakeaway: string;
  details: string[];
}

export const UNITS: UnitMeta[] = [
  {
    id: '01',
    shortTitle: '磁場與空間方向',
    fullTitle: '01 磁場與空間方向',
    chapter: '2-1 磁鐵與磁場',
    coreTakeaway: '磁鐵外部磁力線由 N 極指向 S 極、內部由 S 極指向 N 極，磁針 N 極永遠指向當地磁場方向。',
    details: [
      '磁力線是描述磁場分布與方向的模型，並非真實存在的線條，且每一條磁力線都是封閉曲線。',
      '鐵粉受磁化後沿磁場方向排列，可看出磁場形狀與疏密，但鐵粉本身無法辨識方向，需用指北針判讀。',
      '立體空間畫在平面時：⊙ 代表箭頭朝向觀察者（射出紙面），⊗ 代表箭尾朝向觀察者（射入紙面）。',
    ],
  },
  {
    id: '02',
    shortTitle: '厄斯特實驗',
    fullTitle: '02 厄斯特實驗',
    chapter: '2-2 電流的磁效應',
    coreTakeaway: '通電導線周圍會產生磁場，使附近的磁針發生偏轉。',
    details: [
      '未通電時，指北針受地球磁場影響指向南北方向；通電後，磁針指向地磁與電流磁場的合成方向。',
      '相同實驗條件下，導線正上方與正下方的電流磁場方向相反，磁針偏轉方向也相反。',
      '反轉電流方向時磁針偏轉反向；增大電流或拉近距離時，電流磁場變強，偏轉角度隨之增大。',
    ],
  },
  {
    id: '03',
    shortTitle: '長直導線',
    fullTitle: '03 長直導線',
    chapter: '2-2 電流的磁效應',
    coreTakeaway: '以右手握住導線，拇指指向電流方向，其餘四指彎曲方向即為環繞導線的磁場方向。',
    details: [
      '長直通電導線周圍的磁力線呈同心圓分布，且圓面與導線垂直。',
      '相同距離下，電流越大磁場越強；相同電流下，距離導線越遠磁場越弱。',
      '2D 視圖判讀：電流射出紙面（⊙）時磁場為逆時針方向；電流射入紙面（⊗）時磁場為順時針方向。',
    ],
  },
  {
    id: '04',
    shortTitle: '螺線型線圈',
    fullTitle: '04 螺線型線圈',
    chapter: '2-2 電流的磁效應',
    coreTakeaway: '右手四指順著線圈電流環繞方向握拳，拇指所指即為線圈內部磁場方向與 N 極。',
    details: [
      '多匝線圈與螺線管的磁場，是各單匝圓形線圈磁場疊加的結果，外部形狀近似棒形磁鐵。',
      '面對線圈端面觀察：若電流呈逆時針流動，該端為 N 極；若電流呈順時針流動，該端為 S 極。',
      '線圈內部磁力線由 S 極指向 N 極，外部由 N 極指向 S 極，整體形成封閉迴路。',
    ],
  },
  {
    id: '05',
    shortTitle: '電磁鐵',
    fullTitle: '05 電磁鐵',
    chapter: '2-2 電流的磁效應',
    coreTakeaway: '其他條件相同時，增大電流、增加相同長度內的線圈匝數或加入軟鐵芯，可增強電磁鐵磁性。',
    details: [
      '電磁鐵只有在通電時才具有明顯磁性，切斷電流後磁性大幅減弱或消失，且可藉由反轉電流交換 N、S 極。',
      '插入軟鐵芯時，軟鐵會被線圈磁場強烈磁化，使整體磁場大幅增強；銅棒或空氣則無此效果。',
      '本單元吸附物品數量為教學模擬結果，用以呈現相對強弱趨勢，非特定實測數值。',
    ],
  },
  {
    id: '06',
    shortTitle: '右手開掌定則',
    fullTitle: '06 右手開掌定則',
    chapter: '2-3 電流與磁場的交互作用',
    coreTakeaway: '右手攤開：拇指指電流 I、四指指磁場 B，掌心推出方向即為通電導線的受力方向 F。',
    details: [
      '只反轉電流或只反轉磁場，受力方向都會反向；若同時反轉電流與磁場，受力方向維持不變。',
      '當電流方向與磁場方向平行或反平行時，導線不受磁力作用；兩者垂直時磁力最大。',
      '切斷電流（I = 0）時，導線不會產生此電流與外加磁場交互作用的磁力。',
    ],
  },
  {
    id: '07',
    shortTitle: '電動機',
    fullTitle: '07 電動機',
    chapter: '2-3 電流與磁場的交互作用',
    coreTakeaway: '馬達利用通電線圈在磁場中受力轉動，將電能轉換成機械能。',
    details: [
      '線圈兩側電流方向相反，在磁場中受到一上一下（相反方向）的磁力，推動線圈持續旋轉。',
      '半圓形集電環（換向器）隨線圈每轉半圈就改變線圈內的電流方向，讓線圈不會來回擺動而能持續朝同一方向轉動。',
      '經過換向器縫隙時電路會短暫斷路，線圈依靠轉動慣性越過平衡位置後繼續受力轉動；反轉電池正負極則馬達反轉。',
    ],
  },
  {
    id: '08',
    shortTitle: '觀念挑戰',
    fullTitle: '08 觀念挑戰',
    chapter: '全單元綜合評量',
    coreTakeaway: '結合方向判讀、右手定則與實驗變因分析，透過模型驗證鞏固電磁觀念。',
    details: [
      '所有題目圖形與正確答案皆由與互動實驗室一致的物理引擎即時生成。',
      '作答後可立即檢視一句話重點解析，並一鍵開啟對應的互動單元模型親手驗證。',
    ],
  },
];
