import Phaser from 'phaser';
import './style.css';
import { createGameConfig } from './core/config';
import { applyDocumentTheme } from './core/options';
import { mountFloatingOptionsButton } from './core/optionsUi';
import { showFirstTimeGuideIfNeeded } from './core/tutorial';
import { renderConsole } from './console/renderConsole';
import { findGameById } from './games/registry';
import { renderPortal } from './portal/renderPortal';

const root = document.getElementById('game-root');
if (!root) {
  throw new Error('#game-root element not found');
}

applyDocumentTheme();
const params = new URLSearchParams(window.location.search);

if (params.get('console') === '1') {
  renderConsole(root);
} else {
  const requestedGame = findGameById(params.get('game'));
  if (requestedGame) {
    document.title = `${requestedGame.title} — AI Game Factory ${requestedGame.number}`;
    document.body.classList.remove('ui-scroll');

    // ゲーム画面からポータルへ戻れる控えめなボタン（操作イベントと干渉しない）
    const backLink = document.createElement('a');
    backLink.href = './';
    backLink.className = 'floating-back-btn';
    backLink.textContent = '← Games';
    backLink.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(backLink);
    mountFloatingOptionsButton();
    showFirstTimeGuideIfNeeded({
      gameId: requestedGame.id,
      title: requestedGame.title,
      steps: requestedGame.guideSteps,
    });

    if (requestedGame.mountCustom) {
      requestedGame.mountCustom(root);
    } else if (requestedGame.createScene) {
      const config = createGameConfig([requestedGame.createScene()]);
      new Phaser.Game(config);
    }
  } else {
    renderPortal(root);
  }
}
