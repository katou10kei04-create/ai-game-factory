import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, isTestMode } from '../core/config';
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

type Rarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGEND';

interface CrystalSpec {
  id: string;
  name: string;
  rarity: Rarity;
  color: number;
  hex: string;
  rateBonus: number;
  weight: number;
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
  { id: 'eclipse', name: '蝕の黒曜石', rarity: 'LEGEND', color: 0xf97316, hex: '#f97316', rateBonus: 14.0, weight: 2 },
  { id: 'celestia', name: '天界セレスティア', rarity: 'LEGEND', color: 0xfef08a, hex: '#fef08a', rateBonus: 22.0, weight: 1 },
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

const RARITY_COLOR: Record<Rarity, string> = {
  COMMON: '#94a3b8',
  RARE: '#38bdf8',
  EPIC: '#e879f9',
  LEGEND: '#fbbf24',
};

/**
 * #03 STAR FORGE — 採掘・自動稼働・12種クリスタル図鑑コレクション（自動保存＆オフライン稼働対応）
 */
export class StarForgeScene extends Phaser.Scene {
  private readonly telemetry = new TelemetryClient(GAME_ID);
  private readonly soundEngine = new SoundEngine();
  private readonly testMode = isTestMode();

  private save: StarForgeSave = structuredClone(DEFAULT_SAVE);
  private sessionStartMs = 0;
  private autoSaveAccMs = 0;
  private offlineBannerText = '';

  private coreGraphics!: Phaser.GameObjects.Container;
  private coreDiamond!: Phaser.GameObjects.Polygon;
  private orbitDrones: Phaser.GameObjects.Arc[] = [];
  private orbitAngle = 0;

  private energyText!: Phaser.GameObjects.Text;
  private rateText!: Phaser.GameObjects.Text;
  private dexText!: Phaser.GameObjects.Text;
  private scanCostText!: Phaser.GameObjects.Text;
  private droneCostText!: Phaser.GameObjects.Text;
  private tapCostText!: Phaser.GameObjects.Text;
  private lastDropText!: Phaser.GameObjects.Text;
  private muteButton!: Phaser.GameObjects.Text;

  private dexModal?: HTMLDivElement;
  private unbindAbandon?: () => void;

  constructor() {
    super('StarForgeScene');
  }

  create(): void {
    ensureCommonTextures(this);
    this.cameras.main.setBackgroundColor('#090d1a');
    this.sessionStartMs = this.time.now;

    // セーブ読み込み＋オフライン稼働分の回収
    const loaded = loadGameSave<StarForgeSave>(GAME_ID, SAVE_VERSION, DEFAULT_SAVE);
    this.save = loaded.data;

    const offlineSec = getOfflineSeconds(loaded.savedAt);
    const rate = this.getAutoRate();
    if (offlineSec > 0 && rate > 0) {
      const gained = Math.floor(offlineSec * rate);
      if (gained > 0) {
        this.save.energy += gained;
        this.save.totalEnergy += gained;
        this.offlineBannerText = `オフライン稼働 (${offlineSec}s) で +${gained} 回収！`;
        this.persist();
      }
    }

    this.createBackground();
    this.createCore();
    this.createHud();
    this.createActionButtons();

    if (this.offlineBannerText) {
      spawnFloatingText(this, GAME_WIDTH / 2, 165, this.offlineBannerText, '#34d399', '14px');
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
      hideShareOverlay();
    });

    this.rebuildDrones();
    this.syncUiAndState();
  }

  private getTapPower(): number {
    return 4 + (this.save.tapLevel - 1) * 3;
  }

  private getCrystalRateBonus(): number {
    let sum = 0;
    for (const spec of CRYSTALS) {
      const count = this.save.collection[spec.id] ?? 0;
      if (count > 0) {
        // 1個目で基本ボーナス、被りごとに+35%強化
        sum += spec.rateBonus * (1 + (count - 1) * 0.35);
      }
    }
    return sum;
  }

  private getAutoRate(): number {
    const droneBase = this.save.droneLevel * 1.5;
    return Number((droneBase + this.getCrystalRateBonus()).toFixed(1));
  }

  private getScanCost(): number {
    return 25 + Math.min(200, this.save.scans * 8);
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

  private persist(): void {
    writeGameSave(GAME_ID, SAVE_VERSION, this.save);
  }

  private createBackground(): void {
    for (let i = 0; i < 36; i++) {
      this.add.circle(
        Phaser.Math.Between(14, GAME_WIDTH - 14),
        Phaser.Math.Between(20, GAME_HEIGHT - 20),
        Phaser.Math.Between(1, 2),
        0x334155,
        Phaser.Math.FloatBetween(0.3, 0.85),
      );
    }

    this.add
      .circle(GAME_WIDTH / 2, 330, 118)
      .setStrokeStyle(1, 0x1e293b, 0.9);
    this.add
      .circle(GAME_WIDTH / 2, 330, 86)
      .setStrokeStyle(1, 0x38bdf8, 0.25);
  }

  private createCore(): void {
    const halo = this.add.circle(0, 0, 74, 0x38bdf8, 0.14);
    this.coreDiamond = this.add.polygon(
      0,
      0,
      [0, -56, 46, 0, 0, 56, -46, 0],
      0x38bdf8,
      0.92,
    );
    this.coreDiamond.setStrokeStyle(3, 0xe0f2fe);

    const inner = this.add.polygon(
      0,
      0,
      [0, -28, 22, 0, 0, 28, -22, 0],
      0xffffff,
      0.55,
    );

    const tapLabel = this.add
      .text(0, 82, 'TAP CORE TO MINE', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#94a3b8',
      })
      .setOrigin(0.5);

    this.coreGraphics = this.add
      .container(GAME_WIDTH / 2, 330, [halo, this.coreDiamond, inner, tapLabel])
      .setDepth(6);

    const hitZone = this.add
      .circle(GAME_WIDTH / 2, 330, 88, 0xffffff, 0.001)
      .setDepth(8)
      .setInteractive({ useHandCursor: true });

    hitZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.mineTap(pointer.x, pointer.y);
    });

    this.input.keyboard?.on('keydown-SPACE', () => {
      this.mineTap(GAME_WIDTH / 2, 330);
    });
  }

  private rebuildDrones(): void {
    for (const d of this.orbitDrones) {
      d.destroy();
    }
    this.orbitDrones = [];
    const visualCount = Math.min(8, this.save.droneLevel);
    for (let i = 0; i < visualCount; i++) {
      const drone = this.add
        .circle(GAME_WIDTH / 2, 330, 5, 0x34d399)
        .setStrokeStyle(2, 0xa7f3d0)
        .setDepth(7);
      this.orbitDrones.push(drone);
    }
  }

  private createHud(): void {
    this.add
      .text(GAME_WIDTH / 2, 42, 'STAR FORGE', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '20px',
        fontStyle: 'bold',
        color: '#38bdf8',
      })
      .setOrigin(0.5);

    this.energyText = this.add
      .text(GAME_WIDTH / 2, 74, '⚡ 0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '36px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    this.rateText = this.add
      .text(GAME_WIDTH / 2, 114, '自動稼働 +0.0/s  |  採掘力 +4', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        color: '#34d399',
      })
      .setOrigin(0.5);

    this.dexText = this.add
      .text(GAME_WIDTH / 2, 138, '図鑑: 0 / 12  (自動保存 ON)', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#fbbf24',
      })
      .setOrigin(0.5);

    this.lastDropText = this.add
      .text(GAME_WIDTH / 2, 456, 'スキャンで未知のクリスタルを発掘しよう！', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#cbd5e1',
        align: 'center',
      })
      .setOrigin(0.5);

    this.muteButton = this.add
      .text(GAME_WIDTH - 24, 30, '🔊', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '20px',
      })
      .setOrigin(1, 0)
      .setDepth(20)
      .setInteractive({ useHandCursor: true });

    this.muteButton.on('pointerdown', () => {
      const muted = this.soundEngine.toggleMute();
      this.muteButton.setText(muted ? '🔇' : '🔊');
    });
  }

  private createActionButtons(): void {
    // 1. 発掘スキャン（ガチャ・収集）
    this.scanCostText = this.makeButton(
      GAME_WIDTH / 2,
      526,
      GAME_WIDTH - 48,
      62,
      0xa855f7,
      '🔮 クリスタル発掘スキャン',
      '',
      () => this.scanCrystal(),
    );

    // 2. 自動ドローン強化 & 採掘力強化（横並び）
    const halfW = (GAME_WIDTH - 60) / 2;
    this.droneCostText = this.makeButton(
      24 + halfW / 2,
      608,
      halfW,
      64,
      0x0ea5e9,
      '🤖 自動ドローン',
      '',
      () => this.upgradeDrone(),
    );

    this.tapCostText = this.makeButton(
      GAME_WIDTH - 24 - halfW / 2,
      608,
      halfW,
      64,
      0x10b981,
      '⛏ 採掘パワー',
      '',
      () => this.upgradeTap(),
    );

    // 3. 図鑑を見る & シェア（横並び）
    this.makeButton(
      24 + halfW / 2,
      690,
      halfW,
      54,
      0x334155,
      '📖 クリスタル図鑑',
      'コレクション確認',
      () => this.openDexModal(),
    );

    this.makeButton(
      GAME_WIDTH - 24 - halfW / 2,
      690,
      halfW,
      54,
      0x334155,
      '📤 成果をシェア',
      '図鑑達成率を共有',
      () => this.openShare(),
    );

    // 保存リセット（控えめなテキストリンク）
    const resetBtn = this.add
      .text(GAME_WIDTH / 2, 756, 'セーブデータを初期化', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        color: '#64748b',
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });

    resetBtn.on('pointerdown', () => {
      clearGameSave(GAME_ID);
      this.save = structuredClone(DEFAULT_SAVE);
      this.persist();
      this.rebuildDrones();
      this.lastDropText.setText('セーブデータを初期化しました');
      this.syncUiAndState();
    });
  }

  private makeButton(
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
    title: string,
    sub: string,
    onClick: () => void,
  ): Phaser.GameObjects.Text {
    const bg = this.add
      .rectangle(x, y, w, h, color, 0.9)
      .setStrokeStyle(2, 0xf8fafc, 0.25)
      .setInteractive({ useHandCursor: true });

    this.add
      .text(x, y - 10, title, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    const subText = this.add
      .text(x, y + 12, sub, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        color: '#e2e8f0',
      })
      .setOrigin(0.5);

    bg.on('pointerdown', () => {
      this.soundEngine.unlock();
      bg.setScale(0.96);
      this.tweens.add({ targets: bg, scale: 1, duration: 100 });
      onClick();
    });

    return subText;
  }

  private mineTap(x: number, y: number): void {
    this.soundEngine.unlock();
    const gain = this.getTapPower();
    this.save.energy += gain;
    this.save.totalEnergy += gain;

    this.soundEngine.playFlip(Math.random() > 0.5);
    this.coreGraphics.setScale(1.1);
    this.tweens.add({
      targets: this.coreGraphics,
      scale: 1,
      duration: 110,
      ease: 'Quad.easeOut',
    });
    spawnBurst(this, x, y, 0x38bdf8, 8, [60, 170]);
    spawnFloatingText(this, x, y - 18, `+${gain}`, '#38bdf8', '16px');

    this.persist();
    this.syncUiAndState();
  }

  private rollCrystal(): CrystalSpec {
    const totalWeight = CRYSTALS.reduce((acc, c) => acc + c.weight, 0);
    let r = Math.random() * totalWeight;
    for (const c of CRYSTALS) {
      r -= c.weight;
      if (r <= 0) return c;
    }
    return CRYSTALS[0];
  }

  private scanCrystal(): void {
    const cost = this.getScanCost();
    if (this.save.energy < cost) {
      this.soundEngine.playLand();
      spawnFloatingText(this, GAME_WIDTH / 2, 488, `エネルギー不足 (あと${Math.ceil(cost - this.save.energy)})`, '#f87171', '14px');
      return;
    }

    this.save.energy -= cost;
    this.save.scans += 1;

    const drop = this.rollCrystal();
    const prevCount = this.save.collection[drop.id] ?? 0;
    this.save.collection[drop.id] = prevCount + 1;
    const isNew = prevCount === 0;

    this.coreDiamond.setFillStyle(drop.color, 0.95);
    spawnBurst(this, GAME_WIDTH / 2, 330, drop.color, isNew ? 28 : 16, [90, 280]);
    spawnShockwave(this, GAME_WIDTH / 2, 330, drop.color, isNew ? 92 : 60);

    if (isNew) {
      this.soundEngine.playClear();
      spawnFloatingText(this, GAME_WIDTH / 2, 240, `NEW! ${drop.name}`, RARITY_COLOR[drop.rarity], '20px');
      this.lastDropText.setText(`✨ 新発見 [${drop.rarity}] ${drop.name} (+${drop.rateBonus}/s)`);
      this.lastDropText.setColor(RARITY_COLOR[drop.rarity]);
    } else {
      this.soundEngine.playNearMiss(prevCount + 1);
      this.lastDropText.setText(`[${drop.rarity}] ${drop.name} Lv.${prevCount + 1} に強化！`);
      this.lastDropText.setColor('#e2e8f0');
    }

    this.persist();
    this.syncUiAndState();
  }

  private upgradeDrone(): void {
    const cost = this.getDroneCost();
    if (this.save.energy < cost) {
      this.soundEngine.playLand();
      return;
    }
    this.save.energy -= cost;
    this.save.droneLevel += 1;
    this.soundEngine.playPhaseUp();
    this.rebuildDrones();
    spawnFloatingText(this, GAME_WIDTH / 2, 570, `ドローン Lv.${this.save.droneLevel}!`, '#38bdf8', '16px');
    this.persist();
    this.syncUiAndState();
  }

  private upgradeTap(): void {
    const cost = this.getTapCost();
    if (this.save.energy < cost) {
      this.soundEngine.playLand();
      return;
    }
    this.save.energy -= cost;
    this.save.tapLevel += 1;
    this.soundEngine.playPhaseUp();
    spawnFloatingText(this, GAME_WIDTH / 2, 570, `採掘力 +${this.getTapPower()}!`, '#34d399', '16px');
    this.persist();
    this.syncUiAndState();
  }

  private openShare(): void {
    const count = this.getDiscoveredCount();
    showShareOverlay({
      gameId: GAME_ID,
      gameTitle: 'STAR FORGE',
      score: Math.floor(this.save.totalEnergy),
      cleared: count === CRYSTALS.length,
      extraText: `図鑑 ${count}/${CRYSTALS.length} ・自動稼働 +${this.getAutoRate()}/s`,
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
      return `
        <div class="dex-item ${owned ? 'dex-owned' : 'dex-locked'}" style="--dex-color: ${c.hex}">
          <div class="dex-dot"></div>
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

    modal.querySelector('#dex-close-btn')?.addEventListener('click', () => {
      this.closeDexModal();
    });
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

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 100) / 1000;
    const rate = this.getAutoRate();

    // 自動稼働で毎フレームエネルギーが貯まる
    if (rate > 0) {
      const gain = rate * dt;
      this.save.energy += gain;
      this.save.totalEnergy += gain;
    }

    // ドローン周回アニメーション
    this.orbitAngle += dt * 1.4;
    this.orbitDrones.forEach((drone, idx) => {
      const a = this.orbitAngle + (idx / this.orbitDrones.length) * Math.PI * 2;
      drone.setPosition(
        GAME_WIDTH / 2 + Math.cos(a) * 116,
        330 + Math.sin(a) * 116,
      );
    });

    // 2秒ごとに自動保存
    this.autoSaveAccMs += delta;
    if (this.autoSaveAccMs >= 2000) {
      this.autoSaveAccMs = 0;
      this.persist();
    }

    this.syncUiAndState();
  }

  private syncUiAndState(): void {
    const discovered = this.getDiscoveredCount();
    this.energyText.setText(`⚡ ${Math.floor(this.save.energy).toLocaleString()}`);
    this.rateText.setText(`自動稼働 +${this.getAutoRate()}/s  |  採掘力 +${this.getTapPower()}`);
    this.dexText.setText(`図鑑: ${discovered} / ${CRYSTALS.length}  (自動保存 ON)`);
    this.scanCostText.setText(`必要: ⚡${this.getScanCost()} (累計${this.save.scans}回)`);
    this.droneCostText.setText(`Lv.${this.save.droneLevel} → 次: ⚡${this.getDroneCost()}`);
    this.tapCostText.setText(`Lv.${this.save.tapLevel} → 次: ⚡${this.getTapCost()}`);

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
        discoveredCount: discovered,
        totalSpecies: CRYSTALS.length,
      },
    });
  }
}
