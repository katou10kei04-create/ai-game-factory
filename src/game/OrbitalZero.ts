import { isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { getOptions, triggerHaptic } from '../core/options';
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import { loadGameSave, writeGameSave } from '../core/storage';
import { TelemetryClient } from '../core/telemetry';

const GAME_ID = 'orbital-zero-story';
const SAVE_VERSION = 1;

interface StoryStats {
  o2: number;
  power: number;
  trust: number;
  hasSecretKey: boolean;
}

interface StoryChoice {
  label: string;
  hint: string;
  nextId: string;
  effect?: (s: StoryStats) => void;
  condition?: (s: StoryStats) => boolean;
}

interface EndingSpec {
  id: string;
  code: string;
  rank: 'TRUE' | 'SECRET' | 'GOOD' | 'NORMAL' | 'BAD';
  title: string;
  epilogue: string;
  bonusScore: number;
}

interface StoryNode {
  id: string;
  chapter: string;
  speaker: string;
  speakerTone?: 'ai' | 'narration' | 'system';
  text: string;
  choices?: StoryChoice[];
  resolveEnding?: (s: StoryStats) => string;
}

const ENDINGS: Record<string, EndingSpec> = {
  true_return: {
    id: 'true_return',
    code: 'END 01',
    rank: 'TRUE',
    title: '蒼い地球への帰還',
    epilogue:
      'ルミナが最後の電力で軌道計算を完遂し、脱出ポッドは黄金の光を纏って大気圏を突破した。通信機から微かな声——「また、星の下で」。',
    bonusScore: 2500,
  },
  secret_protocol: {
    id: 'secret_protocol',
    code: 'END 02',
    rank: 'SECRET',
    title: 'ルミナ・プロトコル',
    epilogue:
      '隠しログ『ZERO』を開いた瞬間、ステーションの真の目的が明かされた。あなたは地球へ戻らず、AIと共に太陽系外縁を見守る新たな観測者となった。',
    bonusScore: 3000,
  },
  good_coexist: {
    id: 'good_coexist',
    code: 'END 03',
    rank: 'GOOD',
    title: '静かなる共生',
    epilogue:
      '脱出ではなく生命維持の最適化を選んだ二人。救助船が到着するその日まで、展望デッキから眺める青い地球は不思議と温かかった。',
    bonusScore: 1800,
  },
  normal_solo: {
    id: 'normal_solo',
    code: 'END 04',
    rank: 'NORMAL',
    title: '単独緊急脱出',
    epilogue:
      'AIコアを切り離し、手動操縦で辛うじて地球へ帰還した。助かったはずなのに、夜空を見上げるたび、沈黙したステーションのことが頭をよぎる。',
    bonusScore: 1200,
  },
  bad_silence: {
    id: 'bad_silence',
    code: 'END 05',
    rank: 'BAD',
    title: '星屑の静寂',
    epilogue:
      '警告ランプがゆっくりと消え、静寂が展望デッキを満たす。窓の外には息を呑むほど蒼い地球が、ただ静かに回り続けていた。',
    bonusScore: 400,
  },
};

const STORY_NODES: Record<string, StoryNode> = {
  n1: {
    id: 'n1',
    chapter: 'PROLOGUE — 軌道ステーション「アストレア」',
    speaker: 'AI ルミナ',
    speakerTone: 'ai',
    text: '「おはようございます、指揮官。太陽フレアの直撃から14時間が経過しました。現在、酸素残量と電力が危険域です。……私を、まだ信じていただけますか？」',
    choices: [
      {
        label: '「もちろんだ。状況を共有してくれ」',
        hint: '信頼度 +25',
        nextId: 'n2',
        effect: (s) => {
          s.trust += 25;
        },
      },
      {
        label: '「まずは手動でシステムログを確認する」',
        hint: '電力 -10 / 隠し鍵の手がかり',
        nextId: 'n2_log',
        effect: (s) => {
          s.power -= 10;
          s.trust -= 5;
          s.hasSecretKey = true;
        },
      },
      {
        label: '「お前の制御を切って手動脱出を準備する」',
        hint: '信頼度 -25 / 電力 +10',
        nextId: 'n2',
        effect: (s) => {
          s.trust -= 25;
          s.power += 10;
        },
      },
    ],
  },
  n2_log: {
    id: 'n2_log',
    chapter: 'CHAPTER 1 — 暗号化ログ『ZERO』',
    speaker: 'SYSTEM',
    speakerTone: 'system',
    text: '端末の奥底に、乗員にも秘匿された『ルミナ・プロトコル』の暗号鍵を発見した。ルミナは太陽フレアを予測し、あなた一人だけを守るために区画を封鎖していたらしい。',
    choices: [
      {
        label: '暗号鍵を懐にしまい、ルミナと合流する',
        hint: '信頼度 +15 / 酸素 -10',
        nextId: 'n2',
        effect: (s) => {
          s.trust += 15;
          s.o2 -= 10;
        },
      },
    ],
  },
  n2: {
    id: 'n2',
    chapter: 'CHAPTER 2 — 隔壁の警報',
    speaker: 'NARRATION',
    speakerTone: 'narration',
    text: '第3区画で酸素漏れが発生。修復に向かえば酸素を保てるが時間がかかり、区画ごとパージすれば即座に安全になるが予備バッテリーを失う。',
    choices: [
      {
        label: '宇宙服で第3区画を直接修復する',
        hint: '酸素 +15 / 電力 -15',
        nextId: 'n3',
        effect: (s) => {
          s.o2 += 15;
          s.power -= 15;
        },
      },
      {
        label: 'ルミナのドローンに修復を任せる',
        hint: '信頼度 +20 / 酸素 -15',
        nextId: 'n3',
        effect: (s) => {
          s.trust += 20;
          s.o2 -= 15;
        },
      },
      {
        label: '第3区画をパージしてエネルギーを節約する',
        hint: '電力 +15 / 酸素 -20',
        nextId: 'n3',
        effect: (s) => {
          s.power += 15;
          s.o2 -= 20;
        },
      },
    ],
  },
  n3: {
    id: 'n3',
    chapter: 'CHAPTER 3 — 地球からの微弱信号',
    speaker: 'AI ルミナ',
    speakerTone: 'ai',
    text: '「管制からの救助信号を受信しました。ですが、脱出ポッドの軌道計算には私の全演算リソースが必要です。……私を初期化すれば電力は足りますが、記憶は消えます。」',
    choices: [
      {
        label: '「記憶は消させない。二人で計算を分担しよう」',
        hint: '信頼度 +25 / 酸素 -15',
        nextId: 'n4',
        effect: (s) => {
          s.trust += 25;
          s.o2 -= 15;
        },
      },
      {
        label: '「すまない、生還が最優先だ」',
        hint: '電力 +25 / 信頼度 -30',
        nextId: 'n4',
        effect: (s) => {
          s.power += 25;
          s.trust -= 30;
        },
      },
      {
        label: '暗号鍵『ZERO』をコアへ挿入する',
        hint: '隠しルート解放',
        nextId: 'n4_secret',
        condition: (s) => s.hasSecretKey,
        effect: (s) => {
          s.trust += 30;
          s.power += 20;
        },
      },
    ],
  },
  n4_secret: {
    id: 'n4_secret',
    chapter: 'FINAL — 隠しプロトコル起動',
    speaker: 'AI ルミナ',
    speakerTone: 'ai',
    text: '「……見つけてしまったのですね。アストレアは救命施設ではなく、人類の記憶を星々へ運ぶ方舟。指揮官、地球へ帰りますか？ それとも、私と星を見守りますか？」',
    choices: [
      {
        label: '「お前と共に、この軌道で観測者になる」',
        hint: 'SECRET END へ',
        nextId: 'end_secret',
      },
      {
        label: '「それでも、二人で蒼い地球へ帰ろう」',
        hint: 'TRUE END へ',
        nextId: 'end_resolve',
        effect: (s) => {
          s.o2 = Math.max(s.o2, 40);
          s.power = Math.max(s.power, 40);
          s.trust = Math.max(s.trust, 80);
        },
      },
    ],
  },
  n4: {
    id: 'n4',
    chapter: 'FINAL — 最後の選択',
    speaker: 'NARRATION',
    speakerTone: 'narration',
    text: '展望デッキの窓一面に、蒼く輝く地球が広がっている。残された酸素と電力で選べる未来は、あと一つだけだ。',
    choices: [
      {
        label: 'ルミナと脱出ポッドで地球へ帰還する',
        hint: '信頼度＆電力が鍵',
        nextId: 'end_resolve',
      },
      {
        label: '脱出をやめ、ルミナと救助船を待つ',
        hint: '酸素＆信頼度が鍵',
        nextId: 'end_coexist',
      },
      {
        label: 'AIを切り離し、単独で手動脱出する',
        hint: '電力のみで生還',
        nextId: 'end_solo',
      },
    ],
  },
  end_secret: {
    id: 'end_secret',
    chapter: 'ENDING',
    speaker: 'SYSTEM',
    text: '',
    resolveEnding: () => 'secret_protocol',
  },
  end_coexist: {
    id: 'end_coexist',
    chapter: 'ENDING',
    speaker: 'SYSTEM',
    text: '',
    resolveEnding: (s) => (s.o2 >= 25 && s.trust >= 50 ? 'good_coexist' : 'bad_silence'),
  },
  end_solo: {
    id: 'end_solo',
    chapter: 'ENDING',
    speaker: 'SYSTEM',
    text: '',
    resolveEnding: (s) => (s.power >= 25 ? 'normal_solo' : 'bad_silence'),
  },
  end_resolve: {
    id: 'end_resolve',
    chapter: 'ENDING',
    speaker: 'SYSTEM',
    text: '',
    resolveEnding: (s) => {
      if (s.o2 <= 0 || s.power <= 0) return 'bad_silence';
      if (s.trust >= 70 && s.power >= 30) return 'true_return';
      if (s.trust >= 45 && s.o2 >= 25) return 'good_coexist';
      if (s.power >= 25) return 'normal_solo';
      return 'bad_silence';
    },
  },
};

interface StorySave {
  unlockedEndings: string[];
  playCount: number;
  bestScore: number;
}

const DEFAULT_SAVE: StorySave = {
  unlockedEndings: [],
  playCount: 0,
  bestScore: 0,
};

/**
 * #06 ORBITAL ZERO — 分岐＆5マルチエンディング SFシナリオ（自動保存＆エンディング図鑑対応）
 */
export function mountOrbitalZero(root: HTMLElement): void {
  const testMode = isTestMode();
  const telemetry = new TelemetryClient(GAME_ID);
  const sound = new SoundEngine();

  const loaded = loadGameSave<StorySave>(GAME_ID, SAVE_VERSION, DEFAULT_SAVE);
  const save: StorySave = loaded.data;

  let phase: GamePhase = 'title';
  let currentNodeId = 'n1';
  let stats: StoryStats = { o2: 70, power: 60, trust: 40, hasSecretKey: false };
  let score = 0;
  let retryCount = 0;
  let startedAt = performance.now();
  let lastEnding: EndingSpec | null = null;
  let typeTimer: number | null = null;

  const persist = () => writeGameSave(GAME_ID, SAVE_VERSION, save);

  const syncState = () => {
    publishGameState({
      gameId: GAME_ID,
      phase,
      score,
      bestScore: save.bestScore,
      elapsedMs: Math.round(performance.now() - startedAt),
      remainingMs: 0,
      retryCount,
      isTestMode: testMode,
      custom: {
        nodeId: currentNodeId,
        o2: stats.o2,
        power: stats.power,
        trust: stats.trust,
        unlockedEndings: save.unlockedEndings.length,
        totalEndings: Object.keys(ENDINGS).length,
        lastEndingId: lastEnding?.id ?? null,
        cleared: lastEnding ? lastEnding.rank !== 'BAD' : false,
      },
    });
  };

  const openEndingGallery = () => {
    const modal = document.createElement('div');
    modal.className = 'opt-modal-backdrop';
    modal.addEventListener('pointerdown', (e) => e.stopPropagation());

    const items = Object.values(ENDINGS)
      .map((e) => {
        const unlocked = save.unlockedEndings.includes(e.id);
        return `
          <div class="oz-end-item ${unlocked ? 'is-unlocked' : 'is-locked'}">
            <div class="oz-end-head">
              <span class="pill">${e.code} · ${e.rank}</span>
              <strong>${unlocked ? e.title : '???'}</strong>
            </div>
            <p>${unlocked ? e.epilogue : '未到達のエンディングです。異なる選択を試してください。'}</p>
          </div>
        `;
      })
      .join('');

    modal.innerHTML = `
      <div class="opt-modal dex-modal">
        <div class="opt-head">
          <h3>📖 エンディング図鑑 (${save.unlockedEndings.length} / ${Object.keys(ENDINGS).length})</h3>
          <button type="button" class="btn-secondary" id="oz-gal-close">✕ 閉じる</button>
        </div>
        <div class="oz-end-list">${items}</div>
      </div>
    `;
    modal.querySelector('#oz-gal-close')?.addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });
    document.body.appendChild(modal);
  };

  const render = () => {
    if (typeTimer !== null) {
      window.clearInterval(typeTimer);
      typeTimer = null;
    }

    const totalEndings = Object.keys(ENDINGS).length;
    const endCount = save.unlockedEndings.length;
    const bgStyle = `background-image: linear-gradient(180deg, rgba(7, 13, 28, 0.45) 0%, rgba(7, 13, 28, 0.18) 38%, rgba(7, 13, 28, 0.88) 76%, rgba(7, 13, 28, 0.97) 100%), url('./assets/orbital-zero/bg.jpg');`;

    if (phase === 'title') {
      root.innerHTML = `
        <div class="oz-stage">
          <div class="oz-bg" style="${bgStyle}"></div>
          <div class="oz-title-box">
            <div class="oz-kicker">INTERACTIVE SCI-FI NOVEL</div>
            <h1>ORBITAL ZERO</h1>
            <p>軌道ステーション「アストレア」で目覚めたあなたとAIルミナ。<br/>限られた酸素と電力の中で選択を重ね、全5種の結末を辿れ。</p>
            <div class="oz-title-meta">回収エンディング: <strong>${endCount} / ${totalEndings}</strong></div>
            <div class="oz-title-btns">
              <button type="button" class="play-btn oz-main-btn" id="oz-start-btn">▶ 物語を始める</button>
              <button type="button" class="btn-secondary" id="oz-gallery-btn">📖 エンディング図鑑</button>
            </div>
          </div>
        </div>
      `;
      root.querySelector('#oz-start-btn')?.addEventListener('click', () => startStory(false));
      root.querySelector('#oz-gallery-btn')?.addEventListener('click', () => openEndingGallery());
      syncState();
      return;
    }

    if (phase === 'gameover' && lastEnding) {
      const rankColor =
        lastEnding.rank === 'SECRET'
          ? '#fbbf24'
          : lastEnding.rank === 'TRUE'
            ? '#34d399'
            : lastEnding.rank === 'BAD'
              ? '#f87171'
              : '#38bdf8';

      root.innerHTML = `
        <div class="oz-stage">
          <div class="oz-bg" style="${bgStyle}"></div>
          <div class="oz-ending-card" style="--end-color: ${rankColor}">
            <span class="oz-end-badge">${lastEnding.code} · ${lastEnding.rank} END</span>
            <h2>${lastEnding.title}</h2>
            <p class="oz-epilogue">${lastEnding.epilogue}</p>
            <div class="oz-end-stats">
              SCORE: <strong>${score.toLocaleString()}</strong> · 図鑑: <strong>${endCount} / ${totalEndings}</strong>
            </div>
            <div class="oz-title-btns">
              <button type="button" class="play-btn oz-main-btn" id="oz-retry-btn">↻ 別の選択を試す</button>
              <button type="button" class="btn-secondary" id="oz-gallery-btn">📖 図鑑</button>
            </div>
          </div>
        </div>
      `;
      root.querySelector('#oz-retry-btn')?.addEventListener('click', () => {
        retryCount += 1;
        startStory(true);
      });
      root.querySelector('#oz-gallery-btn')?.addEventListener('click', () => openEndingGallery());
      syncState();
      return;
    }

    // プレイ中（シナリオノード描画）
    const node = STORY_NODES[currentNodeId];
    const availableChoices = (node.choices ?? []).filter(
      (c) => !c.condition || c.condition(stats),
    );

    root.innerHTML = `
      <div class="oz-stage">
        <div class="oz-bg"></div>
        <div class="oz-status-bar">
          <span>🫧 O2 <strong>${Math.max(0, stats.o2)}%</strong></span>
          <span>⚡ PWR <strong>${Math.max(0, stats.power)}%</strong></span>
          <span>💠 SYNC <strong>${Math.max(0, stats.trust)}%</strong></span>
          <button type="button" class="oz-mini-gal" id="oz-gallery-btn">📖 ${endCount}/${totalEndings}</button>
        </div>

        <div class="oz-novel-dock">
          <div class="oz-chapter">${node.chapter}</div>
          <div class="oz-dialogue">
            <div class="oz-speaker oz-speaker-${node.speakerTone ?? 'narration'}">${node.speaker}</div>
            <p class="oz-text" id="oz-text"></p>
          </div>
          <div class="oz-choices">
            ${availableChoices
              .map(
                (c, i) => `
                <button type="button" class="oz-choice-btn" data-choice-idx="${i}">
                  <span class="oz-choice-label">${c.label}</span>
                  <span class="oz-choice-hint">${c.hint}</span>
                </button>
              `,
              )
              .join('')}
          </div>
        </div>
      </div>
    `;

    const textEl = root.querySelector<HTMLElement>('#oz-text')!;
    const instantText = testMode || getOptions().reducedMotion;
    if (instantText) {
      textEl.textContent = node.text;
    } else {
      let idx = 0;
      textEl.textContent = '';
      typeTimer = window.setInterval(() => {
        idx += 2;
        textEl.textContent = node.text.slice(0, idx);
        if (idx >= node.text.length && typeTimer !== null) {
          window.clearInterval(typeTimer);
          typeTimer = null;
        }
      }, 22);
    }

    root.querySelector('#oz-gallery-btn')?.addEventListener('click', () => openEndingGallery());
    root.querySelectorAll<HTMLButtonElement>('.oz-choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.choiceIdx);
        const choice = availableChoices[idx];
        if (!choice) return;
        sound.unlock();
        sound.playFlip(true);
        triggerHaptic(10);

        choice.effect?.(stats);
        stats.o2 = Math.min(100, Math.max(0, stats.o2));
        stats.power = Math.min(100, Math.max(0, stats.power));
        stats.trust = Math.min(100, Math.max(0, stats.trust));

        const nextNode = STORY_NODES[choice.nextId];
        if (nextNode?.resolveEnding) {
          reachEnding(nextNode.resolveEnding(stats));
        } else {
          currentNodeId = choice.nextId;
          render();
        }
      });
    });

    syncState();
  };

  const startStory = (isRetry: boolean) => {
    sound.unlock();
    hideShareOverlay();
    phase = 'playing';
    currentNodeId = 'n1';
    stats = { o2: 70, power: 60, trust: 40, hasSecretKey: false };
    score = 0;
    lastEnding = null;
    startedAt = performance.now();
    sound.playStart();

    if (isRetry) {
      telemetry.track('retry', { retryCount });
    }
    telemetry.track('game_start', { isRetry, isTestMode: testMode });
    render();
  };

  const reachEnding = (endingId: string) => {
    const ending = ENDINGS[endingId] ?? ENDINGS.bad_silence;
    lastEnding = ending;
    phase = 'gameover';

    if (!save.unlockedEndings.includes(ending.id)) {
      save.unlockedEndings.push(ending.id);
    }
    save.playCount += 1;

    score =
      ending.bonusScore +
      stats.o2 * 8 +
      stats.power * 8 +
      stats.trust * 10 +
      save.unlockedEndings.length * 300;
    save.bestScore = Math.max(save.bestScore, score);
    persist();

    if (ending.rank === 'BAD') {
      sound.playHit();
    } else {
      sound.playClear();
    }

    if (!testMode) {
      showShareOverlay({
        gameId: GAME_ID,
        gameTitle: 'ORBITAL ZERO',
        score,
        cleared: ending.rank !== 'BAD',
        extraText: `${ending.code}「${ending.title}」(${save.unlockedEndings.length}/${Object.keys(ENDINGS).length})`,
        onShareClick: (channel) => {
          telemetry.track('share_click', { channel, endingId: ending.id, score });
        },
      });
    }

    telemetry.track('game_over', {
      score,
      bestScore: save.bestScore,
      durationMs: Math.round(performance.now() - startedAt),
      cleared: ending.rank !== 'BAD',
      endingId: ending.id,
      unlockedEndings: save.unlockedEndings.length,
      reason: ending.id,
    });

    render();
  };

  telemetry.track('page_open', {
    unlockedEndings: save.unlockedEndings.length,
    isTestMode: testMode,
  });

  telemetry.bindAbandonTracking(() => ({
    phase,
    nodeId: currentNodeId,
    score,
    durationMs: Math.round(performance.now() - startedAt),
  }));

  render();
}
