// 讀取 project.json 與素材。物件是「跟背景同尺寸的透明 PNG」，載入時自動裁掉透明邊，
// 並保留透明度資料，用來判斷手指有沒有點到物件「有顏色的地方」。
export const PROJECT_DIR = 'projects/boai/';

const scratch = document.createElement('canvas');

function loadImage(src) {
  return new Promise((ok, err) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => err(new Error('圖片載入失敗：' + src));
    im.src = src;
  });
}

// 找出不透明範圍並裁切；回傳裁好的 canvas、外框、透明度遮罩
function trim(img, threshold = 8) {
  const W = img.naturalWidth, H = img.naturalHeight;
  scratch.width = W; scratch.height = H;
  const g = scratch.getContext('2d', { willReadFrequently: true });
  g.clearRect(0, 0, W, H); g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alpha[y * w + x] = data[((y0 + y) * W + x0 + x) * 4 + 3];
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, x0, y0, w, h, 0, 0, w, h);
  return { canvas: c, x: x0, y: y0, w, h, alpha };
}

export async function loadProject(onProgress = () => {}) {
  const proj = await (await fetch(PROJECT_DIR + 'project.json')).json();
  proj.dir = PROJECT_DIR;
  proj.bgImage = await loadImage(PROJECT_DIR + proj.canvas.background);
  let n = 0;
  for (const o of proj.objects) {
    const img = await loadImage(PROJECT_DIR + o.image);
    Object.assign(o, trim(img));
    onProgress(++n / proj.objects.length);
  }
  proj.objById = Object.fromEntries(proj.objects.map((o) => [o.id, o]));
  proj.levelById = Object.fromEntries(proj.levels.map((l) => [l.id, l]));
  proj.landmarkById = Object.fromEntries(proj.landmarks.map((l) => [l.id, l]));
  for (const lm of proj.landmarks) {
    const os = lm.objects.map((id) => proj.objById[id]).filter(Boolean);
    lm.bbox = {
      x: Math.min(...os.map((o) => o.x)), y: Math.min(...os.map((o) => o.y)),
      x2: Math.max(...os.map((o) => o.x + o.w)), y2: Math.max(...os.map((o) => o.y + o.h)),
    };
  }
  return proj;
}

// 某個壁畫座標點到哪個物件（由上層往下找，只算不透明的地方）
export function hitTest(proj, wx, wy, pad = 6) {
  for (let i = proj.objects.length - 1; i >= 0; i--) {
    const o = proj.objects[i];
    if (wx < o.x - pad || wy < o.y - pad || wx > o.x + o.w + pad || wy > o.y + o.h + pad) continue;
    // 附近幾個像素有顏色就算點到，手指比較好點
    for (let dy = -pad; dy <= pad; dy += 3) for (let dx = -pad; dx <= pad; dx += 3) {
      const x = Math.round(wx - o.x + dx), y = Math.round(wy - o.y + dy);
      if (x >= 0 && y >= 0 && x < o.w && y < o.h && o.alpha[y * o.w + x] > 60) return o;
    }
  }
  return null;
}

// 任務包：離線需要的所有素材檔
export async function projectFiles() {
  const proj = await (await fetch(PROJECT_DIR + 'project.json', { cache: 'reload' })).json();
  const f = ['project.json', proj.canvas.background, proj.entry?.targets, ...proj.objects.map((o) => o.image)];
  for (const o of proj.objects) for (const a of o.onTap || []) if (a.audio) f.push(a.audio);
  for (const l of proj.levels) for (const s of l.steps) if (s.audio) f.push(s.audio);
  return [...new Set(f.filter(Boolean))].map((x) => PROJECT_DIR + x);
}
