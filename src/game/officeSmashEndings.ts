export type OfficeEndingId =
  | 'legendary-clockout'
  | 'new-ceo'
  | 'space-table-flip'
  | 'iron-mental-promotion'
  | 'apology-letters-1000'
  | 'otsubone-endless-lecture';

export interface OfficeEndingSpec {
  id: OfficeEndingId;
  code: string;
  shortTitle: string;
  fullTitle: string;
  icon: string;
  headline: string;
  story: string;
  hint: string;
  accentHex: string;
  isSecret?: boolean;
}

export interface OfficeEndingEvalInput {
  score: number;
  destructionRate: number;
  maxCombo: number;
  destroyedCount: number;
  tableFlips: number;
  feverCount: number;
  maxTierDestroyed: number;
  caughtByOtsubone?: boolean;
}

export const OFFICE_ENDINGS: OfficeEndingSpec[] = [
  {
    id: 'legendary-clockout',
    code: 'ED1',
    shortTitle: '伝説の定時退社',
    fullTitle: 'ED1：伝説の定時退社',
    icon: '🔥',
    headline: '🔥 18:00ジャスト・伝説の定時退社!!',
    story: '燃え上がるオフィスと飛び散る火花を背に、振り返らずガッツポーズで定時退社！',
    hint: '¥20,000,000以上＆10コンボ以上で完走',
    accentHex: '#f97316',
  },
  {
    id: 'new-ceo',
    code: 'ED2',
    shortTitle: '新社長就任',
    fullTitle: 'ED2：新社長就任',
    icon: '👑',
    headline: '👑 株主大絶賛！翌日から新社長就任!!',
    story: 'あまりの圧倒的暴れっぷりに株主総会が感動し、壊滅したオフィスの中央で新CEOに就任！',
    hint: '¥65,000,000以上（またはLv.5撃破＋¥45,000,000以上）',
    accentHex: '#facc15',
  },
  {
    id: 'space-table-flip',
    code: 'ED3',
    shortTitle: '宇宙ちゃぶ台返し',
    fullTitle: 'ED3：宇宙ちゃぶ台返し',
    icon: '🚀',
    headline: '🚀 成層圏突破！宇宙ちゃぶ台返し!!',
    story: '勢い余ってオフィスごと成層圏へ打ち上げ、無重力空間で爽快な定時退社を達成！',
    hint: 'ちゃぶ台返し5回以上＋FEVER発動',
    accentHex: '#38bdf8',
  },
  {
    id: 'iron-mental-promotion',
    code: 'ED4',
    shortTitle: '逆に昇進・優秀社員',
    fullTitle: 'ED4：逆に昇進・優秀社員',
    icon: '🏅',
    headline: '🏅 表彰状「鋼のメンタル」→ 明日の業務量×200%！',
    story: '一切キレずに無傷のオフィスを歩き切った結果、模範社員として表彰され業務量が倍増した…！',
    hint: '隠しED：ほとんど壊さずに30秒歩き切る',
    accentHex: '#34d399',
    isSecret: true,
  },
  {
    id: 'apology-letters-1000',
    code: 'ED5',
    shortTitle: '始末書1000枚',
    fullTitle: 'ED5：始末書1000枚',
    icon: '📄',
    headline: '🚨 中途半端に暴れて始末書1000枚確定…',
    story: '破壊が中途半端に終わったため即座に席へ連れ戻され、山積みの始末書タワーと残業ループへ…！',
    hint: '4件以上壊しつつ高評価条件に届かない',
    accentHex: '#f43f5e',
  },
  {
    id: 'otsubone-endless-lecture',
    code: 'ED6',
    shortTitle: 'お局のエンドレス説教',
    fullTitle: 'ED6：お局のエンドレス説教',
    icon: '👁️',
    headline: '👁️ 給湯室で3時間のエンドレス説教…',
    story: 'お局の監視中に動いて現行犯逮捕。「あら…今、壊したわよね？」と張り付いた笑顔のまま給湯室へ連行された…！',
    hint: '隠しED：お局の監視中に動いて見つかる',
    accentHex: '#c084fc',
    isSecret: true,
  },
];

export function findOfficeEnding(id: OfficeEndingId): OfficeEndingSpec {
  return OFFICE_ENDINGS.find((e) => e.id === id) ?? OFFICE_ENDINGS[4];
}

/**
 * プレイ内容から全6種のエンディングを決定する純粋関数。
 * 優先順位：
 *  0. ED6 お局のエンドレス説教（お局の監視中に動いて即ゲームオーバー）
 *  1. ED4 逆に昇進・優秀社員（隠し：破壊数3件以下 または 破壊率10%以下）
 *  2. ED3 宇宙ちゃぶ台返し（ちゃぶ台返し5回以上 かつ FEVER 1回以上）
 *  3. ED2 新社長就任（¥65,000,000以上 または Lv.5撃破＋¥45,000,000以上）
 *  4. ED1 伝説の定時退社（¥20,000,000以上 かつ 最大10コンボ以上）
 *  5. ED5 始末書1000枚（上記以外の中途半端な破壊）
 */
export function determineOfficeEnding(
  input: OfficeEndingEvalInput,
): OfficeEndingSpec {
  if (input.caughtByOtsubone) {
    return findOfficeEnding('otsubone-endless-lecture');
  }
  if (input.destroyedCount <= 3 || input.destructionRate <= 10) {
    return findOfficeEnding('iron-mental-promotion');
  }
  if (input.tableFlips >= 5 && input.feverCount >= 1) {
    return findOfficeEnding('space-table-flip');
  }
  if (
    input.score >= 65_000_000 ||
    (input.maxTierDestroyed >= 4 && input.score >= 45_000_000)
  ) {
    return findOfficeEnding('new-ceo');
  }
  if (input.score >= 20_000_000 && input.maxCombo >= 10) {
    return findOfficeEnding('legendary-clockout');
  }
  return findOfficeEnding('apology-letters-1000');
}
