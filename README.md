# AI Game Factory Template

自然言語の企画から **実装 → 自動テスト → 公開 → データ収集** までを一貫して回すための Phaser 3 + TypeScript 共通テンプレートです。

## ディレクトリ構成

- `src/core/` — **共通基盤（原則そのまま使い回す）**
  - `config.ts`: スマホ縦画面ベース（390×844）のレスポンシブ Phaser 設定と `?testMode=1` 判定
  - `gameState.ts`: AIプレイテスト・Playwright 向けの標準状態フック（`window.__GAME_STATE__`）
  - `input.ts`: タップ / クリック / Space / Enter を束ねる共通入力ヘルパー
  - `telemetry.ts`: 最小テレメトリ送信クライアント（`game_start` / `game_over` / `retry`）
- `src/game/` — **ゲーム固有ロジック（AIが自然言語から差し替える場所）**
  - `SampleScene.ts`: テンプレート動作確認用のサンプルシーン
- `tests/smoke.spec.ts` — デスクトップ & スマホ解像度（Pixel 7）での自動スモークテスト
- `.github/workflows/ci.yml` — ビルド → Playwright テスト → GitHub Pages 自動公開
- `worker/` — Cloudflare Workers による最小テレメトリ受信エンドポイント雛形

## コマンド

```bash
npm install
npm run dev          # 開発サーバー起動
npm run build        # 型チェック + 本番ビルド
npm run test:e2e     # Playwright 自動テスト（PC + スマホ）
```

## 新しいゲームをAIで作るときの規約

`src/game/` を差し替えて新しいゲームを作るとき、以下の2点だけ守れば既存のテストと計測パイプラインがそのまま動きます。

1. `publishGameState()` で `phase`（`title` / `playing` / `gameover`）と `score` / `retryCount` を更新する
2. `TelemetryClient` で `game_start` / `game_over` / `retry` を記録する
