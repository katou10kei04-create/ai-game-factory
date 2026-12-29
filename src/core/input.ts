import type Phaser from 'phaser';

/**
 * タップ・クリック・Space・Enter を1つのプライマリアクションとして束ねる。
 * スマホとPCの入力差異を吸収し、Playwrightからの自動操作も安定させる。
 */
export function bindPrimaryAction(
  scene: Phaser.Scene,
  onAction: () => void,
): () => void {
  const onPointerDown = () => onAction();
  const onSpaceDown = () => onAction();
  const onEnterDown = () => onAction();

  scene.input.on('pointerdown', onPointerDown);
  scene.input.keyboard?.on('keydown-SPACE', onSpaceDown);
  scene.input.keyboard?.on('keydown-ENTER', onEnterDown);

  return () => {
    scene.input.off('pointerdown', onPointerDown);
    scene.input.keyboard?.off('keydown-SPACE', onSpaceDown);
    scene.input.keyboard?.off('keydown-ENTER', onEnterDown);
  };
}
