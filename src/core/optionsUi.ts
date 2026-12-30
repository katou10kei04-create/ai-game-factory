import {
  getOptions,
  resetOptions,
  subscribeOptions,
  triggerHaptic,
  updateOptions,
} from './options';
import { SoundEngine } from './sound';
import { resetAllGuides } from './tutorial';

const MODAL_ID = 'agf-options-modal';
const BTN_ID = 'agf-options-trigger';
const DEBUG_ID = 'agf-debug-hud';

const previewSound = new SoundEngine();
let debugRafId: number | null = null;

export function closeOptionsModal(): void {
  document.getElementById(MODAL_ID)?.remove();
}

export function openOptionsModal(): void {
  closeOptionsModal();

  const modal = document.createElement('div');
  modal.id = MODAL_ID;
  modal.className = 'opt-modal-backdrop';
  modal.addEventListener('pointerdown', (e) => e.stopPropagation());

  const renderContent = () => {
    const opts = getOptions();
    const volPct = Math.round(opts.volume * 100);

    modal.innerHTML = `
      <div class="opt-modal" role="dialog" aria-modal="true" aria-label="ゲーム設定">
        <div class="opt-head">
          <h3>⚙ オプション（全ゲーム共通）</h3>
          <button type="button" class="btn-secondary" id="opt-close-btn">✕ 閉じる</button>
        </div>

        <div class="opt-list">
          <div class="opt-row">
            <div>
              <strong>画面テーマ</strong>
              <span class="opt-desc">ホワイト（ライト） / ダーク切替</span>
            </div>
            <div class="theme-seg">
              <button type="button" class="theme-seg-btn ${opts.theme === 'light' ? 'is-active' : ''}" data-theme-pick="light">☀ 白</button>
              <button type="button" class="theme-seg-btn ${opts.theme === 'dark' ? 'is-active' : ''}" data-theme-pick="dark">🌙 黒</button>
            </div>
          </div>

          <label class="opt-row">
            <div>
              <strong>サウンド</strong>
              <span class="opt-desc">効果音・ファンファーレの再生</span>
            </div>
            <input type="checkbox" id="opt-sound-toggle" class="opt-switch" ${!opts.muted ? 'checked' : ''} />
          </label>

          <div class="opt-row opt-row-col">
            <div class="opt-row-top">
              <strong>音量</strong>
              <span id="opt-vol-val" class="opt-val">${volPct}%</span>
            </div>
            <input type="range" id="opt-vol-range" min="0" max="100" step="5" value="${volPct}" ${opts.muted ? 'disabled' : ''} />
          </div>

          <label class="opt-row">
            <div>
              <strong>演出軽減モード</strong>
              <span class="opt-desc">ガチャ待機・フラッシュ・粒子を軽量化</span>
            </div>
            <input type="checkbox" id="opt-motion-toggle" class="opt-switch" ${opts.reducedMotion ? 'checked' : ''} />
          </label>

          <label class="opt-row">
            <div>
              <strong>スマホ振動（ハプティクス）</strong>
              <span class="opt-desc">対応端末での操作フィードバック</span>
            </div>
            <input type="checkbox" id="opt-haptics-toggle" class="opt-switch" ${opts.haptics ? 'checked' : ''} />
          </label>

          <label class="opt-row">
            <div>
              <strong>デバッグHUD表示</strong>
              <span class="opt-desc">FPS・現在フェーズ・スコアを左下に常時表示</span>
            </div>
            <input type="checkbox" id="opt-debug-toggle" class="opt-switch" ${opts.showDebugHud ? 'checked' : ''} />
          </label>
        </div>

        <div class="opt-footer">
          <div class="opt-footer-btns">
            <button type="button" class="btn-secondary" id="opt-reset-btn">初期値に戻す</button>
            <button type="button" class="btn-secondary" id="opt-guide-reset-btn">ガイド再表示</button>
          </div>
          <span class="opt-saved-note" id="opt-saved-note">変更は自動保存されます</span>
        </div>
      </div>
    `;

    modal.querySelector('#opt-close-btn')?.addEventListener('click', () => closeOptionsModal());

    modal.querySelectorAll<HTMLButtonElement>('[data-theme-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = btn.dataset.themePick as 'light' | 'dark';
        updateOptions({ theme: picked });
        renderContent();
      });
    });

    modal.querySelector('#opt-sound-toggle')?.addEventListener('change', (e) => {
      const enabled = (e.target as HTMLInputElement).checked;
      updateOptions({ muted: !enabled });
      if (enabled) {
        previewSound.unlock();
        previewSound.playFlip(true);
      }
      renderContent();
    });

    modal.querySelector('#opt-vol-range')?.addEventListener('input', (e) => {
      const pct = Number((e.target as HTMLInputElement).value);
      const valEl = modal.querySelector('#opt-vol-val');
      if (valEl) valEl.textContent = `${pct}%`;
      updateOptions({ volume: pct / 100 });
    });

    modal.querySelector('#opt-vol-range')?.addEventListener('change', () => {
      previewSound.unlock();
      previewSound.playFlip(true);
    });

    modal.querySelector('#opt-motion-toggle')?.addEventListener('change', (e) => {
      updateOptions({ reducedMotion: (e.target as HTMLInputElement).checked });
    });

    modal.querySelector('#opt-haptics-toggle')?.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      updateOptions({ haptics: on });
      if (on) triggerHaptic(18);
    });

    modal.querySelector('#opt-debug-toggle')?.addEventListener('change', (e) => {
      updateOptions({ showDebugHud: (e.target as HTMLInputElement).checked });
    });

    modal.querySelector('#opt-reset-btn')?.addEventListener('click', () => {
      resetOptions();
      renderContent();
    });

    modal.querySelector('#opt-guide-reset-btn')?.addEventListener('click', () => {
      resetAllGuides();
      const note = modal.querySelector('#opt-saved-note');
      if (note) note.textContent = '次回ゲーム起動時にガイドを再表示します';
    });
  };

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeOptionsModal();
  });

  renderContent();
  document.body.appendChild(modal);
}

/**
 * 全ゲーム画面の右上に共通オプションボタン（⚙）をマウントし、
 * デバッグHUDのON/OFFも自動同期する。
 */
export function mountFloatingOptionsButton(): void {
  document.getElementById(BTN_ID)?.remove();

  const btn = document.createElement('button');
  btn.id = BTN_ID;
  btn.type = 'button';
  btn.className = 'floating-opt-btn';
  btn.setAttribute('aria-label', 'オプションを開く');
  btn.textContent = '⚙';
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openOptionsModal();
  });

  document.body.appendChild(btn);

  syncDebugHud(getOptions().showDebugHud);
  subscribeOptions((opts) => {
    syncDebugHud(opts.showDebugHud);
  });
}

function syncDebugHud(enabled: boolean): void {
  const existing = document.getElementById(DEBUG_ID);
  if (!enabled) {
    existing?.remove();
    if (debugRafId !== null) {
      cancelAnimationFrame(debugRafId);
      debugRafId = null;
    }
    return;
  }

  if (existing) return;

  const hud = document.createElement('div');
  hud.id = DEBUG_ID;
  hud.className = 'debug-hud';
  document.body.appendChild(hud);

  let frames = 0;
  let lastFpsAt = performance.now();
  let fps = 60;

  const tick = (now: number) => {
    frames += 1;
    if (now - lastFpsAt >= 500) {
      fps = Math.round((frames * 1000) / (now - lastFpsAt));
      frames = 0;
      lastFpsAt = now;
    }
    const st = window.__GAME_STATE__;
    hud.textContent = st
      ? `FPS:${fps} | ${st.gameId} | ${st.phase} | score:${st.score}`
      : `FPS:${fps}`;
    debugRafId = requestAnimationFrame(tick);
  };
  debugRafId = requestAnimationFrame(tick);
}
