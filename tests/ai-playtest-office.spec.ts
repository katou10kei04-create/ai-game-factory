import { expect, test } from '@playwright/test';
import {
  determineOfficeEnding,
  OFFICE_ENDINGS,
} from '../src/game/officeSmashEndings';

test.describe('AIプレイテスト #08 OFFICE SMASH BEAT（不気味な谷3D＆お局監視＆全6種ED検証）', () => {
  test('全6種エンディング分岐ロジックが漏れなく到達可能である', () => {
    // ED1: 伝説の定時退社（¥20M以上＆10コンボ以上、他の上位特殊条件なし）
    const ed1 = determineOfficeEnding({
      score: 25_000_000,
      destructionRate: 250,
      maxCombo: 18,
      destroyedCount: 30,
      tableFlips: 2,
      feverCount: 1,
      maxTierDestroyed: 3,
    });
    expect(ed1.id).toBe('legendary-clockout');

    // ED2: 新社長就任（¥65M以上）
    const ed2 = determineOfficeEnding({
      score: 70_000_000,
      destructionRate: 700,
      maxCombo: 45,
      destroyedCount: 55,
      tableFlips: 2,
      feverCount: 2,
      maxTierDestroyed: 4,
    });
    expect(ed2.id).toBe('new-ceo');

    // ED3: 宇宙ちゃぶ台返し（ちゃぶ台返し5回以上＋FEVER発動）
    const ed3 = determineOfficeEnding({
      score: 35_000_000,
      destructionRate: 350,
      maxCombo: 25,
      destroyedCount: 35,
      tableFlips: 6,
      feverCount: 1,
      maxTierDestroyed: 4,
    });
    expect(ed3.id).toBe('space-table-flip');

    // ED4（隠し）: 逆に昇進・優秀社員（ほとんど壊さず歩き切る）
    const ed4 = determineOfficeEnding({
      score: 120_000,
      destructionRate: 1,
      maxCombo: 2,
      destroyedCount: 2,
      tableFlips: 0,
      feverCount: 0,
      maxTierDestroyed: 0,
    });
    expect(ed4.id).toBe('iron-mental-promotion');

    // ED5: 始末書1000枚（中途半端な破壊）
    const ed5 = determineOfficeEnding({
      score: 3_500_000,
      destructionRate: 35,
      maxCombo: 7,
      destroyedCount: 12,
      tableFlips: 1,
      feverCount: 0,
      maxTierDestroyed: 2,
    });
    expect(ed5.id).toBe('apology-letters-1000');

    // ED6: お局のエンドレス説教（お局監視中に動いて現行犯逮捕）
    const ed6 = determineOfficeEnding({
      score: 40_000_000,
      destructionRate: 400,
      maxCombo: 25,
      destroyedCount: 30,
      tableFlips: 6,
      feverCount: 1,
      maxTierDestroyed: 4,
      caughtByOtsubone: true,
    });
    expect(ed6.id).toBe('otsubone-endless-lecture');

    const reached = new Set([ed1.id, ed2.id, ed3.id, ed4.id, ed5.id, ed6.id]);
    expect(OFFICE_ENDINGS.length).toBe(6);
    expect(reached.size).toBe(OFFICE_ENDINGS.length);
  });

  test('お局に見つかって即ゲームオーバー→ED6（お局のエンドレス説教）到達＆ED図鑑に保存される', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.goto('/?game=office-smash-beat&testMode=1&forceOtsubone=1');
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');
    await page.locator('#osb3d-start-btn').click();

    // お局監視フェーズ（watching）突入を待って、わざとタップして現行犯逮捕！
    await page.waitForFunction(
      () => window.__GAME_STATE__?.custom?.otsubonePhase === 'watching',
      { timeout: 6_000 },
    );
    await expect(page.locator('#osb3d-otsubone-banner')).toContainText('監視中');

    const canvas = page.locator('#osb3d-canvas-host canvas');
    const box = await canvas.boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);

    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'gameover' &&
        window.__GAME_STATE__?.custom?.endingAnimPhase === 'cutscene',
      { timeout: 6_000 },
    );
    await expect(page.locator('#agf-share-overlay')).toBeHidden();
    await expect(page.locator('#osb3d-ending-next-btn')).toBeVisible({ timeout: 5_000 });
    await page.locator('#osb3d-ending-next-btn').click();
    await page.waitForFunction(
      () => window.__GAME_STATE__?.custom?.endingAnimPhase === 'result',
      { timeout: 5_000 },
    );

    const custom = await page.evaluate(() => window.__GAME_STATE__?.custom ?? {});
    expect(custom.caughtByOtsubone).toBe(true);
    expect(custom.endingId).toBe('otsubone-endless-lecture');
    expect(custom.unlockedEndingsCount).toBe(1);
    await expect(page.locator('#osb3d-ending-pill')).toContainText('お局のエンドレス説教');
    await expect(page.locator('#osb3d-result-dex')).toContainText('1 / 6');
    expect(errors).toEqual([]);
  });

  test('隠しED4（逆に昇進・優秀社員）が実プレイで到達しED図鑑に保存される', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.goto('/?game=office-smash-beat&testMode=1');
    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');

    // スタート後、一切壊さずにそのまま歩き切る（カットシーン → 「結果・スコアを見る」ボタン → リザルト遷移）
    await page.locator('#osb3d-start-btn').click();
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'gameover' &&
        window.__GAME_STATE__?.custom?.cleared === true &&
        window.__GAME_STATE__?.custom?.endingAnimPhase === 'cutscene',
      { timeout: 10_000 },
    );
    await expect(page.locator('#agf-share-overlay')).toBeHidden();
    await expect(page.locator('#osb3d-ending-next-btn')).toBeVisible({ timeout: 5_000 });
    await page.locator('#osb3d-ending-next-btn').click();
    await page.waitForFunction(
      () => window.__GAME_STATE__?.custom?.endingAnimPhase === 'result',
      { timeout: 5_000 },
    );

    const custom = await page.evaluate(() => window.__GAME_STATE__?.custom ?? {});
    expect(custom.endingId).toBe('iron-mental-promotion');
    expect(custom.unlockedEndingsCount).toBe(1);
    await expect(page.locator('#osb3d-ending-pill')).toContainText('逆に昇進');
    expect(errors).toEqual([]);
  });

  test('AIプレイヤーが本番30秒間、左右ドラッグ・上ドラッグちゃぶ台返し・FEVERグリグリで完走しED判定＆図鑑保存＆リトライが動作する', async ({
    page,
  }) => {
    test.setTimeout(70_000);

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

    const canvas = page.locator('#osb3d-canvas-host canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;

    await page.waitForFunction(() => window.__GAME_STATE__?.phase === 'title');

    // プレイ開始（イントロ演出 → 歩行フェーズ遷移を確認）
    await page.locator('#osb3d-start-btn').click();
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

    let lastHandledNoteId = -1;
    let actionCount = 0;
    let feverScrubHeld = false;
    let scrubDir = 1;
    let usedFeverScrub = false;

    while (true) {
      const state = await page.evaluate(() => window.__GAME_STATE__);
      if (!state || state.phase === 'gameover') {
        break;
      }

      const custom = state.custom ?? {};
      const deltaMs = (custom.nearestNoteDeltaMs as number) ?? 9999;
      const noteId = (custom.nearestNoteId as number | null) ?? -1;
      const isCenter = Boolean(custom.nearestNoteIsCenter);
      const rushActive = Boolean(custom.rushActive);
      const feverActive = Boolean(custom.feverActive);
      const otsubonePhase = String(custom.otsubonePhase ?? 'none');

      // お局の予兆・監視中は手を止めてやり過ごす（だるまさんがころんだ回避！）
      if (otsubonePhase === 'warn' || otsubonePhase === 'watching') {
        if (feverScrubHeld) {
          await page.mouse.up();
          feverScrubHeld = false;
        }
        await page.waitForTimeout(40);
        continue;
      }

      // 2カメ・スローモーションラッシュ中：横往復スワイプ＋上フリック連打でフィニッシュ！
      if (rushActive) {
        if (feverScrubHeld) {
          await page.mouse.up();
          feverScrubHeld = false;
        }
        const rushHits = (custom.rushHits as number) ?? 0;
        const rushTarget = (custom.rushTargetHits as number) ?? 3;
        if (rushHits === rushTarget - 1) {
          // 最後の一撃は上フリックで超ちゃぶ台返しフィニッシュ！
          await page.mouse.move(cx, cy + 40);
          await page.mouse.down();
          await page.mouse.move(cx + 8, cy - 30, { steps: 2 });
          await page.mouse.up();
        } else {
          const dir = rushHits % 2 === 0 ? 1 : -1;
          await page.mouse.move(cx - dir * 35, cy);
          await page.mouse.down();
          await page.mouse.move(cx + dir * 45, cy, { steps: 2 });
          await page.mouse.up();
        }
        await page.waitForTimeout(45);
        continue;
      }

      if (feverActive) {
        // FEVER中は真ん中大物接近中も含め長押しグリグリ連続なぎ払い（真ん中対象は1カメ対象外のため誤破壊されず2カメへ突入する！）
        if (!feverScrubHeld) {
          await page.mouse.move(cx - 70, cy);
          await page.mouse.down();
          feverScrubHeld = true;
          usedFeverScrub = true;
        }
        scrubDir *= -1;
        await page.mouse.move(cx + scrubDir * 85, cy, { steps: 3 });
        await page.waitForTimeout(45);
        continue;
      }

      if (feverScrubHeld) {
        await page.mouse.up();
        feverScrubHeld = false;
      }

      // 左右対象：軽快タップ（時々上フリックちゃぶ台返しでED3条件も確実に達成）
      if (
        !isCenter &&
        noteId !== -1 &&
        noteId !== lastHandledNoteId &&
        Math.abs(deltaMs) <= 95
      ) {
        actionCount += 1;
        if (actionCount % 5 === 0) {
          await page.mouse.move(cx, cy + 40);
          await page.mouse.down();
          await page.mouse.move(cx, cy - 30, { steps: 3 });
          await page.mouse.up();
        } else {
          await page.mouse.click(cx, cy);
        }
        lastHandledNoteId = noteId;
      }

      await page.waitForTimeout(16);
    }

    if (feverScrubHeld) {
      await page.mouse.up();
      feverScrubHeld = false;
    }

    // 3Dエンディングカットシーン（自動遷移せずスコアボード重なりゼロ）→ 「▶ 結果・スコアを見る」ボタンでリザルト表示遷移を確認
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'gameover' &&
        window.__GAME_STATE__?.custom?.endingAnimPhase === 'cutscene',
      { timeout: 5_000 },
    );
    await expect(page.locator('#agf-share-overlay')).toBeHidden();
    await expect(page.locator('#osb3d-ending-next-btn')).toBeVisible({ timeout: 5_000 });
    await page.locator('#osb3d-ending-next-btn').click();
    await page.waitForFunction(
      () => window.__GAME_STATE__?.custom?.endingAnimPhase === 'result',
      { timeout: 6_000 },
    );

    const finalState = await page.evaluate(() => window.__GAME_STATE__);
    const custom = finalState?.custom ?? {};

    console.log(
      '[AI PLAYTEST REPORT #08 OFFICE SMASH BEAT - DRAG & ENDINGS]',
      JSON.stringify(
        {
          cleared: custom.cleared,
          survivedSec: Number(((finalState?.elapsedMs ?? 0) / 1000).toFixed(2)),
          destructionYen: finalState?.score,
          destructionRate: custom.destructionRate,
          titleName: custom.titleName,
          endingId: custom.endingId,
          endingTitle: custom.endingTitle,
          unlockedEndingsCount: custom.unlockedEndingsCount,
          tableFlips: custom.tableFlips,
          rushCompletedCount: custom.rushCompletedCount,
          centerTargetsSmashed: custom.centerTargetsSmashed,
          otsuboneSurvivedCount: custom.otsuboneSurvivedCount,
          colleaguesLaunched: custom.colleaguesLaunched,
          lastTelopText: custom.lastTelopText,
          lastCutinText: custom.lastCutinText,
          destroyedCount: custom.destroyedCount,
          perfects: custom.perfects,
          goods: custom.goods,
          misses: custom.misses,
          maxCombo: custom.maxCombo,
          feverCount: custom.feverCount,
          usedFeverScrub,
        },
        null,
        2,
      ),
    );

    expect(errors).toEqual([]);
    expect(finalState?.phase).toBe('gameover');
    expect(custom.cleared).toBe(true);
    expect((finalState?.elapsedMs ?? 0) / 1000).toBeGreaterThanOrEqual(29.5);
    expect((custom.tableFlips as number) ?? 0).toBeGreaterThanOrEqual(5);
    expect((custom.rushCompletedCount as number) ?? 0).toBe(3);
    expect((custom.centerTargetsSmashed as number) ?? 0).toBe(3);
    expect((custom.otsuboneSurvivedCount as number) ?? 0).toBe(2);
    expect(custom.caughtByOtsubone).toBe(false);
    expect((custom.colleaguesLaunched as number) ?? 0).toBeGreaterThanOrEqual(5);
    expect(String(custom.lastTelopText ?? '').length).toBeGreaterThan(0);
    expect(String(custom.lastCutinText ?? '').length).toBeGreaterThan(0);
    expect((custom.feverCount as number) ?? 0).toBeGreaterThanOrEqual(1);
    expect(usedFeverScrub).toBe(true);
    expect(custom.endingId).toBe('space-table-flip');
    expect((custom.unlockedEndingsCount as number) ?? 0).toBeGreaterThanOrEqual(1);
    expect(finalState?.score ?? 0).toBeGreaterThan(5_000_000);
    await expect(page.locator('#agf-share-overlay')).toBeVisible();
    await expect(page.locator('#osb3d-result-dex')).toContainText('宇宙ちゃぶ台返し');

    // リトライ動作も本番条件で確認
    await page.waitForTimeout(350);
    await page.locator('#osb3d-retry-btn').click();
    await page.waitForFunction(
      () =>
        window.__GAME_STATE__?.phase === 'playing' &&
        window.__GAME_STATE__?.retryCount === 1,
    );
  });
});
