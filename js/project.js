// 讀取 project.json 與素材（格式 v1）
// - 圖片物件：跟背景同尺寸的透明 PNG → 自動裁掉透明邊；其他尺寸 → 依 x, y, w, h 擺放
// - 按鈕物件：kind = "button"，用 x, y, w, h 與 button 樣式
// - 造型 costumes、去背動畫 anim（GIF / APNG / 動態 WebP）
export const PROJECT_DIR = 'projects/boai/';

const scratch = document.createElement('canvas');

export function loadImage(src) {
  return new Promise((ok, err) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => err(new Error('圖片載入失敗：' + src));
    im.src = src;
  });
}

// 取得不透明範圍
function alphaBox(img, threshold = 8) {
  const W = img.naturalWidth, H = img.naturalHeight;
  scratch.width = W; scratch.height = H;
  const g = scratch.getContext('2d', { willReadFrequently: true });
  g.clearRect(0, 0, W, H); g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) if (data[row + x * 4 + 3] > threshold) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// 把圖片的某個範圍裁成 canvas，並記下透明度（點擊判定用）
function cropCanvas(img, b) {
  const c = document.createElement('canvas'); c.width = b.w; c.height = b.h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  const d = g.getImageData(0, 0, b.w, b.h).data, alpha = new Uint8Array(b.w * b.h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3];
  return { canvas: c, alpha, nw: b.w, nh: b.h };
}

export function isFullCanvas(img, proj) {
  return img.naturalWidth === proj.canvas.width && img.naturalHeight === proj.canvas.height;
}

// 準備單一物件（編輯器新增物件時也會呼叫）
export async function prepareObject(o, proj, url) {
  o.kind ??= 'image';
  o.visible ??= true;
  if (o.kind === 'button' || o.kind === 'hotspot') {
    o.x ??= 100; o.y ??= 100; o.w ??= 260; o.h ??= o.kind === 'hotspot' ? 260 : 90;
    if (o.kind === 'hotspot') { o.shape ??= 'ellipse'; o.look ??= 'pulse'; }
    o.nw = o.w; o.nh = o.h; o.alpha = null; o.canvas = null;
    o.home = { x: o.x, y: o.y, visible: o.visible };
    return o;
  }
  const img = await loadImage(url(o.image));
  let box;
  if (isFullCanvas(img, proj)) { box = alphaBox(img); o.full = true; }
  else { box = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }; o.full = false; }
  o.srcBox = box;                                       // 在原圖上的範圍
  Object.assign(o, cropCanvas(img, box));
  o.x ??= o.full ? box.x : 0; o.y ??= o.full ? box.y : 0;
  o.w ??= box.w; o.h ??= box.h;
  // 造型：全畫布的造型用和主圖同一個範圍裁切，才會對齊
  o._costumes = { default: { canvas: o.canvas, alpha: o.alpha, nw: o.nw, nh: o.nh } };
  for (const c of o.costumes || []) {
    const ci = await loadImage(url(c.image));
    const b = isFullCanvas(ci, proj) ? box : { x: 0, y: 0, w: ci.naturalWidth, h: ci.naturalHeight };
    o._costumes[c.name] = cropCanvas(ci, b);
  }
  if (o.anim?.image) o._animUrl = url(o.anim.image);
  o.home = { x: o.x, y: o.y, visible: o.visible };      // 「重設」用
  return o;
}

export function indexProject(proj) {
  proj.objById = Object.fromEntries(proj.objects.map((o) => [o.id, o]));
  proj.levelById = Object.fromEntries(proj.levels.map((l) => [l.id, l]));
  proj.landmarkById = Object.fromEntries(proj.landmarks.map((l) => [l.id, l]));
  for (const lm of proj.landmarks) lm.bbox = landmarkBox(proj, lm);
}

export function landmarkBox(proj, lm) {
  const os = (lm.objects || []).map((id) => proj.objById[id]).filter(Boolean);
  if (!os.length) return { x: 0, y: 0, x2: proj.canvas.width, y2: proj.canvas.height };
  return {
    x: Math.min(...os.map((o) => o.x)), y: Math.min(...os.map((o) => o.y)),
    x2: Math.max(...os.map((o) => o.x + o.w)), y2: Math.max(...os.map((o) => o.y + o.h)),
  };
}

// source：{ json, url(path) }，預設讀網站上的 projects/boai/；編輯器測試模式會傳入記憶體裡的版本
export async function loadProject(onProgress = () => {}, source = null) {
  const url = source?.url || ((p) => PROJECT_DIR + p);
  const proj = source?.json ? structuredClone(source.json) : await (await fetch(PROJECT_DIR + 'project.json')).json();
  proj.url = url; proj.dir = PROJECT_DIR;
  proj.variables ??= []; proj.rules ??= [];
  proj.bgImage = await loadImage(url(proj.canvas.background));
  let n = 0;
  for (const o of proj.objects) { await prepareObject(o, proj, url); onProgress(++n / proj.objects.length); }
  indexProject(proj);
  return proj;
}

// 某個壁畫座標點到哪個物件（由上層往下找；隱藏的物件不算；圖片只算不透明處）
export function hitTest(proj, wx, wy, pad = 6, { includeHidden = false } = {}) {
  for (let i = proj.objects.length - 1; i >= 0; i--) {
    const o = proj.objects[i];
    if (!includeHidden && o.visible === false) continue;
    if (wx < o.x - pad || wy < o.y - pad || wx > o.x + o.w + pad || wy > o.y + o.h + pad) continue;
    if (o.kind === 'hotspot' && o.shape === 'ellipse') {             // 圓形熱點
      const rx = o.w / 2 + pad, ry = o.h / 2 + pad, dx = wx - o.x - o.w / 2, dy = wy - o.y - o.h / 2;
      if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) return o; else continue;
    }
    if (!o.alpha) return o;                                          // 按鈕、方形熱點：整個方框
    const sx = o.nw / o.w, sy = o.nh / o.h;
    for (let dy = -pad; dy <= pad; dy += 3) for (let dx = -pad; dx <= pad; dx += 3) {
      const x = Math.round((wx - o.x + dx) * sx), y = Math.round((wy - o.y + dy) * sy);
      if (x >= 0 && y >= 0 && x < o.nw && y < o.nh && o.alpha[y * o.nw + x] > 60) return o;
    }
  }
  return null;
}

// 任務包：離線需要的所有素材檔
export function filesOf(proj) {
  const f = ['project.json', proj.canvas.background, proj.entry?.targets];
  f.push(proj.guide?.model);
  for (const o of proj.objects) {
    f.push(o.image, o.anim?.image, ...(o.costumes || []).map((c) => c.image));
    for (const a of o.onTap || []) f.push(a.audio);
  }
  const acts = [...(proj.rules || []).flatMap((r) => r.do || [])];
  f.push(proj.guide?.greet?.audio);
  for (const l of proj.levels) for (const s of l.steps) {
    f.push(s.audio, s.listen?.audio, ...(s.rounds || []).map((r) => r.audio), ...(s.lines || []).map((l) => l.audio));
    acts.push(...(s.rules || []).flatMap((r) => r.do || []));
  }
  for (const a of acts) f.push(a.audio);
  return [...new Set(f.filter(Boolean))];
}
export async function projectFiles() {
  const proj = await (await fetch(PROJECT_DIR + 'project.json', { cache: 'reload' })).json();
  return filesOf(proj).map((x) => PROJECT_DIR + x);
}
