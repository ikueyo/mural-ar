// 數位壁畫：背景 + 物件；播放模式（縮放拖曳、點擊）與編輯模式（選取、拖曳物件、縮放物件）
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
export const IDLE_NAMES = { none: '不動', breathe: '呼吸', sway: '搖擺', float: '漂浮', twinkle: '閃爍', wiggle: '偶爾扭一下' };

export const EFFECTS = {
  shake: ['晃動', [{ transform: 'translateX(0)' }, { transform: 'translateX(-4%)' }, { transform: 'translateX(4%)' }, { transform: 'translateX(-3%)' },
                   { transform: 'translateX(3%)' }, { transform: 'translateX(0)' }], 600],
  bounce: ['彈跳', [{ transform: 'translateY(0)' }, { transform: 'translateY(-18%)', offset: 0.25 }, { transform: 'translateY(0)', offset: 0.5 },
                    { transform: 'translateY(-9%)', offset: 0.72 }, { transform: 'translateY(0)' }], 900],
  wiggle: ['扭動', [{ transform: 'rotate(0)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(8deg)' }, { transform: 'rotate(-6deg)' },
                    { transform: 'rotate(6deg)' }, { transform: 'rotate(0)' }], 900],
  spin: ['旋轉', [{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], 1000],
  flip: ['翻轉', [{ transform: 'rotateY(0)' }, { transform: 'rotateY(360deg)' }], 1000],
  pulse: ['放大縮小', [{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }], 700],
  glow: ['發光', [{ filter: 'brightness(1) drop-shadow(0 0 0 #ffd54a)' }, { filter: 'brightness(1.35) drop-shadow(0 0 28px #ffd54a)', offset: 0.4 },
                  { filter: 'brightness(1) drop-shadow(0 0 0 #ffd54a)' }], 1400],
  roar: ['吼叫', [{ transform: 'scale(1) rotate(0)' }, { transform: 'scale(0.95) rotate(2deg)', offset: 0.15 },
                  { transform: 'scale(1.28) rotate(-3deg)', offset: 0.35 }, { transform: 'scale(1.22) rotate(3deg)', offset: 0.5 },
                  { transform: 'scale(1.28) rotate(-3deg)', offset: 0.65 }, { transform: 'scale(1) rotate(0)' }], 1500],
};

const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const tween = (ms, fn) => new Promise((done) => {
  const t0 = performance.now();
  const step = (now) => { const k = Math.min(1, ms ? (now - t0) / ms : 1); fn(ease(k)); if (k < 1) requestAnimationFrame(step); else done(); };
  requestAnimationFrame(step);
});

export class Mural {
  constructor(root, proj, opts = {}) {
    this.root = root; this.proj = proj; this.opts = opts;
    this.edit = !!opts.edit;
    this.fmt = opts.fmt || ((t) => t);
    this.W = proj.canvas.width; this.H = proj.canvas.height;
    this.world = document.createElement('div');
    this.world.className = 'world' + (this.edit ? ' editing' : '');
    Object.assign(this.world.style, { width: this.W + 'px', height: this.H + 'px' });
    this.bg = proj.bgImage.cloneNode(); this.bg.className = 'bg'; this.bg.draggable = false;
    this.world.appendChild(this.bg);
    this.layer = document.createElement('div'); this.layer.className = 'objlayer';
    this.world.appendChild(this.layer);
    for (const o of proj.objects) this.addObject(o);
    this.markers = document.createElement('div'); this.markers.className = 'markers';
    this.world.appendChild(this.markers);
    if (this.edit) { this.selBox = document.createElement('div'); this.selBox.className = 'selbox hidden'; this.selBox.innerHTML = '<i class="h"></i>'; this.world.appendChild(this.selBox); }
    root.appendChild(this.world);
    this.s = 1; this.tx = 0; this.ty = 0;
    this.inset = { right: 0, bottom: 0 };
    this._bind();
    this._ro = new ResizeObserver(() => this.fitAll(false)); this._ro.observe(root);
  }
  destroy() { this._ro.disconnect(); this.world.remove(); }
  setBackground(img) { const b = img.cloneNode(); b.className = 'bg'; b.draggable = false; this.bg.replaceWith(b); this.bg = b; }

  // ---------- 物件 DOM：.obj（位置）> .obj-idle（平常小動作）> .obj-fx（特效）> canvas / 動畫 / 按鈕 ----------
  addObject(o) {
    const el = document.createElement('div'); el.className = 'obj'; el.dataset.id = o.id;
    const idle = document.createElement('div'); idle.className = 'obj-idle';
    const fx = document.createElement('div'); fx.className = 'obj-fx';
    idle.appendChild(fx); el.appendChild(idle);
    o.el = el; o.idleEl = idle; o.fxEl = fx; o.wrap = el;
    this.renderContent(o);
    this.layer.appendChild(el);
    this.place(o); this.applyIdle(o); this.applyVisible(o);
  }
  renderContent(o) {
    o.fxEl.innerHTML = '';
    if (o.kind === 'button') {
      const b = document.createElement('div'); b.className = 'obj-btn';
      const st = o.button || {};
      b.textContent = this.fmt(st.text ?? '按鈕');
      Object.assign(b.style, { background: st.bg || '#f08a24', color: st.color || '#fff', fontSize: (st.size || 40) + 'px', borderRadius: (st.radius ?? 24) + 'px' });
      o.fxEl.appendChild(b);
    } else if (o.kind === 'hotspot') {
      const d = document.createElement('div');
      d.className = `obj-hot shape-${o.shape || 'ellipse'} look-${o.look || 'pulse'}`;
      o.fxEl.appendChild(d);
    } else {
      o.canvas.className = 'obj-img';
      o.fxEl.appendChild(o.canvas);
    }
  }
  // 按鈕文字裡有 {變數} 時，變數改變就重畫
  refreshTexts() { for (const o of this.proj.objects) if (o.kind === 'button' && String(o.button?.text || '').includes('{')) this.renderContent(o); }
  removeObject(o) { o.el?.remove(); if (this.selected === o) this.select(null); }
  reorder() { for (const o of this.proj.objects) this.layer.appendChild(o.el); }
  place(o) { Object.assign(o.el.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px' }); if (this.selected === o) this.updateSel(); }
  applyIdle(o) {
    o._idleAnim?.cancel();
    if (o.idle && IDLE[o.idle]) o._idleAnim = o.idleEl.animate(IDLE[o.idle], { duration: IDLE_MS[o.idle], iterations: Infinity, delay: Math.random() * 1500 });
  }
  applyVisible(o) { o.el.classList.toggle('is-hidden', o.visible === false); }

  // ---------- 動作（規則引擎呼叫） ----------
  async moveTo(o, x, y, ms = 800) {
    const x0 = o.x, y0 = o.y;
    await tween(ms, (k) => { o.x = x0 + (x - x0) * k; o.y = y0 + (y - y0) * k; this.place(o); });
  }
  async path(o, pts, ms = 2000) {           // pts：相對起點的偏移 [[dx,dy], ...]
    const x0 = o.x, y0 = o.y, all = pts.length ? pts : [[0, 0]], seg = Math.max(1, all.length - 1);
    await tween(ms, (k) => {
      const f = k * seg, i = Math.min(seg - 1, Math.floor(f)), t = f - i;
      const a = all[i], b = all[Math.min(all.length - 1, i + 1)];
      o.x = x0 + a[0] + (b[0] - a[0]) * t; o.y = y0 + a[1] + (b[1] - a[1]) * t; this.place(o);
    });
  }
  async setVisible(o, v, ms = 300) {
    if (v === 'toggle') v = o.visible === false;
    if (v) { o.visible = true; this.applyVisible(o); if (ms) await o.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms }).finished; }
    else { if (ms && o.visible !== false) await o.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms }).finished; o.visible = false; this.applyVisible(o); }
  }
  async effect(o, preset, ms) {
    const e = EFFECTS[preset]; if (!e) return;
    await o.fxEl.animate(e[1], { duration: ms || e[2], easing: 'ease-in-out' }).finished.catch(() => {});
  }
  setCostume(o, name) {
    if (o.kind !== 'image') return;
    const c = o._costumes?.[name] || o._costumes?.default; if (!c) return;
    Object.assign(o, { canvas: c.canvas, alpha: c.alpha, nw: c.nw, nh: c.nh }); o.costume = name;
    this.renderContent(o);
  }
  // 去背動畫：每次用新的網址載入，才會從第一格開始播
  async playAnim(o, loop = false) {
    if (!o._animUrl) return;
    this.stopAnim(o);
    const img = new Image(); img.className = 'obj-anim'; img.draggable = false;
    let src = o._animUrl, revoke = null;
    if (o._animBlob) { src = URL.createObjectURL(o._animBlob); revoke = src; }
    else src += (src.includes('?') ? '&' : '?') + 't=' + Date.now();
    img.src = src;
    o.fxEl.appendChild(img); o.el.classList.add('playing'); o._animImg = img;
    if (loop || o.anim?.loop) return;
    await new Promise((r) => setTimeout(r, o.anim?.duration || 2000));
    if (o._animImg === img) this.stopAnim(o);
    if (revoke) URL.revokeObjectURL(revoke);
  }
  stopAnim(o) { o._animImg?.remove(); o._animImg = null; o.el?.classList.remove('playing'); }
  reset(o) { this.stopAnim(o); o.x = o.home.x; o.y = o.home.y; o.visible = o.home.visible; this.place(o); this.applyVisible(o); if (o.kind === 'image') this.setCostume(o, 'default'); }

  // ---------- 視角 ----------
  view() { const r = this.root.getBoundingClientRect(); return { w: r.width - this.inset.right, h: r.height - this.inset.bottom, r }; }
  minScale() { const v = this.view(); return Math.min(v.w / this.W, v.h / this.H); }
  apply() {
    this.world.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.s})`;
    // --inv：標籤等「固定螢幕大小」的東西要抵銷的縮放；編輯器可改成模擬學生螢幕上的實際比例
    this.world.style.setProperty('--inv', this.opts.markerInv?.() ?? 1 / this.s);
    this.opts.onView?.();
  }
  clamp() {
    const v = this.view(), mn = this.minScale() * (this.edit ? 0.5 : 1);
    this.s = Math.min(Math.max(this.s, mn), this.minScale() * 6);
    if (this.edit) return;
    const sw = this.W * this.s, sh = this.H * this.s;
    this.tx = sw <= v.w ? (v.w - sw) / 2 : Math.min(0, Math.max(v.w - sw, this.tx));
    this.ty = sh <= v.h ? this.fitY(sh) : Math.min(0, Math.max(v.h - sh, this.ty));
  }
  animateTo(s, tx, ty, ms = 650) {
    const s0 = this.s, x0 = this.tx, y0 = this.ty;
    return tween(ms, (k) => { this.s = s0 + (s - s0) * k; this.tx = x0 + (tx - x0) * k; this.ty = y0 + (ty - y0) * k; this.apply(); });
  }
  // alignTop：壁畫靠上（留 alignTop 像素給上方的資訊列），下方空間留給導覽角色站
  fitY(sh) { const v = this.view(); return this.alignTop ? Math.min(this.alignTop, v.h - sh) : (v.h - sh) / 2; }
  fitAll(anim = true) {
    const v = this.view(), s = this.minScale() * (this.edit ? 0.96 : 1);
    const tx = (v.w - this.W * s) / 2, ty = this.fitY(this.H * s);
    if (!anim) { this.s = s; this.tx = tx; this.ty = ty; this.apply(); return; }
    return this.animateTo(s, tx, ty);
  }
  zoomToBox(b, margin) {
    const v = this.view();
    margin ??= (b.x2 - b.x) > this.W * 0.5 ? 0.04 : 0.18;
    const bw = (b.x2 - b.x) * (1 + margin * 2), bh = (b.y2 - b.y) * (1 + margin * 2);
    const s = Math.min(v.w / bw, v.h / bh, this.minScale() * 5);
    const cx = (b.x + b.x2) / 2, cy = (b.y + b.y2) / 2;
    return this.animateTo(s, v.w / 2 - cx * s, v.h / 2 - cy * s);
  }
  toWorld(clientX, clientY) {
    const r = this.root.getBoundingClientRect();
    return { x: (clientX - r.left - this.tx) / this.s, y: (clientY - r.top - this.ty) / this.s };
  }

  // ---------- 編輯模式：選取框 ----------
  select(o) {
    this.selected = o;
    for (const x of this.proj.objects) x.el?.classList.toggle('selected', x === o);
    this.updateSel();
  }
  updateSel() {
    if (!this.selBox) return;
    const o = this.selected;
    this.selBox.classList.toggle('hidden', !o);
    if (o) Object.assign(this.selBox.style, { left: o.x + 'px', top: o.y + 'px', width: o.w + 'px', height: o.h + 'px' });
  }

  // ---------- 手勢 ----------
  _bind() {
    const pts = new Map(); let start = null, pinch = null, moved = false, drag = null, pan = false;
    const el = this.root;
    // 編輯模式預設「鎖定畫面」：拖曳只會移動物件／標籤，不會拖到背景。
    // 要移動畫面：按住空白鍵拖曳、滑鼠中鍵或右鍵拖曳、兩指拖曳，或開啟「✋ 拖曳畫面」。
    this.panLock = this.edit;
    let space = false;
    if (this.edit) {
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { if (!space) { space = true; el.classList.add('can-pan'); } e.preventDefault(); } });
      addEventListener('keyup', (e) => { if (e.code === 'Space') { space = false; el.classList.toggle('can-pan', !this.panLock); } });
    }
    el.addEventListener('pointerdown', (e) => {
      const mk = e.target.closest('.marker');
      if (mk && !(this.edit && this.opts.onMarkerMoved)) return;
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = false;
      if (pts.size === 1) {
        start = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, t: performance.now() };
        drag = null;
        pan = !this.panLock || space || e.button === 1 || e.button === 2;
        if (mk && !pan) {                                              // 拖曳地標標記
          const w = this.toWorld(e.clientX, e.clientY), lm = mk._landmark;
          drag = { mode: 'marker', el: mk, lm, ox: parseFloat(mk.style.left), oy: parseFloat(mk.style.top), wx: w.x, wy: w.y };
        } else if (this.edit && !this.pickHandler && !pan) {
          const w = this.toWorld(e.clientX, e.clientY), pad = 6 / this.s, sel = this.selected;
          if (e.target.classList.contains('h') && sel) {
            drag = { mode: 'resize', o: sel, w0: sel.w, h0: sel.h, wx: w.x };
          } else {
            // 已選取的物件優先：在它的外框內按下就拖它（透明處、被別的東西蓋住也可以）
            const inSel = sel && w.x >= sel.x - pad && w.y >= sel.y - pad && w.x <= sel.x + sel.w + pad && w.y <= sel.y + sel.h + pad;
            // 例外：點到的是比選取物件還小的東西（例如大圖上的小熱點），就改選它
            const hit = hitTest(this.proj, w.x, w.y, pad, { includeHidden: true });
            const o = inSel && (!hit || hit.w * hit.h >= sel.w * sel.h) ? sel : hit;
            if (o) { if (o !== sel) { this.select(o); this.opts.onSelect?.(o); } if (!o.locked) drag = { mode: 'move', o, ox: o.x, oy: o.y, wx: w.x, wy: w.y }; }
            else { this.select(null); this.opts.onSelect?.(null); }
          }
        }
      }
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: this.s, mid: this.toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
        moved = true; drag = null;
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const r = el.getBoundingClientRect();
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()];
        this.s = pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d;
        this.tx = (a.x + b.x) / 2 - r.left - pinch.mid.x * this.s; this.ty = (a.y + b.y) / 2 - r.top - pinch.mid.y * this.s;
        this.clamp(); this.apply(); return;
      }
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (!moved) return;
      if (drag?.mode === 'move') {
        const w = this.toWorld(e.clientX, e.clientY);
        drag.o.x = Math.round(drag.ox + w.x - drag.wx); drag.o.y = Math.round(drag.oy + w.y - drag.wy); this.place(drag.o);
        this.opts.onDragging?.(drag.o);
      } else if (drag?.mode === 'resize') {
        const w = this.toWorld(e.clientX, e.clientY), k = Math.max(0.05, (drag.w0 + w.x - drag.wx) / drag.w0);
        drag.o.w = Math.round(drag.w0 * k); drag.o.h = Math.round(drag.h0 * k); this.place(drag.o);
        this.opts.onDragging?.(drag.o);
      } else if (drag?.mode === 'marker') {
        const w = this.toWorld(e.clientX, e.clientY);
        drag.x = Math.round(drag.ox + w.x - drag.wx); drag.y = Math.round(drag.oy + w.y - drag.wy);
        drag.el.style.left = drag.x + 'px'; drag.el.style.top = drag.y + 'px'; drag.el.classList.add('dragging');
      } else if (pan) { this.tx = start.tx + dx; this.ty = start.ty + dy; this.clamp(); this.apply(); }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) {
        if (drag?.mode === 'marker') {
          drag.el.classList.remove('dragging');
          if (moved && drag.x != null) { drag.el._dragged = true; this.opts.onMarkerMoved(drag.lm, [drag.x, drag.y]); }
        } else if (drag && moved) this.opts.onMoved?.(drag.o);
        if (start && !moved && performance.now() - start.t < 500) this._tap(e.clientX, e.clientY);
        start = null; drag = null; pan = false;
      }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const w = this.toWorld(e.clientX, e.clientY), r = el.getBoundingClientRect();
      this.s *= Math.exp(-e.deltaY * 0.0015); this.clamp();
      this.tx = e.clientX - r.left - w.x * this.s; this.ty = e.clientY - r.top - w.y * this.s;
      this.clamp(); this.apply();
    }, { passive: false });
  }
  setPanLock(v) { this.panLock = v; this.root.classList.toggle('can-pan', !v); }
  _tap(cx, cy) {
    const w = this.toWorld(cx, cy);
    if (!this.edit && !this.pickHandler && this.opts.interceptTap?.(cx, cy)) return;   // 例如點到站在畫面前的導覽角色
    if (this.pickHandler) { const h = this.pickHandler; this.pickHandler = null; this.root.classList.remove('picking'); h({ x: Math.round(w.x), y: Math.round(w.y) }); return; }
    if (this.edit) return;
    const o = hitTest(this.proj, w.x, w.y, Math.max(4, 10 / this.s));
    if (o) this.opts.onTapObject?.(o, w); else this.opts.onTapEmpty?.(w);
  }
  pick() { return new Promise((ok) => { this.root.classList.add('picking'); this.pickHandler = ok; }); }
  cancelPick() { this.pickHandler = null; this.root.classList.remove('picking'); }

  // ---------- 地標標記 ----------
  setMarkers(list) {
    this.markers.innerHTML = '';
    for (const m of list) {
      const b = m.landmark.bbox, at = m.landmark.marker;
      const d = document.createElement('button');
      d.className = `marker ${m.state}`;
      // 標籤大小：個別地標設定 > 全部標籤設定 > 100%
      d.style.setProperty('--mk', (m.landmark.markerSize ?? this.proj.canvas?.markerSize ?? 100) / 100);
      d.style.left = (at ? at[0] : (b.x + b.x2) / 2) + 'px'; d.style.top = (at ? at[1] : b.y) + 'px';
      d.innerHTML = `<span class="pin">${m.state === 'done' ? '✅' : m.state === 'locked' ? '🔒' : '📍'}</span><span class="lbl">${m.landmark.name?.zh || ''}</span>${m.badge ? `<span class="badge">${m.badge}</span>` : ''}`;
      d._landmark = m.landmark;
      d.addEventListener('click', (e) => { e.stopPropagation(); if (d._dragged) { d._dragged = false; return; } m.onClick?.(); });
      this.markers.appendChild(d);
    }
  }
  showMarkers(v) { this.markers.classList.toggle('hidden', !v); }
  highlight(ids) { for (const o of this.proj.objects) o.el?.classList.toggle('hint', ids.includes(o.id)); }
}
