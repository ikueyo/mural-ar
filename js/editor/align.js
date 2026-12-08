// 換背景時的對齊：把舊背景（含上面的物件）對到新背景上
// - autoAlign：自動找「縮放＋位移」（先在小圖上大範圍找，再放大圖細調；比對的是邊緣，顏色不同也對得到）
// - alignDialog：疊圖對齊視窗，可以拖曳、滾輪縮放、調透明度
// - rebaseProject：把結果套用到所有物件、熱點、地標、規則座標
import { h, btn, esc } from './ui.js';

// ---------- 自動對齊 ----------
function edges(img, w) {
  const hgt = Math.round(w * img.height / img.width);
  const c = new OffscreenCanvas(w, hgt), g = c.getContext('2d', { willReadFrequently: true });
  g.filter = `blur(${Math.max(0.6, w / 300)}px)`; g.drawImage(img, 0, 0, w, hgt);
  const d = g.getImageData(0, 0, w, hgt).data, Y = new Float32Array(w * hgt), E = new Float32Array(w * hgt);
  for (let i = 0; i < w * hgt; i++) Y[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
  for (let y = 1; y < hgt - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, gx = Y[i + 1] - Y[i - 1], gy = Y[i + w] - Y[i - w];
    E[i] = Math.sqrt(gx * gx + gy * gy);
  }
  return { E, w, h: hgt };
}
// 舊圖縮放 s 倍後（換算成新圖的取樣格），在位移 (dx,dy) 時和新圖的相關係數
function ncc(A, B, dx, dy) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  const x0 = Math.max(0, dx), y0 = Math.max(0, dy), x1 = Math.min(A.w, B.w + dx), y1 = Math.min(A.h, B.h + dy);
  for (let y = y0; y < y1; y += 1) {
    const ra = y * A.w, rb = (y - dy) * B.w - dx;
    for (let x = x0; x < x1; x += 1) {
      const a = A.E[ra + x], b = B.E[rb + x];
      n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
  }
  if (n < A.w * A.h * 0.25) return -1;                     // 重疊太少不算
  const cov = sab - sa * sb / n, va = saa - sa * sa / n, vb = sbb - sb * sb / n;
  return cov / Math.sqrt(va * vb + 1e-9);
}
function resample(E0, s) {                                   // 邊緣圖縮放 s 倍（最近點）
  const w = Math.max(8, Math.round(E0.w * s)), hgt = Math.max(8, Math.round(E0.h * s)), E = new Float32Array(w * hgt);
  for (let y = 0; y < hgt; y++) { const sy = Math.min(E0.h - 1, Math.floor(y / s)); for (let x = 0; x < w; x++) E[y * w + x] = E0.E[sy * E0.w + Math.min(E0.w - 1, Math.floor(x / s))]; }
  return { E, w, h: hgt };
}
// 回傳 { s, tx, ty, score }：新座標 = 舊座標 × s + (tx, ty)
export async function autoAlign(oldImg, newImg, onProgress) {
  const fit = newImg.width / oldImg.width, tick = () => new Promise((r) => setTimeout(r));
  // 一輪比對：新圖縮成 nw 寬，縮放候選 ss，位移在 (cx,cy) 附近 ±rx、±ry 格
  async function pass(nw, ss, center, rx, ry, p0, p1) {
    const N = edges(newImg, nw), k = nw / newImg.width;
    const O = edges(oldImg, Math.round(oldImg.width * k * Math.max(...ss)));
    const base = O.w / (oldImg.width * k);
    const cx = Math.round(center.tx * k), cy = Math.round(center.ty * k);
    let best = null;
    for (const [i, sc] of ss.entries()) {
      const A = resample(O, sc / base);                         // 舊圖縮放 sc 倍，畫在新圖的取樣格上
      for (let dy = cy - ry; dy <= cy + ry; dy++) for (let dx = cx - rx; dx <= cx + rx; dx++) {
        const v = ncc(N, A, dx, dy);                            // 新圖 (x,y) 對到舊圖 (x-dx, y-dy)
        if (!best || v > best.score) best = { s: sc, tx: dx / k, ty: dy / k, score: v };
      }
      if (i % 6 === 0) { onProgress?.(p0 + (p1 - p0) * i / ss.length); await tick(); }
    }
    return best;
  }
  const range = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));
  const coarse = await pass(110, range(fit * 0.5, fit * 1.6, 60), { tx: 0, ty: 0 }, 22, 14, 0, 0.6);
  const mid = await pass(440, range(coarse.s * 0.97, coarse.s * 1.03, 16), coarse, 7, 7, 0.6, 0.85);
  const fine = await pass(Math.min(900, newImg.width), range(mid.s * 0.995, mid.s * 1.005, 9), mid, 3, 3, 0.85, 1);
  onProgress?.(1);
  return fine;
}

// ---------- 疊圖對齊視窗 ----------
// 回傳 { s, tx, ty }（套用）、'keep'（不調整位置）、null（取消）
export function alignDialog({ oldImg, newImg, objects = [], oldSize, newSize }) {
  return new Promise((done) => {
    const fit = { s: newSize.w / oldSize.w, tx: 0, ty: (newSize.h - oldSize.h * newSize.w / oldSize.w) / 2 };
    let T = { ...fit }, alpha = 0.5, show = 'bg';
    const cv = h('canvas', { class: 'align-cv' });
    const num = (v, on, step) => { const i = h('input', { type: 'number', step, value: v }); i.oninput = () => on(Number(i.value)); return i; };
    const fS = num((T.s * 100).toFixed(2), (v) => { T.s = v / 100; draw(); }, 0.1), fX = num(T.tx.toFixed(1), (v) => { T.tx = v; draw(); }, 1), fY = num(T.ty.toFixed(1), (v) => { T.ty = v; draw(); }, 1);
    const sync = () => { fS.value = (T.s * 100).toFixed(2); fX.value = T.tx.toFixed(1); fY.value = T.ty.toFixed(1); };
    const op = h('input', { type: 'range', min: 0, max: 100, value: 50 }); op.oninput = () => { alpha = op.value / 100; draw(); };
    const msg = h('span', { class: 'muted' }, '');
    const wrap = h('div', { class: 'align-modal' }, h('div', { class: 'align-box' },
      h('h3', {}, '對齊新背景'),
      h('p', { class: 'muted' }, `新背景 ${newSize.w}×${newSize.h}，原本 ${oldSize.w}×${oldSize.h}。把半透明的舊畫面拖到和新背景重疊（滾輪縮放），所有物件、熱點、地標會跟著搬過去。套用後不能用「復原」退回，不滿意就不要存檔、重新開啟專案。`),
      cv,
      h('div', { class: 'align-bar' },
        btn('✨ 自動對齊', async (e) => {
          const b = e.currentTarget; b.disabled = true; msg.textContent = '比對中…';
          try { const r = await autoAlign(oldImg, newImg, (p) => (msg.textContent = `比對中… ${Math.round(p * 100)}%`)); T = { s: r.s, tx: r.tx, ty: r.ty }; sync(); draw();
            msg.textContent = r.score > 0.25 ? '對好了，請檢查一下（相似度 ' + r.score.toFixed(2) + '）' : '找不太到相同的地方，請手動調整'; }
          finally { b.disabled = false; }
        }, 'primary'),
        btn('寬度對齊', () => { T = { ...fit }; sync(); draw(); }),
        h('label', {}, '縮放 %', fS), h('label', {}, 'X', fX), h('label', {}, 'Y', fY),
        h('label', {}, '透明度', op),
        h('label', {}, h('select', { onchange: (e) => { show = e.target.value; draw(); } }, h('option', { value: 'bg' }, '疊舊背景'), h('option', { value: 'obj' }, '疊物件'))),
        msg),
      h('div', { class: 'align-bar end' },
        btn('取消', () => close(null)), btn('不調整位置', () => close('keep')), btn('套用', () => close({ ...T }), 'primary'))));
    document.body.append(wrap);
    const close = (v) => { wrap.remove(); done(v); };
    const W = Math.min(innerWidth - 80, 1100), k = W / newSize.w; cv.width = W; cv.height = Math.round(newSize.h * k);
    const g = cv.getContext('2d');
    function draw() {
      g.clearRect(0, 0, cv.width, cv.height); g.globalAlpha = 1; g.drawImage(newImg, 0, 0, cv.width, cv.height);
      g.globalAlpha = alpha; g.save(); g.scale(k, k); g.translate(T.tx, T.ty); g.scale(T.s, T.s);
      if (show === 'bg') g.drawImage(oldImg, 0, 0, oldSize.w, oldSize.h);
      else for (const o of objects) {
        if (o.canvas) g.drawImage(o.canvas, o.x, o.y, o.w, o.h);
        else { g.strokeStyle = '#ffcc00'; g.lineWidth = 4 / T.s; g.strokeRect(o.x, o.y, o.w, o.h); }
      }
      g.restore();
    }
    // 拖曳移動、滾輪縮放（以游標為中心）
    let drag = null;
    cv.onpointerdown = (e) => { drag = { x: e.offsetX, y: e.offsetY, tx: T.tx, ty: T.ty }; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = (e) => { if (!drag) return; T.tx = drag.tx + (e.offsetX - drag.x) / k; T.ty = drag.ty + (e.offsetY - drag.y) / k; sync(); draw(); };
    cv.onpointerup = () => (drag = null);
    cv.onwheel = (e) => {
      e.preventDefault();
      const f = Math.exp(-e.deltaY * 0.0015), px = e.offsetX / k, py = e.offsetY / k;
      T.tx = px - (px - T.tx) * f; T.ty = py - (py - T.ty) * f; T.s *= f; sync(); draw();
    };
    draw();
  });
}

// ---------- 套用到專案 ----------
// 全畫布去背圖改成「只剩角色的小圖＋位置大小」（保留原解析度）；熱點、按鈕、地標、規則座標一起換算
export async function rebaseProject(p, T, putFile) {
  const X = (v) => Math.round((v * T.s + T.tx) * 10) / 10, Y = (v) => Math.round((v * T.s + T.ty) * 10) / 10, S = (v) => Math.round(v * T.s * 10) / 10;
  const png = (c) => new Promise((ok) => c.toBlob(ok, 'image/png'));
  const warn = [];
  for (const o of p.objects) {
    if (o.kind === 'image' && o.full && o.canvas) {
      putFile(o.image, await png(o.canvas));                    // 已經裁好的角色圖
      for (const c of o.costumes || []) { const cc = o._costumes?.[c.name]; if (cc?.canvas) putFile(c.image, await png(cc.canvas)); }
      if (o.anim?.image) warn.push(`「${o.label?.zh || o.id}」的動畫檔是全畫布大小，請重新匯出成新背景的尺寸`);
      const b = o.srcBox; o.x = X(b.x); o.y = Y(b.y); o.w = S(b.w); o.h = S(b.h); o.full = false;
    } else {
      o.x = X(o.x); o.y = Y(o.y); o.w = S(o.w); o.h = S(o.h);
      if (o.kind === 'button' && o.button) for (const k of ['size', 'radius']) if (o.button[k] != null) o.button[k] = S(o.button[k]);   // 按鈕字的大小、圓角
    }
  }
  for (const l of p.landmarks || []) if (l.marker) l.marker = [X(l.marker[0]), Y(l.marker[1])];
  const fix = (acts) => {
    for (const a of acts || []) {
      if (a.do === 'move') { if (a.x != null) a.x = X(a.x); if (a.y != null) a.y = Y(a.y); }
      if (a.do === 'moveBy') { if (a.dx != null) a.dx = S(a.dx); if (a.dy != null) a.dy = S(a.dy); }
      if (a.do === 'path' && a.points) a.points = a.points.map(([x, y]) => [S(x), S(y)]);
    }
  };
  for (const r of p.rules || []) fix(r.do);
  for (const lv of p.levels || []) for (const st of lv.steps || []) for (const r of st.rules || []) fix(r.do);
  return warn;
}
export { esc };
