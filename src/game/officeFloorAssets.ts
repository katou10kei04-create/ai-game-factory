import * as THREE from 'three';

/**
 * オフィス空間のプロシージャル CanvasTexture 群（落ち着いた低彩度トーン）。
 * 背景を静かに抑えることで、主役と破壊対象・文字ラベルをくっきり浮かび上がらせる。
 */
export interface OfficeTexturePack {
  carpetFloor: THREE.CanvasTexture;
  aisleRunner: THREE.CanvasTexture;
  deskWood: THREE.CanvasTexture;
  screenExcel: THREE.CanvasTexture;
  screenChat: THREE.CanvasTexture;
  cityWindow: THREE.CanvasTexture;
  posters: THREE.CanvasTexture[];
  colleagueBubbles: THREE.CanvasTexture[];
}

function makeTileCarpetTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // 落ち着いたダークスレート市松タイル（彩度・コントラスト控えめ）
  const tiles = [
    ['#141c2c', '#182235'],
    ['#182235', '#141c2c'],
  ];
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      ctx.fillStyle = tiles[ty][tx];
      ctx.fillRect(tx * 128, ty * 128, 128, 128);
    }
  }

  // 薄いタイル目地
  ctx.strokeStyle = 'rgba(9, 13, 24, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 254, 254);
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 36);
  tex.needsUpdate = true;
  return tex;
}

function makeAisleRunnerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1b263b';
  ctx.fillRect(0, 0, 256, 256);

  // 控えめな通路ガイドライン
  ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.fillRect(10, 0, 6, 256);
  ctx.fillRect(240, 0, 6, 256);

  // うっすら進行方向ライン
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
  ctx.lineWidth = 4;
  for (let y = 48; y < 256; y += 96) {
    ctx.beginPath();
    ctx.moveTo(86, y + 20);
    ctx.lineTo(128, y);
    ctx.lineTo(170, y + 20);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 28);
  tex.needsUpdate = true;
  return tex;
}

function makeDeskWoodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  // 落ち着いたスレート調オフィスデスク天板（背景に溶け込む控えめトーン）
  ctx.fillStyle = '#5b6574';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.25)';
  ctx.lineWidth = 2;
  for (let y = 12; y < 128; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#3f4959';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, 251, 123);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeExcelScreenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;

  // 控えめな暗めトーンの表計算画面（眩しすぎない背景用）
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = '#1e5245';
  ctx.fillRect(0, 0, 256, 24);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= 256; x += 42) {
    ctx.beginPath();
    ctx.moveTo(x, 24);
    ctx.lineTo(x, 160);
    ctx.stroke();
  }
  for (let y = 44; y <= 160; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeChatScreenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;

  // 落ち着いたダークUIのチャット画面
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = '#172033';
  ctx.fillRect(0, 0, 58, 160);

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = '#293548';
    ctx.fillRect(72, 20 + i * 32, 160, 20);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.4)';
    ctx.fillRect(80, 27 + i * 32, 85 + (i % 2) * 35, 6);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeCityWindowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // 静かな夕方〜夜のネイビーグラデーション（背景の主張を抑制）
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#090e1c');
  grad.addColorStop(0.65, '#17203a');
  grad.addColorStop(1, '#2b2438');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // 控えめな高層ビルシルエット＆淡い窓灯り
  const buildings = [
    [12, 100, 56],
    [76, 72, 68],
    [154, 114, 48],
    [212, 60, 74],
    [298, 94, 62],
    [370, 68, 72],
    [448, 104, 54],
  ];
  for (const [bx, by, bw] of buildings) {
    ctx.fillStyle = '#070b14';
    ctx.fillRect(bx, by, bw, 256 - by);
    ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
    for (let wy = by + 18; wy < 235; wy += 24) {
      for (let wx = bx + 10; wx < bx + bw - 12; wx += 18) {
        if ((wx + wy) % 3 === 0) {
          ctx.fillRect(wx, wy, 6, 7);
        }
      }
    }
  }

  // 窓サッシ枠
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 246);
  for (let sx = 128; sx < 512; sx += 128) {
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.needsUpdate = true;
  return tex;
}

function makeOfficePosterTexture(
  title: string,
  accentColor: string,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 224;
  const ctx = c.getContext('2d')!;

  // 控えめなグレー紙＋低彩度見出し
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(0, 0, 160, 224);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 144, 208);

  ctx.fillStyle = accentColor;
  ctx.fillRect(14, 14, 132, 34);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('社内標語', 80, 32);

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 24px system-ui, sans-serif';
  const chars = [...title];
  if (chars.length <= 4) {
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, 80, 82 + idx * 30);
    });
  } else {
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.fillText(title.slice(0, 3), 80, 114);
    ctx.fillText(title.slice(3), 80, 152);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeColleagueBubbleTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 84;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 68, 20);
  ctx.fill();
  ctx.stroke();

  ctx.font = '900 30px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
  ctx.fillStyle = '#fef08a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 43);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createOfficeTexturePack(): OfficeTexturePack {
  return {
    carpetFloor: makeTileCarpetTexture(),
    aisleRunner: makeAisleRunnerTexture(),
    deskWood: makeDeskWoodTexture(),
    screenExcel: makeExcelScreenTexture(),
    screenChat: makeChatScreenTexture(),
    cityWindow: makeCityWindowTexture(),
    posters: [
      makeOfficePosterTexture('報連相', '#64748b'),
      makeOfficePosterTexture('残業ゼロ', '#475569'),
      makeOfficePosterTexture('安全第一', '#475569'),
      makeOfficePosterTexture('〆切厳守', '#64748b'),
    ],
    colleagueBubbles: [
      'うわぁぁ！',
      '巻き込まれた！',
      'ついでに帰ろ！',
      'ナイスです！',
      '定時だー！',
    ].map(makeColleagueBubbleTexture),
  };
}
