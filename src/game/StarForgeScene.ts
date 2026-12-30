import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, isTestMode } from '../core/config';
import {
  closeGachaOverlay,
  playGachaReveal,
  renderGemSvg,
  type GachaRarity,
} from '../core/gachaFx';
import { publishGameState } from '../core/gameState';
import {
  ensureCommonTextures,
  spawnBurst,
  spawnFloatingText,
  spawnShockwave,
} from '../core/juice';
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import {
  clearGameSave,
  getOfflineSeconds,
  loadGameSave,
  writeGameSave,
} from '../core/storage';
import { TelemetryClient } from '../core/telemetry';

const GAME_ID = 'star-forge-collect';
const SAVE_VERSION = 1;
const PITY_INTERVAL = 5; // 5回ごとに RARE 以上確定

interface CrystalSpec {
  id: string;
  name: string;
  rarity: GachaRarity;
  color: number;
  hex: string;
  rateBonus: number;
  weight: number;
  imageUrl?: string;
}

const CRYSTALS: CrystalSpec[] = [
  { id: 'quartz', name: '星屑クォーツ', rarity: 'COMMON', color: 0x94a3b8, hex: '#94a3b8', rateBonus: 0.6, weight: 26 },
  { id: 'cobalt', name: 'コバルト片', rarity: 'COMMON', color: 0x38bdf8, hex: '#38bdf8', rateBonus: 0.8, weight: 24 },
  { id: 'amber', name: '太陽アンバー', rarity: 'COMMON', color: 0xfb923c, hex: '#fb923c', rateBonus: 1.0, weight: 20 },
  { id: 'jade', name: '軌道ジェイド', rarity: 'COMMON', color: 0x34d399, hex: '#34d399', rateBonus: 1.2, weight: 18 },
  { id: 'amethyst', name: '星雲アメジスト', rarity: 'RARE', color: 0xa855f7, hex: '#a855f7', rateBonus: 2.2, weight: 12 },
  { id: 'crimson', name: '紅蓮ルビー', rarity: 'RARE', color: 0xf43f5e, hex: '#f43f5e', rateBonus: 2.6, weight: 10 },
  { id: 'azure', name: '蒼穹サファイア', rarity: 'RARE', color: 0x3b82f6, hex: '#3b82f6', rateBonus: 3.0, weight: 9 },
  { id: 'citrine', name: '彗星シトリン', rarity: 'RARE', color: 0xfacc15, hex: '#facc15', rateBonus: 3.4, weight: 8 },
  { id: 'prism', name: 'プリズムコア', rarity: 'EPIC', color: 0xe879f9, hex: '#e879f9', rateBonus: 6.0, weight: 5 },
  { id: 'nova', name: '超新星オパール', rarity: 'EPIC', color: 0x2dd4bf, hex: '#2dd4bf', rateBonus: 7.5, weight: 4 },
  { id: 'eclipse', name: '蝕の黒曜石', rarity: 'LEGEND', color: 0xf97316, hex: '#f97316', rateBonus: 14.0, weight: 2, imageUrl: './assets/star-forge/legend.jpg' },
  { id: 'celestia', name: '天界セレスティア', rarity: 'LEGEND', color: 0xfef08a, hex: '#fef08a', rateBonus: 22.0, weight: 1.2, imageUrl: './assets/star-forge/legend.jpg' },
];

const MILESTONES = [
  { target: 3, mult: 1.5, label: '図鑑3種' },
  { target: 6, mult: 2.0, label: '図鑑6種' },
  { target: 9, mult: 3.0, label: '図鑑9種' },
  { target: 12, mult: 5.0, label: '図鑑コンプ' },
];

interface StarForgeSave {
  energy: number;
  totalEnergy: number;
  droneLevel: number;
  tapLevel: number;
  scans: number;
  collection: Record<string, number>;
}

const DEFAULT_SAVE: StarForgeSave = {
  energy: 0,
  totalEnergy: 0,
  droneLevel: 1,
  tapLevel: 1,
  scans: 0,
  collection: {},
};

const CORE_Y = 344;

/**
 * #03 STAR FORGE V2 — 生成AIアート × ソシャゲ式ガチャ演出 × 天井＆マイルストーン × 自動保存
 */
export class StarForgeScene extends Phaser.Scene {
  private readonly telemetry = new TelemetryClient(GAME_ID);
  private readonly soundEngine = new SoundEngine();
  private readonly testMode = isTestMode();

  private save: StarForgeSave = structuredClone(DEFAULT_SAVE);
  private displayedEnergy = 0;
  private sessionStartMs = 0;
  private autoSaveAccMs = 0;
  private hudSyncAccMs = 0;
  private orbitAngle = 0;

  private coreSprite!: Phaser.GameObjects.Image;
  private coreGlowRing!: Phaser.GameObjects.Arc;
  private outerMagicRing!: Phaser.GameObjects.Arc;
  private orbitDrones: Phaser.GameObjects.Arc[] = [];
  private twinklingStars: Array<{ dot: Phaser.GameObjects.Arc; phase: number; speed: number }> = [];

  private energyText!: Phaser.GameObjects.Text;
  private rateText!: Phaser.GameObjects.Text;
  private dexText!: Phaser.GameObjects.Text;
  private muteButton!: Phaser.GameObjects.Text;

  private hudDock?: HTMLDivElement;
  private dexModal?: HTMLDivElement;
  private unbindAbandon?: () => void;

  constructor() {
    super('StarForgeScene');
  }

  preload(): void {
    this.load.image('sf-bg', './assets/star-forge/bg.jpg');
    this.load.image('sf-core', './assets/star-forge/core.jpg');
  }

  create(): void {
    ensureCommonTextures(this);
    this.cameras.main.setBackgroundColor('#060914');
    this.sessionStartMs = this.time.now;

    // セーブ読み込み＋オフライン稼働分の回収
    const loaded = loadGameSave<StarForgeSave>(GAME_ID, SAVE_VERSION, DEFAULT_SAVE);
    this.save = loaded.data;

    let offlineBanner = '';
    const offlineSec = getOfflineSeconds(loaded.savedAt);
    const rate = this.getAutoRate();
    if (offlineSec > 0 && rate > 0) {
      const gained = Math.floor(offlineSec * rate);
      if (gained > 0) {
        this.save.energy += gained;
        this.save.totalEnergy += gained;
        offlineBanner = `オフライン稼働 (${offlineSec}s) で +${gained.toLocaleString()} 回収！`;
        this.persist();
      }
    }
    this.displayedEnergy = this.save.energy;

    this.createBackdropAndAtmosphere();
    this.createCore();
    this.createTopHud();
    this.mountGlassHudDock();

    if (offlineBanner) {
      spawnFloatingText(this, GAME_WIDTH / 2, 178, offlineBanner, '#34d399', '14px');
    }

    this.telemetry.track('page_open', {
      isReturning: !loaded.isNew,
      discoveredCount: this.getDiscoveredCount(),
      isTestMode: this.testMode,
    });
    this.telemetry.track('game_start', {
      isReturning: !loaded.isNew,
      discoveredCount: this.getDiscoveredCount(),
    });

    this.unbindAbandon = this.telemetry.bindAbandonTracking(() => {
      this.persist();
      return {
        phase: 'playing',
        score: Math.floor(this.save.totalEnergy),
        durationMs: Math.round(this.time.now - this.sessionStartMs),
        discoveredCount: this.getDiscoveredCount(),
      };
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.persist();
      this.unbindAbandon?.();
      this.closeDexModal();
      closeGachaOverlay();
      this.hudDock?.remove();
      hideShareOverlay();
    });

    this.rebuildDrones();
    this.syncUiAndState(true);
  }

  private getMilestoneMultiplier(): number {
    const discovered = this.getDiscoveredCount();
    let mult = 1;
    for (const m of MILESTONES) {
      if (discovered >= m.target) mult = m.mult;
    }
    return mult;
  }

  private getNextMilestone(): { target: number; mult: number; label: string } | null {
    const discovered = this.getDiscoveredCount();
    return MILESTONES.find((m) => discovered < m.target) ?? null;
  }

  private getTapPower(): number {
    return Math.round((4 + (this.save.tapLevel - 1) * 3) * this.getMilestoneMultiplier());
  }

  private getCrystalRateBonus(): number {
    let sum = 0;
    for (const spec of CRYSTALS) {
      const count = this.save.collection[spec.id] ?? 0;
      if (count > 0) {
        sum += spec.rateBonus * (1 + (count - 1) * 0.35);
      }
    }
    return sum;
  }

  private getAutoRate(): number {
    const base = this.save.droneLevel * 1.5 + this.getCrystalRateBonus();
    return Number((base * this.getMilestoneMultiplier()).toFixed(1));
  }

  private getScanCost(): number {
    return 25 + Math.min(220, this.save.scans * 8);
  }

  private getDroneCost(): number {
    return Math.round(30 * Math.pow(1.48, this.save.droneLevel - 1));
  }

  private getTapCost(): number {
    return Math.round(20 * Math.pow(1.45, this.save.tapLevel - 1));
  }

  private getDiscoveredCount(): number {
    return CRYSTALS.filter((c) => (this.save.collection[c.id] ?? 0) > 0).length;
  }

  private getPityRemaining(): number {
    const mod = this.save.scans % PITY_INTERVAL;
    return PITY_INTERVAL - mod;
  }

  private persist(): void {
    writeGameSave(GAME_ID, SAVE_VERSION, this.save);
  }

  private createBackdropAndAtmosphere(): void {
    // 生成AIの星雲背景
    if (this.textures.exists('sf-bg')) {
      const bg = this.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'sf-bg').setDepth(0);
      const scaleX = GAME_WIDTH / bg.width;
      const scaleY = GAME_HEIGHT / bg.height;
      bg.setScale(Math.max(scaleX, scaleY));
      bg.setAlpha(0.92);
    }

    // 上下の視認性ビネット
    this.add.rectangle(GAME_WIDTH / 2, 82, GAME_WIDTH, 164, 0x050814, 0.52).setDepth(1);
    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT - 140, GAME_WIDTH, 280, 0x050814, 0.62).setDepth(1);

    // 瞬く星屑パーティクル
    for (let i = 0; i < 32; i++) {
      const dot = this.add
        .circle(
          Phaser.Math.Between(12, GAME_WIDTH - 12),
          Phaser.Math.Between(24, GAME_HEIGHT - 220),
          Phaser.Math.FloatBetween(1, 2.2),
          i % 3 === 0 ? 0x7dd3fc : 0xfef08a,
          0.5,
        )
        .setDepth(2);
      this.twinklingStars.push({
        dot,
        phase: Math.random() * Math.PI * 2,
        speed: Phaser.Math.FloatBetween(1.4, 3.2),
      });
    }

    // 魔法陣／軌道リング
    this.outerMagicRing = this.add
      .circle(GAME_WIDTH / 2, CORE_Y, 126)
      .setStrokeStyle(1.5, 0x38bdf8, 0.35)
      .setDepth(3);
    this.coreGlowRing = this.add
      .circle(GAME_WIDTH / 2, CORE_Y, 96, 0x38bdf8, 0.08)
      .setStrokeStyle(2, 0x7dd3fc, 0.45)
      .setDepth(3);
  }

  private createCore(): void {
    // 黒背景を ADD ブレンドで完全透過させて宇宙に星晶コアを浮かせる
    this.coreSprite = this.add
      .image(GAME_WIDTH / 2, CORE_Y, 'sf-core')
      .setDisplaySize(176, 176)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(6);

    // 常時の呼吸（浮遊）アニメーション
    this.tweens.add({
      targets: this.coreSprite,
      y: CORE_Y - 7,
      duration: 1800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    this.add
      .text(GAME_WIDTH / 2, CORE_Y + 106, 'TAP CRYSTAL CORE TO MINE', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#94a3b8',
      })
      .setOrigin(0.5)
      .setDepth(7);

    const hitZone = this.add
      .circle(GAME_WIDTH / 2, CORE_Y, 96, 0xffffff, 0.001)
      .setDepth(8)
      .setInteractive({ useHandCursor: true });

    hitZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.mineTap(pointer.x, pointer.y);
    });

    this.input.keyboard?.on('keydown-SPACE', () => {
      this.mineTap(GAME_WIDTH / 2, CORE_Y);
    });
  }

  private rebuildDrones(): void {
    for (const d of this.orbitDrones) {
      d.destroy();
    }
    this.orbitDrones = [];
    const visualCount = Math.min(10, this.save.droneLevel);
    for (let i = 0; i < visualCount; i++) {
      const drone = this.add
        .circle(GAME_WIDTH / 2, CORE_Y, 4.5, 0x34d399)
        .setStrokeStyle(2, 0xe0f2fe)
        .setDepth(7);
      this.orbitDrones.push(drone);
    }
  }

  private createTopHud(): void {
    this.add
      .text(GAME_WIDTH / 2, 34, 'STAR FORGE', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#7dd3fc',
        letterSpacing: 3,
      })
      .setOrigin(0.5)
      .setDepth(10);

    this.energyText = this.add
      .text(GAME_WIDTH / 2, 70, '⚡ 0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '38px',
        fontStyle: 'bold',
        color: '#f8fafc',
        stroke: '#050814',
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setDepth(10);

    this.rateText = this.add
      .text(GAME_WIDTH / 2, 110, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#34d399',
        stroke: '#050814',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(10);

    this.dexText = this.add
      .text(GAME_WIDTH / 2, 134, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#fbbf24',
        stroke: '#050814',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(10);

    this.muteButton = this.add
      .text(GAME_WIDTH - 22, 26, '🔊', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '20px',
      })
      .setOrigin(1, 0)
      .setDepth(25)
      .setInteractive({ useHandCursor: true });

    this.muteButton.on('pointerdown', () => {
      const muted = this.soundEngine.toggleMute();
      this.muteButton.setText(muted ? '🔇' : '🔊');
    });
  }

  private mountGlassHudDock(): void {
    this.hudDock?.remove();
    const dock = document.createElement('div');
    dock.className = 'sf-hud-dock';
    dock.addEventListener('pointerdown', (e) => e.stopPropagation());

    dock.innerHTML = `
      <div class="sf-goal-bar">
        <div class="sf-goal-row">
          <span id="sf-pity-label">RARE以上確定まで あと5回</span>
          <strong id="sf-milestone-label">次目標: 図鑑3種 → 全稼働 1.5x</strong>
        </div>
        <div class="sf-track"><div class="sf-fill" id="sf-pity-fill" style="width: 0%"></div></div>
      </div>

      <button type="button" class="sf-scan-btn" id="sf-scan-btn">
        <div>
          <div class="sf-scan-title">🔮 クリスタル発掘スキャン</div>
          <div class="sf-scan-sub" id="sf-scan-sub">累計 0 回・5回ごとRARE以上確定</div>
        </div>
        <span class="sf-scan-cost" id="sf-scan-cost">⚡25</span>
      </button>

      <div class="sf-btn-grid">
        <button type="button" class="sf-glass-btn" id="sf-drone-btn">
          <strong>🤖 自動ドローン <em id="sf-drone-lv">Lv.1</em></strong>
          <span id="sf-drone-cost">次: ⚡30 (+1.5/s)</span>
        </button>
        <button type="button" class="sf-glass-btn" id="sf-tap-btn">
          <strong>⛏ 採掘パワー <em id="sf-tap-lv">Lv.1</em></strong>
          <span id="sf-tap-cost">次: ⚡20 (+3/tap)</span>
        </button>
      </div>

      <div class="sf-sub-row">
        <button type="button" class="sf-mini-btn" id="sf-dex-btn">📖 図鑑 (0/12)</button>
        <button type="button" class="sf-mini-btn" id="sf-share-btn">📤 成果をシェア</button>
        <button type="button" class="sf-reset-btn" id="sf-reset-btn">初期化</button>
      </div>
    `;

    dock.querySelector('#sf-scan-btn')?.addEventListener('click', () => this.scanCrystal());
    dock.querySelector('#sf-drone-btn')?.addEventListener('click', () => this.upgradeDrone());
    dock.querySelector('#sf-tap-btn')?.addEventListener('click', () => this.upgradeTap());
    dock.querySelector('#sf-dex-btn')?.addEventListener('click', () => this.openDexModal());
    dock.querySelector('#sf-share-btn')?.addEventListener('click', () => this.openShare());
    dock.querySelector('#sf-reset-btn')?.addEventListener('click', () => {
      clearGameSave(GAME_ID);
      this.save = structuredClone(DEFAULT_SAVE);
      this.displayedEnergy = 0;
      this.persist();
      this.rebuildDrones();
      this.syncUiAndState(true);
    });

    document.body.appendChild(dock);
    this.hudDock = dock;
  }

  private mineTap(x: number, y: number): void {
    this.soundEngine.unlock();
    const gain = this.getTapPower();
    this.save.energy += gain;
    this.save.totalEnergy += gain;

    this.soundEngine.playFlip(Math.random() > 0.5);

    this.coreSprite.setDisplaySize(196, 196);
    this.tweens.add({
      targets: this.coreSprite,
      displayWidth: 176,
      displayHeight: 176,
      duration: 130,
      ease: 'Back.easeOut',
    });

    spawnShockwave(this, x, y, 0x38bdf8, 44);
    spawnBurst(this, x, y, 0x7dd3fc, 10, [70, 190]);
    spawnFloatingText(this, x, y - 22, `+${gain}`, '#7dd3fc', '17px');

    this.persist();
    this.syncUiAndState(true);
  }

  private rollCrystal(guaranteeRarePlus: boolean): CrystalSpec {
    const pool = guaranteeRarePlus
      ? CRYSTALS.filter((c) => c.rarity !== 'COMMON')
      : CRYSTALS;
    const totalWeight = pool.reduce((acc, c) => acc + c.weight, 0);
    let r = Math.random() * totalWeight;
    for (const c of pool) {
      r -= c.weight;
      if (r <= 0) return c;
    }
    return pool[0];
  }

  private scanCrystal(): void {
    this.soundEngine.unlock();
    const cost = this.getScanCost();
    if (this.save.energy < cost) {
      this.soundEngine.playLand();
      spawnFloatingText(
        this,
        GAME_WIDTH / 2,
        CORE_Y + 60,
        `エネルギー不足 (あと⚡${Math.ceil(cost - this.save.energy)})`,
        '#f87171',
        '14px',
      );
      return;
    }

    this.save.energy -= cost;
    this.save.scans += 1;
    const isPity = this.save.scans % PITY_INTERVAL === 0;

    const drop = this.rollCrystal(isPity);
    const prevCount = this.save.collection[drop.id] ?? 0;
    this.save.collection[drop.id] = prevCount + 1;
    const isNew = prevCount === 0;
    const newLv = prevCount + 1;

    spawnBurst(this, GAME_WIDTH / 2, CORE_Y, drop.color, isNew ? 28 : 16, [90, 280]);
    spawnShockwave(this, GAME_WIDTH / 2, CORE_Y, drop.color, 110);

    playGachaReveal({
      name: drop.name,
      rarity: drop.rarity,
      colorHex: drop.hex,
      subtitle: isNew
        ? `自動稼働ベース +${drop.rateBonus}/s を恒久獲得！`
        : `重複合成で強化！稼働効率がさらに +35% アップ`,
      badgeText: `LEVEL UP! Lv.${newLv}`,
      isNew,
      imageUrl: drop.imageUrl,
      sound: this.soundEngine,
      instant: this.testMode,
    });

    this.persist();
    this.syncUiAndState(true);
  }

  private upgradeDrone(): void {
    this.soundEngine.unlock();
    const cost = this.getDroneCost();
    if (this.save.energy < cost) {
      this.soundEngine.playLand();
      return;
    }
    this.save.energy -= cost;
    this.save.droneLevel += 1;
    this.soundEngine.playPhaseUp();
    this.rebuildDrones();
    spawnShockwave(this, GAME_WIDTH / 2, CORE_Y, 0x34d399, 130);
    spawnFloatingText(this, GAME_WIDTH / 2, CORE_Y - 70, `ドローン Lv.${this.save.droneLevel}!`, '#34d399', '18px');
    this.persist();
    this.syncUiAndState(true);
  }

  private upgradeTap(): void {
    this.soundEngine.unlock();
    const cost = this.getTapCost();
    if (this.save.energy < cost) {
      this.soundEngine.playLand();
      return;
    }
    this.save.energy -= cost;
    this.save.tapLevel += 1;
    this.soundEngine.playPhaseUp();
    spawnFloatingText(this, GAME_WIDTH / 2, CORE_Y - 70, `採掘パワー +${this.getTapPower()}!`, '#38bdf8', '18px');
    this.persist();
    this.syncUiAndState(true);
  }

  private openShare(): void {
    const count = this.getDiscoveredCount();
    showShareOverlay({
      gameId: GAME_ID,
      gameTitle: 'STAR FORGE',
      score: Math.floor(this.save.totalEnergy),
      cleared: count === CRYSTALS.length,
      extraText: `図鑑 ${count}/${CRYSTALS.length} ・稼働 +${this.getAutoRate()}/s`,
      onShareClick: (channel) => {
        this.telemetry.track('share_click', {
          channel,
          discoveredCount: count,
          totalEnergy: Math.floor(this.save.totalEnergy),
        });
      },
    });
  }

  private openDexModal(): void {
    this.closeDexModal();
    const modal = document.createElement('div');
    modal.className = 'dex-modal-backdrop';
    modal.addEventListener('pointerdown', (e) => e.stopPropagation());

    const cards = CRYSTALS.map((c) => {
      const count = this.save.collection[c.id] ?? 0;
      const owned = count > 0;
      const iconHtml =
        owned && c.imageUrl
          ? `<img src="${c.imageUrl}" alt="${c.name}" class="dex-art-thumb" />`
          : renderGemSvg(owned ? c.hex : '#334155', owned ? c.rarity : 'COMMON', 54);

      return `
        <div class="dex-item ${owned ? 'dex-owned' : 'dex-locked'}" style="--dex-color: ${c.hex}">
          <div class="dex-gem-holder">${iconHtml}</div>
          <div class="dex-rarity">${c.rarity}</div>
          <div class="dex-name">${owned ? c.name : '???'}</div>
          <div class="dex-meta">${owned ? `Lv.${count} (+${(c.rateBonus * (1 + (count - 1) * 0.35)).toFixed(1)}/s)` : '未発見'}</div>
        </div>
      `;
    }).join('');

    modal.innerHTML = `
      <div class="dex-modal">
        <div class="dex-head">
          <h3>📖 クリスタル図鑑 (${this.getDiscoveredCount()} / ${CRYSTALS.length})</h3>
          <button type="button" class="btn-secondary" id="dex-close-btn">✕ 閉じる</button>
        </div>
        <div class="dex-grid">${cards}</div>
      </div>
    `;

    modal.querySelector('#dex-close-btn')?.addEventListener('click', () => this.closeDexModal());
    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.closeDexModal();
    });

    document.body.appendChild(modal);
    this.dexModal = modal;
  }

  private closeDexModal(): void {
    this.dexModal?.remove();
    this.dexModal = undefined;
  }

  update(time: number, delta: number): void {
    const dt = Math.min(delta, 100) / 1000;
    const rate = this.getAutoRate();

    if (rate > 0) {
      const gain = rate * dt;
      this.save.energy += gain;
      this.save.totalEnergy += gain;
    }

    // 数値の滑らかなカウントアップ
    this.displayedEnergy += (this.save.energy - this.displayedEnergy) * Math.min(1, dt * 12);

    // 星屑の瞬き＆リング脈動
    for (const s of this.twinklingStars) {
      s.dot.alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 0.001 * s.speed + s.phase));
    }
    const pulse = 1 + Math.sin(time * 0.0025) * 0.04;
    this.coreGlowRing.setScale(pulse);
    this.outerMagicRing.setScale(1 + Math.cos(time * 0.0018) * 0.02);

    // ドローン周回
    this.orbitAngle += dt * 1.35;
    this.orbitDrones.forEach((drone, idx) => {
      const a = this.orbitAngle + (idx / this.orbitDrones.length) * Math.PI * 2;
      drone.setPosition(
        GAME_WIDTH / 2 + Math.cos(a) * 126,
        CORE_Y + Math.sin(a) * 126,
      );
    });

    this.autoSaveAccMs += delta;
    if (this.autoSaveAccMs >= 2000) {
      this.autoSaveAccMs = 0;
      this.persist();
    }

    this.hudSyncAccMs += delta;
    const syncDom = this.hudSyncAccMs >= 120;
    if (syncDom) this.hudSyncAccMs = 0;
    this.syncUiAndState(syncDom);
  }

  private syncUiAndState(updateDom: boolean): void {
    const discovered = this.getDiscoveredCount();
    const mult = this.getMilestoneMultiplier();

    this.energyText.setText(`⚡ ${Math.floor(this.displayedEnergy).toLocaleString()}`);
    this.rateText.setText(
      `自動稼働 +${this.getAutoRate()}/s  |  採掘 +${this.getTapPower()}${mult > 1 ? `  (図鑑倍率 ${mult}x)` : ''}`,
    );
    this.dexText.setText(`図鑑: ${discovered} / ${CRYSTALS.length}  ·  自動保存 ON`);

    if (updateDom && this.hudDock) {
      const scanCost = this.getScanCost();
      const droneCost = this.getDroneCost();
      const tapCost = this.getTapCost();
      const pityRem = this.getPityRemaining();
      const pityPct = ((PITY_INTERVAL - pityRem) / PITY_INTERVAL) * 100;
      const nextM = this.getNextMilestone();

      const setTxt = (id: string, val: string) => {
        const el = this.hudDock?.querySelector(`#${id}`);
        if (el) el.textContent = val;
      };

      setTxt('sf-pity-label', pityRem === 1 ? '⚡ 次回スキャン RARE以上確定！' : `RARE以上確定まで あと${pityRem}回`);
      setTxt(
        'sf-milestone-label',
        nextM ? `次目標: ${nextM.label} → 全稼働 ${nextM.mult}x` : '👑 全図鑑コンプリート (5.0x)',
      );
      const fillEl = this.hudDock.querySelector<HTMLElement>('#sf-pity-fill');
      if (fillEl) fillEl.style.width = `${pityPct}%`;

      setTxt('sf-scan-sub', `累計 ${this.save.scans} 回・5回ごとRARE以上確定`);
      setTxt('sf-scan-cost', `⚡${scanCost}`);
      const scanBtn = this.hudDock.querySelector('#sf-scan-btn');
      scanBtn?.classList.toggle('is-disabled', this.save.energy < scanCost);

      setTxt('sf-drone-lv', `Lv.${this.save.droneLevel}`);
      setTxt('sf-drone-cost', `次: ⚡${droneCost}`);
      this.hudDock.querySelector('#sf-drone-btn')?.classList.toggle('sf-can-buy', this.save.energy >= droneCost);

      setTxt('sf-tap-lv', `Lv.${this.save.tapLevel}`);
      setTxt('sf-tap-cost', `次: ⚡${tapCost}`);
      this.hudDock.querySelector('#sf-tap-btn')?.classList.toggle('sf-can-buy', this.save.energy >= tapCost);

      setTxt('sf-dex-btn', `📖 図鑑 (${discovered}/${CRYSTALS.length})`);
    }

    publishGameState({
      gameId: GAME_ID,
      phase: 'playing',
      score: Math.floor(this.save.totalEnergy),
      bestScore: Math.floor(this.save.totalEnergy),
      elapsedMs: Math.round(this.time.now - this.sessionStartMs),
      remainingMs: 0,
      retryCount: 0,
      isTestMode: this.testMode,
      custom: {
        energy: Math.floor(this.save.energy),
        totalEnergy: Math.floor(this.save.totalEnergy),
        autoRate: this.getAutoRate(),
        droneLevel: this.save.droneLevel,
        tapLevel: this.save.tapLevel,
        scans: this.save.scans,
        pityRemaining: this.getPityRemaining(),
        milestoneMultiplier: mult,
        discoveredCount: discovered,
        totalSpecies: CRYSTALS.length,
      },
    });
  }
}
