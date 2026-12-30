import { isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { getOptions, triggerHaptic } from '../core/options';
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import { getTelemetryApiBase, TelemetryClient } from '../core/telemetry';

const GAME_ID = 'anime-left-right';

interface ChoiceOption {
  tag: string;
  title: string;
  sub: string;
  icon: string;
  axis: 'action' | 'mind' | 'emotion' | 'fantasy';
}

interface BinaryQuestion {
  id: string;
  prompt: string;
  left: ChoiceOption;
  right: ChoiceOption;
}

const QUESTIONS: BinaryQuestion[] = [
  {
    id: 'q01_world',
    prompt: '惹かれる舞台はどっち？',
    left: { tag: '近未来SF・サイバー', title: '近未来SF・宇宙', sub: 'サイバー都市・軌道ステーション', icon: '🚀', axis: 'mind' },
    right: { tag: '王道ファンタジー・異世界', title: '異世界・魔法世界', sub: '剣と魔法・未知のダンジョン', icon: '⚔️', axis: 'fantasy' },
  },
  {
    id: 'q02_battle',
    prompt: '燃える勝負はどっち？',
    left: { tag: '熱い王道バトル', title: '王道アツ血バトル', sub: '覚醒・必殺技・限界突破', icon: '🔥', axis: 'action' },
    right: { tag: '頭脳戦・心理戦', title: '緻密な頭脳戦', sub: '駆け引き・罠・知略の応酬', icon: '♟️', axis: 'mind' },
  },
  {
    id: 'q03_heroine',
    prompt: '推しになりやすい相棒は？',
    left: { tag: 'クール・ミステリアス', title: 'クール＆神秘的', sub: '寡黙・知的・秘めた想い', icon: '❄️', axis: 'mind' },
    right: { tag: '元気・一途', title: '明るい＆一途', sub: '笑顔・真っ直ぐ・太陽みたい', icon: '☀️', axis: 'emotion' },
  },
  {
    id: 'q04_tone',
    prompt: '今夜観たい空気感は？',
    left: { tag: '重厚ダーク・切ない', title: '重厚ダーク・シリアス', sub: '覚悟・葛藤・心に残る痛み', icon: '🌙', axis: 'emotion' },
    right: { tag: '癒やし・日常コメディ', title: '癒やし＆日常コメディ', sub: 'ゆるい掛け合い・安心感', icon: '☕', axis: 'fantasy' },
  },
  {
    id: 'q05_protag',
    prompt: '好きな主人公タイプは？',
    left: { tag: '最強カリスマ主人公', title: '圧倒的・最強カリスマ', sub: '最初から規格外の無双感', icon: '👑', axis: 'action' },
    right: { tag: '成長・這い上がり型', title: '弱さから這い上がる', sub: '努力・挫折・仲間との成長', icon: '🌱', axis: 'emotion' },
  },
  {
    id: 'q06_visual',
    prompt: 'グッとくるキャラの雰囲気は？',
    left: { tag: '黒髪・鋭い瞳', title: '黒髪・シャープ系', sub: '凛々しい・ストイック・都会的', icon: '🖤', axis: 'mind' },
    right: { tag: '銀髪・金髪・幻想系', title: '銀髪/金髪・幻想系', sub: '華やか・非日常・神々しさ', icon: '✨', axis: 'fantasy' },
  },
  {
    id: 'q07_twist',
    prompt: '鳥肌が立つ瞬間はどっち？',
    left: { tag: '伏線回収・どんでん返し', title: '怒涛の伏線回収', sub: '1話の謎が全部繋がる快感', icon: '🧩', axis: 'mind' },
    right: { tag: '仲間との共闘・覚醒', title: '胸熱な共闘＆覚醒', sub: '主題歌が流れる神作画シーン', icon: '⚡', axis: 'action' },
  },
  {
    id: 'q08_relation',
    prompt: '好きな関係性はどっち？',
    left: { tag: '不器用なツンデレ・宿敵', title: 'ライバル / ツンデレ', sub: '衝突しながら認め合う関係', icon: '💥', axis: 'action' },
    right: { tag: '信頼のバディ・幼馴染', title: '絶対的信頼のバディ', sub: '背中を預け合える絆', icon: '🤝', axis: 'emotion' },
  },
  {
    id: 'q09_gadget',
    prompt: 'ロマンを感じる力は？',
    left: { tag: 'メカ・ロボット・兵器', title: 'メカ＆近未来兵器', sub: '巨大ロボ・光学兵器・AI', icon: '🤖', axis: 'mind' },
    right: { tag: '魔法・異能・古代遺物', title: '魔法＆異能バトル', sub: '固有スキル・詠唱・神器', icon: '🔮', axis: 'fantasy' },
  },
  {
    id: 'q10_ending',
    prompt: '理想の最終回はどっち？',
    left: { tag: '全員救われる大団円', title: '涙と笑顔の大団円', sub: '報われるハッピーエンド', icon: '🌈', axis: 'emotion' },
    right: { tag: '余韻が残るビターエンド', title: '心に刺さるビター結末', sub: '切なさ・美しさ・永遠の余韻', icon: '🌌', axis: 'mind' },
  },
];

interface PersonaResult {
  title: string;
  desc: string;
  badge: string;
}

function resolvePersona(counts: Record<ChoiceOption['axis'], number>): PersonaResult {
  const entries = Object.entries(counts) as Array<[ChoiceOption['axis'], number]>;
  entries.sort((a, b) => b[1] - a[1]);
  const top = entries[0][0];

  if (top === 'mind') {
    return {
      title: '星間ストラテジスト型',
      badge: 'SF・知略・伏線派',
      desc: '世界観の緻密さと伏線回収、クールなキャラに強く惹かれるタイプ。考察しがいのあるSFや頭脳戦が刺さります。',
    };
  }
  if (top === 'action') {
    return {
      title: '限界突破ストライカー型',
      badge: '王道・熱血・覚醒派',
      desc: '圧倒的なカタルシスと熱いバトル・ライバル関係が大好物！テンポが速く爽快感のある作品で心を掴まれます。',
    };
  }
  if (top === 'fantasy') {
    return {
      title: '異界コレクター型',
      badge: '幻想・魔法・世界観派',
      desc: '非日常の美しいビジュアルや魔法・異世界の冒険にロマンを感じるタイプ。キャラや図鑑を集める体験と相性抜群。',
    };
  }
  return {
    title: 'エモ共鳴ストーリー型',
    badge: '絆・成長・物語派',
    desc: 'キャラクターの成長や仲間との絆、心に残るドラマに最も心を動かされるタイプ。感情移入できる名作に弱いです。',
  };
}

/**
 * #07 ANIME OR? — 右左どっち・アニメ推し診断（裏で嗜好データ＆推し作品・キャラ名をD1収集）
 */
export function mountAnimeLeftRight(root: HTMLElement): void {
  const testMode = isTestMode();
  const apiBase = getTelemetryApiBase();
  const telemetry = new TelemetryClient(GAME_ID);
  const sound = new SoundEngine();

  const sessionId =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `alr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  let phase: GamePhase = 'title';
  let qIndex = 0;
  let score = 0;
  let bestScore = 0;
  let retryCount = 0;
  let startedAt = performance.now();
  let questionShownAt = performance.now();
  let locked = false;
  let chosenTags: string[] = [];
  let axisCounts: Record<ChoiceOption['axis'], number> = {
    action: 0,
    mind: 0,
    emotion: 0,
    fantasy: 0,
  };
  let lastSplit: { leftPct: number; rightPct: number; chosen: 'left' | 'right' } | null = null;
  let favSubmitted = false;
  let persona: PersonaResult | null = null;

  const syncState = () => {
    publishGameState({
      gameId: GAME_ID,
      phase,
      score,
      bestScore,
      elapsedMs: Math.round(performance.now() - startedAt),
      remainingMs: 0,
      retryCount,
      isTestMode: testMode,
      custom: {
        questionIndex: qIndex,
        totalQuestions: QUESTIONS.length,
        chosenCount: chosenTags.length,
        persona: persona?.title ?? null,
        favSubmitted,
        cleared: phase === 'gameover',
      },
    });
  };

  const render = () => {
    if (phase === 'title') {
      root.innerHTML = `
        <div class="alr-stage">
          <div class="alr-card-shell alr-center-card">
            <span class="alr-pill">ANIME & CHARACTER BINARY</span>
            <h1>右？左？どっち！</h1>
            <p class="alr-desc">
              アニメ・キャラ属性の「究極の二択」を直感で10問選ぶだけ！<br/>
              みんなのリアルタイム投票率と、あなたの推しタイプを診断します。
            </p>
            <button type="button" class="play-btn alr-full-btn" id="alr-start-btn">▶ 診断スタート（全10問）</button>
          </div>
        </div>
      `;
      root.querySelector('#alr-start-btn')?.addEventListener('click', () => startRound(false));
      syncState();
      return;
    }

    if (phase === 'gameover' && persona) {
      root.innerHTML = `
        <div class="alr-stage alr-stage-scroll">
          <div class="alr-card-shell alr-result-card">
            <span class="alr-pill">${persona.badge}</span>
            <h2 class="alr-persona-title">${persona.title}</h2>
            <p class="alr-desc">${persona.desc}</p>

            <div class="alr-tags">
              ${chosenTags.map((t) => `<span class="tag">${t}</span>`).join('')}
            </div>

            <div class="alr-fav-box">
              <div class="alr-fav-head">✨ あなたの推し作品 / 推しキャラを1つ刻む（任意）</div>
              ${
                favSubmitted
                  ? '<div class="lb-submitted">💖 推しアーカイブに記録しました！ (+300pt)</div>'
                  : `
                    <form id="alr-fav-form" class="alr-fav-form">
                      <select id="alr-fav-cat" class="console-select" aria-label="カテゴリ">
                        <option value="anime">アニメ作品</option>
                        <option value="character">キャラクター</option>
                      </select>
                      <input id="alr-fav-input" type="text" maxlength="50" placeholder="例: コードギアス / フリーレン" required />
                      <button type="submit" class="play-btn">刻む</button>
                    </form>
                  `
              }
            </div>

            <div class="alr-result-footer">
              <span>直感スコア: <strong>${score.toLocaleString()}</strong></span>
              <button type="button" class="btn-secondary" id="alr-retry-btn">↻ もう一回やる</button>
            </div>
          </div>
        </div>
      `;

      root.querySelector('#alr-fav-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cat = (root.querySelector<HTMLSelectElement>('#alr-fav-cat')?.value ?? 'anime') as
          | 'anime'
          | 'character';
        const text = (root.querySelector<HTMLInputElement>('#alr-fav-input')?.value ?? '').trim();
        if (!text) return;

        favSubmitted = true;
        score += 300;
        bestScore = Math.max(bestScore, score);
        sound.playClear();

        if (!testMode) {
          void fetch(`${apiBase}/favorites`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              gameId: GAME_ID,
              sessionId,
              entryText: text,
              category: cat,
              personaType: persona?.title ?? '',
            }),
          }).catch(() => {});
        }
        render();
      });

      root.querySelector('#alr-retry-btn')?.addEventListener('click', () => {
        retryCount += 1;
        startRound(true);
      });

      syncState();
      return;
    }

    // プレイ中（二択カード）
    const q = QUESTIONS[qIndex];
    const progressPct = Math.round((qIndex / QUESTIONS.length) * 100);

    root.innerHTML = `
      <div class="alr-stage">
        <div class="alr-top">
          <div class="alr-progress-row">
            <span>Q${qIndex + 1} / ${QUESTIONS.length}</span>
            <strong>SCORE ${score}</strong>
          </div>
          <div class="sf-track"><div class="sf-fill" style="width: ${progressPct}%"></div></div>
          <h2 class="alr-prompt">${q.prompt}</h2>
        </div>

        <div class="alr-versus">
          <button type="button" class="alr-choice alr-left ${lastSplit?.chosen === 'left' ? 'is-picked' : ''}" id="alr-left-btn">
            <span class="alr-side-badge">← LEFT</span>
            <div class="alr-icon">${q.left.icon}</div>
            <strong>${q.left.title}</strong>
            <span class="alr-sub">${q.left.sub}</span>
            ${lastSplit ? `<div class="alr-pct">${lastSplit.leftPct}%</div>` : ''}
          </button>

          <div class="alr-vs-badge">VS</div>

          <button type="button" class="alr-choice alr-right ${lastSplit?.chosen === 'right' ? 'is-picked' : ''}" id="alr-right-btn">
            <span class="alr-side-badge">RIGHT →</span>
            <div class="alr-icon">${q.right.icon}</div>
            <strong>${q.right.title}</strong>
            <span class="alr-sub">${q.right.sub}</span>
            ${lastSplit ? `<div class="alr-pct">${lastSplit.rightPct}%</div>` : ''}
          </button>
        </div>

        <div class="alr-hint">左右をタップ / スワイプ / ← → キーで即決！</div>
      </div>
    `;

    root.querySelector('#alr-left-btn')?.addEventListener('click', () => pick('left'));
    root.querySelector('#alr-right-btn')?.addEventListener('click', () => pick('right'));
    syncState();
  };

  const startRound = (isRetry: boolean) => {
    sound.unlock();
    hideShareOverlay();
    phase = 'playing';
    qIndex = 0;
    score = 0;
    locked = false;
    chosenTags = [];
    axisCounts = { action: 0, mind: 0, emotion: 0, fantasy: 0 };
    lastSplit = null;
    favSubmitted = false;
    persona = null;
    startedAt = performance.now();
    questionShownAt = performance.now();
    sound.playStart();

    if (isRetry) telemetry.track('retry', { retryCount });
    telemetry.track('game_start', { isRetry, isTestMode: testMode });
    render();
  };

  const pick = async (side: 'left' | 'right') => {
    if (phase !== 'playing' || locked) return;
    locked = true;
    sound.unlock();
    sound.playFlip(side === 'right');
    triggerHaptic(12);

    const q = QUESTIONS[qIndex];
    const chosen = side === 'left' ? q.left : q.right;
    const rejected = side === 'left' ? q.right : q.left;
    const decisionMs = Math.round(performance.now() - questionShownAt);

    chosenTags.push(chosen.tag);
    axisCounts[chosen.axis] += 1;

    // 素早く直感で選ぶほどスピードボーナス
    const speedBonus = Math.max(20, 140 - Math.floor(decisionMs / 60));
    score += 100 + speedBonus;

    let leftPct = side === 'left' ? 58 : 42;
    let rightPct = 100 - leftPct;

    if (!testMode) {
      try {
        const res = await fetch(`${apiBase}/votes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gameId: GAME_ID,
            sessionId,
            questionId: q.id,
            chosenSide: side,
            chosenTag: chosen.tag,
            rejectedTag: rejected.tag,
            decisionMs,
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as { leftPct?: number; rightPct?: number };
          if (typeof json.leftPct === 'number' && typeof json.rightPct === 'number') {
            leftPct = json.leftPct;
            rightPct = json.rightPct;
          }
        }
      } catch {
        // 通信失敗でもゲームは止めない
      }
    }

    lastSplit = { leftPct, rightPct, chosen: side };
    render();

    const waitMs = testMode ? 10 : getOptions().reducedMotion ? 220 : 560;
    window.setTimeout(() => {
      qIndex += 1;
      lastSplit = null;
      locked = false;

      if (qIndex >= QUESTIONS.length) {
        finishRound();
      } else {
        questionShownAt = performance.now();
        render();
      }
    }, waitMs);
  };

  const finishRound = () => {
    phase = 'gameover';
    persona = resolvePersona(axisCounts);
    bestScore = Math.max(bestScore, score);
    sound.playClear();

    if (!testMode) {
      showShareOverlay({
        gameId: GAME_ID,
        gameTitle: '右？左？どっち！',
        score,
        cleared: true,
        extraText: `診断: ${persona.title}`,
        onShareClick: (channel) => {
          telemetry.track('share_click', { channel, persona: persona?.title, score });
        },
      });
    }

    telemetry.track('game_over', {
      score,
      bestScore,
      durationMs: Math.round(performance.now() - startedAt),
      cleared: true,
      persona: persona.title,
      reason: 'completed_10q',
    });

    render();
  };

  // キーボード操作（← / →）＋スワイプ操作
  window.addEventListener('keydown', (e) => {
    if (phase !== 'playing') return;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') void pick('left');
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') void pick('right');
  });

  let touchStartX = 0;
  root.addEventListener('touchstart', (e) => {
    touchStartX = e.touches[0]?.clientX ?? 0;
  });
  root.addEventListener('touchend', (e) => {
    if (phase !== 'playing') return;
    const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX;
    if (Math.abs(dx) > 48) {
      void pick(dx < 0 ? 'left' : 'right');
    }
  });

  telemetry.track('page_open', {
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    isTestMode: testMode,
  });

  telemetry.bindAbandonTracking(() => ({
    phase,
    questionIndex: qIndex,
    score,
    durationMs: Math.round(performance.now() - startedAt),
  }));

  render();
}
