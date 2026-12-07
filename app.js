import * as THREE from 'three';
import { MindARThree } from './vendor/mindar-image-three.prod.js';
import { STOPS, byIndex, byId } from './js/stops.js';
import { buildScene, ANIM_SECONDS } from './js/scenes.js';
import * as db from './js/db.js';
import * as sfx from './js/sfx.js';

// 版本號要和 sw.js 的 CACHE 一致；改了任何素材就兩邊一起 +1
export const CACHE = 'mural-ar-v3';
const GROUPS = 8;

// 任務包：離線需要的所有檔案
const PACK = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'targets.html',
  'js/stops.js', 'js/scenes.js', 'js/db.js', 'js/sfx.js',
  'vendor/three.module.js', 'vendor/addons/renderers/CSS3DRenderer.js',
  'vendor/addons/loaders/GLTFLoader.js', 'vendor/addons/utils/BufferGeometryUtils.js',
  'assets/models/pagoda.glb',
  'vendor/mindar-image-three.prod.js', 'vendor/controller-mGt1s8dJ.js', 'vendor/ui-fBadYuor.js',
  'assets/targets/targets.mind',
  'assets/targets/station.png', 'assets/targets/pagoda.png', 'assets/targets/tram.png',
  'assets/layers/meta.json',
  'assets/layers/station_bg.png', 'assets/layers/station_roof.png', 'assets/layers/station_logo.png',
  'assets/layers/tram_body.png', 'assets/layers/tram_patch.png',
  'icons/icon-180.png', 'icons/icon-512.png',
];

const $ = (s) => document.querySelector(s);
const state = { group: null, progress: { stamps: {} }, current: null };

// ---------- 畫面切換 ----------
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  if (id === 'map') renderMap();
  if (id === 'summary') renderSummary();
}
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

function confirmBox(msg) {
  return new Promise((ok) => {
    $('#modalMsg').textContent = msg; $('#modal').classList.remove('hidden');
    const done = (v) => { $('#modal').classList.add('hidden'); ok(v); };
    $('#modalYes').onclick = () => done(true); $('#modalNo').onclick = () => done(false);
  });
}

// ---------- 首頁：組別與任務包 ----------
const pick = $('#groupPick');
for (let i = 1; i <= GROUPS; i++) {
  const b = document.createElement('button'); b.textContent = i;
  b.onclick = async () => {
    pick.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    state.group = String(i); localStorage.setItem('group', state.group);
    state.progress = (await db.get('progress:' + state.group)) || { stamps: {} };
    updateGo();
  };
  pick.appendChild(b);
}

async function packReady() {
  if (!('caches' in window)) return false;
  const c = await caches.open(CACHE);
  for (const u of PACK) if (!(await c.match(u))) return false;
  return true;
}
function updateGo() { $('#goBtn').disabled = !(state.group && state.ready); }

$('#packBtn').onclick = async () => {
  const btn = $('#packBtn'), bar = $('#packBar'), msg = $('#packMsg');
  btn.disabled = true;
  try {
    const c = await caches.open(CACHE);
    let n = 0;
    for (const u of PACK) {
      const res = await fetch(u, { cache: 'reload' });
      if (!res.ok) throw new Error(u + ' ' + res.status);
      await c.put(u, res);
      bar.style.width = (++n / PACK.length) * 100 + '%';
      msg.textContent = `下載中 ${n}/${PACK.length}`;
    }
    await navigator.storage?.persist?.();
    state.ready = true;
    msg.textContent = '✅ 任務包已下載，可以離線使用了！';
  } catch (e) {
    msg.textContent = '下載失敗，請確認網路後再試一次（' + e.message + '）';
  } finally { btn.disabled = false; updateGo(); }
};

$('#goBtn').onclick = () => { sfx.unlockAudio(); sfx.primeSpeech(); show('map'); };

// ---------- 路線圖 ----------
function startIndex() { return (Number(state.group) - 1) % STOPS.length; } // 各組從不同站出發
function orderedStops() { const s = startIndex(); return STOPS.map((_, i) => STOPS[(s + i) % STOPS.length]); }

function renderMap() {
  $('#mapGroup').textContent = `第 ${state.group} 組`;
  const list = orderedStops();
  const next = list.find((s) => !state.progress.stamps[s.id]);
  $('#startHint').textContent = next ? `下一站：${next.zh}｜${next.hint}` : '🎉 全部到站！到「集章總覽」給老師看。';
  $('#route').innerHTML = list.map((s) => `
    <li class="${state.progress.stamps[s.id] ? 'done' : ''} ${s === next ? 'next' : ''}">
      <span class="dot"></span>
      <span class="name"><b>${s.zh}</b><small>${s.en}・搭 ${s.ride}</small></span>
      <span class="st">${state.progress.stamps[s.id] ? '✅' : '⬜'}</span>
    </li>`).join('');
}

// ---------- AR ----------
let mindar, scenes = {}, arRunning = false, meta;

async function initAR() {
  meta = await (await fetch('assets/layers/meta.json')).json();
  mindar = new MindARThree({
    container: $('#arContainer'),
    imageTargetSrc: 'assets/targets/targets.mind',
    maxTrack: 1, uiLoading: 'no', uiScanning: 'no', uiError: 'no',
    filterMinCF: 0.0001, filterBeta: 0.001, warmupTolerance: 3, missTolerance: 8,
  });
  const { renderer, scene, camera } = mindar;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  for (const s of STOPS) {
    const sc = buildScene(s.id, meta); scenes[s.id] = sc;
    const anchor = mindar.addAnchor(s.index);
    anchor.group.add(sc.group);
    anchor.onTargetFound = () => onFound(s);
    anchor.onTargetLost = () => { if (!state.current) $('#scanHint').classList.remove('hidden'); setStatus('對準壁畫地標'); };
  }
  renderer.setAnimationLoop(() => {
    for (const id in scenes) scenes[id].tick();
    renderer.render(scene, camera);
  });
}

function setStatus(t) { $('#arStatus').textContent = t; }

$('#scanBtn').onclick = async () => {
  sfx.unlockAudio(); sfx.primeSpeech();
  sfx.preloadVoices(STOPS.map((s) => s.audio));
  show('ar');
  setStatus('啟動相機中…');
  closePanel();
  try {
    if (!mindar) await initAR();
    if (!arRunning) { await mindar.start(); arRunning = true; }
    setStatus('對準壁畫地標');
  } catch (e) {
    setStatus('相機無法啟動：' + (e.message || e));
  }
};

$('#arBack').onclick = () => {
  if (arRunning) { mindar.stop(); arRunning = false; }
  state.current = null; closePanel(); show('map');
};

function onFound(stop) {
  $('#scanHint').classList.add('hidden');
  setStatus(`找到了：${stop.zh}`);
  if (state.current?.id === stop.id) return;   // 同一站重複偵測不重來
  state.current = stop;
  scenes[stop.id].play();
  // 先讓學生看完動畫，再滑出任務面板並播放站長的話
  setTimeout(() => {
    if (state.current !== stop) return;
    openPanel(stop);
    sfx.say(stop.speak, stop.audio);
  }, ANIM_SECONDS * 1000 - 600);
}

// ---------- 任務面板：聽 → 唸 → 答 ----------
function step(n) { [1, 2, 3].forEach((i) => $('#step' + i).classList.toggle('hidden', i !== n)); }
function openPanel(s) {
  $('#pRide').textContent = `🎫 搭 ${s.ride} 抵達`;
  $('#pTitle').textContent = `${s.zh} ${s.en}`;
  $('#pSpeak').textContent = s.speak;
  $('#pRead').textContent = s.read;
  $('#pQuiz').textContent = s.quiz.q;
  $('#pOptions').innerHTML = s.quiz.options.map((o) => `<button class="btn">${o}</button>`).join('');
  $('#pOptions').querySelectorAll('button').forEach((b) => (b.onclick = () => answer(s, b)));
  $('#playBtn').disabled = true; $('#recMsg').textContent = '錄音只存在這台 iPad。';
  db.getRec(`${state.group}:${s.id}`).then((blob) => { if (blob) { lastBlob = blob; $('#playBtn').disabled = false; } });
  step(1);
  $('#panel').classList.remove('hidden');
}
function closePanel() { $('#panel').classList.add('hidden'); stopRec(); }

$('#pReplay').onclick = () => state.current && scenes[state.current.id].play();
$('#pListen').onclick = () => state.current && sfx.say(state.current.speak, state.current.audio);
$('#toStep2').onclick = () => step(2);
$('#toStep3').onclick = () => { stopRec(); step(3); };

async function answer(s, b) {
  if (b.textContent === s.quiz.answer) {
    b.classList.add('right'); sfx.ding();
    state.progress.stamps[s.id] = new Date().toISOString();
    await db.set('progress:' + state.group, state.progress);
    setTimeout(() => stampFx(s), 500);
  } else {
    b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong'); sfx.buzz();
  }
}
function stampFx(s) {
  $('#stampName').textContent = s.zh; $('#stampFx').classList.remove('hidden'); sfx.stamp();
  setTimeout(() => {
    $('#stampFx').classList.add('hidden'); closePanel(); state.current = null;
    const left = STOPS.filter((x) => !state.progress.stamps[x.id]);
    $('#scanHint').classList.remove('hidden');
    setStatus(left.length ? `還有 ${left.length} 站，找下一個地標` : '🎉 全部到站！按左上角回路線圖');
  }, 1800);
}

// ---------- 錄音（MediaRecorder，存 IndexedDB） ----------
let rec, recStream, chunks = [], lastBlob, recTimer;
$('#recBtn').onclick = async () => {
  if (rec?.state === 'recording') return stopRec();
  try {
    recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ['audio/mp4', 'audio/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t));
    rec = new MediaRecorder(recStream, type ? { mimeType: type } : undefined);
    chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      lastBlob = new Blob(chunks, { type: rec.mimeType });
      await db.setRec(`${state.group}:${state.current?.id}`, lastBlob);
      $('#playBtn').disabled = false; $('#recMsg').textContent = '✅ 已存下錄音，可以播放確認。';
      recStream.getTracks().forEach((t) => t.stop());
    };
    rec.start(); $('#recBtn').classList.add('on'); $('#recBtn').textContent = '■ 停止';
    $('#recMsg').textContent = '錄音中…（最多 10 秒）';
    recTimer = setTimeout(stopRec, 10000);
  } catch (e) { $('#recMsg').textContent = '無法使用麥克風：' + (e.message || e); }
};
function stopRec() {
  clearTimeout(recTimer);
  if (rec?.state === 'recording') rec.stop();
  $('#recBtn').classList.remove('on'); $('#recBtn').textContent = '● 錄音';
}
$('#playBtn').onclick = () => { if (lastBlob) new Audio(URL.createObjectURL(lastBlob)).play(); };

// ---------- 集章總覽 ----------
async function renderSummary() {
  const done = STOPS.filter((s) => state.progress.stamps[s.id]).length;
  $('#sumTitle').textContent = `第 ${state.group} 組：${done} / ${STOPS.length} 站`;
  const rows = await Promise.all(orderedStops().map(async (s) => {
    const has = await db.getRec(`${state.group}:${s.id}`);
    const t = state.progress.stamps[s.id];
    return `<div class="sum-item ${t ? 'done' : ''}">
      <div class="mini">${t ? '到站' : '未到'}</div>
      <div class="info"><b>${s.zh}</b><br><small>${t ? new Date(t).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' }) : '—'}・${s.read}</small></div>
      ${has ? `<button class="btn" data-play="${s.id}">▶ 錄音</button>` : ''}
    </div>`;
  }));
  $('#sumList').innerHTML = rows.join('');
  $('#sumList').querySelectorAll('[data-play]').forEach((b) => (b.onclick = async () => {
    const blob = await db.getRec(`${state.group}:${b.dataset.play}`); new Audio(URL.createObjectURL(blob)).play();
  }));
}
$('#resetBtn').onclick = async () => {
  if (!(await confirmBox(`確定清除第 ${state.group} 組的集章和錄音？`))) return;
  await db.clearGroup(state.group); state.progress = { stamps: {} }; renderSummary();
};

// ---------- 啟動 ----------
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  state.ready = await packReady();
  if (state.ready) { $('#packBar').style.width = '100%'; $('#packMsg').textContent = '✅ 任務包已在這台 iPad 上，可以離線使用。'; }
  const g = localStorage.getItem('group');
  if (g) pick.children[Number(g) - 1]?.click();
  updateGo();
})();
