import { getTelemetryApiBase } from './telemetry';

export interface LeaderboardModalOptions {
  gameId: string;
  gameTitle: string;
  currentScore?: number;
  cleared?: boolean;
  metaText?: string;
}

interface ScoreRow {
  rank: number;
  playerName: string;
  score: number;
  cleared: boolean;
  metaText: string;
  createdAt: string;
}

const MODAL_ID = 'agf-leaderboard-modal';
const NAME_KEY = 'agf_player_name_v1';

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function closeLeaderboardModal(): void {
  document.getElementById(MODAL_ID)?.remove();
}

export function openLeaderboardModal(opts: LeaderboardModalOptions): void {
  closeLeaderboardModal();

  const apiBase = getTelemetryApiBase();
  const modal = document.createElement('div');
  modal.id = MODAL_ID;
  modal.className = 'opt-modal-backdrop';
  modal.addEventListener('pointerdown', (e) => e.stopPropagation());

  let scores: ScoreRow[] = [];
  let loading = true;
  let errorMsg = '';
  let submitted = false;
  let submittedRank: number | null = null;
  let savedName = 'PLAYER';
  try {
    savedName = window.localStorage.getItem(NAME_KEY) || 'PLAYER';
  } catch {
    // noop
  }

  const canSubmit =
    typeof opts.currentScore === 'number' && opts.currentScore > 0 && !submitted;

  const paint = () => {
    const medal = (rank: number) =>
      rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;

    const rowsHtml = loading
      ? '<p class="empty-msg">ランキングを読み込み中...</p>'
      : errorMsg
        ? `<p class="empty-msg">${escapeHtml(errorMsg)}</p>`
        : scores.length === 0
          ? '<p class="empty-msg">まだ記録がありません。最初の1位を獲ろう！</p>'
          : `<ol class="lb-list">
              ${scores
                .map(
                  (r) => `
                  <li class="lb-row ${r.rank <= 3 ? `lb-top-${r.rank}` : ''}">
                    <span class="lb-rank">${medal(r.rank)}</span>
                    <div class="lb-player">
                      <strong>${escapeHtml(r.playerName)}${r.cleared ? ' 👑' : ''}</strong>
                      ${r.metaText ? `<span class="lb-meta">${escapeHtml(r.metaText)}</span>` : ''}
                    </div>
                    <strong class="lb-score">${r.score.toLocaleString()}</strong>
                  </li>
                `,
                )
                .join('')}
            </ol>`;

    const submitHtml =
      typeof opts.currentScore === 'number' && opts.currentScore > 0
        ? submitted
          ? `<div class="lb-submitted">🎉 登録完了！現在 <strong>${submittedRank ?? '-'}位</strong> です</div>`
          : `
            <form id="lb-form" class="lb-form">
              <div class="lb-form-label">今回のスコア <strong>${opts.currentScore.toLocaleString()}</strong> を登録</div>
              <div class="lb-form-row">
                <input id="lb-name-input" type="text" maxlength="16" value="${escapeHtml(savedName)}" placeholder="ニックネーム" required />
                <button type="submit" class="play-btn" ${!canSubmit ? 'disabled' : ''}>送信</button>
              </div>
            </form>
          `
        : '';

    modal.innerHTML = `
      <div class="opt-modal lb-modal" role="dialog" aria-modal="true" aria-label="ランキング">
        <div class="opt-head">
          <h3>🏆 ${escapeHtml(opts.gameTitle)} TOP 10</h3>
          <button type="button" class="btn-secondary" id="lb-close-btn">✕ 閉じる</button>
        </div>
        ${submitHtml}
        <div class="lb-body">${rowsHtml}</div>
      </div>
    `;

    modal.querySelector('#lb-close-btn')?.addEventListener('click', () => closeLeaderboardModal());

    modal.querySelector('#lb-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = modal.querySelector<HTMLInputElement>('#lb-name-input');
      const name = (input?.value ?? '').trim().slice(0, 16) || 'PLAYER';
      savedName = name;
      try {
        window.localStorage.setItem(NAME_KEY, name);
      } catch {
        // noop
      }

      try {
        const res = await fetch(`${apiBase}/scores`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gameId: opts.gameId,
            playerName: name,
            score: opts.currentScore,
            cleared: Boolean(opts.cleared),
            metaText: opts.metaText ?? '',
          }),
        });
        const json = (await res.json()) as { ok: boolean; rank?: number };
        if (res.ok && json.ok) {
          submitted = true;
          submittedRank = json.rank ?? null;
          await fetchScores();
        } else {
          errorMsg = 'スコア登録に失敗しました';
          paint();
        }
      } catch {
        errorMsg = '通信エラーにより登録できませんでした';
        paint();
      }
    });
  };

  const fetchScores = async () => {
    loading = true;
    errorMsg = '';
    paint();
    try {
      const res = await fetch(
        `${apiBase}/scores?gameId=${encodeURIComponent(opts.gameId)}&limit=10`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { ok: boolean; scores: ScoreRow[] };
      scores = json.scores ?? [];
    } catch {
      errorMsg = 'ランキング取得に失敗しました';
    } finally {
      loading = false;
      paint();
    }
  };

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeLeaderboardModal();
  });

  document.body.appendChild(modal);
  void fetchScores();
}
