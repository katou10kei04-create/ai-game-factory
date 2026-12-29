import type Phaser from 'phaser';
import { GravityFlipScene } from '../game/GravityFlipScene';
import { OrbitTapScene } from '../game/OrbitTapScene';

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
    createScene: () => new OrbitTapScene(),
  },
];

export function findGameById(id: string | null): GameCatalogEntry | undefined {
  if (!id) return undefined;
  return GAME_CATALOG.find((g) => g.id === id);
}
