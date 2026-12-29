import type Phaser from 'phaser';
import { GravityFlipScene } from '../game/GravityFlipScene';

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
];

export function findGameById(id: string | null): GameCatalogEntry | undefined {
  if (!id) return undefined;
  return GAME_CATALOG.find((g) => g.id === id);
}
