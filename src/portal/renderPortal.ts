import { openLeaderboardModal } from '../core/leaderboard';
import { openOptionsModal } from '../core/optionsUi';
import { GAME_CATALOG } from '../games/registry';

export function renderPortal(root: HTMLElement): void {
  document.title = 'AI Game Factory — Arcade Portal';
  document.body.classList.add('ui-scroll');

  const cardsHtml = GAME_CATALOG.map(
    (game) => `
      <article class="game-card" style="--accent: ${game.accentColor}">
        <div class="game-card-top">
          <span class="game-number">${game.number}</span>
          <span class="status-badge status-${game.status}">${game.status.toUpperCase()}</span>
        </div>
        <h2 class="game-title">${game.title}</h2>
        <p class="game-tagline">${game.tagline}</p>
        <div class="tag-row">
          ${game.tags.map((t) => `<span class="tag">${t}</span>`).join('')}
        </div>
        <div class="game-card-footer">
          <span class="game-date">${game.createdAt}</span>
          <div class="card-cta-row">
            <button type="button" class="btn-secondary rank-open-btn" data-rank-id="${game.id}" data-rank-title="${game.title}">🏆</button>
            <a class="play-btn" href="?game=${encodeURIComponent(game.id)}">▶ PLAY</a>
          </div>
        </div>
      </article>
    `,
  ).join('');

  root.innerHTML = `
    <div class="portal-shell">
      <header class="portal-header">
        <div>
          <div class="brand-kicker">AUTONOMOUS GAME LAB</div>
          <h1 class="brand-title">AI GAME FACTORY</h1>
        </div>
        <div class="portal-header-actions">
          <button type="button" class="console-link" id="portal-options-btn">⚙ Settings</button>
          <a class="console-link" href="?console=1">📊 Console</a>
        </div>
      </header>

      <p class="portal-lead">
        自然言語の企画から自動生成・AIプレイテスト・公開・データ分析まで一貫して生み出すミニゲーム実験場。
      </p>

      <section class="game-grid" aria-label="Game Catalog">
        ${cardsHtml}
      </section>
    </div>
  `;

  root.querySelector('#portal-options-btn')?.addEventListener('click', () => {
    openOptionsModal();
  });

  root.querySelectorAll<HTMLButtonElement>('.rank-open-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.rankId;
      const title = btn.dataset.rankTitle;
      if (id && title) {
        openLeaderboardModal({ gameId: id, gameTitle: title });
      }
    });
  });
}
