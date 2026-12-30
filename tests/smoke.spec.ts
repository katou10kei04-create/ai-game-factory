import { expect, test } from '@playwright/test';

test.describe('AI Game Factory 統合スモークテスト', () => {
  test('ポータル画面と専用コンソールがエラーなく表示される', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'AI GAME FACTORY' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'GRAVITY FLIP' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'ORBIT TAP' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'STAR FORGE' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'DEEP CATCH' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Console/i })).toBeVisible();

    // 共通オプションモーダルの開閉・設定変更・リロード後の永続化確認
    await page.locator('#portal-options-btn').click();
    await expect(page.locator('#agf-options-modal')).toBeVisible();
    await page.locator('#opt-motion-toggle').check();
    await page.locator('#opt-close-btn').click();
    await expect(page.locator('#agf-options-modal')).toHaveCount(0);

    await page.reload();
    await page.locator('#portal-options-btn').click();
    await expect(page.locator('#opt-motion-toggle')).toBeChecked();
    await page.locator('#opt-reset-btn').click();
    await page.locator('#opt-close-btn').click();

    // ランキングモーダルの開閉確認
    await page.locator('.rank-open-btn').first().click();
    await expect(page.locator('#agf-leaderboard-modal')).toBeVisible();
    await page.locator('#lb-close-btn').click();
    await expect(page.locator('#agf-leaderboard-modal')).toHaveCount(0);

    // 初回3秒ガイドの表示と既読永続化（testModeなし）
    await page.goto('/?game=gravity-flip-60');
    await expect(page.locator('#agf-guide-modal')).toBeVisible();
    await page.locator('#guide-ok-btn').click();
    await expect(page.locator('#agf-guide-modal')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#agf-guide-modal')).toHaveCount(0);

    await page.goto('/?console=1');
    await expect(page.getByRole('heading', { name: 'OPERATOR CONSOLE' })).toBeVisible();
    await expect(page.getByRole('button', { name: /次回作企画用データをコピー/ })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('GRAVITY FLIP: 起動→重力反転操作→クリア終了→リトライが一周し、テレメトリが記録される', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error: ${msg.text()}`);
      }
    });

    await page.goto('/?game=gravity-flip-60&testMode=1');

    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(100);
    expect(box!.height).toBeGreaterThan(100);

    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');

    const centerX = box!.x + box!.width / 2;
    const centerY = box!.y + box!.height / 2;

    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'playing');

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

    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'gameover' &&
        window.__GAME_STATE__?.custom?.cleared === true,
      { timeout: 10_000 },
    );

    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'playing' &&
        window.__GAME_STATE__?.retryCount === 1,
    );

    const eventNames = await page.evaluate(() =>
      (window.__GAME_EVENTS__ ?? []).map((e) => e.event),
    );
    expect(eventNames).toContain('page_open');
    expect(eventNames).toContain('game_start');
    expect(eventNames).toContain('game_over');
    expect(eventNames).toContain('retry');

    expect(errors).toEqual([]);
  });

  test('ORBIT TAP: 起動→タイミング操作→クリア終了→リトライが一周し、テレメトリが記録される', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error: ${msg.text()}`);
      }
    });

    await page.goto('/?game=orbit-tap-60&testMode=1');

    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const centerX = box!.x + box!.width / 2;
    const centerY = box!.y + box!.height / 2;

    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');

    // スタート
    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'playing');

    // ターゲットと重なるのを待って1回ヒットさせる
    await page.waitForFunction(
      () =>
        ((window.__GAME_STATE__?.custom?.angleDiff as number) ?? 99) <=
        ((window.__GAME_STATE__?.custom?.targetHalfArc as number) ?? 0.3),
      { timeout: 5_000 },
    );
    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(
      () => ((window.__GAME_STATE__?.custom?.hits as number) ?? 0) >= 1,
    );

    // タイムアップクリアまで待機
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'gameover' &&
        window.__GAME_STATE__?.custom?.cleared === true,
      { timeout: 10_000 },
    );

    // リトライ
    await page.mouse.click(centerX, centerY);
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'playing' &&
        window.__GAME_STATE__?.retryCount === 1,
    );

    const eventNames = await page.evaluate(() =>
      (window.__GAME_EVENTS__ ?? []).map((e) => e.event),
    );
    expect(eventNames).toContain('page_open');
    expect(eventNames).toContain('game_start');
    expect(eventNames).toContain('game_over');
    expect(eventNames).toContain('retry');
    expect(errors).toEqual([]);
  });

  test('STAR FORGE: 採掘・発掘ガチャ演出・リロード後のセーブ復元が動作する', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.goto('/?game=star-forge-collect&testMode=1');
    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();
    await page.waitForFunction(() => window.__GAME_STATE__?.gameId === 'star-forge-collect');

    // レイアウトズレ防止チェック：キャンバス中央とHUDドック中央が一致していること
    const canvasBox = await canvas.boundingBox();
    const dockBox = await page.locator('.sf-hud-dock').boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(dockBox).not.toBeNull();
    const canvasCenterX = canvasBox!.x + canvasBox!.width / 2;
    const dockCenterX = dockBox!.x + dockBox!.width / 2;
    expect(Math.abs(canvasCenterX - dockCenterX)).toBeLessThanOrEqual(4);
    expect(dockBox!.width).toBeLessThanOrEqual(canvasBox!.width + 2);

    // Spaceで採掘してスキャン費用(25)以上を貯める
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press('Space');
    }
    await page.waitForFunction(
      () => ((window.__GAME_STATE__?.custom?.energy as number) ?? 0) >= 25,
    );

    // 発掘スキャンボタンをクリックしてソシャゲ式カード降臨を確認
    await page.locator('#sf-scan-btn').click();
    await expect(page.locator('#agf-gacha-overlay .gacha-card')).toBeVisible();
    await page.locator('#agf-gacha-overlay').click();
    await expect(page.locator('#agf-gacha-overlay')).toHaveCount(0);

    await page.waitForFunction(
      () =>
        ((window.__GAME_STATE__?.custom?.scans as number) ?? 0) >= 1 &&
        ((window.__GAME_STATE__?.custom?.discoveredCount as number) ?? 0) >= 1,
    );

    // リロードして図鑑とスキャン回数が復元されることを確認
    await page.reload();
    await page.waitForFunction(() => window.__GAME_STATE__?.gameId === 'star-forge-collect');
    const restored = await page.evaluate(() => ({
      scans: (window.__GAME_STATE__?.custom?.scans as number) ?? 0,
      discovered: (window.__GAME_STATE__?.custom?.discoveredCount as number) ?? 0,
    }));

    expect(restored.scans).toBeGreaterThanOrEqual(1);
    expect(restored.discovered).toBeGreaterThanOrEqual(1);
    expect(errors).toEqual([]);
  });

  test('DEEP CATCH: 捕獲・図鑑登録・リロード後のセーブ復元が動作する', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.goto('/?game=deep-catch-collect&testMode=1');
    await expect(page.locator('canvas')).toBeVisible();
    await page.waitForFunction(() => window.__GAME_STATE__?.gameId === 'deep-catch-collect');

    // Spaceで光ネットを張って深海生物を捕獲
    await page.keyboard.press('Space');
    await page.waitForFunction(
      () =>
        ((window.__GAME_STATE__?.custom?.totalCatches as number) ?? 0) >= 1 &&
        ((window.__GAME_STATE__?.custom?.discoveredCount as number) ?? 0) >= 1,
    );

    // リロードして図鑑と捕獲数が復元されることを確認
    await page.reload();
    await page.waitForFunction(() => window.__GAME_STATE__?.gameId === 'deep-catch-collect');
    const restored = await page.evaluate(() => ({
      catches: (window.__GAME_STATE__?.custom?.totalCatches as number) ?? 0,
      discovered: (window.__GAME_STATE__?.custom?.discoveredCount as number) ?? 0,
    }));

    expect(restored.catches).toBeGreaterThanOrEqual(1);
    expect(restored.discovered).toBeGreaterThanOrEqual(1);
    expect(errors).toEqual([]);
  });
});
