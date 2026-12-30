import { isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { triggerHaptic } from '../core/options';
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import { getTelemetryApiBase, TelemetryClient } from '../core/telemetry';

const GAME_ID = 'blind-left-right';

interface RoundChoice {
  label: string;
  icon: string;
  chaos: boolean;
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
        left: { label: '焼きたてクロワッサン', icon: '🥐', chaos: false },
        right: { label: '朝から激辛ペヤング', icon: '🌶️', chaos: true },
        hint: 'どっちからも湯気が出てる…',
      },
      {
        scene: '10:30 お出かけ移動',
        left: { label: '全力スキップで駅前通過', icon: '🕺', chaos: true },
        right: { label: 'タクシーで優雅に移動', icon: '🚕', chaos: false },
        hint: '片方はやたら視線を集める…',
      },
      {
        scene: '13:00 ランチタイム',
        left: { label: '話題のカフェでパスタ', icon: '🍝', chaos: false },
        right: { label: '納豆いちごパフェ自作', icon: '🍓', chaos: true },
        hint: '冷蔵庫の奥から異様な気配…',
      },
      {
        scene: '16:00 午後の予定',
        left: { label: '公園の鳩に1時間人生相談', icon: '🐦', chaos: true },
        right: { label: '映画館でまったり鑑賞', icon: '🎬', chaos: false },
        hint: 'どっちも座ってはいる…',
      },
      {
        scene: '21:00 夜の締め',
        left: { label: '温泉＆サウナでととのう', icon: '♨️', chaos: false },
        right: { label: '深夜の全力ラジオ体操', icon: '📻', chaos: true },
        hint: 'いい汗はどっちもかく…',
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
        left: { label: 'ほかほか塩むすび', icon: '🍙', chaos: false },
        right: { label: '冷やし甘酒ゼリー', icon: '🍮', chaos: true },
        hint: '温度差がすごい…',
      },
      {
        scene: 'STEP 2 メイン具材',
        left: { label: 'からあげクン（レギュラー）', icon: '🍗', chaos: false },
        right: { label: '丸ごと酢イカ', icon: '🦑', chaos: true },
        hint: '匂いが強い方が片方ある…',
      },
      {
        scene: 'STEP 3 トッピング',
        left: { label: 'チョコミントアイス乗せ', icon: '🍨', chaos: true },
        right: { label: 'とろける追いチーズ', icon: '🧀', chaos: false },
        hint: 'どっちも溶けるやつ…',
      },
      {
        scene: 'STEP 4 仕上げソース',
        left: { label: '特濃はちみつ', icon: '🍯', chaos: false },
        right: { label: 'わさびチューブ半本', icon: '🟢', chaos: true },
        hint: '鼻にツンとくる予感…',
      },
      {
        scene: 'STEP 5 ドリンク',
        left: { label: 'キンキンのコーラ', icon: '🥤', chaos: false },
        right: { label: '常温の特製青汁', icon: '🥬', chaos: true },
        hint: '色だけ見たら健康そう…',
      },
    ],
  },
];

type RoleMode = 'choose' | 'predict' | 'create';

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * #07 右左どっち？ — 日常ショート動画版（選ぶ側 × 予想する側 × 仕掛ける側の三者構造）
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

  // 選ぶ側（目隠し）の状態
  let chooseStep = 0;
  let choosePicks: Array<'left' | 'right'> = [];
  let chooseFinished = false;

  // 予想する側（視聴者）の状態
  let predictStep = 0;
  let predictHits = 0;
  let predictStreak = 0;
  let predictScore = 0;
  let predictTargetRun: BlindRun | null = null;
  let predictLastFeedback = '';
  let predictFinished = false;

  // 仕掛ける側（出題）の状態
  let createStatus = '';
  let retryCount = 0;
  let startedAt = performance.now();

  const currentCourse = (): BlindCourse =>
    courses[selectedCourseIndex] ?? BUILTIN_COURSES[0];

  const buildFallbackRun = (course: BlindCourse): BlindRun => ({
    id: 0,
    courseKey: course.id,
    playerName: '目隠しAIチャレンジャー',
    picks: course.rounds.map(() => (Math.random() < 0.5 ? 'left' : 'right')),
    chaosScore: 60,
  });

  const loadRemoteCourses = async () => {
    if (testMode) return;
    try {
      const res = await fetch(`${apiBase}/blind/courses`);
      if (res.ok) {
        const json = (await res.json()) as { ok: boolean; courses?: BlindCourse[] };
        if (json.ok && Array.isArray(json.courses)) {
          courses = [...BUILTIN_COURSES, ...json.courses];
          render();
        }
      }
    } catch {
      // オフライン時は内蔵コースのみで動作
    }
  };

  const loadTargetRunForPredict = async () => {
    const course = currentCourse();
    predictTargetRun = buildFallbackRun(course);
    if (testMode) return;
    try {
      const res = await fetch(
        `${apiBase}/blind/runs?courseKey=${encodeURIComponent(course.id)}`,
      );
      if (res.ok) {
        const json = (await res.json()) as { ok: boolean; runs?: BlindRun[] };
        const valid = (json.runs ?? []).filter(
          (r) => r.picks.length >= course.rounds.length,
        );
        if (valid.length > 0) {
          predictTargetRun = valid[Math.floor(Math.random() * valid.length)];
        }
      }
    } catch {
      // フォールバック使用
    }
  };

  const syncState = () => {
    const activeScore =
      role === 'predict'
        ? predictScore
        : chooseFinished
          ? computeBuzzViews(currentCourse(), choosePicks).score
          : chooseStep * 100;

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
    // カオス度が高いほどショート動画的にバズる演出！
    const viewsMan = Math.max(3, Math.round(5 + chaosPct * 1.45 + picks.length * 4));
    const score = 500 + chaosPct * 18;
    return { chaosPct, viewsLabel: `${viewsMan}万再生`, score };
  };

  const resetChoose = () => {
    hideShareOverlay();
    chooseStep = 0;
    choosePicks = [];
    chooseFinished = false;
    phase = 'playing';
    startedAt = performance.now();
  };

  const resetPredict = async () => {
    hideShareOverlay();
    predictStep = 0;
    predictHits = 0;
    predictStreak = 0;
    predictScore = 0;
    predictLastFeedback = '';
    predictFinished = false;
    phase = 'playing';
    await loadTargetRunForPredict();
  };

  const render = () => {
    const course = currentCourse();

    const tabsHtml = `
      <div class="blr-role-tabs" role="tablist">
        <button type="button" class="blr-tab ${role === 'choose' ? 'is-active' : ''}" data-role="choose" id="blr-tab-choose">🙈 選ぶ側</button>
        <button type="button" class="blr-tab ${role === 'predict' ? 'is-active' : ''}" data-role="predict" id="blr-tab-predict">👀 予想する側</button>
        <button type="button" class="blr-tab ${role === 'create' ? 'is-active' : ''}" data-role="create" id="blr-tab-create">😈 仕掛ける側</button>
      </div>
    `;

    const courseSelectHtml =
      role !== 'create'
        ? `
          <div class="blr-course-bar">
            <select id="blr-course-select" class="console-select" aria-label="コース選択">
              ${courses
                .map(
                  (c, idx) =>
                    `<option value="${idx}" ${idx === selectedCourseIndex ? 'selected' : ''}>#${idx + 1} ${escapeHtml(c.title)} (by ${escapeHtml(c.creatorName)})</option>`,
                )
                .join('')}
            </select>
          </div>
        `
        : '';

    let bodyHtml = '';

    // =========================================================================
    // 1. 🙈 選ぶ側（目隠しチャレンジ）
    // =========================================================================
    if (role === 'choose') {
      if (!chooseFinished) {
        const r = course.rounds[chooseStep];
        bodyHtml = `
          <div class="blr-reel">
            <div class="blr-reel-head">
              <span class="blr-live-tag">● SHORT REEL ${chooseStep + 1}/${course.rounds.length}</span>
              <span class="blr-scene-pill">${escapeHtml(r.scene)}</span>
            </div>
            <h2 class="blr-reel-title">「${escapeHtml(course.title)}」</h2>
            <div class="blr-blind-note">🙈 目隠し中！中身は最後に一斉オープン</div>
            ${r.hint ? `<div class="blr-hint-chip">💬 ヒント：${escapeHtml(r.hint)}</div>` : ''}

            <div class="blr-boxes">
              <button type="button" class="blr-box blr-box-left" id="blr-pick-left">
                <span class="blr-box-dir">← LEFT</span>
                <div class="blr-box-q">📦？</div>
                <span class="blr-box-tap">左にする！</span>
              </button>
              <button type="button" class="blr-box blr-box-right" id="blr-pick-right">
                <span class="blr-box-dir">RIGHT →</span>
                <div class="blr-box-q">📦？</div>
                <span class="blr-box-tap">右にする！</span>
              </button>
            </div>
          </div>
        `;
      } else {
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
                  <span class="blr-badge ${picked.chaos ? 'b-chaos' : 'b-safe'}">${picked.chaos ? 'カオス!' : '当たり'}</span>
                </div>
                <div class="blr-reveal-missed">
                  選べなかった方: ${missed.icon} ${escapeHtml(missed.label)}
                </div>
              </li>
            `;
          })
          .join('');

        bodyHtml = `
          <div class="blr-result-reel">
            <div class="blr-buzz-head">
              <span class="blr-live-tag">🎬 目隠しオープン！</span>
              <h3>バズ予想 ${result.viewsLabel}（カオス度 ${result.chaosPct}%）</h3>
            </div>
            <ul class="blr-reveal-list">${revealRows}</ul>
            <div class="blr-result-actions">
              <button type="button" class="play-btn" id="blr-choose-retry">↻ もう1回やる</button>
              <button type="button" class="btn-secondary" id="blr-go-predict">👀 予想する側へ</button>
            </div>
          </div>
        `;
      }
    }

    // =========================================================================
    // 2. 👀 予想する側（中身丸見え・視聴者モード）
    // =========================================================================
    if (role === 'predict') {
      const target = predictTargetRun ?? buildFallbackRun(course);
      if (!predictFinished) {
        const r = course.rounds[predictStep];
        bodyHtml = `
          <div class="blr-reel">
            <div class="blr-reel-head">
              <span class="blr-live-tag">👀 視聴者視点 ${predictStep + 1}/${course.rounds.length}</span>
              <span class="blr-scene-pill">的中 ${predictHits} · SCORE ${predictScore}</span>
            </div>
            <div class="blr-viewer-sub">
              <strong>${escapeHtml(target.playerName)}</strong> は目隠し中！どっちを選ぶと思う？
            </div>
            <div class="blr-scene-banner">${escapeHtml(r.scene)}</div>

            <div class="blr-boxes">
              <button type="button" class="blr-box blr-open-card ${r.left.chaos ? 'is-chaos' : 'is-heaven'}" id="blr-pred-left">
                <span class="blr-box-dir">← 左を選ぶと予想</span>
                <div class="blr-open-icon">${r.left.icon}</div>
                <strong>${escapeHtml(r.left.label)}</strong>
                <span class="blr-badge ${r.left.chaos ? 'b-chaos' : 'b-safe'}">${r.left.chaos ? 'カオス罠' : '天国'}</span>
              </button>
              <button type="button" class="blr-box blr-open-card ${r.right.chaos ? 'is-chaos' : 'is-heaven'}" id="blr-pred-right">
                <span class="blr-box-dir">右を選ぶと予想 →</span>
                <div class="blr-open-icon">${r.right.icon}</div>
                <strong>${escapeHtml(r.right.label)}</strong>
                <span class="blr-badge ${r.right.chaos ? 'b-chaos' : 'b-safe'}">${r.right.chaos ? 'カオス罠' : '天国'}</span>
              </button>
            </div>
            ${predictLastFeedback ? `<div class="blr-feedback">${escapeHtml(predictLastFeedback)}</div>` : ''}
          </div>
        `;
      } else {
        bodyHtml = `
          <div class="blr-result-reel blr-predict-end">
            <span class="blr-live-tag">👀 視聴者予想フィニッシュ！</span>
            <h3>的中 ${predictHits} / ${course.rounds.length} 問</h3>
            <p class="alr-desc">視聴者スコア: <strong>${predictScore.toLocaleString()}</strong></p>
            ${predictLastFeedback ? `<div class="blr-feedback">${escapeHtml(predictLastFeedback)}</div>` : ''}
            <div class="blr-result-actions">
              <button type="button" class="play-btn" id="blr-pred-retry">↻ 別の挑戦者を予想</button>
              <button type="button" class="btn-secondary" id="blr-go-create">😈 自分で仕掛ける</button>
            </div>
          </div>
        `;
      }
    }

    // =========================================================================
    // 3. 😈 仕掛ける側（出題クリエイター）
    // =========================================================================
    if (role === 'create') {
      bodyHtml = `
        <form class="blr-create-form" id="blr-create-form">
          <h3>😈 オリジナル「右左どっち」を仕掛ける</h3>
          <p class="blr-create-lead">天国と奇想天外カオスを3ラウンド仕込んで投稿！他の人が目隠しで挑戦します。</p>
          <input type="text" id="blr-c-title" maxlength="38" value="休日の買い出し右左どっちｗ" placeholder="ショート動画タイトル" required />
          <input type="text" id="blr-c-author" maxlength="16" value="仕掛け人" placeholder="あなたの名前" />

          <div class="blr-c-round">
            <input type="text" class="blr-c-scene" value="STEP 1 飲み物" required />
            <div class="blr-c-pair">
              <input type="text" class="blr-c-left" value="高級フルーツジュース" placeholder="左（当たり）" required />
              <input type="text" class="blr-c-right" value="キンキンのだし汁" placeholder="右（カオス罠）" required />
            </div>
          </div>
          <div class="blr-c-round">
            <input type="text" class="blr-c-scene" value="STEP 2 おやつ" required />
            <div class="blr-c-pair">
              <input type="text" class="blr-c-left" value="焼き立てメロンパン" placeholder="左（当たり）" required />
              <input type="text" class="blr-c-right" value="生ニンニク丸かじり" placeholder="右（カオス罠）" required />
            </div>
          </div>
          <div class="blr-c-round">
            <input type="text" class="blr-c-scene" value="STEP 3 帰り道" required />
            <div class="blr-c-pair">
              <input type="text" class="blr-c-left" value="バスで座って帰る" placeholder="左（当たり）" required />
              <input type="text" class="blr-c-right" value="カニ歩きで帰宅" placeholder="右（カオス罠）" required />
            </div>
          </div>

          <button type="submit" class="play-btn alr-full-btn" id="blr-c-submit">😈 この仕掛けを公開する</button>
          ${createStatus ? `<div class="lb-submitted">${escapeHtml(createStatus)}</div>` : ''}
        </form>
      `;
    }

    root.innerHTML = `
      <div class="blr-stage">
        ${tabsHtml}
        ${courseSelectHtml}
        ${bodyHtml}
      </div>
    `;

    // イベント接続
    root.querySelectorAll<HTMLButtonElement>('.blr-tab').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextRole = btn.dataset.role as RoleMode;
        if (nextRole === role) return;
        role = nextRole;
        hideShareOverlay();
        if (role === 'choose') resetChoose();
        if (role === 'predict') await resetPredict();
        render();
      });
    });

    root.querySelector('#blr-course-select')?.addEventListener('change', async (e) => {
      selectedCourseIndex = Number((e.target as HTMLSelectElement).value);
      if (role === 'choose') resetChoose();
      if (role === 'predict') await resetPredict();
      render();
    });

    // 選ぶ側アクション
    root.querySelector('#blr-pick-left')?.addEventListener('click', () => handleChoose('left'));
    root.querySelector('#blr-pick-right')?.addEventListener('click', () => handleChoose('right'));
    root.querySelector('#blr-choose-retry')?.addEventListener('click', () => {
      retryCount += 1;
      resetChoose();
      render();
    });
    root.querySelector('#blr-go-predict')?.addEventListener('click', async () => {
      role = 'predict';
      await resetPredict();
      render();
    });

    // 予想する側アクション
    root.querySelector('#blr-pred-left')?.addEventListener('click', () => handlePredict('left'));
    root.querySelector('#blr-pred-right')?.addEventListener('click', () => handlePredict('right'));
    root.querySelector('#blr-pred-retry')?.addEventListener('click', async () => {
      retryCount += 1;
      await resetPredict();
      render();
    });
    root.querySelector('#blr-go-create')?.addEventListener('click', () => {
      role = 'create';
      render();
    });

    // 仕掛ける側フォーム
    root.querySelector('#blr-create-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = (root.querySelector<HTMLInputElement>('#blr-c-title')?.value ?? '').trim();
      const creatorName = (root.querySelector<HTMLInputElement>('#blr-c-author')?.value ?? '').trim() || '仕掛け人';
      const scenes = Array.from(root.querySelectorAll<HTMLInputElement>('.blr-c-scene')).map((el) => el.value.trim());
      const lefts = Array.from(root.querySelectorAll<HTMLInputElement>('.blr-c-left')).map((el) => el.value.trim());
      const rights = Array.from(root.querySelectorAll<HTMLInputElement>('.blr-c-right')).map((el) => el.value.trim());

      const rounds: BlindRound[] = scenes.map((sc, i) => {
        // 左右どちらに罠を置くかランダム配置して仕掛けを面白くする
        const flip = Math.random() < 0.5;
        const safeObj: RoundChoice = { label: lefts[i] || '当たり', icon: '✨', chaos: false };
        const chaosObj: RoundChoice = { label: rights[i] || 'カオス罠', icon: '💥', chaos: true };
        return {
          scene: sc || `STEP ${i + 1}`,
          left: flip ? chaosObj : safeObj,
          right: flip ? safeObj : chaosObj,
          hint: '仕掛け人の罠が潜んでいる…',
        };
      });

      const newCourse: BlindCourse = {
        id: `local_${Date.now()}`,
        title,
        creatorName,
        rounds,
      };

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
          // ローカル追加のみ
        }
      }

      courses = [newCourse, ...courses];
      selectedCourseIndex = 0;
      createStatus = `「${title}」を公開しました！選ぶ側・予想する側で遊べます！`;
      sound.playClear();
      render();
    });

    syncState();
  };

  const handleChoose = (side: 'left' | 'right') => {
    if (role !== 'choose' || chooseFinished) return;
    sound.unlock();
    sound.playFlip(side === 'right');
    triggerHaptic(12);

    choosePicks.push(side);
    chooseStep += 1;

    const course = currentCourse();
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
          gameTitle: '右左どっち？日常ショート',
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
    }

    render();
  };

  const handlePredict = (guess: 'left' | 'right') => {
    if (role !== 'predict' || predictFinished) return;
    sound.unlock();
    const course = currentCourse();
    const target = predictTargetRun ?? buildFallbackRun(course);
    const actual = target.picks[predictStep] ?? 'left';
    const r = course.rounds[predictStep];
    const pickedItem = actual === 'left' ? r.left : r.right;

    if (guess === actual) {
      predictHits += 1;
      predictStreak += 1;
      predictScore += 200 * Math.min(4, predictStreak);
      sound.playNearMiss(predictStreak);
      predictLastFeedback = `🎯 的中！チャレンジャーは「${pickedItem.icon} ${pickedItem.label}」を選んだ！`;
    } else {
      predictStreak = 0;
      sound.playLand();
      predictLastFeedback = `😲 外れ！まさかの「${pickedItem.icon} ${pickedItem.label}」を選択！`;
    }

    predictStep += 1;
    if (predictStep >= course.rounds.length) {
      predictFinished = true;
      sound.playClear();
      if (!testMode) {
        showShareOverlay({
          gameId: GAME_ID,
          gameTitle: '右左どっち？予想モード',
          score: predictScore,
          cleared: predictHits >= 3,
          extraText: `予想的中 ${predictHits}/${course.rounds.length}`,
          onShareClick: (channel) => {
            telemetry.track('share_click', { channel, role: 'predict', score: predictScore });
          },
        });
      }
      telemetry.track('game_over', {
        role: 'predict',
        courseId: course.id,
        score: predictScore,
        hits: predictHits,
        cleared: predictHits >= 3,
      });
    }

    render();
  };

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

  render();
  void loadRemoteCourses();
}
