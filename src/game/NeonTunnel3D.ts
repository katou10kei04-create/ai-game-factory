import * as THREE from 'three';
import { GAME_HEIGHT, GAME_WIDTH, isTestMode } from '../core/config';
import { publishGameState, type GamePhase } from '../core/gameState';
import { getOptions, triggerHaptic } from '../core/options';
import { hideShareOverlay, showShareOverlay } from '../core/share';
import { SoundEngine } from '../core/sound';
import { getTimeBucket, TelemetryClient } from '../core/telemetry';

const GAME_ID = 'neon-tunnel-3d';
const NORMAL_DURATION_MS = 60_000;
const TEST_DURATION_MS = 2_500;
const LANE_XS = [-2.4, 0, 2.4] as const;

interface TrackObject {
  kind: 'obstacle' | 'ring';
  lane: 0 | 1 | 2;
  mesh: THREE.Object3D;
  collected: boolean;
}

/**
 * #05 NEON TUNNEL 3D — Three.js WebGL 本格3Dハイスピード・トンネルランナー
 */
export function mountNeonTunnel3D(root: HTMLElement): void {
  const testMode = isTestMode();
  const roundDurationMs = testMode ? TEST_DURATION_MS : NORMAL_DURATION_MS;
  const telemetry = new TelemetryClient(GAME_ID);
  const sound = new SoundEngine();

  root.innerHTML = `
    <div class="nt3d-stage" id="nt3d-stage">
      <div class="nt3d-canvas-host" id="nt3d-canvas-host"></div>
      <div class="nt3d-hud">
        <div class="nt3d-bar"><div class="nt3d-bar-fill" id="nt3d-bar-fill"></div></div>
        <div class="nt3d-hud-row">
          <strong id="nt3d-score">SCORE 0</strong>
          <span id="nt3d-combo"></span>
          <strong id="nt3d-timer">${(roundDurationMs / 1000).toFixed(1)}s</strong>
        </div>
      </div>
      <div class="nt3d-overlay" id="nt3d-title">
        <div class="nt3d-card">
          <div class="nt3d-kicker">THREE.JS WEBGL 3D</div>
          <h2>NEON TUNNEL 3D</h2>
          <p>左/右タップ（または ← / → キー）で3レーン高速飛行！<br/>赤バリアをかわし、金リングをくぐって60秒ワープ完走を目指せ。</p>
          <button type="button" class="play-btn nt3d-start-btn" id="nt3d-start-btn">▶ 3Dフライト開始</button>
        </div>
      </div>
      <div class="nt3d-overlay nt3d-hidden" id="nt3d-gameover">
        <div class="nt3d-card">
          <h2 id="nt3d-over-title">GAME OVER</h2>
          <p id="nt3d-over-stats"></p>
          <button type="button" class="play-btn nt3d-start-btn" id="nt3d-retry-btn">↻ リトライ</button>
        </div>
      </div>
    </div>
  `;

  const host = root.querySelector<HTMLElement>('#nt3d-canvas-host')!;
  const scoreEl = root.querySelector<HTMLElement>('#nt3d-score')!;
  const comboEl = root.querySelector<HTMLElement>('#nt3d-combo')!;
  const timerEl = root.querySelector<HTMLElement>('#nt3d-timer')!;
  const barFillEl = root.querySelector<HTMLElement>('#nt3d-bar-fill')!;
  const titleOverlay = root.querySelector<HTMLElement>('#nt3d-title')!;
  const overOverlay = root.querySelector<HTMLElement>('#nt3d-gameover')!;
  const overTitleEl = root.querySelector<HTMLElement>('#nt3d-over-title')!;
  const overStatsEl = root.querySelector<HTMLElement>('#nt3d-over-stats')!;

  // Three.js シーン構築
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060a18);
  scene.fog = new THREE.FogExp2(0x060a18, 0.022);

  const camera = new THREE.PerspectiveCamera(64, GAME_WIDTH / GAME_HEIGHT, 0.1, 140);
  camera.position.set(0, 2.7, 6.2);
  camera.lookAt(0, 0.6, -18);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  host.appendChild(renderer.domElement);

  const resize = () => {
    const h = window.innerHeight;
    const w = Math.min(window.innerWidth, Math.round((h * GAME_WIDTH) / GAME_HEIGHT));
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  // ライティング
  scene.add(new THREE.AmbientLight(0x94a3b8, 0.9));
  const dirLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
  dirLight.position.set(4, 10, 6);
  scene.add(dirLight);
  const rimLight = new THREE.PointLight(0xe879f9, 2.2, 35);
  rimLight.position.set(0, 4, -8);
  scene.add(rimLight);

  // 3レーン床＆ネオングリッド
  const grid = new THREE.GridHelper(18, 28, 0x38bdf8, 0x1e293b);
  grid.position.set(0, -0.5, -24);
  grid.scale.z = 3.5;
  scene.add(grid);

  // レーンガイドライン
  const laneMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.25 });
  for (const lx of [-3.6, -1.2, 1.2, 3.6]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 120), laneMat);
    strip.position.set(lx, -0.48, -48);
    scene.add(strip);
  }

  // トンネルアーチリング群
  const tunnelRings: THREE.Mesh[] = [];
  const tunnelGeo = new THREE.TorusGeometry(6.4, 0.06, 8, 28, Math.PI);
  const tunnelMat = new THREE.MeshBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.45 });
  for (let i = 0; i < 12; i++) {
    const arch = new THREE.Mesh(tunnelGeo, tunnelMat);
    arch.position.set(0, -0.5, -i * 9);
    scene.add(arch);
    tunnelRings.push(arch);
  }

  // 自機（3D デルタファイター）
  const ship = new THREE.Group();
  const hullGeo = new THREE.ConeGeometry(0.58, 1.9, 4);
  hullGeo.rotateX(-Math.PI / 2);
  hullGeo.rotateZ(Math.PI / 4);
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.65,
    metalness: 0.5,
    roughness: 0.25,
  });
  const hull = new THREE.Mesh(hullGeo, hullMat);
  ship.add(hull);

  const wingGeo = new THREE.BoxGeometry(1.75, 0.08, 0.65);
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.4,
  });
  const wings = new THREE.Mesh(wingGeo, wingMat);
  wings.position.set(0, -0.05, 0.35);
  ship.add(wings);

  const thruster = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xf472b6 }),
  );
  thruster.position.set(0, 0, 0.95);
  ship.add(thruster);

  ship.position.set(0, 0.35, 0);
  scene.add(ship);

  // 共有ジオメトリ・マテリアル
  const obstacleGeo = new THREE.BoxGeometry(1.75, 1.35, 1.3);
  const obstacleMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xe11d48,
    emissiveIntensity: 0.75,
    roughness: 0.3,
  });
  const ringGeo = new THREE.TorusGeometry(0.85, 0.12, 10, 24);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.85,
    metalness: 0.6,
    roughness: 0.2,
  });

  // ゲーム状態
  let phase: GamePhase = 'title';
  let lane: 0 | 1 | 2 = 1;
  let score = 0;
  let bestScore = 0;
  let elapsedMs = 0;
  let retryCount = 0;
  let cleared = false;
  let ringsCollected = 0;
  let combo = 0;
  let spawnAccMs = 0;
  let objects: TrackObject[] = [];
  let gameOverAt = 0;

  const clearObjects = () => {
    for (const o of objects) {
      scene.remove(o.mesh);
    }
    objects = [];
  };

  const syncState = () => {
    const remainingMs =
      phase === 'playing'
        ? Math.max(0, Math.round(roundDurationMs - elapsedMs))
        : phase === 'title'
          ? roundDurationMs
          : 0;
    const progress =
      phase === 'playing'
        ? Math.min(1, elapsedMs / roundDurationMs)
        : phase === 'gameover' && cleared
          ? 1
          : 0;

    scoreEl.textContent = `SCORE ${score}`;
    comboEl.textContent = combo >= 2 ? `RING x${combo}` : '';
    timerEl.textContent = `${(remainingMs / 1000).toFixed(1)}s`;
    barFillEl.style.width = `${progress * 100}%`;

    publishGameState({
      gameId: GAME_ID,
      phase,
      score,
      bestScore,
      elapsedMs: Math.round(elapsedMs),
      remainingMs,
      retryCount,
      isTestMode: testMode,
      custom: {
        lane,
        ringsCollected,
        combo,
        cleared,
        engine: 'three.js',
        upcomingObstacles: objects
          .filter((o) => o.kind === 'obstacle')
          .map((o) => ({ lane: o.lane, z: Number(o.mesh.position.z.toFixed(1)) })),
      },
    });
  };

  const startRound = (isRetry: boolean) => {
    sound.unlock();
    hideShareOverlay();
    clearObjects();

    phase = 'playing';
    lane = 1;
    score = 0;
    elapsedMs = 0;
    cleared = false;
    ringsCollected = 0;
    combo = 0;
    spawnAccMs = 400;
    ship.position.x = LANE_XS[lane];
    ship.rotation.z = 0;

    titleOverlay.classList.add('nt3d-hidden');
    overOverlay.classList.add('nt3d-hidden');
    sound.playStart();

    if (isRetry) {
      telemetry.track('retry', { retryCount });
    }
    telemetry.track('game_start', { isRetry, isTestMode: testMode });
    syncState();
  };

  const finishRound = (didClear: boolean) => {
    phase = 'gameover';
    cleared = didClear;
    gameOverAt = performance.now();
    if (didClear) {
      score += 600;
      sound.playClear();
    } else {
      sound.playHit();
      triggerHaptic([30, 40, 30]);
    }
    bestScore = Math.max(bestScore, score);

    overTitleEl.textContent = didClear ? '60s WARP CLEAR!' : 'CRASHED';
    overTitleEl.style.color = didClear ? '#34d399' : '#f87171';
    overStatsEl.innerHTML = `SCORE: <strong>${score}</strong> (BEST: ${bestScore})<br/>TIME: ${(elapsedMs / 1000).toFixed(1)}s · RINGS: ${ringsCollected}`;
    overOverlay.classList.remove('nt3d-hidden');

    if (!testMode) {
      showShareOverlay({
        gameId: GAME_ID,
        gameTitle: 'NEON TUNNEL 3D',
        score,
        cleared: didClear,
        extraText: `リング${ringsCollected}個獲得`,
        onShareClick: (channel) => {
          telemetry.track('share_click', { channel, score, cleared: didClear });
        },
      });
    }

    telemetry.track('game_over', {
      score,
      bestScore,
      durationMs: Math.round(elapsedMs),
      timeBucket: getTimeBucket(elapsedMs, didClear),
      cleared: didClear,
      ringsCollected,
      reason: didClear ? 'survived_60s' : 'obstacle_hit',
    });
    syncState();
  };

  const moveLane = (delta: -1 | 1) => {
    if (phase !== 'playing') return;
    const next = Math.min(2, Math.max(0, lane + delta)) as 0 | 1 | 2;
    if (next !== lane) {
      lane = next;
      sound.playFlip(delta > 0);
      triggerHaptic(10);
      syncState();
    }
  };

  const spawnWave = () => {
    if (testMode) return;
    // 必ず最低1レーンは開ける（詰みゼロ保証）
    const safeLane = Math.floor(Math.random() * 3) as 0 | 1 | 2;
    const obstacleCount = Math.random() < 0.55 ? 2 : 1;
    const candidateLanes = ([0, 1, 2] as const).filter((l) => l !== safeLane);

    for (let i = 0; i < obstacleCount; i++) {
      const obsLane = candidateLanes[i];
      const mesh = new THREE.Mesh(obstacleGeo, obstacleMat);
      mesh.position.set(LANE_XS[obsLane], 0.3, -92);
      scene.add(mesh);
      objects.push({ kind: 'obstacle', lane: obsLane, mesh, collected: false });
    }

    // 70%の確率で安全レーンに黄金リングを配置
    if (Math.random() < 0.72) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(LANE_XS[safeLane], 0.55, -92);
      scene.add(ring);
      objects.push({ kind: 'ring', lane: safeLane, mesh: ring, collected: false });
    }
  };

  // 入力バインド
  root.querySelector('#nt3d-start-btn')?.addEventListener('click', () => startRound(false));
  root.querySelector('#nt3d-retry-btn')?.addEventListener('click', () => {
    if (!testMode && performance.now() - gameOverAt < 300) return;
    retryCount += 1;
    startRound(true);
  });

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (phase !== 'playing') return;
    const rect = renderer.domElement.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    moveLane(relX < rect.width / 2 ? -1 : 1);
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') moveLane(-1);
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') moveLane(1);
    else if (e.code === 'Space' || e.code === 'Enter') {
      if (phase === 'title') startRound(false);
      else if (phase === 'gameover') {
        if (!testMode && performance.now() - gameOverAt < 300) return;
        retryCount += 1;
        startRound(true);
      }
    }
  });

  telemetry.track('page_open', {
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    isTestMode: testMode,
  });

  telemetry.bindAbandonTracking(() => ({
    phase,
    score,
    durationMs: Math.round(elapsedMs),
    timeBucket: getTimeBucket(elapsedMs, cleared),
    retryCount,
  }));

  syncState();

  // メイン 3D ループ
  let lastTime = performance.now();
  const loop = (now: number) => {
    const deltaMs = Math.min(50, now - lastTime);
    const dt = deltaMs / 1000;
    lastTime = now;

    const progress = phase === 'playing' ? Math.min(1, elapsedMs / roundDurationMs) : 0;
    const speed = phase === 'playing' ? 34 + progress * 28 : 14;

    // トンネルアーチの前進
    for (const arch of tunnelRings) {
      arch.position.z += speed * dt;
      if (arch.position.z > 8) {
        arch.position.z -= 108;
      }
    }

    if (phase === 'playing') {
      elapsedMs += deltaMs;

      // 自機の滑らかなレーン移動＆3Dロール傾斜
      const targetX = LANE_XS[lane];
      const dx = targetX - ship.position.x;
      ship.position.x += dx * Math.min(1, dt * 15);
      ship.rotation.z = THREE.MathUtils.clamp(-dx * 0.28, -0.45, 0.45);
      ship.position.y = 0.35 + Math.sin(now * 0.008) * 0.06;

      // カメラ追従＆高速ワープFOV
      camera.position.x += (ship.position.x * 0.35 - camera.position.x) * Math.min(1, dt * 8);
      const targetFov = getOptions().reducedMotion ? 64 : 64 + progress * 14;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4);
        camera.updateProjectionMatrix();
      }

      // 障害物＆リング生成
      spawnAccMs -= deltaMs;
      if (spawnAccMs <= 0) {
        spawnWave();
        spawnAccMs = Math.max(460, 880 - progress * 360);
      }

      // オブジェクト移動＆当たり判定
      for (let i = objects.length - 1; i >= 0; i--) {
        const obj = objects[i];
        obj.mesh.position.z += speed * dt;
        if (obj.kind === 'ring') {
          obj.mesh.rotation.z += dt * 3.2;
        }

        const zDist = Math.abs(obj.mesh.position.z - ship.position.z);
        const xDist = Math.abs(obj.mesh.position.x - ship.position.x);

        if (!obj.collected && zDist < 1.15 && xDist < 1.05) {
          if (obj.kind === 'obstacle') {
            finishRound(false);
            break;
          } else {
            obj.collected = true;
            ringsCollected += 1;
            combo += 1;
            score += 150 * Math.min(5, combo);
            sound.playNearMiss(combo);
            triggerHaptic(12);
            scene.remove(obj.mesh);
            objects.splice(i, 1);
            continue;
          }
        }

        if (obj.mesh.position.z > 8) {
          if (obj.kind === 'ring' && !obj.collected) {
            combo = 0;
          }
          scene.remove(obj.mesh);
          objects.splice(i, 1);
        }
      }

      // 時間経過スコア
      const timeScore = Math.floor(elapsedMs / 80);
      score = Math.max(score, timeScore);

      if (phase === 'playing' && elapsedMs >= roundDurationMs) {
        finishRound(true);
      } else if (phase === 'playing') {
        syncState();
      }
    }

    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };

  requestAnimationFrame(loop);
}
