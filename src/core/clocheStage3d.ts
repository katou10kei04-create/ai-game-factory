import * as THREE from 'three';
import { getOptions } from './options';

export type ClocheTell = 'wobble' | 'steam' | 'glint' | 'calm';
export type Stage3DMode = 'blind' | 'open';

export interface Stage3DRoundVisual {
  mode: Stage3DMode;
  leftIcon: string;
  rightIcon: string;
  leftChaos: boolean;
  rightChaos: boolean;
  leftTell: ClocheTell;
  rightTell: ClocheTell;
}

interface ClocheRig {
  root: THREE.Group;
  lidGroup: THREE.Group;
  baseGlow: THREE.Mesh;
  itemBillboard: THREE.Sprite;
  beam: THREE.Mesh;
  tell: ClocheTell;
  baseX: number;
  lidFlyVel: THREE.Vector3;
  lidSpinVel: THREE.Vector3;
  lidFlying: boolean;
}

/**
 * プロシージャル高解像度Canvasテクスチャ（外部画像0KBでくっきりした絵文字＆発光アイコンを3D空間に浮かせる）
 */
function createItemSpriteTexture(icon: string, isChaos: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(128, 128, 14, 128, 128, 120);
  grad.addColorStop(0, isChaos ? 'rgba(236, 72, 153, 0.55)' : 'rgba(56, 189, 248, 0.55)');
  grad.addColorStop(0.6, isChaos ? 'rgba(239, 68, 68, 0.16)' : 'rgba(52, 211, 153, 0.16)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.font = '136px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(icon, 128, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 外部HDRなしで銀クロッシュに本物の金属スタジオ反射を与える軽量プロシージャル環境マップ
 */
function buildStudioEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1124);

  const stripMat1 = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
  const stripMat2 = new THREE.MeshBasicMaterial({ color: 0xf472b6 });
  const stripMat3 = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const topPanel = new THREE.Mesh(new THREE.PlaneGeometry(14, 4), stripMat1);
  topPanel.position.set(0, 6, 0);
  topPanel.rotation.x = Math.PI / 2;
  envScene.add(topPanel);

  const leftPanel = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), stripMat2);
  leftPanel.position.set(-7, 2.5, 2);
  leftPanel.rotation.y = Math.PI / 2;
  envScene.add(leftPanel);

  const rightPanel = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), stripMat3);
  rightPanel.position.set(7, 2.5, 2);
  rightPanel.rotation.y = -Math.PI / 2;
  envScene.add(rightPanel);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

/**
 * 共通3D演出ステージ基盤（軽量 InstancedMesh + 旋盤銀クロッシュ + 映画的カメラワーク）
 */
export class ClocheStage3D {
  private readonly host: HTMLElement;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  private readonly leftRig: ClocheRig;
  private readonly rightRig: ClocheRig;
  private readonly spotLight: THREE.SpotLight;
  private readonly moodLight: THREE.PointLight;

  // 1ドローコール InstancedMesh 3Dパーティクル（スパーク＋湯気兼用で超軽量）
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particles: Array<{
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    life: number;
    maxLife: number;
    scale: number;
  }> = [];
  private readonly dummy = new THREE.Object3D();

  private camTargetPos = new THREE.Vector3(0, 3.0, 7.6);
  private camTargetLook = new THREE.Vector3(0, 0.85, 0);
  private camCurrentLook = new THREE.Vector3(0, 0.85, 0);
  private camRollTarget = 0;
  private camRollCurrent = 0;
  private shakeIntensity = 0;

  private shuffleActive = false;
  private shuffleProgress = 0;
  private chargingSide: 'left' | 'right' | null = null;
  private currentMode: Stage3DMode = 'blind';
  private hoveredSide: 'left' | 'right' | null = null;

  private rafId = 0;
  private disposed = false;
  private onPick?: (side: 'left' | 'right') => void;

  constructor(host: HTMLElement, onPick?: (side: 'left' | 'right') => void) {
    this.host = host;
    this.onPick = onPick;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090f22);
    this.scene.fog = new THREE.FogExp2(0x090f22, 0.045);

    this.camera = new THREE.PerspectiveCamera(44, 16 / 10, 0.1, 60);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.host.appendChild(this.renderer.domElement);

    // プロシージャルスタジオ環境反射（金属クロッシュが本物のように光る！）
    this.scene.environment = buildStudioEnvMap(this.renderer);

    // ライティング
    this.scene.add(new THREE.AmbientLight(0x94a3b8, 0.55));
    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.25);
    keyLight.position.set(3, 8, 5);
    this.scene.add(keyLight);

    this.spotLight = new THREE.SpotLight(0x7dd3fc, 18, 22, Math.PI / 4.2, 0.45, 1.2);
    this.spotLight.position.set(0, 7.5, 2.5);
    this.scene.add(this.spotLight);
    this.scene.add(this.spotLight.target);

    this.moodLight = new THREE.PointLight(0x6366f1, 4, 18);
    this.moodLight.position.set(0, 3.2, -3.5);
    this.scene.add(this.moodLight);

    // スタジオの鏡面ショーテーブル＆ネオンエッジ
    const tableGeo = new THREE.CylinderGeometry(5.6, 6.2, 0.5, 40);
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0x111a32,
      metalness: 0.72,
      roughness: 0.22,
    });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.position.set(0, -0.25, 0);
    this.scene.add(table);

    const rimRing = new THREE.Mesh(
      new THREE.TorusGeometry(5.62, 0.045, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    );
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.set(0, 0.01, 0);
    this.scene.add(rimRing);

    // 背景のスタジオ縦ライトピラー（奥行き演出）
    const pillarGeo = new THREE.BoxGeometry(0.12, 8, 0.12);
    const pillarColors = [0x38bdf8, 0x818cf8, 0xec4899, 0x818cf8, 0x38bdf8];
    pillarColors.forEach((col, idx) => {
      const p = new THREE.Mesh(
        pillarGeo,
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.4 }),
      );
      p.position.set((idx - 2) * 2.4, 3.5, -5.5);
      this.scene.add(p);
    });

    // 左右の精密銀クロッシュ（LatheGeometry）
    this.leftRig = this.createClocheRig(-2.05, 0x38bdf8);
    this.rightRig = this.createClocheRig(2.05, 0xec4899);
    this.scene.add(this.leftRig.root);
    this.scene.add(this.rightRig.root);

    // 1ドローコール InstancedMesh 3Dパーティクル（最大64個）
    const pGeo = new THREE.OctahedronGeometry(0.11, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, 64);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 64; i++) {
      this.particles.push({
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        scale: 0,
      });
      this.dummy.position.set(0, -10, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.scene.add(this.particleMesh);

    this.resize();
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);

    this.animate(performance.now());
  }

  private createClocheRig(x: number, accentHex: number): ClocheRig {
    const root = new THREE.Group();
    root.position.set(x, 0, 0);

    // 皿（シルバープレート）
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(1.42, 1.24, 0.12, 32),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.9,
        roughness: 0.18,
      }),
    );
    plate.position.y = 0.06;
    root.add(plate);

    // 発光ベースリング
    const baseGlow = new THREE.Mesh(
      new THREE.TorusGeometry(1.46, 0.045, 8, 36),
      new THREE.MeshBasicMaterial({ color: accentHex }),
    );
    baseGlow.rotation.x = Math.PI / 2;
    baseGlow.position.y = 0.04;
    root.add(baseGlow);

    // 旋盤形状（LatheGeometry）で本物の高級銀クロッシュの丸みを生成
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(1.26, 0),
      new THREE.Vector2(1.24, 0.18),
      new THREE.Vector2(1.12, 0.56),
      new THREE.Vector2(0.86, 0.96),
      new THREE.Vector2(0.45, 1.22),
      new THREE.Vector2(0.14, 1.32),
      new THREE.Vector2(0.0, 1.34),
    ];
    const domeGeo = new THREE.LatheGeometry(pts, 32);
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.96,
      roughness: 0.1,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);

    // 取っ手（丸ノブ）
    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 16, 16),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        metalness: 0.95,
        roughness: 0.08,
      }),
    );
    knob.position.y = 1.44;

    // フタの縁のアクセント帯
    const lidBand = new THREE.Mesh(
      new THREE.TorusGeometry(1.25, 0.035, 8, 32),
      new THREE.MeshBasicMaterial({ color: accentHex }),
    );
    lidBand.rotation.x = Math.PI / 2;
    lidBand.position.y = 0.06;

    const lidGroup = new THREE.Group();
    lidGroup.position.y = 0.12;
    lidGroup.add(dome, knob, lidBand);
    root.add(lidGroup);

    // 開封時に立ち上がる光の柱
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 1.2, 4.6, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beam.position.y = 2.3;
    root.add(beam);

    // 中の主役アイテム（高解像度スプライト）
    const spriteMat = new THREE.SpriteMaterial({ transparent: true, opacity: 0 });
    const itemBillboard = new THREE.Sprite(spriteMat);
    itemBillboard.position.set(0, 0.95, 0);
    itemBillboard.scale.set(1.65, 1.65, 1);
    root.add(itemBillboard);

    return {
      root,
      lidGroup,
      baseGlow,
      itemBillboard,
      beam,
      tell: 'calm',
      baseX: x,
      lidFlyVel: new THREE.Vector3(),
      lidSpinVel: new THREE.Vector3(),
      lidFlying: false,
    };
  }

  setRoundVisual(v: Stage3DRoundVisual): void {
    this.currentMode = v.mode;
    this.chargingSide = null;
    this.shuffleActive = false;

    this.resetRig(this.leftRig, v.leftIcon, v.leftChaos, v.leftTell, v.mode === 'open');
    this.resetRig(this.rightRig, v.rightIcon, v.rightChaos, v.rightTell, v.mode === 'open');

    // カメラを正面やや引きのスタジオ位置へリセット
    this.camTargetPos.set(0, 3.0, 7.6);
    this.camTargetLook.set(0, 0.85, 0);
    this.camRollTarget = 0;
    this.spotLight.target.position.set(0, 0.5, 0);
    this.spotLight.color.setHex(0x7dd3fc);
    this.moodLight.color.setHex(0x6366f1);
  }

  private resetRig(
    rig: ClocheRig,
    icon: string,
    isChaos: boolean,
    tell: ClocheTell,
    openImmediately: boolean,
  ): void {
    rig.root.position.set(rig.baseX, 0, 0);
    rig.tell = tell;
    rig.lidFlying = false;
    rig.lidGroup.position.set(0, 0.12, 0);
    rig.lidGroup.rotation.set(0, 0, 0);
    rig.lidGroup.visible = !openImmediately;

    const tex = createItemSpriteTexture(icon, isChaos);
    const mat = rig.itemBillboard.material as THREE.SpriteMaterial;
    mat.map?.dispose();
    mat.map = tex;
    mat.opacity = openImmediately ? 1 : 0;
    mat.needsUpdate = true;
    rig.itemBillboard.position.set(0, openImmediately ? 1.05 : 0.65, 0);

    const beamMat = rig.beam.material as THREE.MeshBasicMaterial;
    beamMat.opacity = 0;
  }

  /** ⚡ 立体交差シャッフル（手前と奥を使って2つの銀クロッシュが高速スワップ！） */
  triggerShuffle(): void {
    this.shuffleActive = true;
    this.shuffleProgress = 0;
    this.camTargetPos.set(0, 3.7, 8.2);
    this.camRollTarget = -0.05;
    this.moodLight.color.setHex(0xf59e0b);
  }

  /** 🎥 選択→ドリーイン＆スポットライト絞り込み */
  triggerCharge(side: 'left' | 'right'): void {
    this.chargingSide = side;
    const rig = side === 'left' ? this.leftRig : this.rightRig;
    this.camTargetPos.set(rig.baseX * 0.72, 2.35, 4.9);
    this.camTargetLook.set(rig.baseX, 0.9, 0);
    this.camRollTarget = side === 'left' ? -0.065 : 0.065;
    this.spotLight.target.position.set(rig.baseX, 0.5, 0);
    this.spotLight.color.setHex(0xfef08a);
  }

  /** 💥 銀クロッシュのフタが3D放物線で吹き飛び、中身が光柱とともに浮上！ */
  triggerReveal(side: 'left' | 'right', isChaos: boolean): void {
    this.chargingSide = null;
    const rig = side === 'left' ? this.leftRig : this.rightRig;

    // フタを3D空間で放物線飛行させる
    rig.lidFlying = true;
    rig.lidFlyVel.set(side === 'left' ? -2.2 : 2.2, 7.6, 2.4);
    rig.lidSpinVel.set(4.5, 3.0, side === 'left' ? 5.5 : -5.5);

    // アイテムと光柱を解放
    (rig.itemBillboard.material as THREE.SpriteMaterial).opacity = 1;
    const beamMat = rig.beam.material as THREE.MeshBasicMaterial;
    beamMat.color.setHex(isChaos ? 0xec4899 : 0x34d399);
    beamMat.opacity = 0.34;

    // カメラインパクト（少し引きながら揺らす）
    this.camTargetPos.set(rig.baseX * 0.55, 2.55, 5.7);
    this.camTargetLook.set(rig.baseX, 1.15, 0);
    this.camRollTarget = isChaos ? (side === 'left' ? 0.07 : -0.07) : 0;
    this.shakeIntensity = getOptions().reducedMotion ? 0 : isChaos ? 0.24 : 0.1;

    this.spotLight.color.setHex(isChaos ? 0xf43f5e : 0x34d399);
    this.moodLight.color.setHex(isChaos ? 0xef4444 : 0x10b981);

    // 3Dスパーク爆発（1ドローコール InstancedMesh）
    const pMat = this.particleMesh.material as THREE.MeshBasicMaterial;
    pMat.color.setHex(isChaos ? 0xf472b6 : 0xfef08a);
    this.emitBurst(rig.baseX, 0.9, 0, getOptions().reducedMotion ? 14 : 42);
  }

  private emitBurst(x: number, y: number, z: number, count: number): void {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.life <= 0) {
        p.pos.set(x, y, z);
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.6 + Math.random() * 3.4;
        p.vel.set(Math.cos(angle) * speed, 2.6 + Math.random() * 3.8, Math.sin(angle) * speed);
        p.maxLife = 0.55 + Math.random() * 0.45;
        p.life = p.maxLife;
        p.scale = 0.65 + Math.random() * 0.85;
        spawned += 1;
        if (spawned >= count) break;
      }
    }
  }

  private emitTellSteam(rig: ClocheRig): void {
    for (const p of this.particles) {
      if (p.life <= 0) {
        const a = Math.random() * Math.PI * 2;
        p.pos.set(rig.baseX + Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9);
        p.vel.set(Math.cos(a) * 0.35, 1.3 + Math.random() * 0.7, Math.sin(a) * 0.35);
        p.maxLife = 0.7;
        p.life = 0.7;
        p.scale = 0.55;
        break;
      }
    }
  }

  private readonly handleResize = () => this.resize();

  private resize(): void {
    if (this.disposed) return;
    const rect = this.host.getBoundingClientRect();
    const w = Math.max(260, Math.round(rect.width || 380));
    const h = Math.max(220, Math.round(rect.height || 260));
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private pickSideFromPointer(clientX: number, clientY: number): 'left' | 'right' | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hitsLeft = this.raycaster.intersectObject(this.leftRig.root, true);
    const hitsRight = this.raycaster.intersectObject(this.rightRig.root, true);
    if (hitsLeft.length > 0 && hitsRight.length === 0) return 'left';
    if (hitsRight.length > 0 && hitsLeft.length === 0) return 'right';
    if (hitsLeft.length > 0 && hitsRight.length > 0) {
      return hitsLeft[0].distance <= hitsRight[0].distance ? 'left' : 'right';
    }
    return this.pointer.x < 0 ? 'left' : 'right';
  }

  private readonly handlePointerMove = (e: PointerEvent) => {
    this.hoveredSide = this.pickSideFromPointer(e.clientX, e.clientY);
  };

  private readonly handlePointerDown = (e: PointerEvent) => {
    const side = this.pickSideFromPointer(e.clientX, e.clientY);
    if (side) {
      this.onPick?.(side);
    }
  };

  private lastFrameMs = performance.now();
  private steamAcc = 0;

  private readonly animate = (now: number) => {
    if (this.disposed) return;
    const dt = Math.min(0.05, (now - this.lastFrameMs) / 1000);
    this.lastFrameMs = now;
    const t = now * 0.001;

    // 1. 立体交差シャッフル（Z軸の円軌道で2つの銀クロッシュがすれ違う！）
    if (this.shuffleActive) {
      this.shuffleProgress += dt * 2.9;
      const angle = Math.min(Math.PI, this.shuffleProgress * Math.PI);
      const radius = 2.05;
      this.leftRig.root.position.set(-Math.cos(angle) * radius, 0, Math.sin(angle) * 1.45);
      this.rightRig.root.position.set(Math.cos(angle) * radius, 0, -Math.sin(angle) * 1.45);
      if (this.shuffleProgress >= 1) {
        this.shuffleActive = false;
        this.leftRig.root.position.set(this.leftRig.baseX, 0, 0);
        this.rightRig.root.position.set(this.rightRig.baseX, 0, 0);
        this.camTargetPos.set(0, 3.0, 7.6);
        this.camRollTarget = 0;
      }
    }

    // 2. 各クロッシュの挙動（Tell）＆フタ放物線物理
    this.steamAcc += dt;
    const doSteam = this.steamAcc > 0.24;
    if (doSteam) this.steamAcc = 0;

    for (const [side, rig] of [
      ['left', this.leftRig],
      ['right', this.rightRig],
    ] as const) {
      if (rig.lidFlying) {
        rig.lidFlyVel.y -= 16 * dt;
        rig.lidGroup.position.addScaledVector(rig.lidFlyVel, dt);
        rig.lidGroup.rotation.x += rig.lidSpinVel.x * dt;
        rig.lidGroup.rotation.y += rig.lidSpinVel.y * dt;
        rig.lidGroup.rotation.z += rig.lidSpinVel.z * dt;
        // 中身がふわっと浮上
        rig.itemBillboard.position.y += (1.32 - rig.itemBillboard.position.y) * Math.min(1, dt * 8);
      } else if (this.currentMode === 'blind') {
        if (this.chargingSide === side) {
          rig.lidGroup.rotation.z = Math.sin(t * 48) * 0.12;
          rig.lidGroup.position.y = 0.12 + Math.abs(Math.sin(t * 40)) * 0.08;
        } else if (rig.tell === 'wobble') {
          rig.lidGroup.rotation.z = Math.sin(t * 11) * 0.075;
          rig.lidGroup.position.y = 0.12 + Math.abs(Math.sin(t * 11)) * 0.04;
        } else if (rig.tell === 'steam') {
          rig.lidGroup.rotation.z = Math.sin(t * 4) * 0.025;
          if (doSteam) this.emitTellSteam(rig);
        } else if (rig.tell === 'glint') {
          rig.lidGroup.rotation.y += dt * 0.6;
          rig.baseGlow.scale.setScalar(1 + Math.sin(t * 6) * 0.04);
        } else {
          rig.lidGroup.rotation.z *= 0.85;
          rig.lidGroup.position.y = 0.12;
        }

        // ホバー時の軽い浮き上がり
        const hoverScale = this.hoveredSide === side ? 1.05 : 1;
        rig.root.scale.lerp(new THREE.Vector3(hoverScale, hoverScale, hoverScale), Math.min(1, dt * 10));
      } else {
        // 視聴者オープンモード：中身が軽く浮遊
        rig.itemBillboard.position.y = 1.05 + Math.sin(t * 3 + (side === 'left' ? 0 : 1.5)) * 0.08;
      }
    }

    // 3. InstancedMesh 3Dパーティクル更新
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vel.y -= 6.2 * dt;
        p.pos.addScaledVector(p.vel, dt);
        const s = Math.max(0, (p.life / p.maxLife) * p.scale);
        this.dummy.position.copy(p.pos);
        this.dummy.rotation.set(t * 4 + i, t * 3, 0);
        this.dummy.scale.setScalar(s);
      } else {
        this.dummy.position.set(0, -10, 0);
        this.dummy.scale.setScalar(0);
      }
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    // 4. 映画的カメラ補間＋微呼吸＋シェイク
    const idleBreathX = this.chargingSide || this.shuffleActive ? 0 : Math.sin(t * 0.7) * 0.24;
    const goalPos = new THREE.Vector3(
      this.camTargetPos.x + idleBreathX,
      this.camTargetPos.y,
      this.camTargetPos.z,
    );
    this.camera.position.lerp(goalPos, Math.min(1, dt * 7));
    this.camCurrentLook.lerp(this.camTargetLook, Math.min(1, dt * 8));

    if (this.shakeIntensity > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.pow(0.05, dt);
    }

    this.camera.lookAt(this.camCurrentLook);
    this.camRollCurrent += (this.camRollTarget - this.camRollCurrent) * Math.min(1, dt * 8);
    this.camera.rotation.z += this.camRollCurrent;

    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame(this.animate);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
