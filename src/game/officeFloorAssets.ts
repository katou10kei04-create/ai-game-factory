import * as THREE from 'three';

/**
 * オフィス空間のプロシージャル CanvasTexture 群。
 * すべて初期化時に1度だけ生成して使い回すことでモバイル／SwiftShaderでも高FPSを維持する。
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

  // オフィス用市松タイルカーペット（落ち着いたブルーグレー×スレート）
  const tiles = [
    ['#1e293b', '#263449'],
    ['#263449', '#1e293b'],
  ];
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      ctx.fillStyle = tiles[ty][tx];
      ctx.fillRect(tx * 128, ty * 128, 128, 128);

      // 細かい織り目ライン
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let i = 8; i < 128; i += 10) {
        if ((tx + ty) % 2 === 0) {
          ctx.beginPath();
          ctx.moveTo(tx * 128 + i, ty * 128);
          ctx.lineTo(tx * 128 + i, ty * 128 + 128);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(tx * 128, ty * 128 + i);
          ctx.lineTo(tx * 128 + 128, ty * 128 + i);
          ctx.stroke();
        }
      }
    }
  }

  // タイル目地
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 253, 253);
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 42);
  tex.needsUpdate = true;
  return tex;
}

function makeAisleRunnerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#29384d';
  ctx.fillRect(0, 0, 256, 256);

  // 両端の通路ガイドライン
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(8, 0, 8, 256);
  ctx.fillRect(240, 0, 8, 256);

  // 中央の薄い進行方向シェブロン
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 6;
  for (let y = 32; y < 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(78, y + 24);
    ctx.lineTo(128, y);
    ctx.lineTo(178, y + 24);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 32);
  tex.needsUpdate = true;
  return tex;
}

function makeDeskWoodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  // 明るいオフィス事務デスク天板（ライトメープル／オフホワイト調）
  ctx.fillStyle = '#d6c3a5';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(139, 108, 72, 0.22)';
  ctx.lineWidth = 2;
  for (let y = 6; y < 128; y += 9) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + 3, 170, y - 3, 256, y);
    ctx.stroke();
  }
  // 縁取り
  ctx.strokeStyle = '#9c8364';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 122);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeExcelScreenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;

  // 緑ヘッダーのエクセル表計算風モニター画面
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = '#15803d';
  ctx.fillRect(0, 0, 256, 26);
  ctx.fillStyle = '#dcfce7';
  ctx.fillRect(0, 26, 256, 16);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= 256; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 26);
    ctx.lineTo(x, 160);
    ctx.stroke();
  }
  for (let y = 42; y <= 160; y += 18) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // 売上グラフ風バー
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(156, 108, 16, 42);
  ctx.fillStyle = '#f43f5e';
  ctx.fillRect(180, 82, 16, 68);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(204, 62, 16, 88);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeChatScreenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;

  // ビジネスチャット画面風（左サイドバー＋吹き出し＋赤い未読通知）
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = '#312e81';
  ctx.fillRect(0, 0, 62, 160);

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#1e293b' : '#1e3a5f';
    ctx.fillRect(74, 18 + i * 32, 164, 22);
    ctx.fillStyle = i === 2 ? '#f43f5e' : '#38bdf8';
    ctx.fillRect(82, 25 + i * 32, 95 + (i % 2) * 35, 7);
  }
  // 未読バッジ
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(46, 26, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makeCityWindowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // 定時18時の夕焼け〜夜景グラデーション空
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.55, '#312e81');
  grad.addColorStop(0.84, '#9a3412');
  grad.addColorStop(1, '#f97316');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // 遠くの高層ビル群シルエット＋窓灯り
  const buildings = [
    [12, 90, 56],
    [76, 62, 68],
    [154, 108, 48],
    [212, 48, 74],
    [298, 86, 62],
    [370, 58, 72],
    [448, 96, 54],
  ];
  for (const [bx, by, bw] of buildings) {
    ctx.fillStyle = '#090d1a';
    ctx.fillRect(bx, by, bw, 256 - by);
    ctx.fillStyle = '#fef08a';
    for (let wy = by + 12; wy < 235; wy += 16) {
      for (let wx = bx + 8; wx < bx + bw - 10; wx += 14) {
        if ((wx + wy) % 3 !== 0) {
          ctx.fillRect(wx, wy, 7, 8);
        }
      }
    }
  }

  // オフィス窓のサッシ枠
  ctx.strokeStyle = '#334155';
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
  tex.repeat.set(4, 1);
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

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 224);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 144, 208);

  ctx.fillStyle = accentColor;
  ctx.fillRect(16, 16, 128, 42);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('社内標語', 80, 38);

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 28px system-ui, sans-serif';
  const chars = [...title];
  if (chars.length <= 4) {
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, 80, 86 + idx * 32);
    });
  } else {
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.fillText(title.slice(0, 3), 80, 114);
    ctx.fillText(title.slice(3), 80, 154);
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

  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 68, 20);
  ctx.fill();
  ctx.stroke();

  ctx.font = '900 30px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif';
  ctx.fillStyle = '#be123c';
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
      makeOfficePosterTexture('報連相', '#dc2626'),
      makeOfficePosterTexture('残業ゼロ目標', '#0284c7'),
      makeOfficePosterTexture('安全第一', '#16a34a'),
      makeOfficePosterTexture('〆切厳守', '#d97706'),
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
