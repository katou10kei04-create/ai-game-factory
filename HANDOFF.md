# AI Game Factory — 開発引継ぎドキュメント（HANDOFF）

このリポジトリは、自然言語の企画から **実装 → 自動テスト → 公開 → 実データ収集 → 次回作企画** を一貫して回すブラウザゲーム工場です。
Orca や別エージェント・別セッションへ引き継ぐ際は、まず本書と [AGENTS.md](./AGENTS.md) を参照してください。

---

## 1. 本番稼働環境・URL

- **GitHub リポジトリ**: `https://github.com/katou10kei04-create/ai-game-factory`
- **公開ポータル（GitHub Pages）**: `https://katou10kei04-create.github.io/ai-game-factory/`
- **専用運営コンソール**: `https://katou10kei04-create.github.io/ai-game-factory/?console=1`
- **Cloudflare Worker（本番API）**: `https://ai-game-factory-telemetry.katou-game-factory.workers.dev`
  - `GET /health` — 疎通＆D1接続確認
  - `POST /events` — テレメトリ受信（`page_open` / `game_start` / `game_over` / `retry` / `share_click` / `session_abandon`）
  - `GET /summary?gameId=<id>&days=7` — 単体ゲーム集計
  - `GET /games?days=7` — 全ゲーム横断比較
  - `POST /scores` & `GET /scores?gameId=<id>&limit=10` — 共通ランキング TOP 10
  - `GET/POST /blind/courses` & `GET/POST /blind/runs` — #07 三者構造「右左どっち」用
- **Cloudflare D1 データベース**: `ai-game-factory-db` (`b8e35914-71a2-440e-b7d3-328bbc3c0cc2`)

---

## 2. 公開中ゲーム一覧（`src/games/registry.ts`）

| # | ID | タイトル | エンジン | 特徴 |
|---|---|---|---|---|
| #01 | `gravity-flip-60` | GRAVITY FLIP | Phaser 3 | 重力反転回避・60秒クリアAI実証済み |
| #02 | `orbit-tap-60` | ORBIT TAP | Phaser 3 | 回転タイミング＆コンボ・60秒クリアAI実証済み |
| #03 | `star-forge-collect` | STAR FORGE | Phaser 3 + DOM HUD | 採掘＆ガチャ収集・生成AIアート・5回天井・自動保存＆オフライン稼働 |
| #04 | `deep-catch-collect` | DEEP CATCH | Phaser 3 | 深海生物捕獲・水槽自動稼働・12種図鑑・自動保存 |
| #05 | `neon-tunnel-3d` | NEON TUNNEL 3D | Three.js WebGL | 3レーン高速3Dトンネルランナー |
| #06 | `orbital-zero-story` | ORBITAL ZERO | DOM Scenario | 分岐＆5マルチエンドSFノベル・エンディング図鑑保存 |
| #07 | `blind-left-right` | 右左どっち？日常ショート | Three.js 3D Studio | 選ぶ側・予想する側・仕掛ける側の三者構造・軽量3D銀クロッシュ演出 |

---

## 3. 主要コマンド

```bash
npm install               # 依存導入
npm run dev               # ローカル開発サーバー (http://localhost:5173)
npm run build             # 型チェック + 本番ビルド
npm run test:e2e          # 全ゲーム統合スモークテスト (PC + Mobile, 16件)
npm run test:playtest     # #01 本番60秒 AIプレイテスト
npm run test:playtest:orbit # #02 本番60秒 AIプレイテスト
```

Worker 更新時（`worker/` 内）：
```bash
cd worker && npm install && npm run deploy
```

---

## 4. Orca での推奨開発フロー（本番公開駆動）

1. **原則 `localhost:5173`（`npm run dev`）は使わない**：動作検証は `npm run build` + `npm run test:e2e`（Playwright 16件）で自動検証し、テスト通過後に `main` へ反映して **本番URL（`https://katou10kei04-create.github.io/ai-game-factory/`）** でユーザーに確認してもらう
2. 並行開発時のみ worktree / ブランチで作業し、テスト通過後に速やかに `main` へマージ＆プッシュして自動デプロイを走らせる
3. 新規ゲーム追加時は必ず [AGENTS.md](./AGENTS.md) のチェックリストに従い、`src/core/` の共通基盤（SE・オプション・ランキング・初回ガイド・テレメトリ・シェア）を再利用する
