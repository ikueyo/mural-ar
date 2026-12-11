import { loadProject, projectFiles, filesOf } from './project.js';
import { Mural } from './mural.js';
import { Runtime } from './runtime.js';
import { STEPS, setFormatter, refreshTemplates } from './steps.js';
import { Guide } from './guide.js';
import * as db from './db.js';
import * as sfx from './sfx.js';

// 任務包的快取名稱（和 sw.js 相同）。名稱固定不變：更新程式時不用重新下載整包，
// 有網路時會在背景自動檢查、只更新改過的檔案
const CACHE = 'mural-pack';
const CORE = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'targets.html',
  'js/app.js', 'js/project.js', 'js/mural.js', 'js/runtime.js', 'js/steps.js', 'js/db.js', 'js/sfx.js', 'js/scan.js', 'js/guide.js', 'js/guide3d.js',
  'vendor/three.module.js', 'vendor/addons/renderers/CSS3DRenderer.js', 'vendor/addons/loaders/GLTFLoader.js', 'vendor/addons/utils/BufferGeometryUtils.js',
  'vendor/mindar-image-three.prod.js', 'vendor/controller-mGt1s8dJ.js', 'vendor/ui-fBadYuor.js',
  'icons/icon-180.png', 'icons/icon-512.png',
];

const $ = (s) => document.querySelector(s);
const state = { group: null, progress: { levels: {} }, proj: null, mural: null, level: null };

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  if (id === 'summary') renderSummary();
}
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
function toast(t, ms = 2200) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), ms); }
function confirmBox(msg) {
  return new Promise((ok) => {
    $('#modalMsg').textContent = msg; $('#modal').classList.remove('hidden');
    const done = (v) => { $('#modal').classList.add('hidden'); ok(v); };
    $('#modalYes').onclick = () => done(true); $('#modalNo').onclick = () => done(false);
  });
}
// 多個選項的對話框：options = [[值, 文字, class?], …]；按外面的「取消」回傳 null
function chooseBox(msg, options) {
  return new Promise((ok) => {
    const row = $('#modal .row'), keep = [...row.children];
    $('#modalMsg').textContent = msg; $('#modal').classList.remove('hidden');
    row.innerHTML = '';
    const done = (v) => { $('#modal').classList.add('hidden'); row.innerHTML = ''; row.append(...keep); ok(v); };
    for (const [v, t, cls] of [...options, [null, '取消', '']]) {
      const b = document.createElement('button'); b.className = 'btn ' + (cls || ''); b.textContent = t; b.onclick = () => done(v); row.appendChild(b);
    }
  });
}
const saveProgress = () => (PREVIEW ? Promise.resolve() : db.set('progress:' + state.group, state.progress));
const say = (text, audio) => sfx.say(text, audio ? state.proj.url(audio) : null);
const PREVIEW = new URLSearchParams(location.search).has('preview');

// ---------- 首頁 ----------
// 不分組：一台 iPad 一份闖關紀錄（state.group 固定，只當作存檔的鍵）
state.group = 'main';
const progressReady = db.get('progress:main').then((p) => { state.progress = p || { levels: {} }; });
async function packFiles() { return [...CORE, ...(await projectFiles())]; }
async function packReady() {
  if (!('caches' in window)) return false;
  try {
    const c = await caches.open(CACHE);
    for (const u of await packFiles()) if (!(await c.match(u))) return false;
    return true;
  } catch { return false; }
}
function updateGo() { $('#goBtn').disabled = !state.ready; $('#skipScan').classList.toggle('hidden', !state.ready); }

// 下載任務包。quiet = 背景自動下載／更新，不鎖按鈕
let downloading = null;
function downloadPack({ refresh = false } = {}) {
  if (downloading) return downloading;
  const btn = $('#packBtn'), bar = $('#packBar'), msg = $('#packMsg');
  downloading = (async () => {
    btn.disabled = true;
    try {
      const files = await packFiles(), c = await caches.open(CACHE);
      let n = 0, updated = 0;
      for (const u of files) {
        const had = await c.match(u);
        if (had && !refresh) { bar.style.width = (++n / files.length) * 100 + '%'; continue; }
        // no-cache：讓瀏覽器帶 ETag 去問伺服器，沒改過的檔案只回 304，很快
        const r = await fetch(u, { cache: 'no-cache' });
        if (!r.ok) throw new Error(u + ' ' + r.status);
        if (!had || had.headers.get('etag') !== r.headers.get('etag') || had.headers.get('last-modified') !== r.headers.get('last-modified')) { await c.put(u, r); updated++; }
        bar.style.width = (++n / files.length) * 100 + '%';
        if (!refresh || !had) msg.textContent = `下載中 ${n}/${files.length}`;
      }
      const persisted = await navigator.storage?.persist?.().catch(() => false);
      state.ready = true;
      msg.textContent = refresh
        ? (updated ? `✅ 已在背景更新 ${updated} 個檔案，可以離線使用。` : '✅ 任務包是最新版，可以離線使用。')
        : '✅ 任務包已下載，可以離線使用了！';
      if (persisted === false && !refresh) msg.textContent += '（建議加入主畫面，iPad 比較不會自動清掉）';
    } catch (e) {
      if (!state.ready) msg.textContent = '下載失敗，請確認網路後再試（' + e.message + '）';
      else if (!refresh) msg.textContent = '更新失敗，先用目前的任務包（' + e.message + '）';
    } finally { btn.disabled = false; downloading = null; updateGo(); }
  })();
  return downloading;
}
$('#packBtn').onclick = () => downloadPack({ refresh: state.ready });

// iPad：Safari 和「加入主畫面」的圖示是分開存資料的，提醒老師從主畫面圖示打開
function standaloneHint() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  $('#homeHint').classList.toggle('hidden', !(ios && !standalone));
}

// ---------- 掃描進入 ----------
$('#goBtn').onclick = async () => {
  sfx.unlockAudio(); sfx.primeSpeech();
  if (sessionStorage.getItem('entered') === state.group) return enterMural();
  show('scan'); $('#scanStatus').textContent = '啟動相機中…';
  const { startScan } = await import('./scan.js');
  try {
    await startScan($('#scanView'), state.proj?.entry || (await (await fetch('projects/boai/project.json')).json()).entry,
      () => { sfx.stamp(); $('#scanStatus').textContent = '✅ 找到壁畫了！'; setTimeout(enterMural, 900); },
      (t) => ($('#scanStatus').textContent = t));
  } catch (e) { $('#scanStatus').textContent = '相機無法啟動：' + (e.message || e); }
};
$('#scanBack').onclick = async () => { (await import('./scan.js')).stopScan(); show('home'); };
$('#skipScan').onclick = () => { sfx.unlockAudio(); sfx.primeSpeech(); enterMural(); };

async function enterMural() {
  (await import('./scan.js')).stopScan?.();
  sessionStorage.setItem('entered', state.group);
  show('play');
  $('#playGroup').textContent = PREVIEW ? '🧪 測試模式' : `🧭 ${state.proj?.title?.zh || '行健萬里路'}`;
  if (!state.mural) {
    $('#loading').classList.remove('hidden');
    state.proj = await loadProject((k) => ($('#loadBar').style.width = k * 100 + '%'), state.source);
    for (const o of state.proj.objects) if (o.anim?.image && state.files?.[o.anim.image]) o._animBlob = state.files[o.anim.image];
    state.mural = new Mural($('#muralView'), state.proj, {
      onTapObject, onTapEmpty: (w) => { state.guide?.stepAside(); state.ctx?.onEmptyTap?.(w); },
      fmt: (t) => (state.rt ? state.rt.fmt(t) : t),
      // 站長站在畫面前：點到牠的身體＝點站長；點到透明處就交給後面的壁畫
      interceptTap: (cx, cy) => { if (!state.guide?.hits(cx, cy)) return false; onTapObject(state.proj.objById[state.proj.guide.object]); return true; },
      onView: () => state.guide?.relayout(),
    });
    state.rt = new Runtime(state.proj, state.mural, {
      say, message: (t) => toast(t, 2600),
      completeStep: () => state.ctx?.complete(),
      onChange: () => { state.ctx?.onChange?.(); varsChanged(); },
      get guide() { return state.guide; },
    });
    if (state.proj.guide?.object && state.proj.objById[state.proj.guide.object]) state.guide = new Guide($('#play'), state.proj, state.mural, { onTap: () => onTapObject(state.proj.objById[state.proj.guide.object]) });   // 點跳出來的站長＝點壁畫上的站長
    setFormatter((t) => state.rt.fmt(t));
    state.mural.refreshTexts();
    $('#loading').classList.add('hidden');
  }
  state.mural.fitAll(false);
  refreshMarkers();
  updateRouteHint();
  renderHud();
  state.rt.dispatch('enter');
  greet();
}

// ---------- 導覽角色（貓站長）----------
// 進入壁畫時打招呼（每次開啟只說一次）
function greet() {
  const g = state.guide, t = state.proj.guide?.greet;
  if (!g) return;
  if (g.cfg.stay && (state.greeted || !(t?.text || t?.zh))) return void setTimeout(() => !state.level && g.come(), 700);   // 「一直待在畫面上」：進壁畫就出來
  if (state.greeted || !(t?.text || t?.zh)) return;
  state.greeted = true;
  setTimeout(() => !state.level && g.say({ ...t, text: state.rt.fmt(t.text), zh: state.rt.fmt(t.zh), motion: t.motion || 'wave' }), 700);
}
// 點到導覽角色：有設定規則就照規則；沒有的話給「這一步的提示」，在地圖上就提醒下一關
function guideTapped() {
  const id = state.proj.guide.object;
  if (state.rt.hasRule('tap', id)) return state.rt.dispatch('tap', id);
  guideHelp();
}
function guideHelp(force) {
  const g = state.guide; if (!g) return;
  const s = state.level?.steps[state.stepIndex];
  if (s) {
    if (s.hint) return g.say({ text: state.rt.fmt(s.hint), motion: 'think' });
    return g.say({ text: 'Look carefully. You can do it!', zh: '仔細看看壁畫，你一定可以的！', motion: 'nod' });
  }
  const next = state.proj.levels.find((l) => levelState(l) === 'open');
  if (!next) return g.say({ text: 'Great job! You finished them all!', zh: '太厲害了，全部完成！', motion: 'cheer' });
  const lm = state.proj.landmarks.find((l) => l.level === next.id);
  g.say({ text: `Let's go to ${next.title.en || 'the next stop'}!`, zh: `點 📍「${lm?.name?.zh || next.title.zh}」開始下一關。`, motion: 'point' });
}

// ---------- 計分欄：勾選「顯示在畫面上」的變數 ----------
function renderHud() {
  const vs = (state.proj.variables || []).filter((v) => v.show);
  $('#hud').innerHTML = vs.map((v) => `<span class="pill hud-item" data-var="${v.name}">${v.icon || '⭐'} ${v.label || v.name} <b></b></span>`).join('');
  updateHud();
}
function updateHud() {
  $('#hud').querySelectorAll('[data-var]').forEach((el) => {
    const b = el.querySelector('b'), v = String(state.rt.vars[el.dataset.var] ?? '');
    if (b.textContent !== v) { b.textContent = v; el.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 300 }); }
  });
}
let varTimer;
function varsChanged() {
  clearTimeout(varTimer);
  varTimer = setTimeout(() => { updateHud(); state.mural.refreshTexts(); refreshTemplates($('#panel')); }, 0);
}

// ---------- 地圖 ----------
// 星星：一關裡答錯 0 次 3 顆、1～2 次 2 顆、3 次以上 1 顆；挑戰模式另外記
const starsFor = (misses) => (misses === 0 ? 3 : misses <= 2 ? 2 : 1);
const starText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
function bestStars(lv, challenge = false) { return (challenge ? state.progress.challenge : state.progress.stars)?.[lv.id] || 0; }
const golden = () => state.proj.levels.length > 0 && state.proj.levels.every((l) => bestStars(l) === 3 || bestStars(l, true) === 3);
function levelState(lv) {
  if (state.progress.levels[lv.id]) return 'done';
  return lv.unlock.every((id) => state.progress.levels[id]) ? 'open' : 'locked';
}
function refreshMarkers() {
  const p = state.proj;
  state.mural.setMarkers(p.landmarks.map((lm) => {
    const lv = p.levelById[lm.level];
    const st = levelState(lv), n = lv && Math.max(bestStars(lv), bestStars(lv, true));
    return { landmark: lm, state: st, badge: st === 'done' && n ? starText(n) + (bestStars(lv, true) ? ' 🔥' : '') : '', onClick: () => pickMode(lv) };
  }));
}
function updateRouteHint() {
  const p = state.proj, done = p.levels.filter((l) => state.progress.levels[l.id]).length;
  $('#mapHint').textContent = done === p.levels.length ? '🎉 全部完成！按「集章」給老師看。'
    : `已完成 ${done} / ${p.levels.length} 關｜點 📍 開始闖關，也可以先點畫裡的東西玩玩看`;
}

function onTapObject(o) {
  if (state.guide && o.id === state.proj.guide.object) {
    // 這一步本身就要點導覽角色（例如「找到站長」）時，照常交給步驟判斷
    if (state.level && JSON.stringify(state.level.steps[state.stepIndex]).includes(`"${o.id}"`)) { state.rt.dispatch('tap', o.id); state.ctx?.onObjectTap?.(o); return; }
    return guideTapped();
  }
  state.guide?.stepAside();
  if (state.level && state.ctx?.exclusive) { state.ctx.onObjectTap?.(o); return; }   // 反應遊戲：點擊只交給這一步，不觸發壁畫上的說話規則
  state.rt.dispatch('tap', o.id);
  if (state.level) { state.ctx?.onObjectTap?.(o); return; }
  // 地圖模式：圖片物件顯示中英名稱
  if (o.kind === 'image' && o.label?.zh) toast(`${o.label.zh}  ${o.label.en || ''}`, 1500);
}

// ---------- 掃描解鎖（關卡中）：把相機畫面搬進覆蓋層 ----------
async function scanFor(target) {
  const { startScan, stopScan } = await import('./scan.js');
  const ov = $('#scanOverlay'), view = $('#scanView');
  ov.querySelector('.slot').appendChild(view); ov.classList.remove('hidden');
  $('#ovStatus').textContent = '啟動相機中…';
  const back = () => { ov.classList.add('hidden'); $('#scan').prepend(view); };
  return new Promise((ok, fail) => {
    $('#ovClose').onclick = () => { stopScan(); back(); fail(new Error('')); };
    startScan(view, state.proj.entry, () => { back(); ok(); }, (t) => ($('#ovStatus').textContent = t), {
      accept: (i) => i === target, targetsUrl: state.proj.url(state.proj.entry.targets),
    }).catch((e) => { back(); fail(new Error('相機無法啟動：' + (e.message || e))); });
  });
}

// 已過關的關卡：選「再玩一次」或「挑戰模式」
async function pickMode(lv) {
  if (!lv) return;
  if (levelState(lv) !== 'done' || !lv.challenge?.enabled) return openLevel(lv);
  const v = await chooseBox(`「${lv.title.zh}」已經過關了（${starText(bestStars(lv))}）。要怎麼玩？`,
    [['normal', '🔁 再玩一次', ''], ['challenge', `🔥 挑戰模式${bestStars(lv, true) ? '（' + starText(bestStars(lv, true)) + '）' : ''}`, 'primary']]);
  if (v) openLevel(lv, false, v === 'challenge');
}
// 挑戰模式：每題限時、不給提示、選項打亂、題目只留英文
const TIMED = new Set(['choice', 'wall', 'drag', 'hotspot', 'order', 'fill', 'memory']);
function stepView(lv, s) {
  if (!state.challenge) return s;
  const c = lv.challenge || {}, v = { ...s };
  if (TIMED.has(s.type) && c.seconds) v.seconds = Math.min(Number(s.seconds) || Infinity, Number(c.seconds));
  if (s.type === 'listenTap') { v.seconds = Math.max(1.5, (Number(s.seconds) || 5) * 0.7); v.speedUp = true; }
  if (c.noHint !== false) delete v.hint;
  if (c.noZh !== false && /[A-Za-z]/.test(v.prompt || '')) {
    const en = (v.prompt || '').replace(/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]+[^A-Za-z]*/g, ' ').replace(/\s+/g, ' ').trim();
    if (en.length > 3) v.prompt = en;
  }
  if (s.type === 'choice' && s.options) v.options = [...s.options].sort(() => Math.random() - 0.5);
  return v;
}

// ---------- 關卡 ----------
async function openLevel(lv, force = false, challenge = false) {
  const st = levelState(lv);
  if (st === 'locked' && !force) {
    const need = lv.unlock.filter((id) => !state.progress.levels[id]).map((id) => state.proj.levelById[id].title.zh);
    return toast(`🔒 先完成：${need.join('、')}`);
  }
  state.level = lv; state.stepIndex = 0; state.challenge = !!challenge; state.levelMisses = 0; state.combo = 0;
  $('#panel').classList.remove('hidden'); $('#panel').classList.toggle('challenge', state.challenge);
  $('#pTitle').textContent = (state.challenge ? '🔥 ' : '') + lv.title.zh; $('#pSub').textContent = lv.title.en + (state.challenge ? '・挑戰模式' : '');
  updateStars();
  const landscape = innerWidth > innerHeight;
  state.mural.inset = landscape ? { right: $('#panel').offsetWidth + 24, bottom: 0 } : { right: 0, bottom: $('#panel').offsetHeight + 24 };
  state.mural.showMarkers(false); $('#mapHint').classList.add('hidden');
  // 站長一直站在畫面上（橫放）：壁畫靠上，下方空間給站長，避免擋到要點的東西
  state.mural.alignTop = state.guide?.cfg.stay && !lv.guideHome && landscape ? 64 : 0;
  // 站長：這一關設定「留在壁畫裡」就回去變 2D；「一直待在畫面上」就繼續站著；不然先回壁畫，需要時再出來提示
  if (state.guide) { if (lv.guideHome) state.guide.setHome(true); else if (!state.guide.cfg.stay) state.guide.goBack(); }
  await state.mural.fitAll();            // 不拉近：整面壁畫放進面板旁邊的空間
  state.rt.dispatch('levelStart', lv.id);
  renderStep();
}
function updateStars() { const el = $('#pStars'); if (el) el.textContent = state.level ? starText(starsFor(state.levelMisses)) : ''; }
// 答對時：連擊、飄字、彩帶；答錯時：連擊歸零、星星減少
const CHEERS = ['Great!', 'Nice!', 'Super!', 'Good job!', 'Awesome!'];
let lastPoint = null;
addEventListener('pointerdown', (e) => { lastPoint = { x: e.clientX, y: e.clientY }; }, true);
function popText(text, cls = '') {
  const el = document.createElement('div'); el.className = 'pop-text ' + cls; el.textContent = text;
  const p = lastPoint || { x: innerWidth / 2, y: innerHeight / 2 };
  el.style.left = Math.min(innerWidth - 80, Math.max(80, p.x)) + 'px'; el.style.top = Math.max(60, p.y - 20) + 'px';
  document.body.appendChild(el); setTimeout(() => el.remove(), 1300);
}
function confetti(n = 28) {
  const box = document.createElement('div'); box.className = 'confetti'; document.body.appendChild(box);
  const colors = ['#f08a24', '#ffd54a', '#3fa34d', '#4aa3ff', '#ff6b9a'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i'); c.style.left = Math.random() * 100 + 'vw'; c.style.background = colors[i % colors.length];
    c.style.animationDelay = Math.random() * 0.3 + 's'; c.style.animationDuration = 1 + Math.random() * 0.8 + 's'; box.appendChild(c);
  }
  setTimeout(() => box.remove(), 2400);
}
function renderStep() {
  const lv = state.level, s = stepView(lv, lv.steps[state.stepIndex]);
  state.ctx?.cleanup?.();
  $('#pDots').innerHTML = lv.steps.map((_, i) => `<i class="${i < state.stepIndex ? 'done' : i === state.stepIndex ? 'now' : ''}"></i>`).join('');
  const next = $('#pNext');
  next.disabled = true; next.textContent = state.stepIndex === lv.steps.length - 1 ? '完成這一關 ✓' : '下一步 →';
  const ctx = state.ctx = {
    proj: state.proj, mural: state.mural, say, rt: state.rt, guide: state.guide, level: lv,
    recKey: `${state.group}:${lv.id}:${state.stepIndex}`,
    complete: () => { ctx.stopTimer?.(); next.disabled = false; next.classList.add('pulse'); },
    challenge: state.challenge,
    right: () => {
      state.combo = (state.combo || 0) + 1;
      if (state.combo >= 3) { popText(`Combo x${state.combo}!`, 'combo'); sfx.combo(); if (state.combo % 3 === 0) confetti(); }
      else popText(CHEERS[Math.floor(Math.random() * CHEERS.length)]);
      state.rt.dispatch('right', lv.id);
    },
    scan: (target) => scanFor(target),
    confirm: confirmBox,
    // 答錯太多次：導覽角色跳出來提示
    miss: (opt = {}) => {
      state.combo = 0; state.levelMisses++; updateStars();
      state.rt.dispatch('wrong', lv.id);
      const n = Number(state.proj.guide?.autoHint ?? 2);
      if (!opt.quiet && !state.challenge && state.guide && n > 0 && ++ctx.misses >= n) { ctx.misses = 0; guideHelp(); }
    },
    misses: 0,
  };
  next.classList.remove('pulse');
  const body = $('#pBody'); body.innerHTML = ''; state.mural.highlight([]);
  state.rt.setStepRules(s.rules);
  (STEPS[s.type] || ((_, b) => { b.textContent = '未知的步驟類型：' + s.type; ctx.complete(); }))(s, body, ctx);
  // 限時：倒數條跑完就算答錯一次，這一步重來
  const limit = TIMED.has(s.type) ? Number(s.seconds) || 0 : 0;
  if (limit > 0 && next.disabled) {
    const bar = document.createElement('div'); bar.className = 'timebar step-timer'; bar.innerHTML = '<i></i>'; body.prepend(bar);
    const i = bar.firstChild; void i.offsetWidth; i.style.transition = `width ${limit}s linear`; i.style.width = '0%';
    const ticks = [3, 2, 1].map((k) => limit > k && setTimeout(() => sfx.tick(), (limit - k) * 1000));
    const t = setTimeout(() => {
      if (state.ctx !== ctx) return;
      ctx.miss({ quiet: true }); sfx.timeUp(); popText("Time's up!", 'bad');
      setTimeout(() => state.ctx === ctx && renderStep(), 900);
    }, limit * 1000);
    const prevCleanup = ctx.cleanup;
    ctx.stopTimer = () => { clearTimeout(t); ticks.forEach(clearTimeout); bar.classList.add('stopped'); };
    ctx.cleanup = () => { ctx.stopTimer(); prevCleanup?.(); };
  }
  body.scrollTop = 0;
  state.rt.dispatch('stepStart');
}
$('#pBody').addEventListener('click', (e) => { if (e.target.closest('.hint-btn') && state.guide) guideHelp(); });
$('#pNext').onclick = () => {
  if (state.stepIndex < state.level.steps.length - 1) { state.stepIndex++; renderStep(); }
  else finishLevel();
};
$('#pClose').onclick = () => closeLevel();
async function finishLevel() {
  const lv = state.level, n = starsFor(state.levelMisses), wasGolden = golden();
  state.progress.levels[lv.id] ??= new Date().toISOString();
  const key = state.challenge ? 'challenge' : 'stars';
  state.progress[key] = { ...state.progress[key], [lv.id]: Math.max(n, state.progress[key]?.[lv.id] || 0) };
  await saveProgress();
  const gold = !wasGolden && golden();
  $('#stampName').textContent = (state.challenge ? '🔥 ' : '') + lv.title.zh;
  $('#stampStars').textContent = starText(n);
  $('#stampWord').textContent = gold ? '🎫 金色車票！' : lv.reward?.word ? `🎁 ${lv.reward.word}` : '';
  $('#stampFx').classList.toggle('gold', gold);
  $('#stampFx').classList.remove('hidden'); sfx.stamp(); if (n === 3 || gold) confetti(gold ? 80 : 40);
  setTimeout(() => {
    $('#stampFx').classList.add('hidden'); closeLevel();
    // 「過關時」規則：可用條件「這次過關的星星」「已完成的關卡數」說不同的話
    state.rt.facts = { stars: n, levelsDone: state.proj.levels.filter((l) => state.progress.levels[l.id]).length };
    state.rt.dispatch('levelDone', lv.id);
  }, gold ? 3400 : 2400);
}
function closeLevel() {
  state.ctx?.cleanup?.(); state.ctx = null; state.level = null; state.challenge = false; state.rt.setStepRules([]);
  $('#panel').classList.remove('challenge');
  state.mural.highlight([]);
  $('#panel').classList.add('hidden');
  state.mural.inset = { right: 0, bottom: 0 }; state.mural.alignTop = 0;
  state.guide?.relayout();
  if (state.guide?.home) state.guide.setHome(false);   // 離開「站長留在壁畫裡」的關卡：一直待著的話就再跳出來
  state.mural.showMarkers(true); $('#mapHint').classList.remove('hidden');
  state.mural.fitAll();
  refreshMarkers(); updateRouteHint();
}

// ---------- 集章總覽 ----------
async function renderSummary() {
  const p = state.proj || await loadProject();
  state.proj ??= p;
  const done = p.levels.filter((l) => state.progress.levels[l.id]).length;
  $('#sumTitle').textContent = `闖關紀錄：${done} / ${p.levels.length} 關` + (golden() ? '　🎫 金色車票' : '');
  const words = p.levels.filter((l) => state.progress.levels[l.id] && l.reward?.word).map((l) => l.reward.word);
  $('#sumWords').textContent = words.length ? `收集到的單字：${words.join('、')}` : '';
  // 用 ElevenLabs 產生的語音（檔名 tts-el-）要標註出處
  $('#sumCredit').classList.toggle('hidden', !filesOf(p).some((f) => /(^|\/)tts-el-/.test(f)));
  const rows = await Promise.all(p.levels.map(async (lv) => {
    const t = state.progress.levels[lv.id];
    const recs = [];
    const photos = [];
    for (let i = 0; i < lv.steps.length; i++) {
      if (lv.steps[i].type === 'speak' && await db.getRec(`${state.group}:${lv.id}:${i}`)) recs.push(i);
      if (lv.steps[i].type === 'photo') { const b = await db.getRec(`${state.group}:${lv.id}:${i}:photo`); if (b) photos.push(URL.createObjectURL(b)); }
    }
    return `<div class="sum-item ${t ? 'done' : ''}"><div class="mini">${t ? '完成' : '未完'}</div>
      <div class="info"><b>${lv.title.zh}</b>${t ? ` <span class="sum-stars">${starText(bestStars(lv))}${bestStars(lv, true) ? ` 🔥${starText(bestStars(lv, true))}` : ''}</span>` : ''}<br><small>${lv.title.en}${t ? '・' + new Date(t).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' }) : ''}</small></div>
      ${photos.map((u) => `<img class="sum-photo" src="${u}" alt="拍照任務">`).join('')}
      ${recs.map((i) => `<button class="btn small" data-rec="${lv.id}:${i}">▶ 錄音</button>`).join('')}</div>`;
  }));
  $('#sumList').innerHTML = rows.join('');
  $('#sumList').querySelectorAll('[data-rec]').forEach((b) => (b.onclick = async () => {
    const blob = await db.getRec(`${state.group}:${b.dataset.rec}`); if (blob) new Audio(URL.createObjectURL(blob)).play();
  }));
}
$('#resetBtn').onclick = async () => {
  if (!(await confirmBox('確定清除這台 iPad 的闖關紀錄和錄音？（換下一組學生前使用）'))) return;
  await db.clearGroup(state.group); state.progress = { levels: {}, stars: {}, challenge: {} }; renderSummary(); if (state.mural) { refreshMarkers(); updateRouteHint(); }
};

// ---------- 啟動 ----------
// 編輯器的「測試模式」：用 iframe 開 index.html?preview，再把記憶體裡的專案傳進來
if (PREVIEW) {
  document.body.classList.add('preview');
  window.addEventListener('message', async (e) => {
    if (e.data?.type !== 'load') return;
    const files = e.data.files || {};
    const urls = Object.fromEntries(Object.entries(files).map(([k, b]) => [k, URL.createObjectURL(b)]));
    state.files = files;
    state.source = { json: e.data.json, url: (p) => urls[p] || e.data.base + p };
    state.group = 'preview'; state.progress = { levels: {} };
    for (const id of e.data.done || []) state.progress.levels[id] = new Date().toISOString();
    await enterMural();
    if (e.data.level && state.proj.levelById[e.data.level]) openLevel(state.proj.levelById[e.data.level], true);
  });
  parent.postMessage({ type: 'preview-ready' }, '*');
}
(async () => {
  if (PREVIEW) return;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  standaloneHint();
  state.ready = await packReady();
  if (state.ready) { $('#packBar').style.width = '100%'; $('#packMsg').textContent = '✅ 任務包已在這台 iPad 上，可以離線使用。'; $('#packBtn').textContent = '① 檢查更新'; }
  await progressReady;
  updateGo();
  // 有網路就自動處理：還沒下載 → 自動下載；已經下載 → 背景檢查更新
  if (navigator.onLine) downloadPack({ refresh: state.ready }).then(() => ($('#packBtn').textContent = '① 檢查更新'));
})();
