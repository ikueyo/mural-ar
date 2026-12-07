// 數位壁畫：背景 + 物件，兩指縮放、單指拖曳、點擊、放大到地標
import { hitTest } from './project.js';

const IDLE = {
  breathe: [{ transform: 'scale(1,1)' }, { transform: 'scale(1.015,1.035)' }, { transform: 'scale(1,1)' }],
  sway: [{ transform: 'rotate(-1.5deg)' }, { transform: 'rotate(1.5deg)' }, { transform: 'rotate(-1.5deg)' }],
  float: [{ transform: 'translateY(0)' }, { transform: 'translateY(-1.5%)' }, { transform: 'translateY(0)' }],
  twinkle: [{ filter: 'brightness(1)' }, { filter: 'brightness(1.25)' }, { filter: 'brightness(1)' }],
  wiggle: [{ transform: 'rotate(0)' }, { transform: 'rotate(0)', offset: 0.7 }, { transform: 'rotate(-5deg)', offset: 0.78 },
           { transform: 'rotate(5deg)', offset: 0.86 }, { transform: 'rotate(0)', offset: 0.94 }, { transform: 'rotate(0)' }],
};
const IDLE_MS = { breathe: 3200, sway: 4000, float: 3000, twinkle: 2400, wiggle: 3600 };

export function presetAnimation(o, preset, action = {}) {
  const el = o.inner;
  const f = {
    roar: [[{ transform: 'scale(1) rotate(0)' }, { transform: 'scale(0.95) rotate(2deg)', offset: 0.15 },
             { transform: 'scale(1.28) rotate(-3deg)', offset: 0.35 }, { transform: 'scale(1.22) rotate(3deg)', offset: 0.5 },
             { transform: 'scale(1.28) rotate(-3deg)', offset: 0.65 }, { transform: 'scale(1) rotate(0)' }], 1500],
    bounce: [[{ transform: 'translateY(0)' }, { transform: 'translateY(-18%)', offset: 0.25 }, { transform: 'translateY(0)', offset: 0.5 },
              { transform: 'translateY(-9%)', offset: 0.72 }, { transform: 'translateY(0)' }], 900],
    wiggle: [[{ transform: 'rotate(0)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(8deg)' }, { transform: 'rotate(-6deg)' },
              { transform: 'rotate(6deg)' }, { transform: 'rotate(0)' }], 900],
    spin: [[{ transform: 'rotateY(0)' }, { transform: 'rotateY(360deg)' }], 1100],
    glow: [[{ filter: 'brightness(1) drop-shadow(0 0 0 #ffd54a)' }, { filter: 'brightness(1.35) drop-shadow(0 0 28px #ffd54a)', offset: 0.4 },
            { filter: 'brightness(1) drop-shadow(0 0 0 #ffd54a)' }], 1400],
    drive: [(action.path || [[0, 0], [-100, 0], [0, 0]]).map(([x, y]) => ({ transform: `translate(${x}px, ${y}px)` })), action.ms || 2200],
  }[preset];
  if (!f) return null;
  return el.animate(f[0], { duration: f[1], easing: 'ease-in-out' });
}

export class Mural {
  constructor(root, proj, { onTapObject, onTapEmpty }) {
    this.root = root; this.proj = proj;
    this.onTapObject = onTapObject; this.onTapEmpty = onTapEmpty;
    const { width: W, height: H } = proj.canvas;
    this.W = W; this.H = H;
    this.world = document.createElement('div');
    this.world.className = 'world';
    Object.assign(this.world.style, { width: W + 'px', height: H + 'px' });
    const bg = proj.bgImage.cloneNode(); bg.className = 'bg'; bg.draggable = false;
    this.world.appendChild(bg);
    for (const o of proj.objects) {
      const wrap = document.createElement('div');
      wrap.className = 'obj'; wrap.dataset.id = o.id;
      Object.assign(wrap.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px' });
      o.canvas.className = 'obj-img';
      wrap.appendChild(o.canvas);
      this.world.appendChild(wrap);
      o.wrap = wrap; o.inner = o.canvas;
      if (o.idle && IDLE[o.idle]) {
        wrap.animate(IDLE[o.idle], { duration: IDLE_MS[o.idle], iterations: Infinity, delay: Math.random() * 1500 });
      }
    }
    this.markers = document.createElement('div'); this.markers.className = 'markers';
    this.world.appendChild(this.markers);
    root.appendChild(this.world);
    this.s = 1; this.tx = 0; this.ty = 0;
    this.inset = { right: 0, bottom: 0 };
    this._bind();
    new ResizeObserver(() => this.fitAll(false)).observe(root);
  }

  // ---------- 視角 ----------
  view() { const r = this.root.getBoundingClientRect(); return { w: r.width - this.inset.right, h: r.height - this.inset.bottom, r }; }
  minScale() { const v = this.view(); return Math.min(v.w / this.W, v.h / this.H); }
  apply() {
    this.world.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.s})`;
    this.markers.style.setProperty('--inv', 1 / this.s);
  }
  clamp() {
    const v = this.view(), mn = this.minScale();
    this.s = Math.min(Math.max(this.s, mn), mn * 5);
    const sw = this.W * this.s, sh = this.H * this.s;
    this.tx = sw <= v.w ? (v.w - sw) / 2 : Math.min(0, Math.max(v.w - sw, this.tx));
    this.ty = sh <= v.h ? (v.h - sh) / 2 : Math.min(0, Math.max(v.h - sh, this.ty));
  }
  animateTo(s, tx, ty, ms = 650) {
    const s0 = this.s, x0 = this.tx, y0 = this.ty, t0 = performance.now();
    cancelAnimationFrame(this._raf);
    return new Promise((done) => {
      const step = (now) => {
        const k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        this.s = s0 + (s - s0) * e; this.tx = x0 + (tx - x0) * e; this.ty = y0 + (ty - y0) * e;
        this.apply();
        if (k < 1) this._raf = requestAnimationFrame(step); else done();
      };
      this._raf = requestAnimationFrame(step);
    });
  }
  fitAll(anim = true) {
    const v = this.view(), s = this.minScale();
    const tx = (v.w - this.W * s) / 2, ty = (v.h - this.H * s) / 2;
    if (!anim) { this.s = s; this.tx = tx; this.ty = ty; this.apply(); return; }
    return this.animateTo(s, tx, ty);
  }
  zoomToBox(b, margin) {
    const v = this.view();
    margin ??= (b.x2 - b.x) > this.W * 0.5 ? 0.04 : 0.18;   // 很寬的地標少留一點邊
    const bw = (b.x2 - b.x) * (1 + margin * 2), bh = (b.y2 - b.y) * (1 + margin * 2);
    const s = Math.min(v.w / bw, v.h / bh, this.minScale() * 5);
    const cx = (b.x + b.x2) / 2, cy = (b.y + b.y2) / 2;
    return this.animateTo(s, v.w / 2 - cx * s, v.h / 2 - cy * s);
  }
  toWorld(clientX, clientY) {
    const r = this.root.getBoundingClientRect();
    return { x: (clientX - r.left - this.tx) / this.s, y: (clientY - r.top - this.ty) / this.s };
  }

  // ---------- 手勢 ----------
  _bind() {
    const pts = new Map(); let start = null, pinch = null, moved = false;
    const el = this.root;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.marker')) return;
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      cancelAnimationFrame(this._raf);
      if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, t: performance.now() }; moved = false; }
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: this.s, mid: this.toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
        moved = true;
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const r = el.getBoundingClientRect();
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()];
        this.s = pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d;
        const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
        this.tx = mx - pinch.mid.x * this.s; this.ty = my - pinch.mid.y * this.s;
        this.clamp(); this.apply();
      } else if (start) {
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (Math.hypot(dx, dy) > 8) moved = true;
        if (moved) { this.tx = start.tx + dx; this.ty = start.ty + dy; this.clamp(); this.apply(); }
      }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) {
        if (start && !moved && performance.now() - start.t < 500) this._tap(e.clientX, e.clientY);
        start = null;
      }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {   // 電腦測試用：滾輪縮放
      e.preventDefault();
      const w = this.toWorld(e.clientX, e.clientY), r = el.getBoundingClientRect();
      this.s *= Math.exp(-e.deltaY * 0.0015);
      this.clamp();
      this.tx = e.clientX - r.left - w.x * this.s; this.ty = e.clientY - r.top - w.y * this.s;
      this.clamp(); this.apply();
    }, { passive: false });
  }
  _tap(cx, cy) {
    const w = this.toWorld(cx, cy);
    const o = hitTest(this.proj, w.x, w.y, Math.max(4, 10 / this.s));
    if (o) this.onTapObject(o, w); else this.onTapEmpty(w);
  }

  // ---------- 地標標記 ----------
  setMarkers(list) {
    this.markers.innerHTML = '';
    for (const m of list) {
      const b = m.landmark.bbox, at = m.landmark.marker;   // marker: [x, y] 可自訂標記位置
      const d = document.createElement('button');
      d.className = `marker ${m.state}`;
      d.style.left = (at ? at[0] : (b.x + b.x2) / 2) + 'px'; d.style.top = (at ? at[1] : b.y) + 'px';
      d.innerHTML = `<span class="pin">${m.state === 'done' ? '✅' : m.state === 'locked' ? '🔒' : '📍'}</span><span class="lbl">${m.landmark.name.zh}</span>`;
      d.addEventListener('click', (e) => { e.stopPropagation(); m.onClick(); });
      this.markers.appendChild(d);
    }
  }
  showMarkers(v) { this.markers.classList.toggle('hidden', !v); }
  highlight(ids) {
    for (const o of this.proj.objects) o.wrap.classList.toggle('hint', ids.includes(o.id));
  }
}
