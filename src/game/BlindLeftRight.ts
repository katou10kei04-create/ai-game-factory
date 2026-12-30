import { ClocheStage3D, type ClocheTell } from '../core/clocheStage3d';
import { isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { getOptions, triggerHaptic } from '../core/options';
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import { getTelemetryApiBase, TelemetryClient } from '../core/telemetry';

const GAME_ID = 'blind-left-right';

interface RoundChoice {
  label: string;
  icon: string;
  chaos: boolean;
  aftermath?: string;
}

interface BlindRound {
  scene: string;
  left: RoundChoice;
  right: RoundChoice;
  hint: string;
}

interface BlindCourse {
  id: string;
  title: string;
  creatorName: string;
  rounds: BlindRound[];
  playCount?: number;
}

interface BlindRun {
  id: number;
  courseKey: string;
  playerName: string;
  picks: Array<'left' | 'right'>;
  chaosScore: number;
}

const BUILTIN_COURSES: BlindCourse[] = [
  {
    id: 'daily_holiday',
    title: '目隠しで今日の休日を決めた結果ｗ',
    creatorName: '公式ショート',
    rounds: [
      {
        scene: '08:00 朝ごはん',
        left: { label: '焼きたてクロワッサン', icon: '🥐', chaos: false, aftermath: '優雅な香りに包まれながら…' },
        right: { label: '朝から激辛ペヤング', icon: '🌶️', chaos: true, aftermath: '口が火を吹いたまま外出!!' },
        hint: '片方からヤバい湯気が…',
      },
      {
        scene: '10:30 お出かけ移動',
        left: { label: '全力スキップで駅前通過', icon: '🕺', chaos: true, aftermath: '駅前の視線を独占した直後…' },
        right: { label: 'タクシーで優雅に移動', icon: '🚕', chaos: false, aftermath: 'セレブ気分で到着した先で…' },
        hint: 'やたら騒がしい箱がある…',
      },
      {
        scene: '13:00 ランチタイム',
        left: { label: '話題のカフェでパスタ', icon: '🍝', chaos: false, aftermath: '大満足のランチのあと…' },
        right: { label: '納豆いちごパフェ自作', icon: '🍓', chaos: true, aftermath: '謎の味覚に脳がバグりながら…' },
        hint: '冷蔵庫の奥の気配…',
      },
      {
        scene: '16:00 午後の予定',
        left: { label: '公園の鳩に1時間人生相談', icon: '🐦', chaos: true, aftermath: '鳩と謎の絆を結んだ夕方…' },
        right: { label: '映画館でまったり鑑賞', icon: '🎬', chaos: false, aftermath: '名作の余韻に浸りながら…' },
        hint: 'バサバサ音がする方が…',
      },
      {
        scene: '21:00 夜の締め',
        left: { label: '温泉＆サウナでととのう', icon: '♨️', chaos: false, aftermath: '最高の1日が幕を閉じた！' },
        right: { label: '深夜の全力ラジオ体操', icon: '📻', chaos: true, aftermath: '近所の注目を集めつつフィニッシュ！' },
        hint: 'どっちも汗はかく…',
      },
    ],
  },
  {
    id: 'daily_midnight',
    title: 'コンビニ夜食を右左どっちで作ってみた',
    creatorName: '公式ショート',
    rounds: [
      {
        scene: 'STEP 1 ベース',
        left: { label: 'ほかほか塩むすび', icon: '🍙', chaos: false, aftermath: '王道の白米ベースに…' },
        right: { label: '冷やし甘酒ゼリー', icon: '🍮', chaos: true, aftermath: 'プルプルの甘い土台の上に…' },
        hint: 'プルプル震えてる方が…',
      },
      {
        scene: 'STEP 2 メイン具材',
        left: { label: 'からあげクン', icon: '🍗', chaos: false, aftermath: 'ジューシーな香りを乗せて…' },
        right: { label: '丸ごと酢イカ', icon: '🦑', chaos: true, aftermath: '強烈な酸味がキッチンを支配!!' },
        hint: '強烈な匂いが漏れてる…',
      },
      {
        scene: 'STEP 3 トッピング',
        left: { label: 'チョコミントアイス乗せ', icon: '🍨', chaos: true, aftermath: '歯磨き粉級の清涼感が合体!!' },
        right: { label: 'とろける追いチーズ', icon: '🧀', chaos: false, aftermath: '背徳のチーズが絡みつき…' },
        hint: '冷気が出てる方が…',
      },
      {
        scene: 'STEP 4 仕上げソース',
        left: { label: '特濃はちみつ', icon: '🍯', chaos: false, aftermath: '黄金のツヤをまとわせて…' },
        right: { label: 'わさびチューブ半本', icon: '🟢', chaos: true, aftermath: '目がシパシパする劇薬が完成!!' },
        hint: '目がシパシパする…',
      },
      {
        scene: 'STEP 5 ドリンク',
        left: { label: 'キンキンのコーラ', icon: '🥤', chaos: false, aftermath: '炭酸で一気に流し込む！' },
        right: { label: '常温の特製青汁', icon: '🥬', chaos: true, aftermath: '謎の健康意識でフィニッシュ！' },
        hint: '緑のオーラを感じる…',
      },
    ],
  },
];

type RoleMode = 'choose' | 'predict' | 'create';
type StageAnimState = 'idle' | 'shuffle' | 'charging' | 'fakeout' | 'spotlight';

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function decideBoxTell(isChaos: boolean): ClocheTell {
  const honest = Math.random() < 0.75;
  const effectiveChaos = honest ? isChaos : !isChaos;
  if (effectiveChaos) return Math.random() < 0.5 ? 'wobble' : 'steam';
  return Math.random() < 0.5 ? 'glint' : 'calm';
}

/**
 * #07 右左どっち？ — Three.js 3Dスタジオ＆銀クロッシュ演出・三者構造版
 */
export function mountBlindLeftRight(root: HTMLElement): void {
  const testMode = isTestMode();
  const apiBase = getTelemetryApiBase();
  const telemetry = new TelemetryClient(GAME_ID);
  const sound = new SoundEngine();

  let role: RoleMode = 'choose';
  let phase: GamePhase = 'playing';
  let courses: BlindCourse[] = [...BUILTIN_COURSES];
  let selectedCourseIndex = 0;

  let chooseStep = 0;
  let choosePicks: Array<'left' | 'right'> = [];
  let chooseFinished = false;
  let animState: StageAnimState = 'idle';
  let currentTells: { left: ClocheTell; right: ClocheTell } = { left: 'calm', right: 'wobble' };
  let storyChainLine = 'さあ、運命の1日が始まる…！';
  let chaosStreak = 0;
  let heavenStreak = 0;
  let shuffledThisRound = false;
  let kineticOverlayHtml = '';

  let predictStep = 0;
  let predictHits = 0;
  let predictStreak = 0;
  let predictScore = 0;
  let predictTargetRun: BlindRun | null = null;
  let predictFinished = false;

  let createStatus = '';
  let retryCount = 0;
  let startedAt = performance.now();
  const timers: number[] = [];

  let stage3d: ClocheStage3D | null = null;

  const clearTimers = () => {
    timers.forEach((t) => window.clearTimeout(t));
    timers.length = 0;
  };

  const currentCourse = (): BlindCourse =>
    courses[selectedCourseIndex] ?? BUILTIN_COURSES[0];

  const getHeroAvatar = (): string => {
    if (chaosStreak >= 2) return '🤯';
    if (chaosStreak === 1) return '🥵';
    if (heavenStreak >= 2) return '😎';
    return '😊';
  };

  const refreshTells = () => {
    const r = currentCourse().rounds[chooseStep];
    if (!r) return;
    shuffledThisRound = false;
    currentTells = {
      left: decideBoxTell(r.left.chaos),
      right: decideBoxTell(r.right.chaos),
    };
  };

  const buildFallbackRun = (course: BlindCourse): BlindRun => ({
    id: 0,
    courseKey: course.id,
    playerName: '目隠しチャレンジャー',
    picks: course.rounds.map(() => (Math.random() < 0.5 ? 'left' : 'right')),
    chaosScore: 60,
  });

  const computeBuzzViews = (
    course: BlindCourse,
    picks: Array<'left' | 'right'>,
  ): { chaosPct: number; viewsLabel: string; score: number } => {
    let chaosCount = 0;
    course.rounds.forEach((r, idx) => {
      const p = picks[idx] ?? 'left';
      if ((p === 'left' ? r.left : r.right).chaos) chaosCount += 1;
    });
    const chaosPct = Math.round((chaosCount / Math.max(1, course.rounds.length)) * 100);
    const viewsMan = Math.max(4, Math.round(6 + chaosPct * 1.45 + picks.length * 4));
    const score = 500 + chaosPct * 18;
    return { chaosPct, viewsLabel: `${viewsMan}万再生`, score };
  };

  const syncState = () => {
    const activeScore =
      role === 'predict'
        ? predictScore
        : chooseFinished
          ? computeBuzzViews(currentCourse(), choosePicks).score
          : chooseStep * 120;

    publishGameState({
      gameId: GAME_ID,
      phase:
        (role === 'choose' && chooseFinished) ||
        (role === 'predict' && predictFinished)
          ? 'gameover'
          : phase,
      score: activeScore,
      bestScore: activeScore,
      elapsedMs: Math.round(performance.now() - startedAt),
      remainingMs: 0,
      retryCount,
      isTestMode: testMode,
      custom: {
        role,
        animState,
        engine: 'three.js-cloche-3d',
        courseId: currentCourse().id,
        chooseStep,
        chooseFinished,
        predictStep,
        predictHits,
        predictFinished,
        courseCount: courses.length,
      },
    });
  };

  // 外枠DOM（3Dキャンバスを常駐させるため一度だけ構築）
  root.innerHTML = `
    <div class="blr-stage">
      <div class="blr-role-tabs" role="tablist">
        <button type="button" class="blr-tab is-active" data-role="choose" id="blr-tab-choose">🙈 選ぶ側</button>
        <button type="button" class="blr-tab" data-role="predict" id="blr-tab-predict">👀 予想する側</button>
        <button type="button" class="blr-tab" data-role="create" id="blr-tab-create">😈 仕掛ける側</button>
      </div>
      <div class="blr-course-bar" id="blr-course-bar">
        <select id="blr-course-select" class="console-select" aria-label="コース選択"></select>
      </div>
      <div class="blr-3d-shell" id="blr-3d-shell">
        <div class="blr-3d-top-hud" id="blr-3d-top-hud"></div>
        <div class="blr-3d-canvas-wrap" id="blr-3d-canvas-wrap"></div>
        <div class="blr-3d-kinetic-layer" id="blr-3d-kinetic-layer"></div>
        <div class="blr-3d-bottom-hud" id="blr-3d-bottom-hud"></div>
      </div>
      <div id="blr-panel-slot"></div>
    </div>
  `;

  const courseBar = root.querySelector<HTMLElement>('#blr-course-bar')!;
  const courseSelect = root.querySelector<HTMLSelectElement>('#blr-course-select')!;
  const shell3d = root.querySelector<HTMLElement>('#blr-3d-shell')!;
  const topHud = root.querySelector<HTMLElement>('#blr-3d-top-hud')!;
  const canvasWrap = root.querySelector<HTMLElement>('#blr-3d-canvas-wrap')!;
  const kineticLayer = root.querySelector<HTMLElement>('#blr-3d-kinetic-layer')!;
  const bottomHud = root.querySelector<HTMLElement>('#blr-3d-bottom-hud')!;
  const panelSlot = root.querySelector<HTMLElement>('#blr-panel-slot')!;

  // 3Dスタジオ初期化（3Dクロッシュの直接クリックにも反応！）
  stage3d = new ClocheStage3D(canvasWrap, (side) => {
    if (role === 'choose' && !chooseFinished) handleChoose(side);
    else if (role === 'predict' && !predictFinished) handlePredict(side);
  });

  const sync3DRound = () => {
    if (!stage3d) return;
    const course = currentCourse();
    if (role === 'choose' && !chooseFinished) {
      const r = course.rounds[chooseStep];
      if (!r) return;
      stage3d.setRoundVisual({
        mode: 'blind',
        leftIcon: r.left.icon,
        rightIcon: r.right.icon,
        leftChaos: r.left.chaos,
        rightChaos: r.right.chaos,
        leftTell: currentTells.left,
        rightTell: currentTells.right,
      });
    } else if (role === 'predict' && !predictFinished) {
      const r = course.rounds[predictStep];
      if (!r) return;
      stage3d.setRoundVisual({
        mode: 'open',
        leftIcon: r.left.icon,
        rightIcon: r.right.icon,
        leftChaos: r.left.chaos,
        rightChaos: r.right.chaos,
        leftTell: 'calm',
        rightTell: 'calm',
      });
    }
  };

  const renderTrayItems = (course: BlindCourse): string =>
    course.rounds
      .map((r, idx) => {
        const pick = choosePicks[idx];
        if (!pick) return `<div class="blr-tray-slot is-empty">${idx + 1}</div>`;
        const item = pick === 'left' ? r.left : r.right;
        return `<div class="blr-tray-slot ${item.chaos ? 'is-chaos' : 'is-heaven'}">${item.icon}</div>`;
      })
      .join('');

  const updateCourseSelect = () => {
    courseSelect.innerHTML = courses
      .map(
        (c, idx) =>
          `<option value="${idx}" ${idx === selectedCourseIndex ? 'selected' : ''}>#${idx + 1} ${escapeHtml(c.title)} (by ${escapeHtml(c.creatorName)})</option>`,
      )
      .join('');
  };

  const updateUI = () => {
    const course = currentCourse();

    root.querySelectorAll<HTMLButtonElement>('.blr-tab').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.role === role);
    });
    courseBar.style.display = role === 'create' ? 'none' : 'block';

    const show3D =
      (role === 'choose' && !chooseFinished) ||
      (role === 'predict' && !predictFinished);

    shell3d.style.display = show3D ? 'flex' : 'none';
    panelSlot.innerHTML = '';
    kineticLayer.innerHTML = kineticOverlayHtml;

    if (show3D && role === 'choose') {
      const r = course.rounds[chooseStep];
      const isFinal = chooseStep === course.rounds.length - 1;
      topHud.innerHTML = `
        <div class="blr-video-top">
          <span class="blr-live-tag">${isFinal ? '🔥 FINAL 3D' : `● 3D STUDIO ${chooseStep + 1}/${course.rounds.length}`}</span>
          <span class="blr-scene-pill">${escapeHtml(r.scene)}</span>
        </div>
        <div class="blr-story-ribbon">
          <span class="blr-hero-face">${getHeroAvatar()}</span>
          <span class="blr-story-line">${escapeHtml(storyChainLine)}</span>
        </div>
      `;

      bottomHud.innerHTML = `
        <div class="blr-observe-hint">👀 ${r.hint ? escapeHtml(r.hint) : '3Dクロッシュの揺れ・湯気・光を見抜け！'}</div>
        <div class="blr-3d-pick-row">
          <button type="button" class="blr-3d-pick-btn is-left" id="blr-pick-left" ${animState !== 'idle' ? 'disabled' : ''}>← LEFT を開ける</button>
          <button type="button" class="blr-3d-pick-btn is-right" id="blr-pick-right" ${animState !== 'idle' ? 'disabled' : ''}>RIGHT を開ける →</button>
        </div>
        <div class="blr-tray">
          <span class="blr-tray-label">本日の軌跡</span>
          <div class="blr-tray-slots">${renderTrayItems(course)}</div>
        </div>
      `;

      bottomHud.querySelector('#blr-pick-left')?.addEventListener('click', () => handleChoose('left'));
      bottomHud.querySelector('#blr-pick-right')?.addEventListener('click', () => handleChoose('right'));
    } else if (show3D && role === 'predict') {
      const r = course.rounds[predictStep];
      const target = predictTargetRun ?? buildFallbackRun(course);
      topHud.innerHTML = `
        <div class="blr-video-top">
          <span class="blr-live-tag">👀 3D視聴者視点 ${predictStep + 1}/${course.rounds.length}</span>
          <span class="blr-scene-pill">的中 ${predictHits} · ${predictScore}pt</span>
        </div>
        <div class="blr-story-ribbon">
          <span class="blr-hero-face">🙈</span>
          <span class="blr-story-line">${escapeHtml(target.playerName)} はどっちを選ぶ？ (${escapeHtml(r.scene)})</span>
        </div>
      `;

      bottomHud.innerHTML = `
        <div class="blr-3d-pick-row">
          <button type="button" class="blr-3d-pick-btn is-left" id="blr-pred-left" ${animState !== 'idle' ? 'disabled' : ''}>
            ← 左: ${r.left.icon} ${escapeHtml(r.left.label)}
          </button>
          <button type="button" class="blr-3d-pick-btn is-right" id="blr-pred-right" ${animState !== 'idle' ? 'disabled' : ''}>
            右: ${r.right.icon} ${escapeHtml(r.right.label)} →
          </button>
        </div>
      `;

      bottomHud.querySelector('#blr-pred-left')?.addEventListener('click', () => handlePredict('left'));
      bottomHud.querySelector('#blr-pred-right')?.addEventListener('click', () => handlePredict('right'));
    } else if (role === 'choose' && chooseFinished) {
      const result = computeBuzzViews(course, choosePicks);
      const revealRows = course.rounds
        .map((r, idx) => {
          const p = choosePicks[idx] ?? 'left';
          const picked = p === 'left' ? r.left : r.right;
          const missed = p === 'left' ? r.right : r.left;
          return `
            <li class="blr-reveal-row ${picked.chaos ? 'is-chaos' : 'is-heaven'}">
              <div class="blr-reveal-scene">${escapeHtml(r.scene)}</div>
              <div class="blr-reveal-picked">
                <span>${picked.icon} <strong>${escapeHtml(picked.label)}</strong></span>
                <span class="blr-badge ${picked.chaos ? 'b-chaos' : 'b-safe'}">${picked.chaos ? 'カオス!' : '神引き'}</span>
              </div>
              <div class="blr-reveal-missed">選べなかった方: ${missed.icon} ${escapeHtml(missed.label)}</div>
            </li>
          `;
        })
        .join('');

      panelSlot.innerHTML = `
        <div class="blr-result-reel">
          <div class="blr-buzz-head">
            <span class="blr-live-tag">🎬 3Dショート完成！</span>
            <h3>${result.viewsLabel} 予想（カオス度 ${result.chaosPct}%）</h3>
          </div>
          <div class="blr-tray-slots blr-tray-center">${renderTrayItems(course)}</div>
          <ul class="blr-reveal-list">${revealRows}</ul>
          <div class="blr-result-actions">
            <button type="button" class="play-btn" id="blr-choose-retry">↻ もう1回やる</button>
            <button type="button" class="btn-secondary" id="blr-go-predict">👀 予想する側へ</button>
          </div>
        </div>
      `;
      panelSlot.querySelector('#blr-choose-retry')?.addEventListener('click', () => {
        retryCount += 1;
        resetChoose();
      });
      panelSlot.querySelector('#blr-go-predict')?.addEventListener('click', async () => {
        role = 'predict';
        await resetPredict();
      });
    } else if (role === 'predict' && predictFinished) {
      panelSlot.innerHTML = `
        <div class="blr-result-reel blr-predict-end">
          <span class="blr-live-tag">👀 視聴者予想フィニッシュ！</span>
          <h3>的中 ${predictHits} / ${course.rounds.length} 問</h3>
          <p class="alr-desc">視聴者スコア: <strong>${predictScore.toLocaleString()}</strong></p>
          <div class="blr-result-actions">
            <button type="button" class="play-btn" id="blr-pred-retry">↻ 別の挑戦者を予想</button>
            <button type="button" class="btn-secondary" id="blr-go-create">😈 自分で仕掛ける</button>
          </div>
        </div>
      `;
      panelSlot.querySelector('#blr-pred-retry')?.addEventListener('click', async () => {
        retryCount += 1;
        await resetPredict();
      });
      panelSlot.querySelector('#blr-go-create')?.addEventListener('click', () => {
        role = 'create';
        updateUI();
      });
    } else if (role === 'create') {
      panelSlot.innerHTML = `
        <form class="blr-create-form" id="blr-create-form">
          <h3>😈 オリジナル「右左どっち」を仕掛ける</h3>
          <p class="blr-create-lead">天国と奇想天外カオスを3ラウンド仕込んで公開！3D銀クロッシュの中に配置されます。</p>
          <input type="text" id="blr-c-title" maxlength="38" value="休日の買い出し右左どっちｗ" required />
          <input type="text" id="blr-c-author" maxlength="16" value="仕掛け人" />

          <div class="blr-c-round">
            <input type="text" class="blr-c-scene" value="STEP 1 飲み物" required />
            <div class="blr-c-pair">
              <input type="text" class="blr-c-left" value="高級フルーツジュース" required />
              <input type="text" class="blr-c-right" value="キンキンのだし汁" required />
            </div>
          </div>
          <div class="blr-c-round">
            <input type="text" class="blr-c-scene" value="STEP 2 おやつ" required />
            <div class="blr-c-pair">
              <input type="text" class="blr-c-left" value="焼き立てメロンパン" required />
              <input type="text" class="blr-c-right" value="生ニンニク丸かじり" required />
            </div>
          </div>
          <div class="blr-c-round">
            <input type="text" class="blr-c-scene" value="STEP 3 帰り道" required />
            <div class="blr-c-pair">
              <input type="text" class="blr-c-left" value="バスで座って帰る" required />
              <input type="text" class="blr-c-right" value="カニ歩きで帰宅" required />
            </div>
          </div>

          <button type="submit" class="play-btn alr-full-btn" id="blr-c-submit">😈 この仕掛けを公開する</button>
          ${createStatus ? `<div class="lb-submitted">${escapeHtml(createStatus)}</div>` : ''}
        </form>
      `;

      panelSlot.querySelector('#blr-create-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = (panelSlot.querySelector<HTMLInputElement>('#blr-c-title')?.value ?? '').trim();
        const creatorName = (panelSlot.querySelector<HTMLInputElement>('#blr-c-author')?.value ?? '').trim() || '仕掛け人';
        const scenes = Array.from(panelSlot.querySelectorAll<HTMLInputElement>('.blr-c-scene')).map((el) => el.value.trim());
        const lefts = Array.from(panelSlot.querySelectorAll<HTMLInputElement>('.blr-c-left')).map((el) => el.value.trim());
        const rights = Array.from(panelSlot.querySelectorAll<HTMLInputElement>('.blr-c-right')).map((el) => el.value.trim());

        const rounds: BlindRound[] = scenes.map((sc, i) => {
          const flip = Math.random() < 0.5;
          const safeObj: RoundChoice = { label: lefts[i] || '当たり', icon: '✨', chaos: false, aftermath: '順調な流れのまま次へ…' };
          const chaosObj: RoundChoice = { label: rights[i] || 'カオス罠', icon: '💥', chaos: true, aftermath: 'カオスな余韻を引きずりながら…' };
          return {
            scene: sc || `STEP ${i + 1}`,
            left: flip ? chaosObj : safeObj,
            right: flip ? safeObj : chaosObj,
            hint: '仕掛け人の罠が潜んでいる…',
          };
        });

        const newCourse: BlindCourse = { id: `local_${Date.now()}`, title, creatorName, rounds };
        if (!testMode) {
          try {
            const res = await fetch(`${apiBase}/blind/courses`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ title, creatorName, rounds }),
            });
            if (res.ok) {
              const json = (await res.json()) as { courseId?: string };
              if (json.courseId) newCourse.id = json.courseId;
            }
          } catch {
            // noop
          }
        }
        courses = [newCourse, ...courses];
        selectedCourseIndex = 0;
        createStatus = `「${title}」を公開しました！`;
        sound.playHeavenJackpot();
        updateCourseSelect();
        updateUI();
      });
    }

    syncState();
  };

  const resetChoose = () => {
    clearTimers();
    hideShareOverlay();
    chooseStep = 0;
    choosePicks = [];
    chooseFinished = false;
    animState = 'idle';
    kineticOverlayHtml = '';
    storyChainLine = 'さあ、運命の1日が始まる…！';
    chaosStreak = 0;
    heavenStreak = 0;
    phase = 'playing';
    startedAt = performance.now();
    refreshTells();
    sync3DRound();
    updateUI();
  };

  const resetPredict = async () => {
    clearTimers();
    hideShareOverlay();
    predictStep = 0;
    predictHits = 0;
    predictStreak = 0;
    predictScore = 0;
    predictFinished = false;
    animState = 'idle';
    kineticOverlayHtml = '';
    phase = 'playing';
    predictTargetRun = buildFallbackRun(currentCourse());
    if (!testMode) {
      try {
        const res = await fetch(`${apiBase}/blind/runs?courseKey=${encodeURIComponent(currentCourse().id)}`);
        if (res.ok) {
          const json = (await res.json()) as { ok: boolean; runs?: BlindRun[] };
          const valid = (json.runs ?? []).filter((r) => r.picks.length >= currentCourse().rounds.length);
          if (valid.length > 0) {
            predictTargetRun = valid[Math.floor(Math.random() * valid.length)];
          }
        }
      } catch {
        // noop
      }
    }
    sync3DRound();
    updateUI();
  };

  const handleChoose = (side: 'left' | 'right') => {
    if (role !== 'choose' || chooseFinished || animState !== 'idle') return;
    sound.unlock();
    const course = currentCourse();
    const r = course.rounds[chooseStep];
    const fast = getOptions().reducedMotion;

    // ⚡ 3D立体交差シャッフル割り込み（28%）
    if (!testMode && !fast && !shuffledThisRound && chooseStep >= 1 && Math.random() < 0.28) {
      shuffledThisRound = true;
      const tmp = r.left;
      r.left = r.right;
      r.right = tmp;
      const tmpTell = currentTells.left;
      currentTells.left = currentTells.right;
      currentTells.right = tmpTell;

      animState = 'shuffle';
      kineticOverlayHtml = `<div class="blr-kinetic-cutin">⚡ 緊急3Dシャッフル!! 左右入れ替え!! ⚡</div>`;
      stage3d?.triggerShuffle();
      sound.playUpgradeCrack();
      triggerHaptic([15, 25, 15]);
      updateUI();

      timers.push(
        window.setTimeout(() => {
          animState = 'idle';
          kineticOverlayHtml = '';
          storyChainLine = '⚡ 3Dで左右が入れ替わった！もう一回選べ！';
          sync3DRound();
          updateUI();
        }, 720),
      );
      return;
    }

    const picked = side === 'left' ? r.left : r.right;
    const missed = side === 'left' ? r.right : r.left;

    const finishStep = () => {
      choosePicks.push(side);
      if (picked.chaos) {
        chaosStreak += 1;
        heavenStreak = 0;
      } else {
        heavenStreak += 1;
        chaosStreak = 0;
      }
      storyChainLine =
        picked.aftermath ??
        (picked.chaos ? `💥 「${picked.label}」を引きずって次へ…！` : `✨ 「${picked.label}」で波に乗ってきた！`);

      chooseStep += 1;
      animState = 'idle';
      kineticOverlayHtml = '';

      if (chooseStep >= course.rounds.length) {
        chooseFinished = true;
        const res = computeBuzzViews(course, choosePicks);
        sound.playClear();
        if (!testMode) {
          void fetch(`${apiBase}/blind/runs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              courseKey: course.id,
              playerName: '目隠しチャレンジャー',
              picks: choosePicks,
              chaosScore: res.chaosPct,
            }),
          }).catch(() => {});

          showShareOverlay({
            gameId: GAME_ID,
            gameTitle: '右左どっち？3D日常ショート',
            score: res.score,
            cleared: true,
            extraText: `バズ予想${res.viewsLabel} / カオス度${res.chaosPct}%`,
            onShareClick: (channel) => {
              telemetry.track('share_click', { channel, role: 'choose', score: res.score });
            },
          });
        }
        telemetry.track('game_over', {
          role: 'choose',
          courseId: course.id,
          score: res.score,
          chaosPct: res.chaosPct,
          durationMs: Math.round(performance.now() - startedAt),
          cleared: true,
        });
      } else {
        refreshTells();
        sync3DRound();
      }
      updateUI();
    };

    if (testMode) {
      finishStep();
      return;
    }

    const doFakeout = !fast && Math.random() < 0.3;

    const triggerReveal = () => {
      animState = 'spotlight';
      const banner = picked.chaos ? '💥 うわっ!! カオス罠!!' : '✨ ナイス神引き!!';
      const subCallout = picked.chaos
        ? chaosStreak >= 1
          ? `🔥 カオス${chaosStreak + 1}連発!!`
          : picked.aftermath || 'なんでそっち選んだｗ'
        : heavenStreak >= 1
          ? `😎 神引き${heavenStreak + 1}連続!!`
          : picked.aftermath || '完璧な回避！';

      kineticOverlayHtml = `
        <div class="blr-3d-reveal-callout ${picked.chaos ? 'is-chaos-burst' : 'is-heaven-burst'}">
          <div class="blr-kinetic-banner">${escapeHtml(banner)}</div>
          <div class="blr-3d-reveal-title">${escapeHtml(picked.label)}</div>
          <div class="blr-sub-callout">${escapeHtml(subCallout)}</div>
          <div class="blr-missed-peek">逆の箱: ${missed.icon} ${escapeHtml(missed.label)}</div>
        </div>
      `;
      stage3d?.triggerReveal(side, picked.chaos);
      sound.playClocheOpen();
      if (picked.chaos) {
        sound.playChaosGag();
        triggerHaptic([24, 30, 24]);
      } else {
        sound.playHeavenJackpot();
        triggerHaptic(14);
      }
      updateUI();
    };

    // Phase 1: 3Dカメラドリーイン＆ドラムロール
    animState = 'charging';
    kineticOverlayHtml = `<div class="blr-kinetic-sub">${side === 'left' ? 'LEFT' : 'RIGHT'} オープン…!!</div>`;
    stage3d?.triggerCharge(side);
    sound.playDrumroll(fast ? 0.12 : 0.36);
    triggerHaptic(14);
    updateUI();

    if (doFakeout) {
      timers.push(
        window.setTimeout(() => {
          animState = 'fakeout';
          kineticOverlayHtml = `<div class="blr-kinetic-cutin is-fakeout">✨ …と思わせて!?</div>`;
          sound.playUpgradeCrack();
          updateUI();
        }, 360),
      );
      timers.push(window.setTimeout(triggerReveal, 740));
      timers.push(window.setTimeout(finishStep, 1750));
    } else {
      timers.push(window.setTimeout(triggerReveal, fast ? 100 : 380));
      timers.push(window.setTimeout(finishStep, fast ? 450 : 1380));
    }
  };

  const handlePredict = (guess: 'left' | 'right') => {
    if (role !== 'predict' || predictFinished || animState !== 'idle') return;
    sound.unlock();
    const course = currentCourse();
    const target = predictTargetRun ?? buildFallbackRun(course);
    const actual = target.picks[predictStep] ?? 'left';
    const r = course.rounds[predictStep];
    const picked = actual === 'left' ? r.left : r.right;
    const isHit = guess === actual;

    const finishPredictStep = () => {
      if (isHit) {
        predictHits += 1;
        predictStreak += 1;
        predictScore += 200 * Math.min(4, predictStreak);
      } else {
        predictStreak = 0;
      }
      predictStep += 1;
      animState = 'idle';
      kineticOverlayHtml = '';

      if (predictStep >= course.rounds.length) {
        predictFinished = true;
        sound.playClear();
        if (!testMode) {
          showShareOverlay({
            gameId: GAME_ID,
            gameTitle: '右左どっち？3D予想モード',
            score: predictScore,
            cleared: predictHits >= 3,
            extraText: `予想的中 ${predictHits}/${course.rounds.length}`,
            onShareClick: (channel) => {
              telemetry.track('share_click', { channel, role: 'predict', score: predictScore });
            },
          });
        }
      } else {
        sync3DRound();
      }
      updateUI();
    };

    if (testMode) {
      finishPredictStep();
      return;
    }

    const fast = getOptions().reducedMotion;
    animState = 'spotlight';
    kineticOverlayHtml = `
      <div class="blr-3d-reveal-callout ${isHit ? 'is-heaven-burst' : 'is-chaos-burst'}">
        <div class="blr-kinetic-banner">${isHit ? '🎯 神予想!! 的中!' : '😱 まさかのそっち!!'}</div>
        <div class="blr-3d-reveal-title">${picked.icon} ${escapeHtml(picked.label)}</div>
      </div>
    `;
    stage3d?.triggerReveal(actual, picked.chaos);
    if (isHit) {
      sound.playQuizCorrect();
      triggerHaptic(14);
    } else {
      sound.playQuizWrong();
      triggerHaptic([18, 25, 18]);
    }
    updateUI();

    timers.push(window.setTimeout(finishPredictStep, fast ? 360 : 1150));
  };

  // タブ＆コースイベント
  root.querySelectorAll<HTMLButtonElement>('.blr-tab').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextRole = btn.dataset.role as RoleMode;
      if (nextRole === role) return;
      sound.unlock();
      sound.playUiClick();
      role = nextRole;
      hideShareOverlay();
      if (role === 'choose') resetChoose();
      else if (role === 'predict') await resetPredict();
      else updateUI();
    });
  });

  courseSelect.addEventListener('change', async () => {
    sound.unlock();
    sound.playUiClick();
    selectedCourseIndex = Number(courseSelect.value);
    if (role === 'choose') resetChoose();
    else if (role === 'predict') await resetPredict();
  });

  window.addEventListener('keydown', (e) => {
    if (role === 'choose' && !chooseFinished) {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') handleChoose('left');
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') handleChoose('right');
    } else if (role === 'predict' && !predictFinished) {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') handlePredict('left');
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') handlePredict('right');
    }
  });

  telemetry.track('page_open', { isTestMode: testMode });
  telemetry.track('game_start', { role: 'choose', isTestMode: testMode });
  telemetry.bindAbandonTracking(() => ({
    phase,
    role,
    chooseStep,
    predictStep,
    durationMs: Math.round(performance.now() - startedAt),
  }));

  updateCourseSelect();
  resetChoose();

  // D1のユーザー投稿コースを非同期ロード
  if (!testMode) {
    void fetch(`${apiBase}/blind/courses`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { ok?: boolean; courses?: BlindCourse[] } | null) => {
        if (json?.ok && Array.isArray(json.courses) && json.courses.length > 0) {
          courses = [...BUILTIN_COURSES, ...json.courses];
          updateCourseSelect();
        }
      })
      .catch(() => {});
  }
}
