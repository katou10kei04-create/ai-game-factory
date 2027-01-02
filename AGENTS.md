# AI Game Factory — 新規ゲーム量産ルール（AGENTS.md）

このリポジトリで自然言語の企画から新しいブラウザゲームを生成・追加するときは、**毎回ゼロから基盤を作らず、必ず以下の共通基盤と規約に従うこと。**

## 1. ディレクトリ責務
- `src/core/` — **全ゲーム共通基盤（原則そのまま使い回す）**
  - `config.ts`: 基準解像度 `390×844`（スマホ縦画面）、`isTestMode()`（`?testMode=1`）
  - `gameState.ts`: `publishGameState()` で `window.__GAME_STATE__` を必ず更新する
  - `input.ts`: `bindPrimaryAction()` でタップ・クリック・Space・Enter を統一
  - `sound.ts`: `SoundEngine`（共通オプションの音量・ミュートに自動連動）
  - `juice.ts`: `spawnBurst` / `spawnShockwave` / `spawnFloatingText`（演出軽減に自動連動）
  - `gachaFx.ts`: 収集・ガチャ系は `playGachaReveal()` と `renderGemSvg()` を再利用
  - `storage.ts`: 収集・育成・放置系は `loadGameSave()` / `writeGameSave()` / `getOfflineSeconds()` を使用
  - `telemetry.ts`: `TelemetryClient` で `page_open` / `game_start` / `game_over` / `retry` / `share_click` と `bindAbandonTracking()` を必ず記録
  - `share.ts`: 終了時または成果画面で `showShareOverlay()` を呼ぶ（ランキング導線も自動で付く）
  - `leaderboard.ts` / `optionsUi.ts` / `tutorial.ts`: `main.ts` と `share.ts` から全ゲームに自動提供
- `src/game/` — **ゲーム固有シーン（1ゲーム1ファイル）**
- `src/games/registry.ts` — **単一カタログ**（新ゲームはここに1エントリ追加するだけでポータル・直リンク・コンソール・初回ガイド・オプションが全接続される）

## 2. 新規ゲーム追加の必須チェックリスト
1. `src/game/<GameName>Scene.ts` を実装する
2. `publishGameState()` で `gameId` / `phase` / `score` / `retryCount` / ゲーム固有の状態（`custom`）を露出する
3. `?testMode=1` のとき：
   - 制限時間があるゲームは 2〜2.5 秒程度に短縮し、CI上で高速にライフサイクル検証できるようにする
   - 誤タップ防止クールダウンは `0ms` にする
4. `src/games/registry.ts` に `prompt`・`hypothesis`・`guideSteps`（3ステップ）付きで登録する
5. `tests/smoke.spec.ts` に新ゲームのスモークテストを追加する（起動・操作・終了/保存復元・ランタイムエラー0件）
6. クリア条件があるアクションゲームは `tests/ai-playtest-<id>.spec.ts` を追加し、本番条件で本当にクリア可能（詰みなし）であることを実証する
7. `npm run build` と `npm run test:e2e`（Desktop Chrome + Pixel 7）が全パスしてからコミットする

## 4. 公開駆動ルール（localhost 禁止の原則）
- ユーザーから明示的にローカル確認を求められない限り、**`npm run dev` で `http://localhost:5173/` を起動してユーザーに案内しないこと**。
- 動作検証は `npm run build` と `npm run test:e2e`（Playwright）で完結させ、問題なければ `main` へマージ・プッシュして **GitHub Pages 本番URL（`https://katou10kei04-create.github.io/ai-game-factory/`）** での確認を案内すること。

## 3. UI・レイアウト規約
- `#game-root` は `Phaser.Scale.FIT` + `CENTER_BOTH` 前提のため、`display: flex` にしない
- DOM オーバーレイ（HUD・モーダル）は `pointerdown` を `stopPropagation()` して Phaser 入力と干渉させない
- フローティングテキストやボタンは `390×844` 枠内に収まるようクランプする
