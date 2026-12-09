// 導覽角色（例如貓站長）：從壁畫裡「跳出畫面」，站在畫面角落當小幫手，說話、提示、指出物件
// - 2.5D：直接用壁畫物件的去背圖（加白邊、陰影、彈跳），不需要額外素材
// - 3D：project.guide.model 設了 GLB 檔，就換成 3D 模型（飛出時從 2D 圖淡成 3D）
import * as sfx from './sfx.js';

export const MOTIONS = { talk: '說話', wave: '揮手', point: '指向', cheer: '歡呼', think: '想一想', nod: '點頭', jump: '跳躍', fall: '落下', spin: '轉一圈' };
export const GUIDE_DEFAULTS = { dock: 'left', size: 46, leave: 'hide', returnAfter: 6, autoHint: 2, stay: false };

const CJK = /[㐀-鿿]/;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 2.5D 的身體動作（套在 .g-act，以腳底為中心）
const ACT = {
  talk: [[{ transform: 'scale(1,1)' }, { transform: 'scale(1.025,0.975)' }, { transform: 'scale(0.985,1.03) translateY(-1.2%)' }, { transform: 'scale(1,1)' }],
    { duration: 520, iterations: Infinity }],
  wave: [[{ transform: 'rotate(0)' }, { transform: 'rotate(-5deg)' }, { transform: 'rotate(5deg)' }, { transform: 'rotate(-4deg)' }, { transform: 'rotate(4deg)' }, { transform: 'rotate(0)' }],
    { duration: 1300 }],
  point: [[{ transform: 'rotate(0) translateX(0)' }, { transform: 'rotate(7deg) translateX(5%)', offset: 0.25 }, { transform: 'rotate(7deg) translateX(5%)', offset: 0.8 }, { transform: 'rotate(0) translateX(0)' }],
    { duration: 1600 }],
  cheer: [[{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(0) scale(1.06,0.92)', offset: 0.12 }, { transform: 'translateY(-16%) scale(0.97,1.05)', offset: 0.35 },
    { transform: 'translateY(0) scale(1.05,0.94)', offset: 0.55 }, { transform: 'translateY(-9%) scale(1)', offset: 0.75 }, { transform: 'translateY(0) scale(1)' }], { duration: 1100 }],
  think: [[{ transform: 'rotate(0)' }, { transform: 'rotate(-6deg)', offset: 0.25 }, { transform: 'rotate(-6deg)', offset: 0.8 }, { transform: 'rotate(0)' }], { duration: 1600 }],
  nod: [[{ transform: 'scale(1,1)' }, { transform: 'scale(1.02,0.95)' }, { transform: 'scale(1,1)' }, { transform: 'scale(1.02,0.95)' }, { transform: 'scale(1,1)' }], { duration: 900 }],
  jump: [[{ transform: 'translateY(0) scale(1,1)' }, { transform: 'translateY(0) scale(1.08,0.9)', offset: 0.22 }, { transform: 'translateY(-26%) scale(0.96,1.06)', offset: 0.5, easing: 'ease-in' },
    { transform: 'translateY(0) scale(1.07,0.92)', offset: 0.74 }, { transform: 'translateY(0) scale(1,1)' }], { duration: 1100 }],
  fall: [[{ transform: 'translateY(-38%) scale(0.97,1.04)', opacity: 0.3, easing: 'ease-in' }, { transform: 'translateY(0) scale(1,1)', opacity: 1, offset: 0.8 },
    { transform: 'translateY(0) scale(1.1,0.88)', offset: 0.9 }, { transform: 'translateY(0) scale(1,1)' }], { duration: 900 }],
  spin: [[{ transform: 'scaleX(1)' }, { transform: 'scaleX(-1)' }, { transform: 'scaleX(1)' }], { duration: 700 }],
};
// 3D 時，跳躍／落下的上下位移用畫面元素做（3D 畫布只有站長那麼大，往上跳會被切到頭）
const LIFT = {
  jump: [[{ transform: 'translateY(0)' }, { transform: 'translateY(0)', offset: 0.26 }, { transform: 'translateY(-26%)', offset: 0.5, easing: 'ease-in' }, { transform: 'translateY(0)', offset: 0.72 }, { transform: 'translateY(0)' }], { duration: 1100 }],
  fall: [[{ transform: 'translateY(-38%)', easing: 'ease-in' }, { transform: 'translateY(0)', offset: 0.8 }, { transform: 'translateY(0)' }], { duration: 900 }],
};

export class Guide {
  // host：#play 畫面；opts.onTap：點到導覽角色時（由 hits() 判斷）
  // opts.frame()：（編輯器預覽用）模擬的 iPad 畫面範圍 { left, top, w, h, k }，k＝每個 iPad 像素在這裡是幾個像素
  constructor(host, proj, mural, opts = {}) {
    this.host = host; this.proj = proj; this.mural = mural; this.opts = opts;
    this.cfg = { ...GUIDE_DEFAULTS, ...(proj.guide || {}) };
    this.obj = proj.objById[this.cfg.object];
    this.state = 'in';            // in：在壁畫裡；flying；out：站在畫面前
    this.token = 0;               // 每次說話的編號（新的話會蓋掉舊的）
    this.layer = document.createElement('div');
    this.layer.className = 'guide-layer';
    this.layer.innerHTML = `<div class="g-shadow"></div>
      <div class="g-fly hidden" role="button" aria-label="導覽角色"><div class="g-par"><div class="g-idle"><div class="g-act"></div></div></div></div>
      <div class="g-bubble hidden" role="status"><p class="g-en"></p><p class="g-zh"></p></div>`;
    host.appendChild(this.layer);
    this.fly = this.layer.querySelector('.g-fly'); this.act = this.layer.querySelector('.g-act');
    this.idle = this.layer.querySelector('.g-idle'); this.par = this.layer.querySelector('.g-par');
    this.shadow = this.layer.querySelector('.g-shadow'); this.bubble = this.layer.querySelector('.g-bubble');
    this._ro = new ResizeObserver(() => this.relayout()); this._ro.observe(host);
    if (this.cfg.model) setTimeout(() => this.ensure3d(), 300);   // 先在背景載入 3D 模型，第一次出場不用等
  }
  get ok() { return !!this.obj; }
  get name() { return this.cfg.name || { zh: this.obj?.label?.zh || '導覽員', en: this.obj?.label?.en || 'Guide' }; }

  // ---------- 位置 ----------
  hostRect() { return this.host.getBoundingClientRect(); }
  // 站長站的「畫面」：平常就是整個 host；編輯器預覽時是模擬的 iPad 畫面
  screen() {
    const f = this.opts.frame?.(); if (f) return f;
    const r = this.hostRect(); return { left: 0, top: 0, w: r.width, h: r.height, k: 1 };
  }
  // 3D 模型是全身站姿，比壁畫裡的半身去背圖窄
  aspect() { return this.view3d ? 0.82 : this.obj ? this.obj.w / this.obj.h : 1; }
  scale3d() { return this.view3d ? 0.85 : 1; }
  dock() {
    const S = this.screen(), k = S.k, W = S.w / k, H = S.h / k;          // 以 iPad 像素計算，再換回這裡的像素
    const inset = this.opts.frame ? { right: 0, bottom: 0 } : this.mural.inset || { right: 0, bottom: 0 };
    const availH = H - inset.bottom - 70;
    let hgt = Math.max(150, Math.min(availH, H * (this.cfg.size / 100) * this.scale3d(), 600));
    // 關卡中壁畫靠上時：站長縮到剛好站進壁畫下方的空白（最小縮到 70%），盡量不擋到壁畫
    const m = this.mural;
    if (!this.opts.frame && m.alignTop) { const band = H - 10 - (m.ty + m.H * m.s) - 4; hgt = Math.min(hgt, Math.max(band, hgt * 0.7)); }
    let w = hgt * this.aspect();
    const maxW = Math.max(140, (W - inset.right) * 0.42);
    if (w > maxW) { w = maxW; hgt = w / this.aspect(); }
    const bottom = inset.bottom ? inset.bottom + 6 : 10;
    const left = this.cfg.dock === 'right' ? W - inset.right - w - 8 : 8;
    return { left: S.left + left * k, top: S.top + (H - bottom - hgt) * k, w: w * k, h: hgt * k };
  }
  // 物件目前在畫面上的位置（壁畫縮放、拖曳後也對得上）
  source() {
    const el = this.obj?.el; if (!el || this.obj.visible === false) return null;
    const a = el.getBoundingClientRect(), r = this.hostRect();
    return { left: a.left - r.left, top: a.top - r.top, w: a.width, h: a.height };
  }
  place(d) { Object.assign(this.fly.style, { left: d.left + 'px', top: d.top + 'px', width: d.w + 'px', height: d.h + 'px' }); this._dock = d; }
  relayout() {
    if (this.state === 'in' && !this.bubble.classList.contains('hidden')) { const src = this.source(); if (src) this.placeBubble(src); }
    if (this.state !== 'out') return;
    const d = this.dock(); this.place(d); this.placeShadow(d);
    // 大小變了（轉向、編輯器縮放）：3D 畫布重新設定解析度，不然會糊
    if (this.view3d && Math.abs((this._rw || 0) - d.w) > 2) { clearTimeout(this._rt); this._rt = setTimeout(() => { this._rw = d.w; this.view3d.resize(d.w, d.h); }, 120); }
    if (!this.bubble.classList.contains('hidden')) this.placeBubble(d);
  }
  placeShadow(d) { Object.assign(this.shadow.style, { left: d.left + d.w * 0.12 + 'px', top: d.top + d.h - d.h * 0.05 + 'px', width: d.w * 0.76 + 'px', height: d.h * 0.1 + 'px' }); }

  // ---------- 外觀：2D 圖（每次出場重畫，造型改了也會跟著變）＋ 3D 模型 ----------
  draw2d() {
    const o = this.obj, src = o.canvas || o._costumes?.default?.canvas;
    let c = this.act.querySelector('canvas.g-2d');
    if (!c) { c = document.createElement('canvas'); c.className = 'g-2d'; this.act.prepend(c); }
    c.width = src.width; c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    c.style.opacity = 1;
  }
  // 有 3D 時把 2D 圖整個藏起來（只設透明度 0 的話，iPad／電腦的 GPU 在飛行時會透出一塊粉紫色的方框）
  show2d(on) { const c = this.act.querySelector('canvas.g-2d'); if (c) { c.style.opacity = on ? 1 : 0; c.style.display = on ? '' : 'none'; } }
  async ensure3d() {
    if (!this.cfg.model || this.view3d === null) return null;
    if (this.view3d) return this.view3d;
    try {
      const { createModelView } = await import('./guide3d.js');
      this.view3d = await createModelView(this.proj.url(this.cfg.model), this.cfg);
      this.view3d.canvas.classList.add('g-3d');
      this.act.appendChild(this.view3d.canvas);
      return this.view3d;
    } catch (e) { console.warn('3D 模型載入失敗，改用 2D 圖', e); this.view3d = null; return null; }
  }

  // ---------- 出場：從壁畫原位飛到畫面角落 ----------
  async come({ instant = false } = {}) {
    if (!this.ok) return;
    if (instant && this.state === 'in') {                          // 直接站好（編輯器預覽用，不飛）
      this.state = 'flying';
      this._flight = (async () => {
        const v3 = await this.ensure3d(), d = this.dock();
        this.draw2d(); this.place(d); this.placeShadow(d); this.shadow.style.opacity = 1;
        this.show2d(!v3);
        if (v3) { v3.resize(d.w, d.h); v3.canvas.style.opacity = 1; v3.start(); v3.play('idle'); }
        this.obj.el.classList.add(this.cfg.leave === 'ghost' ? 'guide-ghost' : 'guide-away');
        this.fly.classList.remove('hidden'); this.layer.classList.add('active');
        this.state = 'out'; this.relayout();
      })();
      return this._flight;
    }
    if (this.state === 'out') return this.keep();
    if (this.state === 'flying') return this._flight;
    this.state = 'flying';
    this._flight = (async () => {
      clearTimeout(this._ret);
      const v3 = await this.ensure3d();
      const d = this.dock(), s = this.source() || { left: d.left, top: this.hostRect().height + 20, w: d.w, h: d.h };
      this.draw2d(); this.place(d);
      this.show2d(!v3);   // 有 3D：一跳出來就是 3D
      if (v3) { v3.resize(d.w, d.h); v3.canvas.style.opacity = 1; v3.start(); v3.play('spin'); }
      const cx = s.left + s.w / 2, cy = s.top + s.h / 2;
      // 1. 閃光：光圈、星星爆開，壁畫原位變空
      this.obj.el.classList.add(this.cfg.leave === 'ghost' ? 'guide-ghost' : 'guide-away');
      this.burst(cx, cy, Math.max(s.w, s.h));
      await new Promise((r) => setTimeout(r, 140));     // 先看到閃光，站長再從光裡跳出來
      this.fly.classList.remove('hidden'); this.layer.classList.add('active');
      sfx.pop();
      const T = (x, y, k) => `translate(${x}px, ${y}px) scale(${k})`;
      const m = this.mapTo(s, d), peak = Math.min(m.y, 0) - d.h * 0.28;
      const fl = this.fly.animate([
        // 不用透明度淡入：白邊濾鏡＋半透明的 3D 畫布，GPU 會畫出一塊粉紫色方框；改成從閃光中心由小變大
        { transform: T(m.x + (m.k * d.w * 0.35), m.y + (m.k * d.h * 0.35), m.k * 0.3), offset: 0 },
        { transform: T(m.x, m.y - s.h * 0.1, m.k * 1.1), offset: 0.18, easing: 'ease-out' },
        { transform: T(m.x * 0.45, peak, 1.16), offset: 0.58, easing: 'ease-in' },
        { transform: T(0, 0, 1), offset: 1 },
      ], { duration: 1150, easing: 'cubic-bezier(.4,0,.3,1)' });
      const stopTrail = this.trail(1100);
      // 3D：跳出來時轉一圈，過了最高點改成「落下」（手腳亂揮），落地時剛好壓扁
      if (v3) setTimeout(() => this.state === 'flying' && v3.play('fall', false, 620), 600);
      this.shadow.style.opacity = 0; this.placeShadow(d);
      this.shadow.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 400, delay: 800, fill: 'forwards' });
      await fl.finished.catch(() => {});
      stopTrail();
      // 2. 落地：揚起塵土、身體壓扁再彈回
      this.dust(d.left + d.w / 2, d.top + d.h * 0.97, d.w);
      this.act.animate([{ transform: 'scale(1,1)' }, { transform: 'scale(1.08,0.9)' }, { transform: 'scale(0.97,1.04)' }, { transform: 'scale(1,1)' }], { duration: 380 });
      this._idle?.cancel();
      if (!v3) this._idle = this.idle.animate([{ transform: 'scale(1,1)' }, { transform: 'scale(1.012,1.025)' }, { transform: 'scale(1,1)' }], { duration: 2800, iterations: Infinity });
      this.state = 'out';
      this.relayout();                       // 飛行中畫面轉向或縮放時，重新站好
      this.keep();
    })();
    return this._flight;
  }
  // 把站在角落的框（d）縮放、移動到壁畫上的物件位置（s）
  // - 3D：模型大約佔框高的 86%，縮放到跟壁畫上的站長差不多高、中心對齊
  // - 2D：圖在框裡「等比例、靠上置中」，用圖實際顯示的高度來算，起飛時剛好疊在壁畫上
  mapTo(s, d) {
    if (this.view3d) { const k = s.h / (d.h * 0.86); return { k, x: s.left + s.w / 2 - d.left - (d.w * k) / 2, y: s.top + s.h / 2 - d.top - (d.h * k) / 2 }; }
    const a2 = this.obj.w / this.obj.h, imgH = Math.min(d.h, d.w / a2), k = s.h / imgH;
    return { k, x: s.left + s.w / 2 - d.left - (d.w * k) / 2, y: s.top - d.top };
  }

  // ---------- 特效（DOM 粒子，iPad 跑得動） ----------
  fx(cls, x, y, frames, opt, style = {}) {
    const el = document.createElement('i'); el.className = 'g-fx ' + cls;
    Object.assign(el.style, { left: x + 'px', top: y + 'px', ...style });
    this.layer.appendChild(el);
    el.animate(frames, { fill: 'forwards', ...opt }).finished.catch(() => {}).then(() => el.remove());
  }
  // 爆開：閃光＋兩圈光環＋往外噴的星星
  burst(x, y, size) {
    const r = Math.max(80, Math.min(size, 420));
    this.fx('g-flash', x, y, [{ opacity: 0.95, transform: 'translate(-50%,-50%) scale(.3)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.6)' }],
      { duration: 500, easing: 'ease-out' }, { width: r * 1.4 + 'px', height: r * 1.4 + 'px' });
    for (const [delay, k] of [[0, 1], [120, 1.5]]) this.fx('g-ring', x, y, [{ opacity: 1, transform: 'translate(-50%,-50%) scale(.2)' }, { opacity: 0, transform: `translate(-50%,-50%) scale(${k})` }],
      { duration: 650, delay, easing: 'cubic-bezier(.2,.8,.3,1)' }, { width: r + 'px', height: r + 'px' });
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.3, dist = r * (0.55 + Math.random() * 0.6), sz = 10 + Math.random() * 16;
      this.fx('g-spark' + (i % 3 ? '' : ' alt'), x, y, [
        { opacity: 1, transform: 'translate(-50%,-50%) scale(.4) rotate(0)' },
        { opacity: 1, transform: `translate(calc(-50% + ${Math.cos(a) * dist * 0.7}px), calc(-50% + ${Math.sin(a) * dist * 0.7}px)) scale(1) rotate(120deg)`, offset: 0.6 },
        { opacity: 0, transform: `translate(calc(-50% + ${Math.cos(a) * dist}px), calc(-50% + ${Math.sin(a) * dist + 20}px)) scale(.3) rotate(220deg)` },
      ], { duration: 700 + Math.random() * 300, easing: 'ease-out' }, { width: sz + 'px', height: sz + 'px' });
    }
  }
  // 飛行時沿路留下星光
  trail(ms) {
    const hr = this.hostRect(), t0 = performance.now();
    const id = setInterval(() => {
      if (performance.now() - t0 > ms) return clearInterval(id);
      const b = this.fly.getBoundingClientRect(), x = b.left - hr.left + b.width * (0.3 + Math.random() * 0.4), y = b.top - hr.top + b.height * (0.3 + Math.random() * 0.5);
      const sz = 8 + Math.random() * 12;
      this.fx('g-spark' + (Math.random() < 0.4 ? ' alt' : ''), x, y, [{ opacity: 0.95, transform: 'translate(-50%,-50%) scale(1) rotate(0)' },
        { opacity: 0, transform: 'translate(-50%, calc(-50% + 24px)) scale(.2) rotate(180deg)' }], { duration: 600, easing: 'ease-in' }, { width: sz + 'px', height: sz + 'px' });
    }, 45);
    return () => clearInterval(id);
  }
  // 落地時腳邊揚起的塵土
  dust(x, y, w) {
    for (let i = 0; i < 10; i++) {
      const dir = i % 2 ? 1 : -1, dx = dir * (w * 0.25 + Math.random() * w * 0.35), sz = 18 + Math.random() * 22;
      this.fx('g-dust', x + dir * w * 0.1, y, [{ opacity: 0.8, transform: 'translate(-50%,-50%) scale(.4)' },
        { opacity: 0, transform: `translate(calc(-50% + ${dx}px), calc(-50% - ${10 + Math.random() * 25}px)) scale(1.4)` }],
        { duration: 650 + Math.random() * 250, easing: 'ease-out' }, { width: sz + 'px', height: sz + 'px' });
    }
  }

  // ---------- 回到壁畫 ----------
  async goBack() {
    if (this.state === 'flying') await this._flight;
    if (this.state !== 'out') return;
    this.state = 'flying'; clearTimeout(this._ret); this.token++;
    this.hideBubble(); sfx.stopSpeech(); this.mural.highlight([]);
    const d = this._dock || this.dock(), s = this.source();
    this._idle?.cancel();
    // 跳回壁畫：先蹲下蓄力再起跳（3D 做「跳躍」動作的前段），空中轉一圈
    if (this.view3d) { this.view3d.play('jump', false, 1000); await wait(240); this.view3d.play('spin', false, 900); }
    else await this.act.animate([{ transform: 'scale(1,1)' }, { transform: 'scale(1.08,0.9)' }], { duration: 220, fill: 'forwards' }).finished.then((a) => a.cancel(), () => {});
    sfx.popBack();
    const stopTrail = this.trail(800);
    this.shadow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
    const m = s && this.mapTo(s, d);
    const end = m ? `translate(${m.x}px, ${m.y}px) scale(${m.k})` : `translate(0, ${this.hostRect().height - d.top + 20}px) scale(1)`;
    await this.fly.animate([
      { transform: 'translate(0,0) scale(1)' },
      { transform: `translate(${(m ? m.x : 0) * 0.5}px, ${-d.h * 0.2}px) scale(1.08)`, offset: 0.4 },
      { transform: m ? `translate(${m.x}px, ${m.y}px) scale(${m.k * 1.05})` : end, offset: 0.8 },
      // 縮進壁畫裡（不淡出，理由同上）
      { transform: m ? `translate(${m.x + m.k * d.w * 0.4}px, ${m.y + m.k * d.h * 0.4}px) scale(${m.k * 0.2})` : end },
    ], { duration: 900, easing: 'cubic-bezier(.5,0,.4,1)' }).finished.catch(() => {});
    stopTrail();
    this.fly.classList.add('hidden'); this.layer.classList.remove('active');
    this.obj.el.classList.remove('guide-away', 'guide-ghost');
    if (s) this.burst(s.left + s.w / 2, s.top + s.h / 2, Math.max(s.w, s.h) * 0.7);   // 回到壁畫：原位小爆一下
    this.view3d?.stop();
    this.state = 'in';
  }
  // 學生開始點壁畫時，站長沒在說話就先回去，不擋住畫面
  stepAside() { if (!this.cfg.stay && this.state === 'out' && !this._talking && Number(this.cfg.returnAfter) > 0) this.goBack(); }
  // 「一直待在畫面上」：進壁畫就出來，不會自己回去
  get stays() { return !!this.cfg.stay && !this.home; }
  // home＝這段時間站長留在壁畫裡（2D），說話時就在原位冒泡泡，不跳出來
  async setHome(v) {
    this.home = !!v;
    if (this.home) await this.goBack();
    else if (this.cfg.stay) await this.come();
  }
  // 點擊位置 (clientX, clientY) 有沒有點到站長本體（透明的地方不算，讓學生點得到後面的壁畫）
  hits(cx, cy) {
    if (this.state !== 'out') return false;
    const b = this.fly.getBoundingClientRect();
    if (cx < b.left || cy < b.top || cx > b.right || cy > b.bottom) return false;
    if (this.view3d) {
      const c = this.view3d.canvas.getBoundingClientRect(), nx = (cx - c.left) / c.width, ny = (cy - c.top) / c.height;
      // 邊緣放寬一點，手指點在輪廓旁也算
      const e = 0.025;
      return [[0, 0], [e, 0], [-e, 0], [0, e], [0, -e]].some(([dx, dy]) => this.view3d.hit(nx + dx, ny + dy));
    }
    const c = this.act.querySelector('canvas.g-2d'); if (!c) return true;
    const r = c.getBoundingClientRect(), z = Math.min(r.width / c.width, r.height / c.height);
    const x = Math.floor((cx - r.left - (r.width - c.width * z) / 2) / z), y = Math.floor((cy - r.top) / z);   // 等比例、靠上置中
    if (x < 0 || y < 0 || x >= c.width || y >= c.height) return false;
    return c.getContext('2d').getImageData(x, y, 1, 1).data[3] > 40;
  }
  // 待在外面多久沒事就回壁畫（0 = 一直待著）
  keep() {
    clearTimeout(this._ret);
    const sec = Number(this.cfg.returnAfter);
    if (this._talking) return;
    // 一直待著／留在壁畫裡：只把泡泡收起來
    if (this.stays || this.home) { if (!this.bubble.classList.contains('hidden')) this._ret = setTimeout(() => this.hideBubble(), Math.max(3, sec || 5) * 1000); return; }
    if (sec > 0) this._ret = setTimeout(() => this.goBack(), sec * 1000);
  }

  // ---------- 動作 ----------
  motion(name, loop = false) {
    if (this.state !== 'out') {                                   // 在壁畫裡：讓壁畫上的 2D 圖動
      const a = ACT[name], el = this.obj?.fxEl; if (!a || !el) return;
      this._act?.cancel(); el.style.transformOrigin = '50% 100%';
      this._act = el.animate(a[0], { ...a[1], easing: 'ease-in-out', iterations: loop ? Infinity : a[1].iterations || 1 });
      return;
    }
    if (this.view3d) {
      if (LIFT[name]) { this._lift?.cancel(); this._lift = this.act.animate(LIFT[name][0], LIFT[name][1]); }
      return this.view3d.play(name, loop);
    }
    const a = ACT[name]; if (!a) return;
    this._act?.cancel();
    this._act = this.act.animate(a[0], { ...a[1], easing: 'ease-in-out', iterations: loop ? Infinity : a[1].iterations || 1 });
  }
  stopMotion() { this._act?.cancel(); this._act = null; if (this.state === 'out') this.view3d?.play('idle'); }

  // ---------- 說話：{ text, zh, motion, point, speak, audio } ----------
  async say(a = {}) {
    if (!this.ok) return;
    const my = ++this.token;
    if (!this.home) await this.come();
    else if (this.state === 'flying') await this._flight;
    if (my !== this.token) return;
    const text = String(a.text || ''), zh = String(a.zh || '');
    this._talking = true; clearTimeout(this._ret);
    this.showBubble(text, zh);
    const target = a.point && this.proj.objById[a.point];
    if (target) { this.mural.highlight([a.point]); this.motion('point'); this.mural.effect(target, 'glow'); }
    const speakIt = a.speak !== false && (a.audio || (text && !CJK.test(text)));
    const mot = a.motion && a.motion !== 'talk' ? a.motion : null;
    if (mot && !target) this.motion(mot);
    if (speakIt) { if (!mot && !target) this.motion('talk', true); }
    const read = 900 + (text.length + zh.length) * 60;
    await Promise.all([
      speakIt ? sfx.sayAsync(text, a.audio ? this.proj.url(a.audio) : null, { rate: this.cfg.rate || 0.85 }) : null,
      wait(Math.min(read, 6000)),
    ]);
    if (my !== this.token) return;
    if (!mot && !target) this.stopMotion();
    this._talking = false;
    this.keep();
  }
  showBubble(text, zh) {
    const en = this.bubble.querySelector('.g-en'), z = this.bubble.querySelector('.g-zh');
    const main = text || zh, sub = text ? zh : '';
    en.classList.toggle('cjk', CJK.test(main)); z.textContent = sub; z.classList.toggle('hidden', !sub);
    this.bubble.classList.remove('hidden');
    this.placeBubble(this.state === 'out' ? this._dock || this.dock() : this.source() || this.dock());
    this.bubble.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.3,1.5,.6,1)' });
    // 打字機效果
    clearInterval(this._type); en.textContent = '';
    let i = 0; const chars = [...main];
    this._type = setInterval(() => { en.textContent = chars.slice(0, ++i).join(''); if (i >= chars.length) clearInterval(this._type); }, 28);
  }
  placeBubble(d) {
    const r = this.hostRect(), S = this.screen(), k = S.k, b = this.bubble.style;
    const inset = this.opts.frame ? { right: 0 } : this.mural.inset || { right: 0 };
    const sRight = S.left + S.w - inset.right * k;               // 畫面右緣（扣掉關卡面板）
    const right = this.cfg.dock !== 'right';
    const room = right ? sRight - (d.left + d.w * 0.78) - 12 * k : d.left + d.w * 0.22 - S.left - 12 * k;
    const above = room < 220 * k;
    this.bubble.classList.toggle('above', above); this.bubble.classList.toggle('flip', !right && !above);
    const maxW = above ? Math.min(420 * k, sRight - S.left - 24 * k) : Math.min(420 * k, room);
    Object.assign(b, { maxWidth: maxW / k + 'px', top: 'auto', right: 'auto', left: 'auto', transformOrigin: '', scale: k === 1 ? '' : String(k) });
    // 編輯器預覽縮小時：泡泡用 scale 縮，maxWidth 用 iPad 像素，位置照實際像素
    const kb = k === 1 ? '' : (right && !above ? '0 100%' : above ? '0 100%' : '100% 100%');
    b.transformOrigin = kb;
    if (above) Object.assign(b, { left: Math.max(S.left + 12 * k, d.left + 6 * k) + 'px', bottom: r.height - d.top + 10 * k + 'px' });
    else if (right) Object.assign(b, { left: d.left + d.w * 0.78 + 'px', bottom: r.height - (d.top + d.h * 0.38) + 'px' });
    else Object.assign(b, { right: r.width - (d.left + d.w * 0.22) + 'px', bottom: r.height - (d.top + d.h * 0.38) + 'px' });
  }
  hideBubble() { clearInterval(this._type); this.bubble.classList.add('hidden'); }
  destroy() { this._ro.disconnect(); this.view3d?.dispose?.(); this.layer.remove(); }
}
