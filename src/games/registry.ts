import type Phaser from 'phaser';
import type { GuideStep } from '../core/tutorial';
import { mountBlindLeftRight } from '../game/BlindLeftRight';
import { DeepCatchScene } from '../game/DeepCatchScene';
import { GravityFlipScene } from '../game/GravityFlipScene';
import { mountNeonTunnel3D } from '../game/NeonTunnel3D';
import { mountOrbitalZero } from '../game/OrbitalZero';
import { mountOfficeSmashBeat3D } from '../game/OfficeSmashBeat3D';
import { OrbitTapScene } from '../game/OrbitTapScene';
import { StarForgeScene } from '../game/StarForgeScene';

export interface GameCatalogEntry {
  id: string;
  number: string;
  title: string;
  tagline: string;
  prompt: string;
  hypothesis: string;
  accentColor: string;
  tags: string[];
  createdAt: string;
  status: 'live' | 'prototype';
  guideSteps: GuideStep[];
  /** Phaser 2D ゲーム用 */
  createScene?: () => Phaser.Scene;
  /** Three.js 3D / DOM シナリオなどカスタムエンジン用 */
  mountCustom?: (root: HTMLElement) => void;
}

/**
 * 全ゲームの単一カタログ。
 * 新しいゲームを追加したらここに1エントリ足すだけで、
 * ポータル・個別直リンク・専用コンソール・自動テストにすべて反映される。
 */
export const GAME_CATALOG: GameCatalogEntry[] = [
  {
    id: 'gravity-flip-60',
    number: '#01',
    title: 'GRAVITY FLIP',
    tagline: '重力を左右反転して障害物をかわし、60秒間生き残れ。',
    prompt: '重力を切り替えて障害物を避けるゲーム。1プレイ60秒以内。スマホ対応。',
    hypothesis:
      'ワンタップ重力反転＋ニアミスコンボのリスク＆リターンにより、60秒以内の短時間プレイで高いリトライ率を生む。',
    accentColor: '#38bdf8',
    tags: ['60秒アクション', 'ワンタップ', 'ニアミスコンボ'],
    createdAt: '2026-12-29',
    status: 'live',
    guideSteps: [
      { icon: '👆', text: 'タップ / Space で重力を左右に反転' },
      { icon: '⚡', text: '障害物の直前でかわすと NEAR MISS コンボ！' },
      { icon: '🏆', text: '60秒生き残ればクリア！ランキングに登録しよう' },
    ],
    createScene: () => new GravityFlipScene(),
  },
  {
    id: 'orbit-tap-60',
    number: '#02',
    title: 'ORBIT TAP',
    tagline: '回転する光点がターゲットに重なった瞬間にタップ！連続ヒットでコンボを伸ばせ。',
    prompt:
      '回転する光のリングをタイミングよくタップしてコアを撃ち抜くゲーム。連続成功でスピードアップ＆コンボ倍率。1プレイ60秒以内。スマホ対応。',
    hypothesis:
      '回避型(#01)とは異なるタイミング＆コンボ中毒型。PERFECT演出と上昇音階で「あと1回だけ」のリトライ率を比較検証する。',
    accentColor: '#a855f7',
    tags: ['60秒タイミング', 'ワンタップ', 'PERFECTコンボ'],
    createdAt: '2026-12-30',
    status: 'live',
    guideSteps: [
      { icon: '🎯', text: '光点が紫〜金の弧に重なった瞬間にタップ / Space' },
      { icon: '✨', text: 'ど真ん中で PERFECT！連続成功で倍率アップ' },
      { icon: '♥', text: '3回ミスで終了。60秒間撃ち抜いてハイスコアを狙え！' },
    ],
    createScene: () => new OrbitTapScene(),
  },
  {
    id: 'star-forge-collect',
    number: '#03',
    title: 'STAR FORGE',
    tagline: '結晶コアを採掘し自動ドローンを稼働！12種の星屑クリスタル図鑑を集めよう（自動保存対応）。',
    prompt:
      '収集系統。タップ採掘と自動稼働でエネルギーを貯め、12種類のクリスタルを図鑑収集できるゲーム。ローカル保存＆オフライン稼働対応。',
    hypothesis:
      '60秒アクションとは異なる「収集・自動稼働・図鑑コンプ・復帰時のオフライン報酬」が、長期リテンションと再訪率を生むか検証する。',
    accentColor: '#34d399',
    tags: ['収集＆図鑑', '自動稼働', '自動保存'],
    createdAt: '2026-12-30',
    status: 'live',
    guideSteps: [
      { icon: '💎', text: '中央の星晶コアをタップしてエネルギーを採掘' },
      { icon: '🔮', text: 'スキャンで12種のクリスタルを発掘（5回ごとにRARE以上確定）' },
      { icon: '💾', text: '自動保存＆閉じていても最大8時間オフライン稼働！' },
    ],
    createScene: () => new StarForgeScene(),
  },
  {
    id: 'deep-catch-collect',
    number: '#04',
    title: 'DEEP CATCH',
    tagline: '深海を泳ぐ発光生物を光ネットで捕獲！水槽で自動稼働させて超深海12種をコンプリート。',
    prompt:
      '収集系統その2。泳ぐ深海生物をタップ捕獲してアクアリウムで自動稼働させ、潜水深度を解放しながら12種の深海図鑑を埋めるゲーム。自動保存対応。',
    hypothesis:
      'ガチャ型(#03)と直接捕獲＋深度解放型(#04)の2種類の収集ゲームを並べ、どちらの収集体験がプレイ時間・図鑑進行度で勝るか比較する。',
    accentColor: '#2dd4bf',
    tags: ['深海捕獲', '水槽稼働', '自動保存'],
    createdAt: '2026-12-30',
    status: 'live',
    guideSteps: [
      { icon: '🕸', text: '泳ぐ深海生物をタップして光ネットで捕獲' },
      { icon: '🌊', text: '貯まったパールで深い層（DEPTH 2〜4）を解放' },
      { icon: '💾', text: '捕まえた生物が水槽で自動稼働＆自動保存！' },
    ],
    createScene: () => new DeepCatchScene(),
  },
  {
    id: 'neon-tunnel-3d',
    number: '#05',
    title: 'NEON TUNNEL 3D',
    tagline: 'Three.js WebGL による本格3Dトンネルランナー。3レーン高速飛行で赤バリアをかわし60秒ワープ完走！',
    prompt:
      '3Dブラウザゲーム。Three.jsでネオントンネルを3レーン高速飛行し、3D障害物を避けながら金リングを回収して60秒完走するゲーム。スマホ対応。',
    hypothesis:
      '2Dゲーム群の中に本格3D WebGLアクションを並べることで、初回クリック率（タイトル離脱率の低下）とリトライ率がどう変わるか検証する。',
    accentColor: '#6366f1',
    tags: ['Three.js 3D', '60秒ワープ', '3レーン'],
    createdAt: '2026-12-30',
    status: 'live',
    guideSteps: [
      { icon: '✈️', text: '左/右タップ（または ← / → キー）で3レーン高速移動' },
      { icon: '💍', text: '黄金リングをくぐるとコンボ倍率でスコア爆発！' },
      { icon: '🚀', text: '赤バリアをかわして60秒ワープ完走を目指せ！' },
    ],
    mountCustom: (root) => mountNeonTunnel3D(root),
  },
  {
    id: 'orbital-zero-story',
    number: '#06',
    title: 'ORBITAL ZERO',
    tagline: '軌道ステーション×AIルミナの選択型SFサバイバル。酸素・電力・信頼度で分岐する全5エンディングを収集。',
    prompt:
      '分岐＆マルチエンディングのSFシナリオゲーム。1周2分で遊べて、選択肢によって5種の結末に分岐し、エンディング図鑑が自動保存される。',
    hypothesis:
      'アクションや収集とは異なる「物語・分岐・マルチエンド回収」が、平均滞在時間と周回リトライ率に与える影響を測定する。',
    accentColor: '#0ea5e9',
    tags: ['分岐シナリオ', '5マルチエンド', '自動保存'],
    createdAt: '2026-12-30',
    status: 'live',
    guideSteps: [
      { icon: '🛰️', text: 'AIルミナとの会話から状況を読み取り、決断を選ぼう' },
      { icon: '⚡', text: '酸素(O2)・電力(PWR)・信頼度(SYNC)で物語が大きく分岐' },
      { icon: '📖', text: '隠しルートを含む全5エンディングを図鑑に自動保存！' },
    ],
    mountCustom: (root) => mountOrbitalZero(root),
  },
  {
    id: 'blind-left-right',
    number: '#07',
    title: '右左どっち？日常ショート',
    tagline: '目隠しで選ぶ側・中身丸見えで予想する側・罠を仕掛ける側の三者で成り立つ縦動画風「右左どっち」！',
    prompt:
      '縦ショート動画の「右左どっち？」を逆手に取った、選ぶ側（目隠し）・予想する側（視聴者）・仕掛ける側（出題者）の三者構造の日常系ゲーム。',
    hypothesis:
      '目隠しのびっくり感（一斉オープン）と、中身が見えている視聴者予想・自分で罠を仕込むUGCの三者循環が強い中毒性とシェアを生む。',
    accentColor: '#ec4899',
    tags: ['三者構造', '日常ショート', 'UGC投稿'],
    createdAt: '2026-12-31',
    status: 'prototype',
    guideSteps: [
      { icon: '🙈', text: '【選ぶ側】中身が見えない左右を5連続選択→最後に一斉オープン！' },
      { icon: '👀', text: '【予想する側】中身丸見えで挑戦者がどっちを選ぶか予想！' },
      { icon: '😈', text: '【仕掛ける側】日常の天国vsカオス罠を作って投稿！' },
    ],
    mountCustom: (root) => mountBlindLeftRight(root),
  },
  {
    id: 'office-smash-beat',
    number: '#08',
    title: 'OFFICE SMASH BEAT',
    tagline: 'Three.js 3D！左右はタップで軽快粉砕、真ん中の大物は2カメ横アングル＆スロー中にスワイプ連打で大爆発！全5種マルチED。',
    prompt:
      '左右対象はタップで軽快粉砕、30秒中に3回迫る真ん中大物は2カメ横アングル＆スローモーション中にスワイプ連打！お局が首を回して睨んだらピタッと止まれ！全員「不気味な谷」3D人間モデリング＆全6種マルチEDを備えたストレス発散ゲーム。',
    hypothesis:
      '軽快タップ×2カメラッシュ×お局だるまさんがころんだ監視の緩急と、不気味な谷3D人間モデリング＋全6種マルチEDにより、視認性・緊張感・SNS映え・リトライ率を最大化する。',
    accentColor: '#f43f5e',
    tags: ['Three.js 3D', '不気味な谷3D', 'お局監視', '6種マルチED'],
    createdAt: '2027-01-02',
    status: 'live',
    guideSteps: [
      { icon: '👆', text: '左右に横切る3Dオフィス備品はタップ / Space で軽快粉砕！' },
      { icon: '🎬', text: '真ん中大物は2カメ横アングル＆スロー中にスワイプ連打でぶっ壊せ！' },
      { icon: '👁️', text: 'お局が睨んだらピタッと止まれ！動くと即ED6＆全6種エンディングを回収！' },
    ],
    mountCustom: (root) => mountOfficeSmashBeat3D(root),
  },
];

export function findGameById(id: string | null): GameCatalogEntry | undefined {
  if (!id) return undefined;
  return GAME_CATALOG.find((g) => g.id === id);
}
