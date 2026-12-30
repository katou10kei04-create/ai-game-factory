import { expect, test } from '@playwright/test';

test.describe('AIプレイテスト #02 ORBIT TAP（本番60秒クリア可能性検証）', () => {
  test('AIプレイヤーが本番60秒間ターゲットを撃ち抜き続けてクリアできる', async ({
    page,
  }) => {
    test.setTimeout(95_000);

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.goto('/?game=orbit-tap-60');
    const guideBtn = page.locator('#guide-ok-btn');
    if (await guideBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await guideBtn.click();
    }
    await expect(page.locator('canvas')).toBeVisible();
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');

    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'playing');

    let lastTapAt = 0;

    while (true) {
      const state = await page.evaluate(() => window.__GAME_STATE__);
      if (!state || state.phase === 'gameover') {
        break;
      }

      const custom = state.custom ?? {};
      const angleDiff = (custom.angleDiff as number) ?? 99;
      const targetHalfArc = (custom.targetHalfArc as number) ?? 0.25;
      const now = Date.now();

      // ターゲット弧の内側に入ったらSpaceで撃ち抜く
      if (angleDiff <= targetHalfArc * 0.72 && now - lastTapAt > 180) {
        await page.keyboard.press('Space');
        lastTapAt = now;
      }

      await page.waitForTimeout(20);
    }

    const finalState = await page.evaluate(() => window.__GAME_STATE__);
    const custom = finalState?.custom ?? {};

    console.log(
      '[AI PLAYTEST REPORT #02 ORBIT TAP]',
      JSON.stringify(
        {
          cleared: custom.cleared,
          survivedSec: Number(((finalState?.elapsedMs ?? 0) / 1000).toFixed(2)),
          score: finalState?.score,
          hits: custom.hits,
          perfects: custom.perfects,
          maxCombo: custom.maxCombo,
          remainingLives: custom.lives,
        },
        null,
        2,
      ),
    );

    expect(errors).toEqual([]);
    expect(finalState?.phase).toBe('gameover');
    expect(custom.cleared).toBe(true);
    expect((custom.hits as number) ?? 0).toBeGreaterThan(25);
  });
});
