import type Phaser from 'phaser';
import type { GuideStep } from '../core/tutorial';
import { DeepCatchScene } from '../game/DeepCatchScene';
import { GravityFlipScene } from '../game/GravityFlipScene';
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
  createScene: () => Phaser.Scene;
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
];

export function findGameById(id: string | null): GameCatalogEntry | undefined {
  if (!id) return undefined;
  return GAME_CATALOG.find((g) => g.id === id);
}
