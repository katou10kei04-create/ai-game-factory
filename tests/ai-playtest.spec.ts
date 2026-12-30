import { expect, test } from '@playwright/test';

interface ObservedObstacle {
  side: 'left' | 'right' | 'center';
  x: number;
  y: number;
  width: number;
  height: number;
}

test.describe('AIプレイテスト（本番60秒クリア可能性検証）', () => {
  test('AIプレイヤーが本番の障害物を避け続けて60秒クリアできる', async ({
    page,
  }) => {
    // 本番60秒＋余裕を見て90秒タイムアウト
    test.setTimeout(95_000);

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    // 本番モード（testModeなし・60秒・障害物あり）
    await page.goto('/?game=gravity-flip-60');
    const guideBtn = page.locator('#guide-ok-btn');
    if (await guideBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await guideBtn.click();
    }
    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');

    // Space でスタート
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'playing');

    let lastFlipAt = 0;

    // ゲーム終了までAIボットが状態を観測して操作し続ける
    while (true) {
      const state = await page.evaluate(() => window.__GAME_STATE__);
      if (!state || state.phase === 'gameover') {
        break;
      }

      const custom = state.custom ?? {};
      const side = (custom.gravitySide as 'left' | 'right') ?? 'left';
      const playerX = (custom.playerX as number) ?? 46;
      const playerY = (custom.playerY as number) ?? 608;
      const scrollSpeed = (custom.scrollSpeed as number) ?? 350;
      const obstacles = (custom.obstacles as ObservedObstacle[]) ?? [];

      // 移動中に連続反転して引き返し自爆しないよう、壁に着地しているときのみ判断する
      const isNearWall =
        (side === 'left' && playerX <= 65) ||
        (side === 'right' && playerX >= 325);

      const otherSide: 'left' | 'right' = side === 'left' ? 'right' : 'left';
      // 横断所要時間（約0.22秒）を考慮した先読み距離
      const crossTravelPx = scrollSpeed * 0.24;
      const dangerWindowPx = Math.max(135, scrollSpeed * 0.34);

      // 1. 現在レーンの「まだ自分より上」に迫っている障害物だけを脅威とみなす
      const threatInMyLane = obstacles.some(
        (o) =>
          o.side === side &&
          o.y < playerY - 8 &&
          playerY - o.y < dangerWindowPx,
      );

      // 2. 反対レーンに着地した瞬間にぶつかる障害物がいないかチェック
      const otherLaneImmediateDanger = obstacles.some(
        (o) =>
          o.side === otherSide &&
          o.y > playerY - crossTravelPx - 45 &&
          o.y < playerY + 26,
      );

      // 3. 中央バリアがちょうど横断ラインを塞いでいないか
      const centerBlocking = obstacles.some(
        (o) =>
          o.side === 'center' &&
          o.y > playerY - crossTravelPx * 0.85 &&
          o.y < playerY + 36,
      );

      const now = Date.now();
      if (
        isNearWall &&
        threatInMyLane &&
        !otherLaneImmediateDanger &&
        !centerBlocking &&
        now - lastFlipAt > 120
      ) {
        await page.keyboard.press('Space');
        lastFlipAt = now;
      }

      await page.waitForTimeout(25);
    }

    const finalState = await page.evaluate(() => window.__GAME_STATE__);
    const custom = finalState?.custom ?? {};

    console.log(
      '[AI PLAYTEST REPORT]',
      JSON.stringify(
        {
          cleared: custom.cleared,
          survivedSec: Number(((finalState?.elapsedMs ?? 0) / 1000).toFixed(2)),
          score: finalState?.score,
          dodgedCount: custom.dodgedCount,
          nearMissCount: custom.nearMissCount,
          flipCount: custom.flipCount,
          reachedStage: custom.difficultyStage,
        },
        null,
        2,
      ),
    );

    expect(errors).toEqual([]);
    expect(finalState?.phase).toBe('gameover');
    expect(custom.cleared).toBe(true);
    expect((custom.dodgedCount as number) ?? 0).toBeGreaterThan(20);
  });
});
