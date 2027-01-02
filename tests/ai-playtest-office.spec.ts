import { expect, test } from '@playwright/test';

test.describe('AIプレイテスト #08 OFFICE SMASH BEAT（本番30秒完走＆フィーバー検証）', () => {
  test('AIプレイヤーが本番30秒間ビートに合わせて粉砕し、フィーバー発動・完走・リトライまで詰みなく動作する', async ({
    page,
  }) => {
    test.setTimeout(60_000);

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error: ${msg.text()}`);
      }
    });

    await page.goto('/?game=office-smash-beat');

    // 初回3秒ガイドが表示されたら閉じる
    const guideBtn = page.locator('#guide-ok-btn');
    if (await guideBtn.isVisible({ timeout: 1_500 }).catch(() => false)) {
      await guideBtn.click();
    }

    await expect(page.locator('canvas')).toBeVisible();
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');

    // プレイ開始（イントロ演出 → 歩行フェーズ遷移を確認）
    await page.keyboard.press('Space');
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'playing' &&
        window.__GAME_STATE__?.custom?.subPhase === 'intro',
      { timeout: 3_000 },
    );
    await page.waitForFunction(
      () => window.__GAME_STATE__?.custom?.subPhase === 'walking',
      { timeout: 5_000 },
    );

    let lastTappedNoteId = -1;

    while (true) {
      const state = await page.evaluate(() => window.__GAME_STATE__);
      if (!state || state.phase === 'gameover') {
        break;
      }

      const custom = state.custom ?? {};
      const deltaMs = (custom.nearestNoteDeltaMs as number) ?? 9999;
      const noteId = (custom.nearestNoteId as number | null) ?? -1;

      // 主人公が壊滅対象を横切る ±70ms 以内に入ったらSpaceでスマッシュ
      if (noteId !== -1 && noteId !== lastTappedNoteId && Math.abs(deltaMs) <= 70) {
        await page.keyboard.press('Space');
        lastTappedNoteId = noteId;
      }

      await page.waitForTimeout(16);
    }

    const finalState = await page.evaluate(() => window.__GAME_STATE__);
    const custom = finalState?.custom ?? {};

    console.log(
      '[AI PLAYTEST REPORT #08 OFFICE SMASH BEAT]',
      JSON.stringify(
        {
          cleared: custom.cleared,
          survivedSec: Number(((finalState?.elapsedMs ?? 0) / 1000).toFixed(2)),
          destructionYen: finalState?.score,
          destructionRate: custom.destructionRate,
          titleName: custom.titleName,
          perfects: custom.perfects,
          goods: custom.goods,
          misses: custom.misses,
          maxCombo: custom.maxCombo,
          feverCount: custom.feverCount,
        },
        null,
        2,
      ),
    );

    expect(errors).toEqual([]);
    expect(finalState?.phase).toBe('gameover');
    expect(custom.cleared).toBe(true);
    expect((finalState?.elapsedMs ?? 0) / 1000).toBeGreaterThanOrEqual(29.5);
    expect((custom.perfects as number) ?? 0).toBeGreaterThanOrEqual(20);
    expect((custom.maxCombo as number) ?? 0).toBeGreaterThanOrEqual(15);
    expect((custom.feverCount as number) ?? 0).toBeGreaterThanOrEqual(1);
    expect(finalState?.score ?? 0).toBeGreaterThan(1_000_000);
    await expect(page.locator('#agf-share-overlay')).toBeVisible();

    // リトライ動作も本番条件で確認
    await page.waitForTimeout(350);
    await page.keyboard.press('Space');
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'playing' &&
        window.__GAME_STATE__?.retryCount === 1,
    );
  });
});
