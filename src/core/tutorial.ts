import { isTestMode } from './config';

export interface GuideStep {
  icon: string;
  text: string;
}

export interface FirstTimeGuideOptions {
  gameId: string;
  title: string;
  steps: GuideStep[];
}

const PREFIX = 'agf_guide_seen_v1_';
const MODAL_ID = 'agf-guide-modal';

export function hasSeenGuide(gameId: string): boolean {
  try {
    return window.localStorage.getItem(`${PREFIX}${gameId}`) === '1';
  } catch {
    return false;
  }
}

export function markGuideSeen(gameId: string): void {
  try {
    window.localStorage.setItem(`${PREFIX}${gameId}`, '1');
  } catch {
    // noop
  }
}

export function resetAllGuides(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // noop
  }
}

export function closeFirstTimeGuide(): void {
  document.getElementById(MODAL_ID)?.remove();
}

/**
 * 初回起動時のみ「3秒でルールが分かる」軽量ガイドを表示する。
 * 自動テスト（?testMode=1）では邪魔しないよう自動スキップする。
 */
export function showFirstTimeGuideIfNeeded(opts: FirstTimeGuideOptions): void {
  if (isTestMode() || hasSeenGuide(opts.gameId)) {
    return;
  }

  closeFirstTimeGuide();

  const modal = document.createElement('div');
  modal.id = MODAL_ID;
  modal.className = 'opt-modal-backdrop';
  modal.addEventListener('pointerdown', (e) => e.stopPropagation());

  modal.innerHTML = `
    <div class="opt-modal guide-modal" role="dialog" aria-modal="true" aria-label="遊び方">
      <div class="guide-kicker">HOW TO PLAY</div>
      <h3 class="guide-title">${opts.title}</h3>
      <ul class="guide-steps">
        ${opts.steps
          .map(
            (s) => `
            <li>
              <span class="guide-icon">${s.icon}</span>
              <span>${s.text}</span>
            </li>
          `,
          )
          .join('')}
      </ul>
      <button type="button" class="play-btn guide-ok-btn" id="guide-ok-btn">わかった！プレイする</button>
    </div>
  `;

  const dismiss = () => {
    markGuideSeen(opts.gameId);
    closeFirstTimeGuide();
  };

  modal.querySelector('#guide-ok-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    dismiss();
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) dismiss();
  });

  document.body.appendChild(modal);
}
