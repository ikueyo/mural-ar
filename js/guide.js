// 導覽角色（例如貓站長）：從壁畫裡「跳出畫面」，站在畫面角落當小幫手，說話、提示、指出物件
// - 2.5D：直接用壁畫物件的去背圖（加白邊、陰影、彈跳），不需要額外素材
// - 3D：project.guide.model 設了 GLB 檔，就換成 3D 模型（飛出時從 2D 圖淡成 3D）
import * as sfx from './sfx.js';

export const MOTIONS = { talk: '說話', wave: '揮手', point: '指向', cheer: '歡呼', think: '想一想', nod: '點頭' };
export const GUIDE_DEFAULTS = { dock: 'left', size: 46, leave: 'hide', returnAfter: 6, autoHint: 2 };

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
};

export class Guide {
  // host：#play 畫面；opts.onTap：點到導覽角色時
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
    this.fly.addEventListener('click', (e) => { e.stopPropagation(); this.opts.onTap?.(); });
    this._ro = new ResizeObserver(() => this.relayout()); this._ro.observe(host);
    this._tilt = (e) => this.tilt(e);
    window.addEventListener('deviceorientation', this._tilt);
  }
  get ok() { return !!this.obj; }
  get name() { return this.cfg.name || { zh: this.obj?.label?.zh || '導覽員', en: this.obj?.label?.en || 'Guide' }; }

  // iPad 要在使用者點按時才能要求「動作與方向」權限（傾斜平板時角色會微微移動）
  static requestTilt() { try { DeviceOrientationEvent?.requestPermission?.().catch(() => {}); } catch {} }
  tilt(e) {
    if (this.state !== 'out' || e.gamma == null) return;
    const x = Math.max(-20, Math.min(20, e.gamma)), y = Math.max(-20, Math.min(20, (e.beta ?? 45) - 45));
    this.par.style.transform = `translate(${x * 0.6}px, ${y * 0.4}px)`;
    this.shadow.style.translate = `${-x * 0.3}px 0`;
  }

  // ---------- 位置 ----------
  hostRect() { return this.host.getBoundingClientRect(); }
  // 3D 模型是全身站姿，比壁畫裡的半身去背圖窄、也畫大一點
  aspect() { return this.view3d ? 0.82 : this.obj ? this.obj.w / this.obj.h : 1; }
  scale3d() { return this.view3d ? 1.18 : 1; }
  dock() {
    const r = this.hostRect(), inset = this.mural.inset || { right: 0, bottom: 0 };
    const availH = r.height - inset.bottom - 70;
    let hgt = Math.max(150, Math.min(availH, r.height * (this.cfg.size / 100) * this.scale3d(), 600));
    let w = hgt * this.aspect();
    const maxW = Math.max(140, (r.width - inset.right) * 0.42);
    if (w > maxW) { w = maxW; hgt = w / this.aspect(); }
    const bottom = inset.bottom ? inset.bottom + 6 : Math.max(10, 0);
    const left = this.cfg.dock === 'right' ? r.width - inset.right - w - 8 : 8;
    return { left, top: r.height - bottom - hgt, w, h: hgt };
  }
  // 物件目前在畫面上的位置（壁畫縮放、拖曳後也對得上）
  source() {
    const el = this.obj?.el; if (!el || this.obj.visible === false) return null;
    const a = el.getBoundingClientRect(), r = this.hostRect();
    return { left: a.left - r.left, top: a.top - r.top, w: a.width, h: a.height };
  }
  place(d) { Object.assign(this.fly.style, { left: d.left + 'px', top: d.top + 'px', width: d.w + 'px', height: d.h + 'px' }); this._dock = d; }
  relayout() {
    if (this.state !== 'out') return;
    const d = this.dock(); this.place(d); this.placeShadow(d);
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
  async come() {
    if (!this.ok) return;
    if (this.state === 'out') return this.keep();
    if (this.state === 'flying') return this._flight;
    this.state = 'flying';
    this._flight = (async () => {
      clearTimeout(this._ret);
      const v3 = await this.ensure3d();
      const d = this.dock(), s = this.source() || { left: d.left, top: this.hostRect().height + 20, w: d.w, h: d.h };
      this.draw2d(); this.place(d);
      if (v3) { v3.resize(d.w, d.h); v3.canvas.style.opacity = 0; v3.start(); v3.play('idle'); }
      this.fly.classList.remove('hidden'); this.layer.classList.add('active');
      this.obj.el.classList.add(this.cfg.leave === 'ghost' ? 'guide-ghost' : 'guide-away');
      sfx.pop();
      const T = (x, y, k) => `translate(${x}px, ${y}px) scale(${k})`;
      const m = this.mapTo(s, d), peak = Math.min(m.y, 0) - d.h * 0.28;
      const fl = this.fly.animate([
        { transform: T(m.x, m.y, m.k), offset: 0 },
        { transform: T(m.x - d.w * m.k * 0.03, m.y - s.h * 0.08, m.k * 1.06), offset: 0.2, easing: 'ease-out' },
        { transform: T(m.x * 0.45, peak, 1.14), offset: 0.58, easing: 'ease-in' },
        { transform: T(0, 0, 1), offset: 1 },
      ], { duration: 1150, easing: 'cubic-bezier(.4,0,.3,1)' });
      if (v3) setTimeout(() => this.crossfade(true), 450);
      this.shadow.style.opacity = 0; this.placeShadow(d);
      this.shadow.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 400, delay: 800, fill: 'forwards' });
      await fl.finished.catch(() => {});
      this.act.animate([{ transform: 'scale(1,1)' }, { transform: 'scale(1.08,0.9)' }, { transform: 'scale(0.97,1.04)' }, { transform: 'scale(1,1)' }], { duration: 380 });
      this._idle?.cancel();
      if (!v3) this._idle = this.idle.animate([{ transform: 'scale(1,1)' }, { transform: 'scale(1.012,1.025)' }, { transform: 'scale(1,1)' }], { duration: 2800, iterations: Infinity });
      this.state = 'out';
      this.keep();
    })();
    return this._flight;
  }
  // 把站在角落的框（d）縮放、移動到壁畫上的物件位置（s）：等比例縮放、上緣與水平中心對齊
  // 2D 圖在框裡是「等比例、靠上置中」，所以用圖實際顯示的高度來算
  mapTo(s, d) {
    const a2 = this.obj.w / this.obj.h, imgH = Math.min(d.h, d.w / a2), k = s.h / imgH;
    return { k, x: s.left + s.w / 2 - d.left - (d.w * k) / 2, y: s.top - d.top };
  }
  crossfade(to3d) {
    const c2 = this.act.querySelector('.g-2d'), c3 = this.view3d?.canvas; if (!c2 || !c3) return;
    const k = [{ opacity: 1 }, { opacity: 0 }], o = { duration: 350, fill: 'forwards' };
    (to3d ? c2 : c3).animate(k, o); (to3d ? c3 : c2).animate([...k].reverse(), o);
  }

  // ---------- 回到壁畫 ----------
  async goBack() {
    if (this.state === 'flying') await this._flight;
    if (this.state !== 'out') return;
    this.state = 'flying'; clearTimeout(this._ret); this.token++;
    this.hideBubble(); sfx.stopSpeech(); this.mural.highlight([]);
    const d = this._dock || this.dock(), s = this.source();
    this._idle?.cancel(); this.par.style.transform = '';
    sfx.popBack();
    if (this.view3d) setTimeout(() => this.crossfade(false), 300);
    this.shadow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
    const m = s && this.mapTo(s, d);
    const end = m ? `translate(${m.x}px, ${m.y}px) scale(${m.k})` : `translate(0, ${this.hostRect().height - d.top + 20}px) scale(1)`;
    await this.fly.animate([
      { transform: 'translate(0,0) scale(1)' },
      { transform: `translate(${(m ? m.x : 0) * 0.5}px, ${-d.h * 0.2}px) scale(1.08)`, offset: 0.4 },
      { transform: end },
    ], { duration: 900, easing: 'cubic-bezier(.5,0,.4,1)' }).finished.catch(() => {});
    this.fly.classList.add('hidden'); this.layer.classList.remove('active');
    this.obj.el.classList.remove('guide-away', 'guide-ghost');
    this.view3d?.stop();
    this.state = 'in';
  }
  // 學生開始點壁畫時，站長沒在說話就先回去，不擋住畫面
  stepAside() { if (this.state === 'out' && !this._talking && Number(this.cfg.returnAfter) > 0) this.goBack(); }
  // 待在外面多久沒事就回壁畫（0 = 一直待著）
  keep() {
    clearTimeout(this._ret);
    const sec = Number(this.cfg.returnAfter);
    if (sec > 0 && !this._talking) this._ret = setTimeout(() => this.goBack(), sec * 1000);
  }

  // ---------- 動作 ----------
  motion(name, loop = false) {
    if (this.view3d) return this.view3d.play(name, loop);
    const a = ACT[name]; if (!a) return;
    this._act?.cancel();
    this._act = this.act.animate(a[0], { ...a[1], easing: 'ease-in-out', iterations: loop ? Infinity : a[1].iterations || 1 });
  }
  stopMotion() { this._act?.cancel(); this._act = null; this.view3d?.play('idle'); }

  // ---------- 說話：{ text, zh, motion, point, speak, audio } ----------
  async say(a = {}) {
    if (!this.ok) return;
    const my = ++this.token;
    await this.come();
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
    this.placeBubble(this._dock || this.dock());
    this.bubble.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.3,1.5,.6,1)' });
    // 打字機效果
    clearInterval(this._type); en.textContent = '';
    let i = 0; const chars = [...main];
    this._type = setInterval(() => { en.textContent = chars.slice(0, ++i).join(''); if (i >= chars.length) clearInterval(this._type); }, 28);
  }
  placeBubble(d) {
    const r = this.hostRect(), inset = this.mural.inset || { right: 0 }, b = this.bubble.style;
    const right = this.cfg.dock !== 'right';
    const room = right ? r.width - inset.right - (d.left + d.w * 0.78) - 12 : d.left + d.w * 0.22 - 12;
    const above = room < 220;
    this.bubble.classList.toggle('above', above); this.bubble.classList.toggle('flip', !right && !above);
    const maxW = above ? Math.min(420, r.width - inset.right - 24) : Math.min(420, room);
    Object.assign(b, { maxWidth: maxW + 'px', top: 'auto', right: 'auto', left: 'auto' });
    if (above) Object.assign(b, { left: Math.max(12, d.left + 6) + 'px', bottom: r.height - d.top + 10 + 'px' });
    else if (right) Object.assign(b, { left: d.left + d.w * 0.78 + 'px', bottom: r.height - (d.top + d.h * 0.38) + 'px' });
    else Object.assign(b, { right: r.width - (d.left + d.w * 0.22) + 'px', bottom: r.height - (d.top + d.h * 0.38) + 'px' });
  }
  hideBubble() { clearInterval(this._type); this.bubble.classList.add('hidden'); }
  destroy() { this._ro.disconnect(); window.removeEventListener('deviceorientation', this._tilt); this.view3d?.dispose?.(); this.layer.remove(); }
}
