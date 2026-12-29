import { expect, test } from '@playwright/test';

test.describe('GRAVITY FLIP 自動動作検証', () => {
  test('起動→重力反転操作→クリア終了→リトライがエラーなく一周し、テレメトリが記録される', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error: ${msg.text()}`);
      }
    });

    // testMode=1 で短縮ラウンドを使い、CI上で高速にライフサイクル全体を検証する
    await page.goto('/?testMode=1');

    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(100);
    expect(box!.height).toBeGreaterThan(100);

    // 1. タイトル画面の初期状態を確認
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');

    const centerX = box!.x + box!.width / 2;
    const centerY = box!.y + box!.height / 2;

    // 2. タップ/クリックでプレイ開始
    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'playing');

    // 3. 重力切り替え操作が反応し、左右反転してプレイヤーが移動することを確認
    const initialSide = await page.evaluate(
      () => window.__GAME_STATE__?.custom?.gravitySide,
    );
    expect(initialSide).toBe('left');

    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(
      () => window.__GAME_STATE__?.custom?.gravitySide === 'right',
    );
    await page.waitForFunction(
      () => ((window.__GAME_STATE__?.custom?.playerX as number) ?? 0) > 200,
    );

    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(
      () => window.__GAME_STATE__?.custom?.gravitySide === 'left',
    );

    // 4. ラウンド終了（クリア）まで到達することを確認
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'gameover' &&
        window.__GAME_STATE__?.custom?.cleared === true,
      { timeout: 10_000 },
    );

    // 5. ゲームオーバーからリトライできることを確認
    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'playing' &&
        window.__GAME_STATE__?.retryCount === 1,
    );

    // 6. テレメトリイベントが正しく積まれていることを確認
    const eventNames = await page.evaluate(() =>
      (window.__GAME_EVENTS__ ?? []).map((e) => e.event),
    );
    expect(eventNames).toContain('game_start');
    expect(eventNames).toContain('game_over');
    expect(eventNames).toContain('retry');

    // 7. ランタイムエラーが発生していないことを確認
    expect(errors).toEqual([]);
  });
});
