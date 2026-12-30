import { getTelemetryApiBase } from '../core/telemetry';
import { GAME_CATALOG, type GameCatalogEntry } from '../games/registry';

interface GameMetrics {
  sessionsOpened: number;
  sessionsPlayed: number;
  titleDropoffRate: number;
  totalPlays: number;
  totalRetries: number;
  retryRate: number;
  clearRate: number;
  avgDurationSec: number;
}

interface AllGamesRow {
  gameId: string;
  lastEventAt: string | null;
  metrics: GameMetrics;
}

interface GameSummaryResponse {
  ok: boolean;
  gameId: string;
  windowDays: number;
  metrics: GameMetrics;
  deathByTimeBucket: Array<{ bucket: string; count: number }>;
  abandonByPhaseAndBucket: Array<{ phase: string; bucket: string; count: number }>;
}

interface InsightsResponse {
  ok: boolean;
  gameId: string;
  topTags: Array<{ tag: string; picks: number; avg_decision_ms: number }>;
  favorites: Array<{ name: string; category: string; mentions: number; last_at: string }>;
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;

export function renderConsole(root: HTMLElement): void {
  document.title = 'AI Game Factory — Operator Console';
  document.body.classList.add('ui-scroll');

  const apiBase = getTelemetryApiBase();
  let selectedDays = 7;
  let selectedGameId = GAME_CATALOG[0]?.id ?? 'gravity-flip-60';
  let allGamesData: AllGamesRow[] = [];
  let selectedSummary: GameSummaryResponse | null = null;
  let animeInsights: InsightsResponse | null = null;
  let errorMessage = '';
  let loading = true;

  const paint = () => {
    const catalogMap = new Map<string, GameCatalogEntry>(
      GAME_CATALOG.map((g) => [g.id, g]),
    );

    const totalPlays = allGamesData.reduce((acc, g) => acc + g.metrics.totalPlays, 0);
    const activeRows = allGamesData.filter((g) => g.metrics.totalPlays > 0);
    const avgRetry =
      activeRows.length > 0
        ? activeRows.reduce((acc, g) => acc + g.metrics.retryRate, 0) / activeRows.length
        : 0;
    const avgClear =
      activeRows.length > 0
        ? activeRows.reduce((acc, g) => acc + g.metrics.clearRate, 0) / activeRows.length
        : 0;

    // カタログ上のゲームはデータ0件でも一覧に表示する
    const mergedRows: AllGamesRow[] = GAME_CATALOG.map((entry) => {
      const found = allGamesData.find((r) => r.gameId === entry.id);
      if (found) return found;
      return {
        gameId: entry.id,
        lastEventAt: null,
        metrics: {
          sessionsOpened: 0,
          sessionsPlayed: 0,
          titleDropoffRate: 0,
          totalPlays: 0,
          totalRetries: 0,
          retryRate: 0,
          clearRate: 0,
          avgDurationSec: 0,
        },
      };
    });

    // D1にあるがカタログ外のIDも表示
    for (const row of allGamesData) {
      if (!catalogMap.has(row.gameId)) {
        mergedRows.push(row);
      }
    }

    const selectedEntry = catalogMap.get(selectedGameId);
    const deathBuckets = selectedSummary?.deathByTimeBucket ?? [];
    const maxDeath = Math.max(1, ...deathBuckets.map((d) => d.count));
    const abandonBuckets = selectedSummary?.abandonByPhaseAndBucket ?? [];

    root.innerHTML = `
      <div class="console-shell">
        <header class="console-header">
          <div>
            <div class="brand-kicker">AI GAME FACTORY</div>
            <h1 class="brand-title">OPERATOR CONSOLE</h1>
          </div>
          <div class="console-actions">
            <select id="days-select" class="console-select" aria-label="集計期間">
              <option value="1" ${selectedDays === 1 ? 'selected' : ''}>過去 24時間</option>
              <option value="7" ${selectedDays === 7 ? 'selected' : ''}>過去 7日間</option>
              <option value="30" ${selectedDays === 30 ? 'selected' : ''}>過去 30日間</option>
            </select>
            <button id="refresh-btn" class="btn-secondary" type="button">↻ 更新</button>
            <a class="btn-secondary" href="./">← Portal</a>
          </div>
        </header>

        ${errorMessage ? `<div class="console-alert">${errorMessage}</div>` : ''}

        <section class="kpi-grid">
          <div class="kpi-card">
            <span class="kpi-label">公開ゲーム数</span>
            <strong class="kpi-value">${GAME_CATALOG.length}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">総プレイ数 (${selectedDays}d)</span>
            <strong class="kpi-value">${loading ? '...' : totalPlays}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">平均リトライ率</span>
            <strong class="kpi-value">${loading ? '...' : pct(avgRetry)}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">平均クリア率</span>
            <strong class="kpi-value">${loading ? '...' : pct(avgClear)}</strong>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>ゲーム横断パフォーマンス</h2>
            <span class="panel-sub">Endpoint: ${apiBase}</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>ゲーム</th>
                  <th>プレイ数</th>
                  <th>タイトル離脱率</th>
                  <th>リトライ率</th>
                  <th>クリア率</th>
                  <th>平均生存</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                ${mergedRows
                  .map((r) => {
                    const meta = catalogMap.get(r.gameId);
                    const isSelected = r.gameId === selectedGameId;
                    return `
                      <tr class="${isSelected ? 'row-selected' : ''}" data-game-id="${r.gameId}">
                        <td>
                          <strong>${meta ? `${meta.number} ${meta.title}` : r.gameId}</strong>
                          <div class="cell-sub">${r.gameId}</div>
                        </td>
                        <td>${r.metrics.totalPlays}</td>
                        <td>${pct(r.metrics.titleDropoffRate)}</td>
                        <td>${pct(r.metrics.retryRate)}</td>
                        <td>${pct(r.metrics.clearRate)}</td>
                        <td>${r.metrics.avgDurationSec}s</td>
                        <td>
                          <a class="mini-link" href="?game=${encodeURIComponent(r.gameId)}">Play</a>
                        </td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>

        <section class="detail-grid">
          <div class="panel">
            <div class="panel-head">
              <h2>秒数帯ごとの終了・クリア分布 (${selectedGameId})</h2>
            </div>
            ${
              deathBuckets.length === 0
                ? '<p class="empty-msg">まだプレイ終了データがありません。公開URLで遊んでみてください。</p>'
                : `<div class="bar-list">
                    ${deathBuckets
                      .map(
                        (d) => `
                        <div class="bar-row">
                          <span class="bar-label">${d.bucket}</span>
                          <div class="bar-track">
                            <div class="bar-fill ${d.bucket === '60s_clear' ? 'bar-clear' : ''}" style="width: ${Math.max(8, Math.round((d.count / maxDeath) * 100))}%"></div>
                          </div>
                          <span class="bar-count">${d.count}</span>
                        </div>
                      `,
                      )
                      .join('')}
                  </div>`
            }
          </div>

          <div class="panel">
            <div class="panel-head">
              <h2>離脱ポイント（タブを閉じた瞬間）</h2>
            </div>
            ${
              abandonBuckets.length === 0
                ? '<p class="empty-msg">まだ離脱イベントはありません。</p>'
                : `<ul class="abandon-list">
                    ${abandonBuckets
                      .map(
                        (a) => `
                        <li>
                          <span class="pill">${a.phase}</span>
                          <span>${a.bucket}</span>
                          <strong>${a.count}件</strong>
                        </li>
                      `,
                      )
                      .join('')}
                  </ul>`
            }
          </div>
        </section>

        <section class="detail-grid">
          <div class="panel">
            <div class="panel-head">
              <h2>💘 右左どっち：人気アニメ属性ランキング</h2>
            </div>
            ${
              !animeInsights || animeInsights.topTags.length === 0
                ? '<p class="empty-msg">まだ二択の回答データがありません。</p>'
                : `<div class="bar-list">
                    ${animeInsights.topTags
                      .slice(0, 8)
                      .map((t) => {
                        const maxP = Math.max(1, animeInsights!.topTags[0].picks);
                        return `
                          <div class="bar-row">
                            <span class="bar-label" title="${t.tag}">${t.tag.slice(0, 8)}</span>
                            <div class="bar-track">
                              <div class="bar-fill" style="width: ${Math.max(10, Math.round((t.picks / maxP) * 100))}%"></div>
                            </div>
                            <span class="bar-count">${t.picks}</span>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>`
            }
          </div>

          <div class="panel">
            <div class="panel-head">
              <h2>✨ 収集された推し作品・キャラクター</h2>
            </div>
            ${
              !animeInsights || animeInsights.favorites.length === 0
                ? '<p class="empty-msg">まだ推し作品・キャラの投稿はありません。</p>'
                : `<ul class="abandon-list">
                    ${animeInsights.favorites
                      .slice(0, 10)
                      .map(
                        (f) => `
                        <li>
                          <span class="pill">${f.category === 'character' ? 'キャラ' : 'アニメ'}</span>
                          <span>${f.name}</span>
                          <strong>${f.mentions}票</strong>
                        </li>
                      `,
                      )
                      .join('')}
                  </ul>`
            }
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>企画メモ ＆ 次回作AIプロンプト出力</h2>
            <button id="copy-prompt-btn" class="play-btn" type="button">📋 次回作企画用データをコピー</button>
          </div>
          ${
            selectedEntry
              ? `
                <div class="meta-box">
                  <div><strong>元の自然言語プロンプト:</strong> ${selectedEntry.prompt}</div>
                  <div><strong>検証仮説:</strong> ${selectedEntry.hypothesis}</div>
                </div>
              `
              : ''
          }
          <p id="copy-status" class="copy-status"></p>
        </section>
      </div>
    `;

    // イベントバインド
    root.querySelector('#days-select')?.addEventListener('change', (e) => {
      selectedDays = Number((e.target as HTMLSelectElement).value);
      void loadData();
    });

    root.querySelector('#refresh-btn')?.addEventListener('click', () => {
      void loadData();
    });

    root.querySelectorAll<HTMLTableRowElement>('tr[data-game-id]').forEach((tr) => {
      tr.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).tagName === 'A') return;
        const id = tr.dataset.gameId;
        if (id && id !== selectedGameId) {
          selectedGameId = id;
          void loadSummaryOnly();
        }
      });
    });

    root.querySelector('#copy-prompt-btn')?.addEventListener('click', async () => {
      const promptText = buildNextGamePrompt(
        selectedDays,
        mergedRows,
        selectedEntry,
        selectedSummary,
        animeInsights,
      );
      const statusEl = root.querySelector('#copy-status');
      try {
        await navigator.clipboard.writeText(promptText);
        if (statusEl) statusEl.textContent = 'コピーしました！そのまま ChatGPT / Antigravity に貼り付けて次回作を企画できます。';
      } catch {
        if (statusEl) statusEl.textContent = 'クリップボードへのコピーに失敗しました。';
      }
    });
  };

  const loadSummaryOnly = async () => {
    try {
      const res = await fetch(
        `${apiBase}/summary?gameId=${encodeURIComponent(selectedGameId)}&days=${selectedDays}`,
      );
      selectedSummary = (await res.json()) as GameSummaryResponse;
    } catch {
      selectedSummary = null;
    }
    paint();
  };

  const loadData = async () => {
    loading = true;
    errorMessage = '';
    paint();

    try {
      const [gamesRes, summaryRes, insightsRes] = await Promise.all([
        fetch(`${apiBase}/games?days=${selectedDays}`),
        fetch(
          `${apiBase}/summary?gameId=${encodeURIComponent(selectedGameId)}&days=${selectedDays}`,
        ),
        fetch(`${apiBase}/insights?gameId=anime-left-right`),
      ]);

      if (!gamesRes.ok) {
        throw new Error(`HTTP ${gamesRes.status}`);
      }
      const gamesJson = (await gamesRes.json()) as {
        ok: boolean;
        games: AllGamesRow[];
      };
      allGamesData = gamesJson.games ?? [];
      selectedSummary = summaryRes.ok
        ? ((await summaryRes.json()) as GameSummaryResponse)
        : null;
      animeInsights = insightsRes.ok
        ? ((await insightsRes.json()) as InsightsResponse)
        : null;
    } catch (err) {
      errorMessage = `テレメトリAPI (${apiBase}) の取得に失敗しました: ${String(err)}`;
    } finally {
      loading = false;
      paint();
    }
  };

  void loadData();
}

function buildNextGamePrompt(
  days: number,
  rows: AllGamesRow[],
  entry: GameCatalogEntry | undefined,
  summary: GameSummaryResponse | null,
  insights: InsightsResponse | null,
): string {
  return [
    `# AI Game Factory 次回作企画ブリーフ（直近${days}日間の実データ）`,
    '',
    '## 公開中ゲームのパフォーマンス',
    JSON.stringify(rows, null, 2),
    '',
    insights && (insights.topTags.length > 0 || insights.favorites.length > 0)
      ? `## 右左どっち・ユーザー嗜好インサイト\n- 人気属性TOP: ${JSON.stringify(insights.topTags.slice(0, 8))}\n- 収集された推し作品・キャラ: ${JSON.stringify(insights.favorites.slice(0, 15))}`
      : '',
    '',
    entry
      ? `## 注目タイトル (${entry.title}) の企画と仮説\n- プロンプト: ${entry.prompt}\n- 仮説: ${entry.hypothesis}`
      : '',
    '',
    summary
      ? `## 詳細分析 (${summary.gameId})\n- 秒数帯別の終了分布: ${JSON.stringify(summary.deathByTimeBucket)}\n- 離脱ポイント分布: ${JSON.stringify(summary.abandonByPhaseAndBucket)}`
      : '',
    '',
    '## 依頼',
    '上記のユーザーデータ（特にリトライ率・クリア率・離脱ポイント）を解釈し、以下を提案してください：',
    '1. 現行ゲームの改善ポイント（1〜2点）',
    '2. 次に作るべき新しい1プレイ60秒スマホゲームの企画案（3案＋おすすめ1案の自然言語プロンプト）',
  ]
    .filter(Boolean)
    .join('\n');
}
