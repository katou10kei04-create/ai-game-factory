import Phaser from 'phaser';
import { GAME_WIDTH, isTestMode } from '../core/config';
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

const GAME_ID = 'deep-catch-collect';
const SAVE_VERSION = 1;

const SEA_TOP = 152;
const SEA_BOTTOM = 548;

type Rarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGEND';

interface SeaCreatureSpec {
  id: string;
  name: string;
  depth: 1 | 2 | 3 | 4;
  rarity: Rarity;
  color: number;
  hex: string;
  catchPearl: number;
  tankRate: number;
  speed: number;
  size: number;
}

const CREATURES: SeaCreatureSpec[] = [
  // DEPTH 1: 浅海
  { id: 'jelly', name: 'ミズクラゲ', depth: 1, rarity: 'COMMON', color: 0x7dd3fc, hex: '#7dd3fc', catchPearl: 8, tankRate: 0.6, speed: 46, size: 15 },
  { id: 'lantern', name: 'ハダカイワシ', depth: 1, rarity: 'COMMON', color: 0x38bdf8, hex: '#38bdf8', catchPearl: 10, tankRate: 0.8, speed: 78, size: 13 },
  { id: 'nautilus', name: 'オウムガイ', depth: 1, rarity: 'RARE', color: 0xfdba74, hex: '#fdba74', catchPearl: 18, tankRate: 1.5, speed: 58, size: 17 },
  // DEPTH 2: 中深層
  { id: 'clione', name: 'クリオネ', depth: 2, rarity: 'COMMON', color: 0xf472b6, hex: '#f472b6', catchPearl: 18, tankRate: 1.4, speed: 62, size: 14 },
  { id: 'angler', name: 'チョウチンアンコウ', depth: 2, rarity: 'RARE', color: 0xfacc15, hex: '#facc15', catchPearl: 28, tankRate: 2.4, speed: 66, size: 18 },
  { id: 'vampire', name: 'コウモリダコ', depth: 2, rarity: 'RARE', color: 0xf43f5e, hex: '#f43f5e', catchPearl: 34, tankRate: 3.0, speed: 84, size: 16 },
  // DEPTH 3: 深海
  { id: 'dumbo', name: 'メンダコ', depth: 3, rarity: 'RARE', color: 0xfb923c, hex: '#fb923c', catchPearl: 45, tankRate: 4.0, speed: 72, size: 16 },
  { id: 'coelacanth', name: 'シーラカンス', depth: 3, rarity: 'EPIC', color: 0x34d399, hex: '#34d399', catchPearl: 65, tankRate: 6.2, speed: 88, size: 21 },
  { id: 'oarfish', name: 'リュウグウノツカイ', depth: 3, rarity: 'EPIC', color: 0xe879f9, hex: '#e879f9', catchPearl: 85, tankRate: 8.5, speed: 112, size: 22 },
  // DEPTH 4: 超深海
  { id: 'giant_squid', name: 'ダイオウイカ', depth: 4, rarity: 'EPIC', color: 0xc084fc, hex: '#c084fc', catchPearl: 110, tankRate: 11.0, speed: 118, size: 22 },
  { id: 'golden_clione', name: '黄金クリオネ', depth: 4, rarity: 'LEGEND', color: 0xfef08a, hex: '#fef08a', catchPearl: 180, tankRate: 18.0, speed: 136, size: 15 },
  { id: 'leviathan', name: '深淵リヴァイアサン', depth: 4, rarity: 'LEGEND', color: 0x2dd4bf, hex: '#2dd4bf', catchPearl: 260, tankRate: 26.0, speed: 148, size: 24 },
];

const DEPTH_INFO: Record<1 | 2 | 3 | 4, { name: string; bg: string; unlockCost: number }> = {
  1: { name: 'DEPTH 1: 浅海 (200m)', bg: '#081b2e', unlockCost: 0 },
  2: { name: 'DEPTH 2: 中深層 (1,000m)', bg: '#091529', unlockCost: 80 },
  3: { name: 'DEPTH 3: 深海 (4,000m)', bg: '#0d1026', unlockCost: 260 },
  4: { name: 'DEPTH 4: 超深海 (10,000m)', bg: '#120a21', unlockCost: 700 },
};

interface SwimmingCreature {
  spec: SeaCreatureSpec;
  container: Phaser.GameObjects.Container;
  vx: number;
  baseY: number;
  phaseOffset: number;
}

interface DeepCatchSave {
  pearls: number;
  totalPearls: number;
  maxDepth: 1 | 2 | 3 | 4;
  currentDepth: 1 | 2 | 3 | 4;
  netLevel: number;
  totalCatches: number;
  collection: Record<string, number>;
}

const DEFAULT_SAVE: DeepCatchSave = {
  pearls: 0,
  totalPearls: 0,
  maxDepth: 1,
  currentDepth: 1,
  netLevel: 1,
  totalCatches: 0,
  collection: {},
};

const RARITY_COLOR: Record<Rarity, string> = {
  COMMON: '#7dd3fc',
  RARE: '#fbbf24',
  EPIC: '#e879f9',
  LEGEND: '#fef08a',
};

/**
 * #04 DEEP CATCH — 深海生物の捕獲・アクアリウム自動稼働・12種図鑑（自動保存＆オフライン稼働対応）
 */
export class DeepCatchScene extends Phaser.Scene {
  private readonly telemetry = new TelemetryClient(GAME_ID);
  private readonly soundEngine = new SoundEngine();
  private readonly testMode = isTestMode();

  private save: DeepCatchSave = structuredClone(DEFAULT_SAVE);
  private sessionStartMs = 0;
  private autoSaveAccMs = 0;

  private swimmers: SwimmingCreature[] = [];
  private bubbles: Phaser.GameObjects.Arc[] = [];
  private seaBackdrop!: Phaser.GameObjects.Rectangle;

  private pearlText!: Phaser.GameObjects.Text;
  private rateText!: Phaser.GameObjects.Text;
  private dexText!: Phaser.GameObjects.Text;
  private depthLabel!: Phaser.GameObjects.Text;
  private depthBtnSub!: Phaser.GameObjects.Text;
  private netBtnSub!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private muteButton!: Phaser.GameObjects.Text;

  private dexModal?: HTMLDivElement;
  private unbindAbandon?: () => void;

  constructor() {
    super('DeepCatchScene');
  }

  create(): void {
    ensureCommonTextures(this);
    this.cameras.main.setBackgroundColor('#071120');
    this.sessionStartMs = this.time.now;

    const loaded = loadGameSave<DeepCatchSave>(GAME_ID, SAVE_VERSION, DEFAULT_SAVE);
    this.save = loaded.data;

    // オフライン稼働分のパールを回収
    const offlineSec = getOfflineSeconds(loaded.savedAt);
    const rate = this.getTankRate();
    let offlineBanner = '';
    if (offlineSec > 0 && rate > 0) {
      const gained = Math.floor(offlineSec * rate);
      if (gained > 0) {
        this.save.pearls += gained;
        this.save.totalPearls += gained;
        offlineBanner = `水槽オフライン稼働 (${offlineSec}s) で +${gained} パール！`;
        this.persist();
      }
    }

    this.createSeaArena();
    this.createHud();
    this.createControls();
    this.populateSwimmers();

    if (offlineBanner) {
      spawnFloatingText(this, GAME_WIDTH / 2, 200, offlineBanner, '#34d399', '14px');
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
        score: Math.floor(this.save.totalPearls),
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

    this.syncUiAndState();
  }

  private getNetRadius(): number {
    return 44 + (this.save.netLevel - 1) * 10;
  }

  private getNetUpgradeCost(): number {
    return Math.round(35 * Math.pow(1.6, this.save.netLevel - 1));
  }

  private getTankRate(): number {
    let sum = 0.5; // 基本水槽稼働
    for (const c of CREATURES) {
      const count = this.save.collection[c.id] ?? 0;
      if (count > 0) {
        sum += c.tankRate * (1 + (count - 1) * 0.25);
      }
    }
    return Number(sum.toFixed(1));
  }

  private getDiscoveredCount(): number {
    return CREATURES.filter((c) => (this.save.collection[c.id] ?? 0) > 0).length;
  }

  private persist(): void {
    writeGameSave(GAME_ID, SAVE_VERSION, this.save);
  }

  private createSeaArena(): void {
    const seaH = SEA_BOTTOM - SEA_TOP;
    this.seaBackdrop = this.add
      .rectangle(
        GAME_WIDTH / 2,
        SEA_TOP + seaH / 2,
        GAME_WIDTH - 24,
        seaH,
        Phaser.Display.Color.HexStringToColor(DEPTH_INFO[this.save.currentDepth].bg).color,
      )
      .setStrokeStyle(2, 0x1e3a5f, 0.9)
      .setDepth(1)
      .setInteractive({ useHandCursor: true });

    this.seaBackdrop.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.castNet(pointer.x, pointer.y);
    });

    // 深海の気泡パーティクル
    for (let i = 0; i < 16; i++) {
      const b = this.add
        .circle(
          Phaser.Math.Between(24, GAME_WIDTH - 24),
          Phaser.Math.Between(SEA_TOP + 12, SEA_BOTTOM - 12),
          Phaser.Math.Between(2, 4),
          0x7dd3fc,
          0.25,
        )
        .setDepth(2);
      this.bubbles.push(b);
    }

    // Space キーでも中央付近の生物を狙ってネットを張れる（キーボード＆AIテスト向け）
    this.input.keyboard?.on('keydown-SPACE', () => {
      const target = this.swimmers[0];
      if (target) {
        this.castNet(target.container.x, target.container.y);
      } else {
        this.castNet(GAME_WIDTH / 2, (SEA_TOP + SEA_BOTTOM) / 2);
      }
    });
  }

  private createHud(): void {
    this.add
      .text(GAME_WIDTH / 2, 34, 'DEEP CATCH', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#2dd4bf',
      })
      .setOrigin(0.5);

    this.pearlText = this.add
      .text(GAME_WIDTH / 2, 64, '🫧 0', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '32px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    this.rateText = this.add
      .text(GAME_WIDTH / 2, 98, '水槽稼働 +0.5/s  |  ネット半径 44px', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        color: '#34d399',
      })
      .setOrigin(0.5);

    this.dexText = this.add
      .text(GAME_WIDTH / 2, 118, '図鑑: 0 / 12  (自動保存 ON)', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#fbbf24',
      })
      .setOrigin(0.5);

    this.depthLabel = this.add
      .text(GAME_WIDTH / 2, 138, DEPTH_INFO[this.save.currentDepth].name, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#7dd3fc',
      })
      .setOrigin(0.5);

    this.statusText = this.add
      .text(GAME_WIDTH / 2, 572, '泳ぐ深海生物をタップで光ネット捕獲！', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#cbd5e1',
      })
      .setOrigin(0.5);

    this.muteButton = this.add
      .text(GAME_WIDTH - 22, 26, '🔊', {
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

  private createControls(): void {
    const halfW = (GAME_WIDTH - 52) / 2;

    this.depthBtnSub = this.makeButton(
      20 + halfW / 2,
      628,
      halfW,
      62,
      0x0284c7,
      '🌊 深度解放 / 移動',
      '',
      () => this.advanceOrCycleDepth(),
    );

    this.netBtnSub = this.makeButton(
      GAME_WIDTH - 20 - halfW / 2,
      628,
      halfW,
      62,
      0x0d9488,
      '🕸 ソナー網を強化',
      '',
      () => this.upgradeNet(),
    );

    this.makeButton(
      20 + halfW / 2,
      704,
      halfW,
      54,
      0x334155,
      '📖 深海生物図鑑',
      '水槽コレクション',
      () => this.openDexModal(),
    );

    this.makeButton(
      GAME_WIDTH - 20 - halfW / 2,
      704,
      halfW,
      54,
      0x334155,
      '📤 成果をシェア',
      '図鑑達成率を共有',
      () => this.openShare(),
    );

    const resetBtn = this.add
      .text(GAME_WIDTH / 2, 766, 'セーブデータを初期化', {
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
      this.applyDepthVisuals();
      this.populateSwimmers();
      this.statusText.setText('セーブデータを初期化しました');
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
      .rectangle(x, y, w, h, color, 0.92)
      .setStrokeStyle(2, 0xf8fafc, 0.22)
      .setInteractive({ useHandCursor: true });

    this.add
      .text(x, y - 10, title, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    const subText = this.add
      .text(x, y + 12, sub, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '11px',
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

  private applyDepthVisuals(): void {
    const info = DEPTH_INFO[this.save.currentDepth];
    this.seaBackdrop.setFillStyle(
      Phaser.Display.Color.HexStringToColor(info.bg).color,
    );
    this.depthLabel.setText(info.name);
  }

  private pickSpeciesForCurrentDepth(): SeaCreatureSpec {
    const pool = CREATURES.filter((c) => c.depth <= this.save.currentDepth);
    // 現在の深度の固有種が出やすいように重み付け
    const weighted = pool.map((c) => {
      const depthBoost = c.depth === this.save.currentDepth ? 3 : 1;
      const rarityWeight =
        c.rarity === 'COMMON'
          ? 12
          : c.rarity === 'RARE'
            ? 6
            : c.rarity === 'EPIC'
              ? 3
              : 1.4;
      return { spec: c, w: depthBoost * rarityWeight };
    });
    const total = weighted.reduce((a, b) => a + b.w, 0);
    let r = Math.random() * total;
    for (const item of weighted) {
      r -= item.w;
      if (r <= 0) return item.spec;
    }
    return weighted[0].spec;
  }

  private populateSwimmers(): void {
    for (const s of this.swimmers) {
      s.container.destroy();
    }
    this.swimmers = [];
    for (let i = 0; i < 6; i++) {
      this.spawnSwimmer(Phaser.Math.Between(56, GAME_WIDTH - 56));
    }
  }

  private spawnSwimmer(initialX?: number): void {
    const spec = this.pickSpeciesForCurrentDepth();
    const goRight = Math.random() > 0.5;
    const x = initialX ?? (goRight ? 36 : GAME_WIDTH - 36);
    const y = Phaser.Math.Between(SEA_TOP + 34, SEA_BOTTOM - 34);

    // プロシージャル発光生物スプライト（オーラ＋本体＋尾びれ＋目）
    const aura = this.add.circle(0, 0, spec.size + 6, spec.color, 0.22);
    const body = this.add.ellipse(0, 0, spec.size * 1.6, spec.size, spec.color, 0.95);
    const tail = this.add.triangle(
      goRight ? -spec.size * 0.95 : spec.size * 0.95,
      0,
      0,
      -spec.size * 0.45,
      0,
      spec.size * 0.45,
      goRight ? -spec.size * 0.6 : spec.size * 0.6,
      0,
      spec.color,
      0.8,
    );
    const eye = this.add.circle(
      goRight ? spec.size * 0.35 : -spec.size * 0.35,
      -spec.size * 0.12,
      2.5,
      0xffffff,
    );

    const container = this.add
      .container(x, y, [aura, tail, body, eye])
      .setDepth(5);

    this.swimmers.push({
      spec,
      container,
      vx: (goRight ? 1 : -1) * spec.speed,
      baseY: y,
      phaseOffset: Math.random() * Math.PI * 2,
    });
  }

  private castNet(x: number, y: number): void {
    this.soundEngine.unlock();
    const radius = this.getNetRadius();
    spawnShockwave(this, x, y, 0x2dd4bf, radius);

    const caught: SwimmingCreature[] = [];
    for (let i = this.swimmers.length - 1; i >= 0; i--) {
      const s = this.swimmers[i];
      const dist = Phaser.Math.Distance.Between(x, y, s.container.x, s.container.y);
      if (dist <= radius + s.spec.size * 0.5) {
        caught.push(s);
        s.container.destroy();
        this.swimmers.splice(i, 1);
      }
    }

    if (caught.length === 0) {
      this.soundEngine.playLand();
      return;
    }

    let newDiscoveryName = '';
    let totalGain = 0;

    for (const item of caught) {
      const spec = item.spec;
      const prev = this.save.collection[spec.id] ?? 0;
      this.save.collection[spec.id] = prev + 1;
      this.save.totalCatches += 1;
      totalGain += spec.catchPearl;

      spawnBurst(this, item.container.x, item.container.y, spec.color, prev === 0 ? 22 : 12, [70, 220]);
      if (prev === 0) {
        newDiscoveryName = spec.name;
      }
      this.spawnSwimmer();
    }

    // 同時捕獲ボーナス
    if (caught.length >= 2) {
      totalGain = Math.round(totalGain * 1.5);
    }

    this.save.pearls += totalGain;
    this.save.totalPearls += totalGain;

    if (newDiscoveryName) {
      this.soundEngine.playClear();
      spawnFloatingText(this, x, y - 24, `NEW! ${newDiscoveryName} +${totalGain}`, '#fef08a', '17px');
      this.statusText.setText(`✨ 新種発見！ ${newDiscoveryName} を水槽に追加！`);
      this.statusText.setColor('#fef08a');
    } else {
      this.soundEngine.playNearMiss(caught.length);
      const label = caught.length >= 2 ? `MULTI CATCH x${caught.length}! +${totalGain}` : `${caught[0].spec.name} +${totalGain}`;
      spawnFloatingText(this, x, y - 20, label, '#2dd4bf', '15px');
      this.statusText.setText(`${caught[0].spec.name} を捕獲 (+${totalGain} パール)`);
      this.statusText.setColor('#cbd5e1');
    }

    this.persist();
    this.syncUiAndState();
  }

  private advanceOrCycleDepth(): void {
    // 次の深度が未解放で、パールが足りていれば解放！
    if (this.save.maxDepth < 4) {
      const nextDepth = (this.save.maxDepth + 1) as 2 | 3 | 4;
      const cost = DEPTH_INFO[nextDepth].unlockCost;
      if (this.save.pearls >= cost) {
        this.save.pearls -= cost;
        this.save.maxDepth = nextDepth;
        this.save.currentDepth = nextDepth;
        this.soundEngine.playClear();
        this.applyDepthVisuals();
        this.populateSwimmers();
        spawnFloatingText(this, GAME_WIDTH / 2, 260, `DEPTH ${nextDepth} 解放！`, '#38bdf8', '22px');
        this.persist();
        this.syncUiAndState();
        return;
      }
    }

    // 解放済みの深度を切り替え
    if (this.save.maxDepth > 1) {
      const next = ((this.save.currentDepth % this.save.maxDepth) + 1) as 1 | 2 | 3 | 4;
      this.save.currentDepth = next;
      this.soundEngine.playPhaseUp();
      this.applyDepthVisuals();
      this.populateSwimmers();
      this.persist();
      this.syncUiAndState();
    } else {
      this.soundEngine.playLand();
      spawnFloatingText(this, GAME_WIDTH / 2, 560, `DEPTH 2 解放には 🫧${DEPTH_INFO[2].unlockCost} 必要`, '#f87171', '13px');
    }
  }

  private upgradeNet(): void {
    const cost = this.getNetUpgradeCost();
    if (this.save.pearls < cost) {
      this.soundEngine.playLand();
      return;
    }
    this.save.pearls -= cost;
    this.save.netLevel += 1;
    this.soundEngine.playPhaseUp();
    spawnFloatingText(this, GAME_WIDTH / 2, 560, `ソナー網 半径 ${this.getNetRadius()}px!`, '#2dd4bf', '16px');
    this.persist();
    this.syncUiAndState();
  }

  private openShare(): void {
    const count = this.getDiscoveredCount();
    showShareOverlay({
      gameId: GAME_ID,
      gameTitle: 'DEEP CATCH',
      score: Math.floor(this.save.totalPearls),
      cleared: count === CREATURES.length,
      extraText: `深海図鑑 ${count}/${CREATURES.length} ・DEPTH ${this.save.maxDepth}`,
      onShareClick: (channel) => {
        this.telemetry.track('share_click', {
          channel,
          discoveredCount: count,
          maxDepth: this.save.maxDepth,
        });
      },
    });
  }

  private openDexModal(): void {
    this.closeDexModal();
    const modal = document.createElement('div');
    modal.className = 'dex-modal-backdrop';
    modal.addEventListener('pointerdown', (e) => e.stopPropagation());

    const cards = CREATURES.map((c) => {
      const count = this.save.collection[c.id] ?? 0;
      const owned = count > 0;
      return `
        <div class="dex-item ${owned ? 'dex-owned' : 'dex-locked'}" style="--dex-color: ${c.hex}">
          <div class="dex-dot"></div>
          <div class="dex-rarity">D${c.depth} · ${c.rarity}</div>
          <div class="dex-name">${owned ? c.name : '???'}</div>
          <div class="dex-meta">${owned ? `${count}匹 (+${(c.tankRate * (1 + (count - 1) * 0.25)).toFixed(1)}/s)` : '未捕獲'}</div>
        </div>
      `;
    }).join('');

    modal.innerHTML = `
      <div class="dex-modal">
        <div class="dex-head">
          <h3>📖 深海生物図鑑 (${this.getDiscoveredCount()} / ${CREATURES.length})</h3>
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

  update(time: number, delta: number): void {
    const dt = Math.min(delta, 100) / 1000;

    // 水槽の自動稼働でパールが増える
    const rate = this.getTankRate();
    this.save.pearls += rate * dt;
    this.save.totalPearls += rate * dt;

    // 気泡上昇
    for (const b of this.bubbles) {
      b.y -= 24 * dt;
      if (b.y < SEA_TOP + 8) {
        b.y = SEA_BOTTOM - 8;
        b.x = Phaser.Math.Between(24, GAME_WIDTH - 24);
      }
    }

    // 深海生物の遊泳
    for (const s of this.swimmers) {
      s.container.x += s.vx * dt;
      s.container.y = s.baseY + Math.sin(time / 420 + s.phaseOffset) * 14;

      if (s.container.x < 28 && s.vx < 0) {
        s.vx = Math.abs(s.vx);
        s.container.scaleX = -1;
      } else if (s.container.x > GAME_WIDTH - 28 && s.vx > 0) {
        s.vx = -Math.abs(s.vx);
        s.container.scaleX = -1;
      }
    }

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
    this.pearlText.setText(`🫧 ${Math.floor(this.save.pearls).toLocaleString()}`);
    this.rateText.setText(`水槽稼働 +${this.getTankRate()}/s  |  ネット半径 ${this.getNetRadius()}px`);
    this.dexText.setText(`図鑑: ${discovered} / ${CREATURES.length}  (自動保存 ON)`);

    if (this.save.maxDepth < 4) {
      const next = (this.save.maxDepth + 1) as 2 | 3 | 4;
      this.depthBtnSub.setText(`次D${next}解放: 🫧${DEPTH_INFO[next].unlockCost}`);
    } else {
      this.depthBtnSub.setText(`現在 D${this.save.currentDepth} (切替可)`);
    }

    this.netBtnSub.setText(`Lv.${this.save.netLevel} → 次: 🫧${this.getNetUpgradeCost()}`);

    publishGameState({
      gameId: GAME_ID,
      phase: 'playing',
      score: Math.floor(this.save.totalPearls),
      bestScore: Math.floor(this.save.totalPearls),
      elapsedMs: Math.round(this.time.now - this.sessionStartMs),
      remainingMs: 0,
      retryCount: 0,
      isTestMode: this.testMode,
      custom: {
        pearls: Math.floor(this.save.pearls),
        totalPearls: Math.floor(this.save.totalPearls),
        tankRate: this.getTankRate(),
        maxDepth: this.save.maxDepth,
        currentDepth: this.save.currentDepth,
        totalCatches: this.save.totalCatches,
        discoveredCount: discovered,
        totalSpecies: CREATURES.length,
        rarityColorSample: RARITY_COLOR.LEGEND,
      },
    });
  }
}
