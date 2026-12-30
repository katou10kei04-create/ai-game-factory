import { getOptions } from './options';
import type { SoundEngine } from './sound';

export type GachaRarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGEND';

export interface GachaRevealOptions {
  name: string;
  rarity: GachaRarity;
  colorHex: string;
  subtitle: string;
  badgeText: string;
  isNew: boolean;
  imageUrl?: string;
  sound?: SoundEngine;
  /** テストモード時や演出短縮時は即表示 */
  instant?: boolean;
  onClose?: () => void;
}

const RARITY_STARS: Record<GachaRarity, string> = {
  COMMON: '★',
  RARE: '★★',
  EPIC: '★★★',
  LEGEND: '★★★★',
};

const RARITY_GLOW: Record<GachaRarity, string> = {
  COMMON: '#94a3b8',
  RARE: '#38bdf8',
  EPIC: '#e879f9',
  LEGEND: '#fbbf24',
};

/**
 * 多面体ファセットカット＋光沢ハイライト入りの高品質SVG宝石アイコンを生成する。
 */
export function renderGemSvg(hex: string, rarity: GachaRarity, size = 72): string {
  const glow = RARITY_GLOW[rarity];
  const uid = `g_${hex.replace('#', '')}_${size}_${Math.floor(Math.random() * 9999)}`;
  const crownStar =
    rarity === 'LEGEND' || rarity === 'EPIC'
      ? `<path d="M50 4 L53 13 L62 16 L53 19 L50 28 L47 19 L38 16 L47 13 Z" fill="#fef08a" opacity="0.95"/>`
      : '';

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" class="gem-svg">
      <defs>
        <radialGradient id="${uid}_bg" cx="50%" cy="45%" r="50%">
          <stop offset="0%" stop-color="${glow}" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="${glow}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="${uid}_main" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.92"/>
          <stop offset="35%" stop-color="${hex}" stop-opacity="1"/>
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0.88"/>
        </linearGradient>
        <linearGradient id="${uid}_facet" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.6"/>
          <stop offset="100%" stop-color="${hex}" stop-opacity="0.15"/>
        </linearGradient>
      </defs>
      <circle cx="50" cy="52" r="46" fill="url(#${uid}_bg)"/>
      <!-- 外枠多面体 -->
      <polygon points="50,10 82,36 70,86 30,86 18,36" fill="url(#${uid}_main)" stroke="#ffffff" stroke-opacity="0.65" stroke-width="2"/>
      <!-- 上部ファセット -->
      <polygon points="50,10 66,36 34,36" fill="#ffffff" fill-opacity="0.45"/>
      <!-- 左側面ファセット -->
      <polygon points="18,36 34,36 30,86" fill="#090d1a" fill-opacity="0.28"/>
      <!-- 右側面ファセット -->
      <polygon points="82,36 66,36 70,86" fill="url(#${uid}_facet)"/>
      <!-- 中央コア -->
      <polygon points="34,36 66,36 50,74" fill="#ffffff" fill-opacity="0.22"/>
      <!-- スペキュラ反射 -->
      <polygon points="39,24 49,17 45,32" fill="#ffffff" fill-opacity="0.82"/>
      ${crownStar}
    </svg>
  `;
}

const OVERLAY_ID = 'agf-gacha-overlay';

export function closeGachaOverlay(): void {
  document.getElementById(OVERLAY_ID)?.remove();
}

/**
 * ソシャゲ式「ため(チャージ) → 昇格(Fake-out) → レアカード降臨」共通演出モーダル
 */
export function playGachaReveal(opts: GachaRevealOptions): void {
  closeGachaOverlay();

  const overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.className = `gacha-overlay gacha-rarity-${opts.rarity.toLowerCase()}`;
  overlay.style.setProperty('--gacha-color', RARITY_GLOW[opts.rarity]);
  overlay.addEventListener('pointerdown', (e) => e.stopPropagation());

  const instantMode = Boolean(opts.instant || getOptions().reducedMotion);

  // EPIC / LEGEND のときは45%の確率で「青→昇格フラッシュ」の脳汁演出を発動
  const shouldFakeout =
    !instantMode &&
    (opts.rarity === 'EPIC' || opts.rarity === 'LEGEND') &&
    Math.random() < 0.55;

  let revealed = false;
  const timers: number[] = [];

  const clearTimers = () => {
    timers.forEach((t) => window.clearTimeout(t));
    timers.length = 0;
  };

  const renderCard = () => {
    if (revealed) return;
    revealed = true;
    clearTimers();

    opts.sound?.playRarityReveal(opts.rarity);

    const artHtml = opts.imageUrl
      ? `<div class="gacha-art-frame"><img src="${opts.imageUrl}" alt="${opts.name}" class="gacha-art-img" /></div>`
      : `<div class="gacha-gem-wrap">${renderGemSvg(opts.colorHex, opts.rarity, 118)}</div>`;

    overlay.innerHTML = `
      <div class="gacha-sunburst"></div>
      <div class="gacha-flash"></div>
      <div class="gacha-card">
        <div class="gacha-card-shimmer"></div>
        <div class="gacha-top-row">
          <span class="gacha-rarity-pill">${opts.rarity}</span>
          <span class="gacha-stars">${RARITY_STARS[opts.rarity]}</span>
        </div>
        ${opts.isNew ? '<div class="gacha-new-ribbon">✨ NEW DISCOVERY</div>' : `<div class="gacha-lv-ribbon">${opts.badgeText}</div>`}
        ${artHtml}
        <h3 class="gacha-name">${opts.name}</h3>
        <p class="gacha-sub">${opts.subtitle}</p>
        <div class="gacha-tap-close">タップして続ける</div>
      </div>
    `;
  };

  overlay.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!revealed) {
      renderCard();
      return;
    }
    closeGachaOverlay();
    opts.onClose?.();
  });

  document.body.appendChild(overlay);

  if (instantMode) {
    renderCard();
    return;
  }

  // Phase 1: チャージ収束
  opts.sound?.playCharge();
  const initialColor = shouldFakeout ? '#38bdf8' : RARITY_GLOW[opts.rarity];
  overlay.innerHTML = `
    <div class="gacha-charge-stage" style="--charge-color: ${initialColor}">
      <div class="gacha-ring gacha-ring-outer"></div>
      <div class="gacha-ring gacha-ring-inner"></div>
      <div class="gacha-orb"></div>
      <div class="gacha-charge-label">SCANNING COSMOS...</div>
    </div>
  `;

  if (shouldFakeout) {
    timers.push(
      window.setTimeout(() => {
        if (revealed) return;
        opts.sound?.playUpgradeCrack();
        overlay.innerHTML = `
          <div class="gacha-charge-stage gacha-upgrade-burst" style="--charge-color: ${RARITY_GLOW[opts.rarity]}">
            <div class="gacha-ring gacha-ring-outer"></div>
            <div class="gacha-orb"></div>
            <div class="gacha-upgrade-text">⚡ 昇格!! ${opts.rarity}確定 ⚡</div>
          </div>
        `;
      }, 420),
    );
    timers.push(window.setTimeout(renderCard, 860));
  } else {
    timers.push(window.setTimeout(renderCard, 480));
  }
}
