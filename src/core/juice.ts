import Phaser from 'phaser';
import { getOptions } from './options';

/**
 * 外部画像アセットなしでリッチな手触りを出す共通演出ユーティリティ。
 */
export function ensureCommonTextures(scene: Phaser.Scene): void {
  // 光る円形パーティクル
  if (!scene.textures.exists('fx-spark')) {
    const g = scene.add.graphics();
    g.fillStyle(0xffffff, 1);
    g.fillCircle(8, 8, 8);
    g.fillStyle(0xffffff, 0.4);
    g.fillCircle(8, 8, 8);
    g.generateTexture('fx-spark', 16, 16);
    g.destroy();
  }

  // ひし形スパーク
  if (!scene.textures.exists('fx-diamond')) {
    const g = scene.add.graphics();
    g.fillStyle(0xffffff, 1);
    g.fillPoints(
      [
        new Phaser.Math.Vector2(8, 0),
        new Phaser.Math.Vector2(16, 8),
        new Phaser.Math.Vector2(8, 16),
        new Phaser.Math.Vector2(0, 8),
      ],
      true,
    );
    g.generateTexture('fx-diamond', 16, 16);
    g.destroy();
  }
}

export function spawnBurst(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  count = 14,
  speedRange: [number, number] = [90, 260],
): void {
  ensureCommonTextures(scene);
  const actualCount = getOptions().reducedMotion
    ? Math.max(3, Math.round(count * 0.35))
    : count;
  const emitter = scene.add.particles(x, y, 'fx-diamond', {
    speed: { min: speedRange[0], max: speedRange[1] },
    angle: { min: 0, max: 360 },
    scale: { start: 0.75, end: 0 },
    alpha: { start: 1, end: 0 },
    lifespan: { min: 220, max: 460 },
    tint: color,
    blendMode: 'ADD',
    emitting: false,
  });
  emitter.setDepth(15);
  emitter.explode(actualCount);
  scene.time.delayedCall(520, () => emitter.destroy());
}

export function spawnShockwave(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  maxRadius = 46,
): void {
  const ring = scene.add
    .circle(x, y, 8)
    .setStrokeStyle(3, color, 0.9)
    .setFillStyle(color, 0.08)
    .setDepth(14);

  scene.tweens.add({
    targets: ring,
    scale: maxRadius / 8,
    alpha: 0,
    duration: 240,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
}

export function spawnFloatingText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  color = '#fbbf24',
  fontSize = '18px',
): void {
  const clampedX = Phaser.Math.Clamp(x, 100, scene.scale.width - 100);
  const label = scene.add
    .text(clampedX, y, text, {
      fontFamily: 'system-ui, sans-serif',
      fontSize,
      fontStyle: 'bold',
      color,
      stroke: '#090d1a',
      strokeThickness: 4,
    })
    .setOrigin(0.5)
    .setDepth(18);

  scene.tweens.add({
    targets: label,
    y: y - 46,
    alpha: 0,
    scale: 1.12,
    duration: 620,
    ease: 'Cubic.easeOut',
    onComplete: () => label.destroy(),
  });
}
