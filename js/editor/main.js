// 互動教材編輯器：編輯模式／測試模式
import { loadProject, prepareObject, indexProject, landmarkBox, filesOf, PROJECT_DIR } from '../project.js';
import { Mural, IDLE_NAMES } from '../mural.js';
import { Runtime } from '../runtime.js';
import * as sfx from '../sfx.js';
import { h, field, row, sel, txt, num, chk, btn, multi, area } from './ui.js';
import { ruleEditor, ruleSummary, stepEditor, STEP_TYPES, dispName, ruleTitle, withListen, audioIn } from './forms.js';
import { checkProject } from './check.js';
import { MOTIONS, GUIDE_DEFAULTS, Guide } from '../guide.js';
import { alignDialog, rebaseProject } from './align.js';
import { VOICES, ttsCfg, applyLexicon, ttsPath, loadTTS, synth, audioSlots } from './tts.js';
import { elevenKey, elevenVoices, elevenModels, elevenSynth, hasTags, ELEVEN_VOICES_DEFAULT, ELEVEN_MODELS_DEFAULT, ELEVEN_TAGS, ELEVEN_STABILITY } from './eleven-tts.js';

// 螢幕比例：測試模式與「🐱 開啟3D模型」預覽共用（尺寸是瀏覽器裡的 CSS 像素）
const DEVICES = {
  ipad7: { w: 1080, h: 810, name: '平板（iPad 第 7 代 4:3）', short: '平板 iPad 7' },
  desktop: { w: 1920, h: 1080, name: '電腦桌機（16:9）', short: '電腦桌機' },
  fill: { name: '填滿視窗' },
};
const devSize = () => DEVICES[E.device].w ? DEVICES[E.device] : DEVICES.desktop;

const $ = (s) => document.querySelector(s);
const E = window.E = {
  proj: null, files: new Map(), urls: new Map(), dir: null, dirty: new Set(), mural: null,
  sel: null, tab: 'objects', undo: [], stepOpen: 0, mode: 'edit',
};
E.device = DEVICES[localStorage.getItem('mq-device')] ? localStorage.getItem('mq-device') : 'ipad7';

// ---------- 小工具 ----------
function toast(t, ms = 2400) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), ms); }
E.toast = toast;
function status(t, dirty) { const s = $('#status'); s.textContent = t; s.classList.toggle('dirty', !!dirty); document.body.classList.toggle('unsaved', !!dirty); }
const slug = (s) => (s.normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'obj');
function uniqueId(base, taken) { let id = base, n = 2; while (taken.has(id)) id = `${base}_${n++}`; return id; }
const extOf = (name) => (name.match(/\.(\w+)$/)?.[1] || 'png').toLowerCase();

function url(path) {
  if (!path) return '';
  if (E.files.has(path)) {
    if (!E.urls.has(path)) E.urls.set(path, URL.createObjectURL(E.files.get(path)));
    return E.urls.get(path);
  }
  return PROJECT_DIR + path;
}
function putFile(path, blob) {
  if (E.urls.has(path)) { URL.revokeObjectURL(E.urls.get(path)); E.urls.delete(path); }
  E.files.set(path, blob); E.dirty.add(path);
}
// 給表單用：選錄音檔、播放（forms.js 透過 E 呼叫）
E.putFile = (path, blob) => putFile(path, blob);
E.url = (path) => url(path);
E.pickFile = (accept, multiple) => pickFile(accept, multiple);

// ---------- 使用kokoro生成語音 ----------
// 第一次會下載語音模型（約 90MB），進度顯示在畫面中間
function ttsProgress() {
  const show = loadProgress(); let shown = false;
  return {
    onProgress: (p) => {
      if (p.status !== 'progress' || !p.total || p.total < 2e6) return;   // 只顯示大檔案（模型）的下載進度
      shown = true; show(`第一次使用，下載語音模型中…（${Math.round(p.loaded / 1e6)} / ${Math.round(p.total / 1e6)} MB）`, p.loaded / p.total);
    },
    done: () => { if (shown) show(null); else document.querySelector('#loadBox')?.remove(); },
  };
}
// 依角色（貓站長／其他）和語音來源，決定用哪個聲音；key 決定檔名（設定不同就是不同檔案）
function voiceFor(role) {
  const c = ttsCfg(E.proj), g = role === 'guide';
  if (c.engine === 'eleven') {
    const o = { model: c.elModel, voiceId: g ? c.elGuideVoice : c.elVoice, tag: hasTags(c.elModel) ? (g ? c.elGuideTag : c.elTag) || '' : '',
      stability: g ? c.elGuideStability : c.elStability, speed: hasTags(c.elModel) ? 1 : Number(g ? c.elGuideSpeed : c.elSpeed) || 1 };
    return { engine: 'eleven', key: `el|${o.voiceId}|${o.model}|${o.tag}|${o.stability}`, speed: o.speed, prefix: 'tts-el-', make: (t) => elevenSynth(t, o) };
  }
  const voice = g ? c.guideVoice : c.voice, speed = Number(g ? c.guideSpeed : c.speed) || 1;
  return { engine: 'kokoro', key: voice, speed, make: (t, onProgress) => synth(t, voice, speed, onProgress) };
}
function needKey() {
  if (ttsCfg(E.proj).engine !== 'eleven' || elevenKey.has()) return false;
  alert('要用 ElevenLabs，請先到「導覽」分頁 → 點「貓站長」→「生成語音」，貼上 ElevenLabs 金鑰。\n\n（金鑰只暫存在這個畫面，重新整理或關掉後要再貼一次）');
  return true;
}
const engineName = (e) => (e === 'eleven' ? 'ElevenLabs' : 'kokoro');
// 產生一句：回傳存進專案的路徑（audio/tts-xxxx.mp3）
E.ttsMake = async (text, role = 'other', { quiet = false } = {}) => {
  const c = ttsCfg(E.proj);
  if (/\{[^}]*\}/.test(text)) { if (!quiet) alert('這句有 {變數}，每次唸的內容不一樣，不能事先產生語音。\n播放時會用 iPad 的電腦語音唸。'); return null; }
  const said = applyLexicon(text, c.lexicon);
  if (!said) { if (!quiet) toast('沒有英文可以唸'); return null; }
  if (needKey()) return null;
  const v = voiceFor(role), path = ttsPath(said, v.key, v.speed, v.prefix);
  if (E.files.has(path)) return path;                      // 同一句已經產生過
  const prog = v.engine === 'kokoro' ? ttsProgress() : { onProgress: null, done() {} };
  if (!quiet) status(`使用${engineName(v.engine)}生成語音中…`, true);
  try {
    const blob = await v.make(said, prog.onProgress);
    putFile(path, blob);
    if (!quiet) { status('已產生語音，記得存檔', true); toast('🤖 已產生語音：' + path.replace('audio/', '')); }
    return path;
  } catch (e) {
    alert('產生語音失敗：' + e.message + (v.engine === 'kokoro' ? '\n\n第一次使用需要網路（下載語音模型）。請確認網路後再試一次。' : ''));
    status('產生語音失敗', true);
    return null;
  } finally { prog.done(); }
};

// ---------- 存檔格式 ----------
const OBJ_KEYS = ['id', 'label', 'kind', 'image', 'x', 'y', 'w', 'h', 'visible', 'locked', 'idle', 'costumes', 'anim', 'button', 'shape', 'look'];
function serialize(p = E.proj) {
  const clean = (v) => JSON.parse(JSON.stringify(v ?? null));
  return {
    format: 'mural-levels/1', id: p.id, title: p.title, canvas: p.canvas, entry: p.entry,
    ...(p.guide?.object ? { guide: clean(p.guide) } : {}),
    ...(p.tts ? { tts: clean(Object.fromEntries(Object.entries(p.tts).filter(([k]) => !/^az[A-Z]/.test(k)))) } : {}),
    variables: clean(p.variables || []), rules: clean(p.rules || []),
    objects: p.objects.map((o) => Object.fromEntries(OBJ_KEYS.filter((k) => o[k] !== undefined).map((k) => [k, clean(o[k])]))),
    landmarks: p.landmarks.map(({ bbox, ...lm }) => clean(lm)),
    levels: clean(p.levels),
  };
}

// ---------- 開啟專案 ----------
async function openProject(json, files, dir, { keepUndo = false, selectId } = {}) {
  for (const u of E.urls.values()) URL.revokeObjectURL(u);
  E.urls.clear(); E.files = files; E.dir = dir;
  status('載入中…');
  const proj = await loadProject(() => {}, { json, url });
  // 舊格式 onTap → 規則
  const legacy = new Runtime(proj, null).legacyRules();
  if (legacy.length) {
    proj.rules = [...legacy.map((r) => ({ name: `點「${proj.objById[r.when.target]?.label?.zh || r.when.target}」`, ...r })), ...(proj.rules || [])];
    for (const o of proj.objects) delete o.onTap;
  }
  for (const o of proj.objects) if (o.anim?.image && E.files.has(o.anim.image)) o._animBlob = E.files.get(o.anim.image);
  E.proj = proj;
  E.mural?.destroy(); E.guide?.destroy(); E.guide = null;
  $('#empty').classList.add('hidden');
  E.mural = new Mural($('#canvas'), proj, {
    edit: true,
    onSelect: (o) => select(o ? { type: 'object', id: o.id } : null),
    onDragging: (o) => updateXYFields(o),
    onMoved: (o) => { o.home = { ...o.home, x: o.x, y: o.y }; changed(); },
    onView: () => { E.guide?.relayout(); placeIpadFrame(); },
    // 標籤照「選的螢幕」上的實際比例畫（跟著壁畫縮放），才看得出在學生畫面上會不會擋到東西
    markerInv: () => { const D = devSize(); return 1 / Math.min(D.w / E.proj.canvas.width, D.h / E.proj.canvas.height); },
    onMarkerMoved: (lm, at) => { lm.marker = at; select({ type: 'landmark', id: lm.id }); changed(); toast(`已移動「${lm.name?.zh || lm.id}」的標籤`); },
  });
  E.mural.setPanLock(!E.freePan);
  if (E.preview3d) setTimeout(syncPreview, 0);
  refreshMarkers();
  E.mural.fitAll(false);
  if (!keepUndo) { E.undo = [JSON.stringify(serialize())]; E.redo = []; }
  E.sel = selectId ? E.sel : null;
  renderList(); renderProps();
  status(dir ? `資料夾：${dir.name}` : '尚未選擇儲存位置', E.dirty.size > 0);
  updateCheckBadge();
}

let undoTimer;
function changed({ list = false, props = false, markers = true } = {}) {
  indexProject(E.proj);
  if (markers) refreshMarkers();
  E.dirty.add('project.json');
  status('有未儲存的修改', true);
  if (list) renderList();
  if (props) renderProps();
  if (E.preview3d) { clearTimeout(E._pv); E._pv = setTimeout(syncPreview, 300); }
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => {
    const snap = JSON.stringify(serialize());
    if (snap !== E.undo.at(-1)) { E.undo.push(snap); if (E.undo.length > 60) E.undo.shift(); E.redo = []; }   // 有新的修改：重做的紀錄作廢
    updateCheckBadge();
  }, 400);
}
E.changed = changed;
async function undo() {
  clearTimeout(undoTimer);
  if (E.undo.length < 2) return toast('沒有可以復原的步驟');
  (E.redo ??= []).push(E.undo.pop());
  const keepSel = E.sel;
  await openProject(JSON.parse(E.undo.at(-1)), E.files, E.dir, { keepUndo: true });
  E.sel = keepSel; renderList(); renderProps();
  E.dirty.add('project.json'); status('已復原（尚未儲存）', true); updateCheckBadge();
}
async function redo() {
  clearTimeout(undoTimer);
  if (!E.redo?.length) return toast('沒有可以重做的步驟');
  const snap = E.redo.pop(); E.undo.push(snap);
  const keepSel = E.sel;
  await openProject(JSON.parse(snap), E.files, E.dir, { keepUndo: true });
  E.sel = keepSel; renderList(); renderProps();
  E.dirty.add('project.json'); status('已重做（尚未儲存）', true); updateCheckBadge();
}

function refreshMarkers() {
  if (!E.mural) return;
  E.mural.setMarkers(E.proj.landmarks.map((lm) => ({ landmark: lm, state: 'open', onClick: () => select({ type: 'landmark', id: lm.id }) })));
}
function refreshObject(o) {
  E.mural.place(o); E.mural.applyIdle(o); E.mural.applyVisible(o);
  if (o.kind === 'button') E.mural.renderContent(o);
  o.home = { x: o.x, y: o.y, visible: o.visible };
}

// ---------- 讀寫資料夾（Chrome：File System Access API） ----------
async function readDir(dir, prefix = '', out = new Map()) {
  for await (const [name, handle] of dir.entries()) {
    if (name.startsWith('.')) continue;
    if (handle.kind === 'directory') await readDir(handle, prefix + name + '/', out);
    else { const f = await handle.getFile(); if (f.size < 80e6) out.set(prefix + name, f); }
  }
  return out;
}
async function writeFile(dir, path, blob) {
  const parts = path.split('/'); let d = dir;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
  const fh = await d.getFileHandle(parts.at(-1), { create: true });
  const w = await fh.createWritable(); await w.write(blob); await w.close();
}
// 記住上次開的資料夾（存在瀏覽器裡），下次可以一鍵繼續
const handleDB = () => new Promise((ok, no) => { const r = indexedDB.open('mq-editor', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function rememberDir(dir) { try { const d = await handleDB(); d.transaction('kv', 'readwrite').objectStore('kv').put(dir, 'lastDir'); } catch {} }
async function lastDir() { try { const d = await handleDB(); return await new Promise((ok) => { const q = d.transaction('kv').objectStore('kv').get('lastDir'); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch { return null; } }
$('#bOpen').onclick = async () => {
  if (!window.showDirectoryPicker) return toast('這個瀏覽器不支援直接開資料夾，請用電腦版 Chrome 或 Edge，或改用「匯入 zip」');
  if (!(await confirmDiscard())) return;
  try { await openDir(await showDirectoryPicker({ mode: 'readwrite', id: 'mural-project' })); }
  catch (e) { if (e.name !== 'AbortError') toast('開啟失敗：' + e.message); }
};
async function openDir(dir) {
  try {
    const files = await readDir(dir);
    if (!files.has('project.json')) return toast('這個資料夾裡沒有 project.json，請選專案資料夾（例如 projects/boai）');
    const json = JSON.parse(await files.get('project.json').text());
    files.delete('project.json');
    E.dirty = new Set();
    await openProject(json, files, dir);
    rememberDir(dir);
    toast(`已開啟「${dir.name}」，按儲存會直接存回這個資料夾`);
  } catch (e) { if (e.name !== 'AbortError') toast('開啟失敗：' + e.message); }
}
// 開始畫面：依「本機／網站」說明三種開法各存到哪裡；有上次的資料夾就提供「繼續編輯」
(async () => {
  const box = $('#empty'); if (!box) return;
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const canDir = !!window.showDirectoryPicker;
  const dir = canDir ? await lastDir() : null;
  box.innerHTML = '';
  box.append(...[h('h2', {}, '開始編輯'),
    local ? h('div', { class: 'note' }, '🖥 本機版：按「📂 開啟資料夾」選 mural-ar 裡的 projects\\boai，存檔會直接寫回這台電腦；改好後雙擊「發布到網站.bat」放上網站。')
      : h('div', { class: 'note' }, '🌐 網站版：可以「載入網站版本」修改，但存檔時要選一個資料夾存放；平常建議在自己電腦上雙擊「本機啟動編輯器.bat」編輯。'),
    !canDir ? h('div', { class: 'note warn' }, '⚠ 這個瀏覽器不能直接存回資料夾，只能「匯出 zip」。請改用電腦版 Chrome 或 Edge。') : null,
    dir ? h('button', { class: 'ebtn primary big', onclick: async () => {
      try { if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') return toast('需要允許存取資料夾才能繼續'); await openDir(dir); }
      catch (e) { toast('開不了上次的資料夾，請改按「📂 開啟資料夾」：' + e.message); }
    } }, `📂 繼續編輯「${dir.name}」（上次的資料夾）`) : null,
    h('table', { class: 'open-ways' },
      h('tr', {}, h('th', {}, '開法'), h('th', {}, '什麼時候用'), h('th', {}, '存檔存到哪裡')),
      h('tr', {}, h('td', {}, h('b', {}, '📂 開啟資料夾')), h('td', {}, '平常編輯教材'), h('td', {}, '直接存回你選的資料夾（例如 projects\\boai）')),
      h('tr', {}, h('td', {}, h('b', {}, '🌐 載入網站版本')), h('td', {}, '手邊沒有專案資料夾，想看或修改網站上的內容'), h('td', {}, '第一次存檔時要選資料夾；不會直接改到網站')),
      h('tr', {}, h('td', {}, h('b', {}, '✨ 新專案')), h('td', {}, '做一面新的壁畫'), h('td', {}, '第一次存檔時選一個新的空資料夾'))),
    h('p', { class: 'muted' }, '建議使用電腦版 Chrome 或 Edge。')].filter(Boolean));
})();
$('#bWeb').onclick = async () => {
  if (E.loadingWeb || !(await confirmDiscard())) return;
  const bw = $('#bWeb'), prog = loadProgress();
  E.loadingWeb = true; bw.disabled = true;
  try {
    prog('下載關卡設定…', 0);
    const json = await (await fetch(PROJECT_DIR + 'project.json', { cache: 'reload' })).json();
    const list = [...new Set(filesOf(json))].filter((p) => p && p !== 'project.json');
    const files = new Map(); let done = 0;
    // 同時下載（最多 6 個），背景圖和 3D 模型比較大，邊下載邊顯示進度
    const queue = [...list];
    await Promise.all(Array.from({ length: Math.min(6, queue.length) }, async () => {
      while (queue.length) {
        const p = queue.shift();
        const r = await fetch(PROJECT_DIR + p).catch(() => null); if (r?.ok) files.set(p, await r.blob());
        prog(`下載素材 ${++done} / ${list.length}`, done / list.length);
      }
    }));
    prog('整理畫面…', 1);
    E.dirty = new Set(['project.json', ...files.keys()]);
    await openProject(json, files, null);
    toast('已載入網站版本；按「儲存」時請選一個資料夾存放');
  } catch (e) { toast('載入失敗：' + e.message); status('載入失敗'); }
  finally { prog(null); E.loadingWeb = false; bw.disabled = false; }
};
// 載入中：畫布中間顯示進度條，按鈕上也顯示
function loadProgress() {
  let box = $('#loadBox');
  if (!box) { box = h('div', { id: 'loadBox', class: 'load-box' }, h('b', {}), h('div', { class: 'bar' }, h('i', {}))); $('.center').append(box); }
  return (text, k) => {
    if (text === null) { box.remove(); return; }
    box.querySelector('b').textContent = '🌐 ' + text; box.querySelector('i').style.width = Math.round((k || 0) * 100) + '%';
    status(text);
  };
}
async function save() {
  if (!E.proj) return;
  try {
    if (!E.dir) {
      if (!window.showDirectoryPicker) { toast('這個瀏覽器不能直接存回資料夾，改成下載 zip'); return exportZip(); }
      if (!confirm('這份內容還沒有存放的資料夾。\n\n接下來請選一個資料夾存放：\n・要更新網站上的教材 → 選 mural-ar 裡的 projects\\boai\n・做新的壁畫 → 選一個新的空資料夾')) return;
      E.dir = await showDirectoryPicker({ mode: 'readwrite', id: 'mural-project' });
      rememberDir(E.dir);
      E.dirty = new Set(['project.json', ...E.files.keys()]);
    }
    status('儲存中…', true);
    let n = 0;
    for (const p of E.dirty) { if (p !== 'project.json' && E.files.has(p)) { await writeFile(E.dir, p, E.files.get(p)); n++; } }
    await writeFile(E.dir, 'project.json', new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' }));
    E.dirty.clear();
    status(`已儲存到「${E.dir.name}」 ${new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`);
    const errs = issues().filter((x) => x.sev === 'error').length;
    toast(`已儲存（project.json${n ? ` 與 ${n} 個素材檔` : ''}）${errs ? `；還有 ${errs} 個問題，按「✅ 檢查」查看` : ''}`);
  } catch (e) { if (e.name !== 'AbortError') toast('儲存失敗：' + e.message); }
}
$('#bSave').onclick = save;
$('#bSave2').onclick = save;   // 右下角浮動的儲存鈕（有未儲存的修改時才出現）
$('#bCheck').onclick = () => { if (!E.proj) return toast('先開啟或建立專案'); select({ type: 'check' }); };
$('#bRedo').onclick = () => redo();

async function exportZip() {
  if (!E.proj) return;
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify(serialize(), null, 1));
  for (const p of filesOf(serialize())) if (E.files.has(p)) zip.file(p, E.files.get(p));
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${E.proj.id || 'project'}.zip` }); a.click();
  toast('已匯出 zip');
}
$('#bZip').onclick = exportZip;
$('#fZip').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!(await confirmDiscard())) return;
  const zip = await JSZip.loadAsync(f);
  const pj = Object.keys(zip.files).filter((k) => k.endsWith('project.json')).sort((a, b) => a.length - b.length)[0];
  if (!pj) return toast('zip 裡找不到 project.json');
  const base = pj.slice(0, -'project.json'.length);
  const files = new Map();
  for (const [k, z] of Object.entries(zip.files)) if (!z.dir && k.startsWith(base) && k !== pj) files.set(k.slice(base.length), await z.async('blob'));
  E.dirty = new Set(['project.json', ...files.keys()]);
  await openProject(JSON.parse(await zip.file(pj).async('string')), files, null);
  toast('已匯入 zip');
};
$('#bNew').onclick = async () => {
  if (!(await confirmDiscard())) return;
  const f = await pickFile('image/*'); if (!f) return;
  const img = await createImageBitmap(f);
  const path = 'bg.' + extOf(f.name);
  const files = new Map([[path, f]]);
  const json = { format: 'mural-levels/1', id: 'new-mural', title: { zh: '新的壁畫', en: 'New Mural' },
    canvas: { width: img.width, height: img.height, background: path }, entry: { type: 'scan', targets: 'scan/targets.mind', targetCount: 1 },
    variables: [], rules: [], objects: [], landmarks: [], levels: [] };
  E.dirty = new Set(['project.json', path]);
  await openProject(json, files, null);
  toast('新專案建立好了，接著匯入物件圖片');
};
$('#bUndo').onclick = undo;
$('#bFit').onclick = () => E.mural?.fitAll();
// 螢幕比例選單（兩處同步）
function setDevice(v) {
  E.device = v; localStorage.setItem('mq-device', v);
  for (const id of ['#testDevice', '#previewDevice']) $(id).value = v;
  fitTestFrame(); E.mural?.apply(); if (E.guide) { E.guide.relayout(); placeIpadFrame(); }
}
for (const id of ['#testDevice', '#previewDevice']) {
  const el = $(id); el.append(...Object.entries(DEVICES).filter(([k]) => id === '#testDevice' || k !== 'fill').map(([k, d]) => h('option', { value: k }, id === '#previewDevice' ? d.short : d.name)));
  el.onchange = () => setDevice(el.value);
}
setDevice(E.device);
// 測試畫面照選的螢幕比例：iframe 用該螢幕的實際大小，再整個縮放放進編輯區（版面跟實機一樣）
function fitTestFrame() {
  const f = $('#testFrame'), box = f.parentElement.getBoundingClientRect(), D = DEVICES[E.device];
  if (!D.w) { Object.assign(f.style, { width: '', height: '', left: '', top: '', transform: '' }); f.classList.remove('device'); return; }
  const aw = box.width - 24, ah = box.height - 40 - 24, k = Math.min(1, aw / D.w, ah / D.h);
  f.classList.add('device');
  Object.assign(f.style, { width: D.w + 'px', height: D.h + 'px', transform: `scale(${k})`,
    left: (box.width - D.w * k) / 2 + 'px', top: 40 + (box.height - 40 - D.h * k) / 2 + 'px' });
}
new ResizeObserver(() => fitTestFrame()).observe($('#testFrame').parentElement);
$('#b3d').onclick = () => { E.preview3d = !E.preview3d; syncPreview(); };
$('#bPan').onclick = () => { E.freePan = !E.freePan; $('#bPan').classList.toggle('on', !!E.freePan); E.mural?.setPanLock(!E.freePan); };
async function confirmDiscard() { return !(E.proj && E.dirty.size) || confirm('目前有未儲存的修改，確定要放棄嗎？'); }
window.addEventListener('beforeunload', (e) => { if (E.proj && E.dirty.size) { e.preventDefault(); e.returnValue = ''; } });

function pickFile(accept, multiple = false) {
  return new Promise((ok) => {
    const i = h('input', { type: 'file', accept, multiple });
    i.onchange = () => ok(multiple ? [...i.files] : i.files[0]); i.click();
  });
}

// ---------- 匯入圖片（自動辨識去背動畫） ----------
async function inspectImage(file) {
  if (!('ImageDecoder' in window) || !/gif|png|webp/.test(file.type)) return { animated: false };
  try {
    const dec = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
    await dec.tracks.ready;
    const tr = dec.tracks.selectedTrack;
    if (!tr || tr.frameCount <= 1) { dec.close(); return { animated: false }; }
    let dur = 0, first = null;
    for (let i = 0; i < tr.frameCount; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      dur += (image.duration || 100000) / 1000;
      if (i === 0) { const c = new OffscreenCanvas(image.displayWidth, image.displayHeight); c.getContext('2d').drawImage(image, 0, 0); first = await c.convertToBlob({ type: 'image/png' }); }
      image.close();
    }
    dec.close();
    return { animated: true, duration: Math.round(dur), frames: tr.frameCount, first };
  } catch (e) { console.warn(e); return { animated: false }; }
}
async function importImages(files) {
  if (!E.proj) return toast('先開啟或建立專案');
  const taken = new Set(E.proj.objects.map((o) => o.id));
  let last;
  for (const f of files) {
    const id = uniqueId(slug(f.name.replace(/\.\w+$/, '')), taken); taken.add(id);
    const info = await inspectImage(f);
    const o = { id, label: { zh: f.name.replace(/\.\w+$/, ''), en: '' }, kind: 'image', visible: true };
    if (info.animated) {
      o.image = `objects/${id}.png`; putFile(o.image, info.first);
      o.anim = { image: `anims/${id}.${extOf(f.name)}`, duration: info.duration, loop: false }; putFile(o.anim.image, f);
    } else { o.image = `objects/${id}.${extOf(f.name)}`; putFile(o.image, f); }
    await prepareObject(o, E.proj, url);
    if (o.anim) o._animBlob = f;
    if (!o.full) {                                     // 一般圖片：縮到合適大小，放在目前畫面中央
      const k = Math.min(1, (E.proj.canvas.width * 0.35) / o.w, (E.proj.canvas.height * 0.35) / o.h);
      o.w = Math.round(o.w * k); o.h = Math.round(o.h * k);
      const r = $('#canvas').getBoundingClientRect(), c = E.mural.toWorld(r.left + r.width / 2, r.top + r.height / 2);
      o.x = Math.round(c.x - o.w / 2); o.y = Math.round(c.y - o.h / 2);
    }
    o.home = { x: o.x, y: o.y, visible: true };
    E.proj.objects.push(o); E.mural.addObject(o); last = o;
    if (info.animated) toast(`「${o.label.zh}」是去背動畫（${info.frames} 格、${(info.duration / 1000).toFixed(1)} 秒），已設定好`);
  }
  if (last) { changed({ list: true }); select({ type: 'object', id: last.id }); }
}
$('#fImg').onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; importImages(fs); };

function addButton() {
  if (!E.proj) return;
  const taken = new Set(E.proj.objects.map((o) => o.id));
  const id = uniqueId('button', taken);
  const r = $('#canvas').getBoundingClientRect(), c = E.mural.toWorld(r.left + r.width / 2, r.top + r.height / 2);
  const w = Math.round(E.proj.canvas.width * 0.12), hh = Math.round(w * 0.36);
  const o = { id, kind: 'button', label: { zh: '按鈕', en: '' }, x: Math.round(c.x - w / 2), y: Math.round(c.y - hh / 2), w, h: hh, visible: true,
    button: { text: '按我', bg: '#f08a24', color: '#ffffff', size: Math.round(hh * 0.42), radius: Math.round(hh * 0.3) } };
  prepareObject(o, E.proj, url).then(() => { E.proj.objects.push(o); E.mural.addObject(o); changed({ list: true }); select({ type: 'object', id }); });
}

function addHotspot() {
  if (!E.proj) return;
  const id = uniqueId('hotspot', new Set(E.proj.objects.map((o) => o.id)));
  const r = $('#canvas').getBoundingClientRect(), c = E.mural.toWorld(r.left + r.width / 2, r.top + r.height / 2);
  const w = Math.round(E.proj.canvas.width * 0.08);
  const o = { id, kind: 'hotspot', label: { zh: '熱點', en: '' }, x: Math.round(c.x - w / 2), y: Math.round(c.y - w / 2), w, h: w, visible: true, shape: 'ellipse', look: 'none' };
  prepareObject(o, E.proj, url).then(() => { E.proj.objects.push(o); E.mural.addObject(o); changed({ list: true }); select({ type: 'object', id }); });
}

// ---------- 參照更新（改 id 時） ----------
function renameRefs(kind, from, to) {
  const keys = kind === 'object' ? ['target', 'require', 'objects', 'highlight', 'point'] : kind === 'var' ? ['var'] : kind === 'level' ? ['unlock', 'level', 'target'] : [];
  const walk = (v, key) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = walk(v[k], k); return v; }
    return keys.includes(key) && v === from ? to : v;
  };
  walk(E.proj.rules); walk(E.proj.levels); walk(E.proj.landmarks);
  if (kind === 'object' && E.proj.guide?.object === from) E.proj.guide.object = to;
  if (kind === 'object') for (const l of E.proj.levels) for (const s of l.steps) for (const p of s.pairs || []) if (p[0] === from) p[0] = to;
  if (kind === 'var') for (const r of [...E.proj.rules, ...E.proj.levels.flatMap((l) => l.steps.flatMap((s) => s.rules || []))]) if (r.when?.event === 'varChange' && r.when.target === from) r.when.target = to;
}

// ---------- 左側清單 ----------
document.querySelectorAll('#tabs button').forEach((b) => b.onclick = () => { E.tab = b.dataset.tab; document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b)); renderList(); });
function select(s) {
  E.sel = s; E.stepOpen = 0;
  if (s?.type === 'object') { E.mural.select(E.proj.objById[s.id]); if (E.tab !== 'objects') { E.tab = 'objects'; document.querySelector('#tabs [data-tab=objects]').click(); } }
  else E.mural?.select(null);
  if (s?.type === 'landmark') { const lm = E.proj.landmarkById[s.id]; if (lm) E.mural.highlight(lm.objects || []); } else E.mural?.highlight([]);
  renderList(); renderProps();
  if (E.preview3d) syncPreview();
}
const isSel = (type, id) => E.sel?.type === type && E.sel.id === id;
function renderList() {
  const L = $('#list'); L.innerHTML = '';
  if (!E.proj) return;
  const p = E.proj;
  if (E.tab === 'objects') {
    L.append(h('div', { class: 'acts-row' }, btn('＋ 匯入圖片／動畫', () => $('#fImg').click(), 'add'), btn('＋ 按鈕', addButton, 'add'), btn('＋ 熱點', addHotspot, 'add'), btn('🖼 更換背景', changeBackground, 'small')));
    L.append(h('p', { class: 'muted' }, '清單越下面的物件疊在越上層'));
    p.objects.forEach((o, i) => {
      const thumb = o.kind === 'button' ? h('span', { class: 'tag' }, '🔘') : o.kind === 'hotspot' ? h('span', { class: 'tag' }, '🎯') : (() => { const c = h('canvas', { width: 36, height: 28 }); const g = c.getContext('2d'); const k = Math.min(36 / o.nw, 28 / o.nh); g.drawImage(o._costumes.default.canvas, (36 - o.nw * k) / 2, (28 - o.nh * k) / 2, o.nw * k, o.nh * k); return c; })();
      L.append(h('div', { class: 'item' + (isSel('object', o.id) ? ' on' : ''), onclick: () => select({ type: 'object', id: o.id }) },
        thumb, h('span', { class: 'nm' }, dispName(p, o)), o.anim ? h('span', { class: 'tag', title: '有去背動畫' }, '🎞') : null,
        o.visible === false ? h('span', { class: 'tag', title: '一開始隱藏' }, '🙈') : null, o.locked ? h('span', { class: 'tag' }, '🔒') : null,
        btn('↑', (e) => { e.stopPropagation(); if (i < p.objects.length - 1) { [p.objects[i], p.objects[i + 1]] = [p.objects[i + 1], p.objects[i]]; E.mural.reorder(); changed({ list: true }); } }, 'icon'),
        btn('↓', (e) => { e.stopPropagation(); if (i > 0) { [p.objects[i], p.objects[i - 1]] = [p.objects[i - 1], p.objects[i]]; E.mural.reorder(); changed({ list: true }); } }, 'icon')));
    });
    [...L.querySelectorAll('.item')].reverse().forEach((n) => L.append(n));   // 上層顯示在上面
    L.querySelectorAll('.item').forEach((n) => n.querySelectorAll('.icon').forEach((b, k) => (b.title = k ? '往下一層' : '往上一層')));
  }
  if (E.tab === 'landmarks') {
    L.append(h('div', { class: 'acts-row' }, btn('＋ 地標', () => {
      const id = uniqueId('landmark', new Set(p.landmarks.map((l) => l.id)));
      p.landmarks.push({ id, name: { zh: '新地標', en: '' }, objects: [], level: '' }); changed({ list: true }); select({ type: 'landmark', id });
    }, 'add')));
    for (const lm of p.landmarks) L.append(h('div', { class: 'item' + (isSel('landmark', lm.id) ? ' on' : ''), onclick: () => select({ type: 'landmark', id: lm.id }) },
      '📍', h('span', { class: 'nm' }, lm.name?.zh || lm.id), h('span', { class: 'tag' }, `${lm.objects?.length || 0} 個物件`)));
  }
  if (E.tab === 'levels') {
    L.append(h('div', { class: 'acts-row' }, btn('＋ 關卡', () => {
      const id = uniqueId('lv', new Set(p.levels.map((l) => l.id)));
      p.levels.push({ id, landmark: '', title: { zh: '新關卡', en: '' }, unlock: [], reward: { stamp: true, word: '' }, steps: [] });
      changed({ list: true }); select({ type: 'level', id });
    }, 'add'), btn('✨ 從範本建立', () => select({ type: 'templates' }), 'add'),
      h('label', { class: 'ebtn small' }, '⬆ 匯入關卡包', h('input', { type: 'file', accept: '.zip', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importPack(f); } }))));
    for (const lv of p.levels) L.append(h('div', { class: 'item' + (isSel('level', lv.id) ? ' on' : ''), onclick: () => select({ type: 'level', id: lv.id }) },
      '🎯', h('span', { class: 'nm' }, lv.title?.zh || lv.id), h('span', { class: 'tag' }, `${lv.steps.length} 步`)));
  }
  if (E.tab === 'vars') {
    L.append(h('p', { class: 'muted' }, '變數用來記分數、記住學生找到幾個東西等等，可以在規則的「如果」裡判斷。'));
    p.variables.forEach((v, i) => L.append(h('div', { class: 'vbox' }, h('div', { class: 'vrow' },
      txt(v.name, (val) => { renameRefs('var', v.name, val); v.name = val; changed(); }, { placeholder: '名稱' }),
      txt(String(v.initial ?? 0), (val) => { v.initial = val === 'true' ? true : val === 'false' ? false : (val !== '' && !isNaN(val) ? Number(val) : val); changed(); }, { placeholder: '初始值', class: 'w-s' }),
      btn('✕', () => { p.variables.splice(i, 1); changed({ list: true }); }, 'icon')),
      h('div', { class: 'vrow' }, chk(v.show, (val) => { v.show = val || undefined; changed({ list: true }); }, '顯示在計分欄'),
        v.show ? txt(v.icon, (val) => { v.icon = val; changed(); }, { placeholder: '圖示', class: 'w-s' }) : null,
        v.show ? txt(v.label, (val) => { v.label = val; changed(); }, { placeholder: '顯示名稱' }) : null))));
    L.append(h('p', { class: 'muted' }, '在訊息、說英文、題目、按鈕文字裡寫 {變數名稱}，就會顯示目前的數值。'));
    L.append(btn('＋ 變數', () => { p.variables.push({ name: uniqueId('分數', new Set(p.variables.map((v) => v.name))), initial: 0 }); changed({ list: true }); }, 'add'));
  }
  if (E.tab === 'guide') {
    const g = p.guide, o = g?.object && p.objById[g.object];
    L.append(h('p', { class: 'muted' }, '導覽角色會從壁畫裡跳出來，站在畫面角落說話、給提示。可以用 2D 去背圖，也可以換成 3D 模型。'));
    L.append(h('div', { class: 'item' + (isSel('guide', 0) ? ' on' : ''), onclick: () => select({ type: 'guide', id: 0 }) },
      '🐱', h('span', { class: 'nm' }, o ? (g.name?.zh || o.label?.zh || o.id) : '（還沒設定導覽角色）'), g?.model ? h('span', { class: 'tag' }, '3D') : null));
    const says = [...p.rules.map((r, i) => [r, i])].filter(([r]) => (r.do || []).some((a) => /^guide/.test(a.do)));
    if (says.length) L.append(h('p', { class: 'muted' }, '用到導覽角色的規則：'));
    for (const [r, i] of says) L.append(h('div', { class: 'item', onclick: () => { document.querySelector('#tabs [data-tab=rules]').click(); select({ type: 'rule', id: i }); } },
      '⚡', h('span', { class: 'nm' }, ruleTitle(E, r))));
  }
  if (E.tab === 'rules') {
    L.append(h('p', { class: 'muted' }, '這裡是整面壁畫隨時有效的規則。只在某一步有效的規則，請到「關卡」→ 自訂步驟裡設定。'));
    L.append(h('div', { class: 'acts-row' }, btn('＋ 規則', () => { p.rules.push({ name: '', when: { event: 'tap' }, if: [], do: [] }); changed({ list: true }); select({ type: 'rule', id: p.rules.length - 1 }); }, 'add')));
    p.rules.forEach((r, i) => L.append(h('div', { class: 'item' + (isSel('rule', i) ? ' on' : ''), onclick: () => select({ type: 'rule', id: i }) },
      '⚡', h('span', { class: 'nm', title: ruleSummary(E, r) }, ruleTitle(E, r)))));
  }
}

async function changeBackground() {
  const f = await pickFile('image/*'); if (!f) return;
  const img = await createImageBitmap(f);
  const path = 'bg.' + extOf(f.name);
  const c = E.proj.canvas;
  if (img.width !== c.width || img.height !== c.height) {
    // 尺寸不同：先對齊，再把所有物件搬到新背景的座標
    const oldImg = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url(c.background); }).catch(() => null);
    const T = await alignDialog({ oldImg: oldImg || img, newImg: img, objects: E.proj.objects, oldSize: { w: c.width, h: c.height }, newSize: { w: img.width, h: img.height } });
    if (!T) return;
    if (T !== 'keep') {
      const warn = await rebaseProject(E.proj, T, putFile);
      if (warn.length) alert(warn.join('\n'));
    }
  }
  putFile(path, f);
  const json = serialize(); json.canvas = { width: img.width, height: img.height, background: path };
  await openProject(json, E.files, E.dir, { keepUndo: true }); changed();
  toast('已換上新背景，記得存檔');
}

// ---------- 右側屬性 ----------
function updateXYFields(o) {
  const p = $('#props');
  for (const k of ['x', 'y', 'w', 'h']) { const i = p.querySelector(`[data-k=${k}]`); if (i && document.activeElement !== i) i.value = Math.round(o[k]); }
}
function renderProps() {
  const P = $('#props'); P.innerHTML = '';
  if (!E.proj) return;
  const s = E.sel;
  if (!s) return renderProjectProps(P);
  if (s.type === 'object') return renderObjectProps(P, E.proj.objById[s.id]);
  if (s.type === 'landmark') return renderLandmarkProps(P, E.proj.landmarkById[s.id]);
  if (s.type === 'level') return renderLevelProps(P, E.proj.levelById[s.id]);
  if (s.type === 'templates') return renderTemplates(P);
  if (s.type === 'guide') return renderGuideProps(P);
  if (s.type === 'check') return renderCheck(P);
  if (s.type === 'rule') {
    const r = E.proj.rules[s.id]; if (!r) return;
    P.append(h('h3', {}, '⚡ 規則'), ruleEditor(E, r, () => changed(), () => { E.proj.rules.splice(s.id, 1); E.sel = null; changed({ list: true, props: true }); }));
  }
}
// ---------- ✅ 內容檢查 ----------
function issues() { return E.proj ? checkProject(E.proj, (r) => ruleTitle(E, r)) : []; }
function updateCheckBadge() {
  const b = $('#bCheck'); if (!b) return;
  const list = issues(), err = list.filter((x) => x.sev === 'error').length;
  b.querySelector('b').textContent = list.length ? String(list.length) : '';
  b.classList.toggle('has-error', err > 0); b.classList.toggle('has-warn', !err && list.length > 0);
  b.title = list.length ? `有 ${err} 個問題、${list.length - err} 個提醒` : '沒有發現問題';
  if (E.sel?.type === 'check') renderProps();
}
function goIssue(go) {
  const tab = { level: 'levels', landmark: 'landmarks', rule: 'rules', guide: 'guide', object: 'objects' }[go.type];
  if (tab && E.tab !== tab) document.querySelector(`#tabs [data-tab=${tab}]`).click();
  select({ type: go.type, id: go.id });
  if (go.step != null) { E.stepOpen = go.step; renderProps(); $('#props .srow.on')?.scrollIntoView({ block: 'center' }); }
}
function renderCheck(P) {
  const list = issues(), err = list.filter((x) => x.sev === 'error');
  P.append(h('h3', {}, '✅ 內容檢查', btn('重新檢查', () => renderProps(), 'small')));
  if (!list.length) return P.append(h('div', { class: 'note ok' }, '沒有發現問題，可以放心測試和發布。'));
  P.append(h('p', { class: 'muted' }, `${err.length} 個問題（🔴 學生會卡住或點了沒反應）、${list.length - err.length} 個提醒（🟡 可能是故意的，請確認）。點一項就跳過去修改。`));
  for (const x of list) P.append(h('div', { class: 'issue ' + x.sev, onclick: () => goIssue(x.go) },
    h('span', { class: 'dot' }, x.sev === 'error' ? '🔴' : '🟡'), h('div', {}, h('b', {}, x.where), h('div', {}, x.text))));
}

function renderProjectProps(P) {
  const p = E.proj;
  P.append(h('h3', {}, '專案設定'),
    field('中文標題', txt(p.title?.zh, (v) => { p.title = { ...p.title, zh: v }; changed(); })),
    field('英文標題', txt(p.title?.en, (v) => { p.title = { ...p.title, en: v }; changed(); })),
    field('畫布尺寸', h('span', { class: 'muted' }, `${p.canvas.width} × ${p.canvas.height}（跟背景圖一樣）`)),
    field('地標標籤大小（全部）', pctSlider(p.canvas.markerSize ?? 100, (v) => { p.canvas.markerSize = v; refreshMarkers(); changed({ markers: false }); })),
    field('掃描辨識圖張數', num(p.entry?.targetCount, (v) => { p.entry = { ...p.entry, targetCount: v }; changed(); })),
    h('div', { class: 'note' }, '點畫布上的物件、或左側清單的項目來編輯。物件素材：任何大小的去背 PNG／GIF 都可以，匯入後放在畫面中央，再拖到正確位置（跟背景同尺寸、物件留在原位的透明 PNG 會自動對齊）。'));
}

function renderObjectProps(P, o) {
  if (!o) return;
  const set = (k, refresh = true) => (v) => { o[k] = v; if (refresh) refreshObject(o); changed(); };
  const head = h('h3', {}, o.kind === 'button' ? '🔘 按鈕' : o.kind === 'hotspot' ? '🎯 熱點' : '🖼 物件', h('span', {},
    btn('複製', () => duplicate(o), 'small'), ' ', btn('刪除', () => removeObject(o), 'danger small')));
  P.append(head,
    row(field('中文名稱', txt(o.label?.zh, (v) => { o.label = { ...o.label, zh: v }; changed({ markers: false }); renderListSoon(); })),
      field('英文名稱', txt(o.label?.en, (v) => { o.label = { ...o.label, en: v }; changed({ markers: false }); }))),
    field('代號（英文、規則用）', txt(o.id, () => {}, { onchange: (e) => {
      const v = slug(e.target.value); if (!v || v === o.id) return (e.target.value = o.id);
      if (E.proj.objById[v]) { toast('這個代號已經有人用了'); return (e.target.value = o.id); }
      renameRefs('object', o.id, v); o.id = v; o.el.dataset.id = v; E.sel.id = v; changed({ list: true, props: true });
    } })),
    row(...['x', 'y', 'w', 'h'].map((k) => field({ x: 'X', y: 'Y', w: '寬', h: '高' }[k], num(Math.round(o[k]), (v) => { if (v == null) return;
      if (k === 'w' && o.kind === 'image' && keepRatio) { o.h = Math.round(v * o.nh / o.nw); }
      if (k === 'h' && o.kind === 'image' && keepRatio) { o.w = Math.round(v * o.nw / o.nh); }
      o[k] = v; refreshObject(o); updateXYFields(o); changed(); }, { 'data-k': k })))),
    row(chk(keepRatio, (v) => (keepRatio = v), '鎖定比例'), o.kind === 'image' ? btn('原始大小', () => { o.w = o.nw; o.h = o.nh; if (o.full) { o.x = o.srcBox.x; o.y = o.srcBox.y; } refreshObject(o); updateXYFields(o); changed(); }, 'small') : null),
    row(chk(o.visible !== false, (v) => { o.visible = v; refreshObject(o); changed(); renderListSoon(); }, '一開始就顯示'),
      chk(o.locked, (v) => { o.locked = v || undefined; changed(); renderListSoon(); }, '鎖定（不能拖曳）')),
    field('平常的小動作', sel(Object.entries(IDLE_NAMES), o.idle || 'none', (v) => { o.idle = v === 'none' ? undefined : v; refreshObject(o); changed(); })));

  if (o.kind === 'hotspot') {
    const hset = (k) => (v) => { o[k] = v; E.mural.renderContent(o); changed(); };
    P.append(h('div', { class: 'sec' }, h('h4', {}, '熱點樣式'),
      row(field('形狀', sel([['ellipse', '圓形'], ['rect', '方形']], o.shape || 'ellipse', hset('shape'))),
        field('學生看到的樣子', sel([['none', '隱形（要自己找）'], ['pulse', '閃爍的點'], ['outline', '虛線外框']], o.look || 'none', hset('look')))),
      h('p', { class: 'muted' }, '熱點是畫在壁畫上的可點區域，不需要去背的圖片。編輯時永遠看得到橘色框，學生端依「樣子」顯示。')));
  } else if (o.kind === 'button') {
    const b = o.button ||= {};
    const bset = (k) => (v) => { b[k] = v; E.mural.renderContent(o); changed(); };
    P.append(h('div', { class: 'sec' }, h('h4', {}, '按鈕樣式'),
      field('文字', txt(b.text, bset('text'))),
      row(field('底色', h('input', { type: 'color', value: b.bg || '#f08a24', oninput: (e) => bset('bg')(e.target.value) })),
        field('字色', h('input', { type: 'color', value: b.color || '#ffffff', oninput: (e) => bset('color')(e.target.value) })),
        field('字大小', num(b.size, bset('size'))), field('圓角', num(b.radius, bset('radius')))),
      h('p', { class: 'muted' }, '文字裡可以用 {變數名稱} 顯示變數，例如「已找到 {找到的猴子} 隻」。')));
  } else {
    // 造型
    const cs = h('div', { class: 'sec' }, h('h4', {}, '造型（同一個物件的其他樣子，可以用動作「換造型」切換）'));
    for (const [i, c] of (o.costumes || []).entries()) cs.append(h('div', { class: 'costume-row' }, h('img', { src: url(c.image) }),
      txt(c.name, (v) => { c.name = v; changed(); }, { class: 'w-m' }), btn('✕', () => { o.costumes.splice(i, 1); if (!o.costumes.length) delete o.costumes; rebuildObject(o); }, 'icon')));
    cs.append(btn('＋ 新增造型', async () => {
      const f = await pickFile('image/*'); if (!f) return;
      o.costumes ||= []; const name = `造型${o.costumes.length + 2}`;
      const path = `objects/${o.id}_${o.costumes.length + 2}.${extOf(f.name)}`; putFile(path, f);
      o.costumes.push({ name, image: path }); rebuildObject(o);
    }, 'add'));
    cs.append(h('p', { class: 'muted' }, '造型圖可以是跟背景同尺寸的透明 PNG（會自動對齊），或任意大小的圖（會縮放到物件框）。'));
    P.append(cs);
    // 去背動畫
    const an = h('div', { class: 'sec' }, h('h4', {}, '去背動畫（GIF／APNG／動態 WebP）'));
    if (o.anim) {
      an.append(h('img', { class: 'thumb', src: url(o.anim.image) }),
        row(field('長度（秒）', num(+(o.anim.duration / 1000).toFixed(2), (v) => { o.anim.duration = Math.round((v || 0) * 1000); changed(); })),
          chk(o.anim.loop, (v) => { o.anim.loop = v; changed(); }, '一直循環')),
        row(btn('▶ 播一次', () => E.mural.playAnim(o), 'small'), btn('更換', () => setAnim(o), 'small'),
          btn('移除', () => { delete o.anim; delete o._animUrl; delete o._animBlob; E.mural.stopAnim(o); changed({ props: true, list: true }); }, 'danger small')),
        h('p', { class: 'muted' }, '動畫會縮放到物件框的大小播放；在規則的動作裡選「播放去背動畫」。'));
    } else an.append(btn('＋ 加入去背動畫', () => setAnim(o), 'add'));
    P.append(an);
  }
  // 這個物件的點擊規則
  const rs = h('div', { class: 'sec' }, h('h4', {}, `點擊「${dispName(E.proj, o)}」時`));
  E.proj.rules.forEach((r, i) => {
    if (r.when?.event === 'tap' && r.when.target === o.id) rs.append(ruleEditor(E, r, () => changed(), () => { E.proj.rules.splice(i, 1); changed({ props: true }); }));
  });
  rs.append(btn('＋ 點擊規則', () => { E.proj.rules.push({ name: '', when: { event: 'tap', target: o.id }, if: [], do: [{ do: 'effect', target: o.id, preset: 'bounce' }] }); changed({ props: true }); }, 'add'));
  P.append(rs);
}
let keepRatio = true, listTimer;
function renderListSoon() { clearTimeout(listTimer); listTimer = setTimeout(renderList, 300); }

async function setAnim(o) {
  const f = await pickFile('image/gif,image/png,image/webp'); if (!f) return;
  const info = await inspectImage(f);
  if (!info.animated) toast('這個檔案看起來不是動畫（或瀏覽器無法辨識），仍會當成動畫圖使用');
  const path = `anims/${o.id}.${extOf(f.name)}`; putFile(path, f);
  o.anim = { image: path, duration: info.duration || 2000, loop: false };
  o._animUrl = url(path); o._animBlob = f;
  changed({ props: true, list: true });
}
async function rebuildObject(o) {
  E.mural.removeObject(o);
  await prepareObject(o, E.proj, url);
  E.mural.addObject(o); E.mural.reorder(); E.mural.select(o);
  changed({ props: true });
}
async function duplicate(o) {
  const copy = JSON.parse(JSON.stringify(Object.fromEntries(OBJ_KEYS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]))));
  copy.id = uniqueId(o.id, new Set(E.proj.objects.map((x) => x.id)));
  copy.x += 40; copy.y += 40; copy.label = { ...copy.label, zh: (copy.label?.zh || '') + '（複製）' };
  await prepareObject(copy, E.proj, url);
  if (o._animBlob) copy._animBlob = o._animBlob;
  E.proj.objects.push(copy); E.mural.addObject(copy); changed({ list: true }); select({ type: 'object', id: copy.id });
}
function removeObject(o) {
  const used = JSON.stringify([E.proj.rules, E.proj.levels, E.proj.landmarks]).includes(`"${o.id}"`);
  if (!confirm(`確定刪除「${dispName(E.proj, o)}」？${used ? '\n（有規則、關卡或地標用到它，那些設定會失效）' : ''}`)) return;
  E.proj.objects.splice(E.proj.objects.indexOf(o), 1); E.mural.removeObject(o);
  E.sel = null; changed({ list: true, props: true });
}

// 百分比滑桿（含數字）
function pctSlider(value, onInput, { min = 50, max = 200, step = 5 } = {}) {
  const out = h('b', { class: 'pct' }, value + '%');
  const r = h('input', { type: 'range', min, max, step, value, oninput: () => { out.textContent = r.value + '%'; onInput(Number(r.value)); } });
  return h('span', { class: 'slider' }, r, out);
}
function renderLandmarkProps(P, lm) {
  if (!lm) return;
  const p = E.proj;
  P.append(h('h3', {}, '📍 地標', btn('刪除', () => { if (!confirm('確定刪除這個地標？')) return; p.landmarks.splice(p.landmarks.indexOf(lm), 1); E.sel = null; changed({ list: true, props: true }); }, 'danger small')),
    row(field('中文名稱', txt(lm.name?.zh, (v) => { lm.name = { ...lm.name, zh: v }; changed(); renderListSoon(); })), field('英文名稱', txt(lm.name?.en, (v) => { lm.name = { ...lm.name, en: v }; changed(); }))),
    field('包含哪些物件（選取地標時會標示出來）', multi(p.objects.map((o) => [o.id, dispName(p, o)]), lm.objects, (v) => { lm.objects = v; E.mural.highlight(v); changed(); })),
    field('連到哪一關', sel([['', '（還沒有）'], ...p.levels.map((l) => [l.id, l.title?.zh || l.id])], lm.level, (v) => {
      lm.level = v; const lv = p.levelById[v]; if (lv) lv.landmark = lm.id; changed();
    })),
    field('地圖標記位置', row(h('span', { class: 'muted' }, lm.marker ? `(${lm.marker.join(', ')})` : '自動（物件範圍上方）'),
      btn('📍 在畫面上選', async () => { const pt = await E.pick('點一下標記要放的位置'); if (pt) { lm.marker = [pt.x, pt.y]; changed({ props: true }); } }, 'small'),
      lm.marker ? btn('改回自動', () => { delete lm.marker; changed({ props: true }); }, 'small') : null)),
    field('標籤大小（也可以直接在畫面上拖曳標籤移動）', row(
      pctSlider(lm.markerSize ?? p.canvas.markerSize ?? 100, (v) => { lm.markerSize = v; refreshMarkers(); changed({ markers: false }); }),
      lm.markerSize != null ? btn('跟全部一樣', () => { delete lm.markerSize; refreshMarkers(); changed({ props: true }); }, 'small') : null)));
}

// 挑戰模式：過關後點地標可選「🔥 挑戰模式」，同一關換成比較難的玩法
function challengeBox(lv) {
  const c = lv.challenge || {};
  const set = (k) => (v) => { lv.challenge = { ...lv.challenge, [k]: v }; changed(); };
  const box = h('div', { class: 'sec challenge-sec' }, h('h4', {}, '🔥 挑戰模式'),
    chk(!!c.enabled, (v) => { if (v) lv.challenge = { enabled: true, seconds: 10, ...lv.challenge, enabled: true }; else if (lv.challenge) lv.challenge.enabled = false; changed({ props: true }); }, ' 過關後可以玩挑戰模式'));
  if (c.enabled) box.append(
    row(field('每題限時（秒）', num(c.seconds ?? 10, (v) => set('seconds')(Number(v) || undefined), { class: 'w-s' })),
      chk(c.noZh !== false, (v) => set('noZh')(v), ' 題目只留英文'), chk(c.noHint !== false, (v) => set('noHint')(v), ' 不給提示')),
    h('p', { class: 'muted' }, '挑戰模式也會打亂選項；「聽指令快點」會變快。星星：答錯 0 次 ★★★、1～2 次 ★★、3 次以上 ★；每一關都拿到 ★★★ 就得到 🎫 金色車票。'));
  return box;
}
function renderLevelProps(P, lv) {
  if (!lv) return;
  const p = E.proj;
  P.append(h('h3', {}, '🎯 關卡', h('span', {}, btn('▶ 測試這一關', () => startTest(lv.id), 'small'), ' ',
    btn('複製', () => duplicateLevel(lv), 'small'), ' ', btn('⬇ 關卡包', () => exportPack(lv), 'small'), ' ',
    btn('刪除', () => { if (!confirm('確定刪除這一關？')) return; p.levels.splice(p.levels.indexOf(lv), 1); E.sel = null; changed({ list: true, props: true }); }, 'danger small'))),
    row(field('中文標題', txt(lv.title?.zh, (v) => { lv.title = { ...lv.title, zh: v }; changed(); renderListSoon(); })), field('英文標題', txt(lv.title?.en, (v) => { lv.title = { ...lv.title, en: v }; changed(); }))),
    row(field('屬於哪個地標', sel([['', '（選地標）'], ...p.landmarks.map((l) => [l.id, l.name?.zh || l.id])], lv.landmark, (v) => {
      lv.landmark = v; const lm = p.landmarkById[v]; if (lm) lm.level = lv.id; changed();
    })), field('過關獎勵單字', txt(lv.reward?.word, (v) => { lv.reward = { stamp: true, ...lv.reward, word: v }; changed(); }))),
    field('要先完成哪些關卡才解鎖', multi(p.levels.filter((x) => x !== lv).map((l) => [l.id, l.title?.zh || l.id]), lv.unlock, (v) => { lv.unlock = v; changed(); })),
    p.guide?.object ? chk(!!lv.guideHome, (v) => { if (v) lv.guideHome = true; else delete lv.guideHome; changed(); syncPreview(); },
      ` 這一關${p.guide.name?.zh || '導覽角色'}回到壁畫裡（2D，不跳出來；說話時在壁畫上冒泡泡）`) : null,
    challengeBox(lv));
  const box = h('div', { class: 'sec steps' }, h('h4', {}, '步驟'));
  lv.steps.forEach((s, i) => {
    box.append(h('div', { class: 'srow' + (E.stepOpen === i ? ' on' : ''), onclick: () => { E.stepOpen = E.stepOpen === i ? -1 : i; renderProps(); } },
      h('b', {}, i + 1), sel(Object.entries(STEP_TYPES), s.type, (v) => { s.type = v; changed({ props: true }); }, { onclick: (e) => e.stopPropagation() }),
      h('span', { class: 'nm' }, s.prompt || ''),
      btn('↑', (e) => { e.stopPropagation(); if (i) { [lv.steps[i - 1], lv.steps[i]] = [lv.steps[i], lv.steps[i - 1]]; E.stepOpen = i - 1; changed({ props: true }); } }, 'icon'),
      btn('✕', (e) => { e.stopPropagation(); if (confirm('刪除這一步？')) { lv.steps.splice(i, 1); changed({ props: true }); } }, 'icon')));
    if (E.stepOpen === i) box.append(stepEditor(E, s, () => changed()));
  });
  const typeSel = sel(Object.entries(STEP_TYPES), 'explore', () => {});
  box.append(row(typeSel, btn('＋ 新增步驟', () => {
    const t = typeSel.value, s = { type: t, prompt: '' };
    if (t === 'choice') Object.assign(s, { options: [], answer: '' });
    if (t === 'wall') Object.assign(s, { input: 'number', answer: null });
    if (t === 'custom') Object.assign(s, { rules: [], done: [] });
    if (t === 'hotspot') Object.assign(s, { targets: [], mode: 'all' });
    if (t === 'order') Object.assign(s, { items: [] });
    if (t === 'guide') Object.assign(s, { lines: [{ text: '', zh: '', motion: 'wave' }] });
    if (t === 'fill') Object.assign(s, { text: '', answers: [], bank: [] });
    if (t === 'memory' || t === 'drag') Object.assign(s, { pairs: [] });
    if (t === 'scan') Object.assign(s, { target: 0 });
    lv.steps.push(s); E.stepOpen = lv.steps.length - 1; changed({ props: true });
  }, 'add')));
  P.append(box);
}

// ---------- 關卡：複製、範本、關卡包 ----------
const clone = (v) => JSON.parse(JSON.stringify(v));
function duplicateLevel(lv) {
  const p = E.proj, copy = clone(lv);
  copy.id = uniqueId(lv.id + '_copy', new Set(p.levels.map((l) => l.id)));
  copy.title = { ...copy.title, zh: (copy.title?.zh || '') + '（複製）' };
  const lm = p.landmarkById[lv.landmark];
  if (lm) {                                          // 地標也複製一份，地圖上才點得到
    const lm2 = clone(lm); delete lm2.bbox;
    lm2.id = uniqueId(lm.id + '_copy', new Set(p.landmarks.map((l) => l.id)));
    lm2.name = { ...lm2.name, zh: (lm2.name?.zh || '') + '（複製）' }; lm2.level = copy.id;
    if (lm2.marker) lm2.marker = [lm2.marker[0] + 60, lm2.marker[1] + 60];
    p.landmarks.push(lm2); copy.landmark = lm2.id;
  }
  p.levels.push(copy); changed({ list: true }); select({ type: 'level', id: copy.id });
  toast('已複製這一關（地標也一起複製了）');
}

const TEMPLATES = {
  vocab: { name: '📚 認識單字', desc: '點點看 → 把英文單字拖到物件上 → 朗讀。適合介紹新單字。', min: 1 },
  hunt: { name: '🔍 尋寶', desc: '在數位壁畫上找出物件 → 到牆前數一數 → 單選題確認。', min: 1 },
  memory: { name: '🃏 記憶翻牌', desc: '物件圖卡配英文字卡 → 填空 → 朗讀。適合複習單字。', min: 2 },
  escape: { name: '🔐 密室三道鎖', desc: '找出熱點 → 填空 → 到牆前掃描解鎖。適合當最後一關。', min: 1 },
};
function buildTemplate(kind, ids, title) {
  const p = E.proj, os = ids.map((id) => p.objById[id]).filter(Boolean);
  const en = (o) => o.label?.en || o.label?.zh || o.id;
  const list = (arr) => arr.length < 2 ? arr.join('') : arr.slice(0, -1).join(', ') + ' and ' + arr.at(-1);
  const article = (w) => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
  const words = os.map(en);
  const steps = {
    vocab: [
      { type: 'explore', prompt: `點點看：${os.map((o) => o.label?.zh || o.id).join('、')}`, require: ids },
      { type: 'drag', prompt: '把英文單字拖到壁畫裡對應的東西上。', pairs: os.map((o) => [o.id, en(o)]) },
      { type: 'speak', prompt: '朗讀員請唸：', text: `I can see ${list(words.map(article))}.` },
    ],
    hunt: [
      { type: 'hotspot', prompt: `在畫裡找到：${os.map((o) => o.label?.zh || o.id).join('、')}`, targets: ids, mode: 'all' },
      { type: 'wall', prompt: '走到壁畫前數一數（請老師設定題目與答案）', input: 'number', answer: null },
      { type: 'choice', prompt: `What is this? This is ${article('____')}.`, options: shuffleArr([...words.slice(0, 3), 'bird', 'car'].slice(0, 3)), answer: words[0] },
    ],
    memory: [
      { type: 'memory', prompt: '翻牌配對：把圖卡和英文字卡配成對。', pairs: os.filter((o) => o.kind === 'image').map((o) => [o.id, en(o)]) },
      { type: 'fill', prompt: '把句子填完整：', text: `This is ${article('___')}.`.replace('a ___', '___').replace('an ___', '___'), answers: [article(words[0])], bank: words.slice(0, 4).map(article) },
      { type: 'speak', prompt: '朗讀員請唸：', text: `This is ${article(words[0])}.` },
    ],
    escape: [
      { type: 'hotspot', prompt: `第一道鎖：在畫裡找到「${os[0]?.label?.zh || ''}」`, targets: [ids[0]], mode: 'all' },
      { type: 'fill', prompt: '第二道鎖：把密語填完整', text: 'The password is ___.', answers: [words[0]], bank: shuffleArr([...new Set([...words, 'apple', 'cat'])]).slice(0, 4) },
      { type: 'scan', prompt: '第三道鎖：到壁畫前掃描，打開大門！', target: 0 },
    ],
  }[kind];
  if (kind === 'hunt' && !steps[2].options.includes(words[0])) steps[2].options[0] = words[0];
  const lvId = uniqueId('lv_' + kind, new Set(p.levels.map((l) => l.id)));
  const lmId = uniqueId('lm_' + kind, new Set(p.landmarks.map((l) => l.id)));
  p.landmarks.push({ id: lmId, name: { zh: title, en: '' }, objects: ids, level: lvId });
  p.levels.push({ id: lvId, landmark: lmId, title: { zh: title, en: '' }, unlock: [], reward: { stamp: true, word: words[0] || '' }, steps });
  return lvId;
}
function shuffleArr(a) { return a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]); }
function renderTemplates(P) {
  const st = renderTemplates.st ||= { kind: 'vocab', ids: [], title: '' };
  P.append(h('h3', {}, '✨ 從範本建立關卡'),
    h('p', { class: 'muted' }, '選一種範本和要用的物件，就會自動建好地標和整關步驟，之後再改題目文字就好。物件的英文名稱會拿來出題，請先在物件分頁填好。'),
    ...Object.entries(TEMPLATES).map(([k, t]) => h('div', { class: 'tpl-card' + (st.kind === k ? ' on' : ''), onclick: () => { st.kind = k; renderProps(); } }, h('b', {}, t.name), h('p', {}, t.desc))),
    field('用哪些物件', multi(E.proj.objects.filter((o) => o.kind !== 'button').map((o) => [o.id, `${dispName(E.proj, o)}${o.label?.en ? '（' + o.label.en + '）' : '（還沒有英文名稱）'}`]), st.ids, (v) => (st.ids = v))),
    field('關卡名稱', txt(st.title, (v) => (st.title = v), { placeholder: '例如：認識交通工具' })),
    btn('建立關卡', () => {
      const t = TEMPLATES[st.kind];
      if (st.ids.length < t.min) return toast(`這個範本至少要選 ${t.min} 個物件`);
      const id = buildTemplate(st.kind, st.ids, st.title || t.name.slice(3));
      renderTemplates.st = null; changed(); document.querySelector('#tabs [data-tab=levels]').click(); select({ type: 'level', id }); toast('關卡建好了，記得檢查題目和答案');
    }, 'primary'));
}

// 關卡包：一關＋它的地標、用到的物件（含圖檔）、規則、變數，打包成 zip，可以匯入別的專案
function refsOfLevel(lv) {
  const p = E.proj, ids = new Set(p.landmarkById[lv.landmark]?.objects || []);
  const walk = (v, key) => {
    if (Array.isArray(v)) { if (key === 'pairs') v.forEach((x) => Array.isArray(x) && ids.add(x[0])); else v.forEach((x) => walk(x, key)); return; }
    if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) walk(x, k); return; }
    if (['target', 'require', 'targets', 'highlight'].includes(key) && typeof v === 'string') ids.add(v);
  };
  walk(lv.steps);
  const objs = p.objects.filter((o) => ids.has(o.id));
  const rules = p.rules.filter((r) => r.when?.event === 'tap' && ids.has(r.when.target));
  const text = JSON.stringify([lv, rules]);
  const vars = p.variables.filter((v) => text.includes(`"${v.name}"`) || text.includes(`{${v.name}}`));
  return { objs, rules, vars };
}
async function exportPack(lv) {
  const { objs, rules, vars } = refsOfLevel(lv);
  const lm = E.proj.landmarkById[lv.landmark];
  const pack = { format: 'mural-levelpack/1', canvas: clone(E.proj.canvas), level: clone(lv), landmark: lm ? (({ bbox, ...x }) => clone(x))(lm) : null,
    objects: serialize().objects.filter((o) => objs.some((x) => x.id === o.id)), rules: clone(rules), variables: clone(vars) };
  const zip = new JSZip();
  zip.file('levelpack.json', JSON.stringify(pack, null, 1));
  for (const o of pack.objects) for (const f of [o.image, o.anim?.image, ...(o.costumes || []).map((c) => c.image)]) if (f && E.files.has(f)) zip.file(f, E.files.get(f));
  const blob = await zip.generateAsync({ type: 'blob' });
  h('a', { href: URL.createObjectURL(blob), download: `關卡包-${lv.title?.zh || lv.id}.zip` }).click();
  toast(`已匯出關卡包（${pack.objects.length} 個物件）`);
}
async function importPack(file) {
  if (!E.proj) return toast('先開啟或建立專案');
  const zip = await JSZip.loadAsync(file);
  const pj = zip.file('levelpack.json'); if (!pj) return toast('這不是關卡包（找不到 levelpack.json）');
  const pack = JSON.parse(await pj.async('string')), p = E.proj;
  const renames = {}, taken = new Set(p.objects.map((o) => o.id));
  for (const o of pack.objects) { const id = uniqueId(o.id, taken); taken.add(id); if (id !== o.id) renames[o.id] = id; }
  const lvId = uniqueId(pack.level.id, new Set(p.levels.map((l) => l.id)));
  const lmId = pack.landmark ? uniqueId(pack.landmark.id, new Set(p.landmarks.map((l) => l.id))) : '';
  const fix = (v, key) => {                              // 把包裡的代號換成不衝突的新代號
    if (Array.isArray(v)) return key === 'pairs' ? v.map((x) => (Array.isArray(x) ? [renames[x[0]] || x[0], x[1]] : x)) : v.map((x) => fix(x, key));
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = fix(v[k], k); return v; }
    return ['target', 'require', 'targets', 'highlight', 'objects'].includes(key) && renames[v] ? renames[v] : v;
  };
  const sameCanvas = !pack.canvas || (pack.canvas.width === p.canvas.width && pack.canvas.height === p.canvas.height);
  for (const o of pack.objects) {
    const old = o.id, newId = renames[old] || old;
    const rp = (f) => (f && renames[old] ? f.replace(new RegExp('^(objects|anims)/' + old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `$1/${newId}`) : f);
    for (const f of [o.image, o.anim?.image, ...(o.costumes || []).map((c) => c.image)]) {
      const z = f && zip.file(f); if (z) putFile(rp(f), await z.async('blob'));
    }
    o.id = newId; o.image = rp(o.image); if (o.anim) o.anim.image = rp(o.anim.image); for (const c of o.costumes || []) c.image = rp(c.image);
    await prepareObject(o, p, url);
    if (o.anim?.image && E.files.has(o.anim.image)) o._animBlob = E.files.get(o.anim.image);
    p.objects.push(o); E.mural.addObject(o);
  }
  const lv = fix(pack.level); lv.id = lvId; lv.landmark = lmId; lv.unlock = (lv.unlock || []).filter((id) => p.levelById[id]);
  p.levels.push(lv);
  if (pack.landmark) { const lm = fix(pack.landmark); lm.id = lmId; lm.level = lvId; p.landmarks.push(lm); }
  for (const r of pack.rules || []) p.rules.push(fix(r));
  for (const v of pack.variables || []) if (!p.variables.some((x) => x.name === v.name)) p.variables.push(v);
  changed(); document.querySelector('#tabs [data-tab=levels]').click(); select({ type: 'level', id: lvId });
  toast(`已匯入「${lv.title?.zh || lvId}」${Object.keys(renames).length ? `（${Object.keys(renames).length} 個物件代號重複，已自動改名）` : ''}${sameCanvas ? '' : '；注意：壁畫尺寸不同，物件位置可能要重新擺'}`, 4000);
}

// ---------- 導覽角色 ----------
// GLB 檔裡的動作名稱（直接讀檔頭的 JSON，不用載入 3D）
async function glbClips(blob) {
  try {
    const b = await blob.arrayBuffer(), dv = new DataView(b);
    if (dv.getUint32(0, true) !== 0x46546c67) return [];
    const len = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 20, len)));
    const clips = (json.animations || []).map((a, i) => a.name || `動作 ${i + 1}`);
    clips.mq = (json.nodes || []).some((n) => /^mq_head$/.test(n.name || ''));   // Mural Quest 簡易骨架
    return clips;
  } catch { return []; }
}
async function guideClips() {
  const m = E.proj.guide?.model; if (!m) return [];
  const blob = E.files.get(m) || await fetch(url(m)).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  return blob ? glbClips(blob) : [];
}
function renderGuideProps(P) {
  const p = E.proj;
  const imgs = p.objects.filter((o) => o.kind === 'image');
  if (!p.guide?.object) {
    P.append(h('h3', {}, '🐱 導覽角色'),
      h('div', { class: 'note' }, '選一個壁畫裡的角色物件（去背圖）當導覽小幫手。學生點它、或答錯太多次時，它會跳出畫面說話、給提示。'),
      field('哪個物件當導覽角色', sel([['', '（選物件）'], ...imgs.map((o) => [o.id, dispName(p, o)])], '', (v) => {
        if (!v) return; const o = p.objById[v];
        p.guide = { ...GUIDE_DEFAULTS, object: v, name: { zh: o.label?.zh || '', en: o.label?.en || '' } }; changed({ list: true, props: true });
      })));
    return;
  }
  const g = p.guide, set = (k) => (v) => { g[k] = v; changed(); };
  g.greet ??= {};
  P.append(h('h3', {}, '🐱 導覽角色', h('span', {}, btn('▶ 測試看看', () => startTest(), 'small'), ' ',
      btn('取消導覽角色', () => { if (confirm('確定不使用導覽角色？（物件本身不會刪除）')) { delete p.guide; changed({ list: true, props: true }); } }, 'danger small'))),
    field('哪個物件當導覽角色', sel(imgs.map((o) => [o.id, dispName(p, o)]), g.object, (v) => { g.object = v; changed({ list: true }); })),
    row(field('中文名稱', txt(g.name?.zh, (v) => { g.name = { ...g.name, zh: v }; changed(); })),
      field('英文名稱', txt(g.name?.en, (v) => { g.name = { ...g.name, en: v }; changed(); }))),
    h('h4', {}, '站在畫面哪裡'),
    row(field('位置', sel([['left', '左下角'], ['right', '右下角']], g.dock || 'left', set('dock'))),
      field('大小（畫面高度 %）', num(g.size ?? 46, set('size')))),
    chk(!!g.stay, (v) => { g.stay = v; changed({ props: true }); }, ' 進入壁畫就跳出來，一直站在畫面上（個別關卡可以設定留在壁畫裡）'),
    field('跳出來之後，壁畫上的原位', sel([['hide', '變空的（背景圖要是乾淨的）'], ['ghost', '留下淡淡的影子']], g.leave || 'hide', set('leave'))),
    row(field(g.stay ? '說完幾秒後收起對話泡泡' : '說完幾秒後回到壁畫（0＝不回去）', num(g.returnAfter ?? 6, set('returnAfter'))),
      field('答錯幾次自動出來提示（0＝關閉）', num(g.autoHint ?? 2, set('autoHint')))),
    h('h4', {}, '進入壁畫時打招呼（選填）'),
    field('英文', withListen(txt(g.greet.text, (v) => { g.greet.text = v; changed(); }, { placeholder: "Hi! I'm Station Master Mikan." }))),
    field('中文字幕', txt(g.greet.zh, (v) => { g.greet.zh = v; changed(); }, { placeholder: '嗨！我是貓站長。' })),
    field('錄音檔（選填，有就不用電腦語音）', audioIn(E, g.greet.audio, (v) => { g.greet.audio = v; changed(); }, { text: () => g.greet.text, role: 'guide' })),
    field('打招呼的動作', sel(Object.entries(MOTIONS), g.greet.motion || 'wave', (v) => { g.greet.motion = v; changed(); })),
    h('div', { class: 'note' }, '學生點導覽角色時：如果「規則」裡有設定點它要做什麼，就照規則；沒有的話，它會唸出這一步的「提示」；在地圖上則提醒下一關。關卡步驟裡按「💡 提示」時，它也會出來說。'));

  // 生成語音：語音來源（Kokoro／ElevenLabs）、聲音設定、一次產生全部
  const tc = () => { E.proj.tts = { ...ttsCfg(E.proj), ...(E.proj.tts || {}) }; return E.proj.tts; };
  const setT = (k, redraw = false) => (v) => { tc()[k] = v; changed({ markers: false, props: redraw }); };
  const cfgNow = ttsCfg(E.proj), el = cfgNow.engine === 'eleven';
  const sample = async (role, text) => {
    if (needKey()) return;
    const v = voiceFor(role), prog = v.engine === 'kokoro' ? ttsProgress() : { onProgress: null, done() {} };
    status(`使用${engineName(v.engine)}生成語音中…`, true);
    try { const b = await v.make(applyLexicon(text, cfgNow.lexicon), prog.onProgress); new Audio(URL.createObjectURL(b)).play(); status('試聽中', E.dirty.size > 0); }
    catch (e) { alert('產生語音失敗：' + e.message); status('產生語音失敗', E.dirty.size > 0); }
    finally { prog.done(); }
  };
  const ttsBox = h('div', { class: 'sec tts-sec' });
  const countLine = h('p', { class: 'muted' });
  const recount = () => { const all = audioSlots(E.proj), m = all.filter((x) => !x.audio).length; countLine.textContent = `專案裡有 ${all.length} 句英文，其中 ${m} 句還沒有語音檔（沒有語音檔的會用 iPad 的電腦語音）。`; };
  recount();
  const GUIDE_SAMPLE = "Hi! I'm Mikan, the station master. Let's go!", OTHER_SAMPLE = 'We can get there by light rail.';
  ttsBox.append(h('h4', {}, '生成語音'),
    h('p', { class: 'muted' }, '把打好的英文變成 mp3，存進專案的 audio 資料夾，學生的 iPad 沒網路也能播。每個錄音欄位旁的 🤖 可以單句產生。'),
    field('語音來源', sel([['kokoro', '使用kokoro生成語音（免費，在這台電腦產生）'], ['eleven', 'ElevenLabs（要金鑰，聲音最生動）']], cfgNow.engine, setT('engine', true))));
  if (!el) {
    const voiceSel = (k) => sel(VOICES, cfgNow[k], setT(k));
    const speedSel = (k) => sel([['0.8', '慢'], ['0.9', '稍慢'], ['1', '正常'], ['1.1', '稍快']], String(cfgNow[k]), (v) => setT(k)(Number(v)));
    ttsBox.append(h('p', { class: 'muted' }, '第一次使用要連網下載語音模型（約 90MB），之後不用再下載。'),
      row(field('貓站長的聲音', voiceSel('guideVoice')), field('語速', speedSel('guideSpeed')), btn('▶ 試聽', () => sample('guide', GUIDE_SAMPLE), 'small')),
      row(field('其他角色／旁白的聲音', voiceSel('voice')), field('語速', speedSel('speed')), btn('▶ 試聽', () => sample('other', OTHER_SAMPLE), 'small')));
  } else {
    // 金鑰：password 欄位，只放在記憶體
    const keyIn = h('input', { type: 'password', autocomplete: 'off', placeholder: '貼上 ElevenLabs 的 API 金鑰', class: 'w-key' });
    keyIn.value = elevenKey.get();
    const keyState = h('span', { class: 'muted' }, elevenKey.has() ? '✅ 已貼上（只暫存在這個畫面）' : '');
    keyIn.addEventListener('input', () => { elevenKey.set(keyIn.value); keyState.textContent = elevenKey.has() ? '✅ 已貼上（只暫存在這個畫面）' : ''; });
    const voices = E.elVoices || ELEVEN_VOICES_DEFAULT, models = E.elModels || ELEVEN_MODELS_DEFAULT;
    const ID = '__id';
    const voiceSel = (k) => {
      const opts = voices.map((v) => [v.id, v.label]);
      if (!opts.some(([id]) => id === cfgNow[k])) opts.unshift([cfgNow[k], `聲音 ID：${cfgNow[k]}`]);
      opts.push([ID, '✏️ 貼上聲音 ID…']);
      return sel(opts, cfgNow[k], (v) => {
        if (v !== ID) return setT(k)(v);
        const id = (prompt('貼上 ElevenLabs 的聲音 ID（在 My Voices 點聲音 → ⋯ → Copy voice ID）') || '').trim();
        if (id) tc()[k] = id;
        changed({ markers: false, props: true });
      });
    };
    const tags = hasTags(cfgNow.elModel);
    const modelOpts = models.some(([m]) => m === cfgNow.elModel) ? models : [[cfgNow.elModel, cfgNow.elModel], ...models];
    const stab = (k) => sel(ELEVEN_STABILITY, String(cfgNow[k]), (v) => setT(k)(Number(v)));
    const speedSel = (k) => sel([['0.8', '慢'], ['0.9', '稍慢'], ['0.95', '稍慢一點'], ['1', '正常'], ['1.1', '稍快']], String(cfgNow[k]), (v) => setT(k)(Number(v)));
    const second = (tk, sk) => (tags ? field('語氣標籤', sel(ELEVEN_TAGS, cfgNow[tk] || '', setT(tk))) : field('語速', speedSel(sk)));
    ttsBox.append(
      field('金鑰', row(keyIn, keyState)),
      h('p', { class: 'muted' }, '🔒 金鑰只暫存在這個畫面：不會存進專案、不會發布到網站，重新整理或關掉編輯器後要再貼一次。建金鑰時只打開「Text to Speech」和「Voices（讀取）」，並設定每月額度上限。'),
      row(btn('連線並載入我的聲音', async (ev) => {
        if (!elevenKey.has()) return alert('請先貼上金鑰');
        const b = ev.currentTarget; b.disabled = true; status('連線 ElevenLabs 中…', E.dirty.size > 0);
        try {
          E.elVoices = await elevenVoices();
          try { const m = await elevenModels(); if (m.length) E.elModels = m; } catch {}       // 金鑰沒開模型權限也沒關係
          toast(`✅ 連線成功，載入 ${E.elVoices.length} 個聲音`); changed({ markers: false, props: true });
        } catch (e) { alert('連線失敗：' + e.message + '\n\n如果金鑰沒有開「Voices（讀取）」，也可以在聲音選單選「✏️ 貼上聲音 ID…」直接使用。'); }
        finally { b.disabled = false; status(E.dirty.size ? '有未儲存的修改' : '已連線', E.dirty.size > 0); }
      }, 'small'), h('span', { class: 'muted' }, E.elVoices ? `已載入 ${E.elVoices.length} 個聲音（⭐ 是你自己的聲音）` : '（還沒載入：先列出幾個內建聲音）')),
      field('模型', sel(modelOpts, cfgNow.elModel, setT('elModel', true))),
      field('貓站長的聲音', voiceSel('elGuideVoice')),
      row(second('elGuideTag', 'elGuideSpeed'), field('表情', stab('elGuideStability')), btn('▶ 試聽', () => sample('guide', GUIDE_SAMPLE), 'small')),
      field('其他角色／旁白的聲音', voiceSel('elVoice')),
      row(second('elTag', 'elSpeed'), field('表情', stab('elStability')), btn('▶ 試聽', () => sample('other', OTHER_SAMPLE), 'small')),
      h('p', { class: 'muted' }, tags
        ? '語氣標籤（例如 [excited]）只會送去產生語音，學生畫面上不會出現。想要貓站長的專屬聲音：在 ElevenLabs 的 Voice Design 用文字描述設計，存到 My Voices，再按「連線並載入我的聲音」。'
        : '這個模型不支援語氣標籤，可以調語速。想要更有表情，請改用 v3／v4 模型。'),
      h('p', { class: 'muted' }, '📝 免費方案的聲音需要標註出處：用 ElevenLabs 產生的語音，學生端「集章總覽」會自動加上一行「部分英文語音由 ElevenLabs（elevenlabs.io）產生」。免費方案不能商用，學校課堂使用沒問題。'));
  }
  const runAll = async (ev, list, verb) => {
    if (needKey()) return;
    const b = ev.currentTarget; b.disabled = true; let ok = 0;
    try {
      for (const [i, s] of list.entries()) {
        status(`${verb}中… ${i + 1}/${list.length}：${s.where}`, true);
        const path = await E.ttsMake(s.text, s.role, { quiet: true });
        if (!path) break;
        s.set(path); ok++;
      }
    } finally { b.disabled = false; }
    changed({ markers: false }); recount();
    toast(`🤖 已${verb} ${ok} 句語音，記得存檔`); status(`已${verb} ${ok} 句語音，記得存檔`, true);
  };
  ttsBox.append(
    field('唸法對照（選填，每行「原文 = 唸法」，只改變唸法、不改畫面上的字）',
      area(cfgNow.lexicon, setT('lexicon'), { rows: 3, placeholder: 'Shoushan = Show shan\nPier-2 = Pier two\nMikan = Me-kahn' })),
    countLine,
    row(btn('🤖 全部生成（只補還沒有語音檔的句子）', (ev) => {
      const todo = audioSlots(E.proj).filter((x) => !x.audio);
      if (!todo.length) return toast('每一句都已經有語音檔了');
      if (!confirm(`要用「${el ? 'ElevenLabs' : 'Kokoro'}」產生 ${todo.length} 句語音嗎？\n\n已經有錄音檔的句子不會動。產生完記得存檔。`)) return;
      return runAll(ev, todo, '產生');
    }), btn('換聲音後重新產生全部 AI 語音', (ev) => {
      const ai = audioSlots(E.proj).filter((x) => /^audio\/tts-/.test(x.audio || ''));
      if (!ai.length) return toast('目前沒有 AI 產生的語音');
      if (!confirm(`要用目前的聲音設定，重新產生 ${ai.length} 句 AI 語音嗎？\n\n你自己放的錄音檔不會動。`)) return;
      return runAll(ev, ai, '重新產生');
    }, 'small')));
  P.append(ttsBox);

  // 動作預覽：一個一個按，看站長怎麼動
  const mv = h('div', { class: 'sec motion-preview' });
  let reel = 0;
  const showMotion = async (m) => {
    sfx.unlockAudio();
    if (!E.preview3d) { E.preview3d = true; syncPreview(); }
    const gd = editorGuide(); if (!gd) return null;
    if (gd.home) gd.home = false;                       // 預覽一律跳出來看（3D）
    if (gd.state !== 'out') await gd.come({ instant: gd.state === 'in' });
    clearTimeout(E._motionStop);
    if (m === 'idle') { gd.stopMotion(); return gd; }
    gd.motion(m, m === 'talk');
    if (m === 'talk') E._motionStop = setTimeout(() => gd.stopMotion(), 2400);   // 說話會一直動，預覽 2.4 秒就停
    return gd;
  };
  const playBtn = (m, label) => btn(label, () => { reel++; showMotion(m); }, 'small');
  mv.append(h('h4', {}, '動作預覽'),
    h('p', { class: 'muted' }, '按一下，站長會在左下角跳出來做一次這個動作（自動開啟下方「🐱 開啟3D模型」）。'),
    h('div', { class: 'motion-btns' }, playBtn('idle', '待機'), ...Object.entries(MOTIONS).map(([m, zh]) => playBtn(m, zh))),
    row(btn('▶ 全部輪流播一次', async () => {
      const my = ++reel;
      for (const m of Object.keys(MOTIONS)) {
        if (my !== reel) return;
        const gd = await showMotion(m); if (!gd) return;
        toast(`${MOTIONS[m]}（${m}）`, 1600);
        await new Promise((r) => setTimeout(r, m === 'talk' ? 2600 : 1900));
      }
      if (my === reel) showMotion('idle');
    }), btn('■ 停', () => { reel++; showMotion('idle'); }, 'small')));
  P.append(mv);

  // 3D 模型
  const box = h('div', { class: 'sec' });
  P.append(box);
  const pickModel = async () => {
    const f = await pickFile('.glb,model/gltf-binary'); if (!f) return;
    const path = 'models/' + slug(f.name.replace(/\.glb$/i, '')) + '.glb';
    putFile(path, f); g.model = path; g.clips = {}; changed({ list: true }); draw3d();
    const c = await glbClips(f), n = c.length;
    toast(n ? `已加入模型，裡面有 ${n} 個動作` : c.mq ? '已加入模型（有簡易骨架，動作由程式驅動）' : '已加入模型，沒有骨架動作，會整隻一起動', 3200);
  };
  const draw3d = async () => {
    box.innerHTML = '';
    box.append(h('h4', {}, '3D 模型（選填）'));
    if (!g.model) {
      box.append(h('p', { class: 'muted' }, '有 GLB 檔（含骨架動作）就能換成 3D 版；沒有的話用上面物件的 2D 去背圖。'),
        btn('＋ 選 GLB 檔', pickModel, 'add'));
      return;
    }
    const clips = await guideClips();
    box.append(row(h('span', { class: 'nm' }, '📦 ' + g.model), btn('換檔', pickModel, 'small'),
      btn('移除', () => { delete g.model; changed({ list: true }); draw3d(); }, 'danger small')),
      row(field('模型轉向（度）', num(g.modelYaw ?? 0, set('modelYaw'), { placeholder: '0' })),
        field('著色', sel([['normal', '一般（有光影）'], ['flat', '原圖顏色（不打光）'], ['toon', '卡通']], g.look || 'normal', set('look')))),
      h('p', { class: 'muted' }, clips.length ? `檔案裡的動作：${clips.join('、')}` : clips.mq ? '這個模型有 Mural Quest 簡易骨架（頭、身體、手、腳）：揮手、指路、說話、歡呼、想一想、點頭都由程式驅動，不需要動畫檔。' : '這個模型沒有骨架動作，會用「整隻一起動」的方式表演：呼吸、說話時點頭、揮手時左右擺、指向時轉身、歡呼時跳起來轉一圈。想要手會揮、嘴會動，要先綁骨架（例如上傳到 Meshy 的 Auto Rigging）。'));
    if (clips.length) {
      g.clips ??= {};
      const auto = (m) => ({ idle: /idle|stand|breath|wait/i, talk: /talk|speak|chat|yes|nod/i, wave: /wave|hello|hi|greet/i, point: /point|show|punch/i,
        cheer: /cheer|jump|victory|happy|clap|dance|thumb/i, think: /think|look|confus|no/i, nod: /nod|yes|agree/i }[m]);
      for (const m of ['idle', ...Object.keys(MOTIONS)]) {
        const guess = clips.find((c) => auto(m)?.test(c));
        box.append(field(`${m === 'idle' ? '待機' : MOTIONS[m]}`, sel([['', `自動${guess ? '（' + guess + '）' : '（找不到，改用待機）'}`], ...clips.map((c) => [c, c])], g.clips[m] || '',
          (v) => { if (v) g.clips[m] = v; else delete g.clips[m]; changed(); })));
      }
    }
  };
  draw3d();
}

// ---------- 在畫面上選位置、試跑動作 ----------
E.pick = (msg, cancellable = true) => new Promise((ok) => {
  const b = $('#pickBanner'); b.textContent = msg + (cancellable ? '（Esc 取消）' : ''); b.classList.remove('hidden');
  const done = (v) => { b.classList.add('hidden'); window.removeEventListener('keydown', esc); ok(v); };
  const esc = (e) => { if (e.key === 'Escape') { E.mural.cancelPick(); done(null); } };
  window.addEventListener('keydown', esc);
  E.mural.pick().then(done);
});
let trySnap = null;
E.tryRun = async (actions) => {
  E.resetAll();
  trySnap = E.proj.objects.map((o) => [o, { x: o.x, y: o.y, visible: o.visible, costume: o.costume }]);
  sfx.unlockAudio();
  const usesGuide = JSON.stringify(actions).includes('"guide');   // guideSay／guideIn／guideOut
  const guide = usesGuide ? editorGuide() : null;
  const rt = new Runtime(E.proj, E.mural, { say: (t, a) => sfx.say(t, a ? url(a) : null), message: (t) => toast('訊息：' + t), completeStep: () => toast('（完成這一步）'), guide });
  await rt.run(JSON.parse(JSON.stringify(actions)));
  setTimeout(() => E.resetAll(), 900);
  if (guide?.state === 'out' && !E.preview3d) { clearTimeout(E._guideBack); E._guideBack = setTimeout(() => guide.goBack(), 2500); }
};
// 試跑時讓導覽角色真的在編輯畫面上跳出來說話（設定改過才重建，3D 模型不用每次重載）
function editorGuide() {
  const g = E.proj.guide;
  if (!g?.object || !E.proj.objById[g.object]) { E.guide?.destroy(); E.guide = null; return null; }
  const key = JSON.stringify(g) + '|' + E.urls.size;
  if (E.guide && E.guideKey === key && E.guide.mural === E.mural) return E.guide;
  E.guide?.destroy(); E.guideKey = key;
  E.guide = new Guide($('#canvas'), E.proj, E.mural, { onTap: () => {}, frame: ipadFrame });
  return E.guide;
}
// 模擬學生的螢幕（橫放，壁畫等比例放進去），站長的大小、位置跟實際畫面一樣
function ipadFrame() {
  const D = devSize(), m = E.mural, W = m.W, H = m.H, sd = Math.min(D.w / W, D.h / H);
  const dw = D.w / sd, dh = D.h / sd;          // 螢幕在壁畫座標裡的大小
  return { left: m.tx + (W - dw) / 2 * m.s, top: m.ty + (H - dh) / 2 * m.s, w: dw * m.s, h: dh * m.s, k: m.s / sd };
}
function placeIpadFrame() {
  const el = $('#ipadFrame'); if (!el) return;
  const on = E.preview3d && E.mode === 'edit' && E.mural;
  el.classList.toggle('hidden', !on); if (!on) return;
  const f = ipadFrame(); Object.assign(el.style, { left: f.left + 'px', top: f.top + 'px', width: f.w + 'px', height: f.h + 'px' });
  el.firstElementChild.textContent = devSize().name.replace(/（.*/, '') + ' 畫面';
}
// 「🐱 開啟3D模型」：編輯時讓站長站在畫面上（跟學生看到的一樣），選到「留在壁畫裡」的關卡就回到 2D
function syncPreview() {
  $('#b3d').classList.toggle('on', !!E.preview3d);
  placeIpadFrame();
  if (!E.preview3d || E.mode !== 'edit' || !E.proj) { if (E.guide?.state === 'out') E.guide.goBack(); return; }
  const g = editorGuide();
  if (!g) { E.preview3d = false; $('#b3d').classList.remove('on'); placeIpadFrame(); return toast('先到「導覽」分頁設定導覽角色'); }
  const lv = E.sel?.type === 'level' && E.proj.levelById[E.sel.id];
  if (lv?.guideHome) { if (!g.home) { g.setHome(true); toast(`這一關${g.name.zh}留在壁畫裡（2D）`); } return; }
  g.home = false;
  if (g.state === 'in') g.come({ instant: !!E.previewShown }); E.previewShown = true;
}
E.resetAll = () => {
  if (!trySnap) return;
  for (const [o, s] of trySnap) { E.mural.stopAnim(o); o.x = s.x; o.y = s.y; o.visible = s.visible; E.mural.place(o); E.mural.applyVisible(o); if (o.kind !== 'button' && (o.costume || 'default') !== (s.costume || 'default')) E.mural.setCostume(o, s.costume || 'default'); }
  trySnap = null;
};

// ---------- 鍵盤 ----------
window.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); return; }
  if ((e.ctrlKey || e.metaKey) && !typing && (e.key === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !typing) { e.preventDefault(); undo(); return; }
  if (typing || E.mode !== 'edit' || E.sel?.type !== 'object') return;
  const o = E.proj.objById[E.sel.id]; if (!o) return;
  const d = e.shiftKey ? 10 : 1;
  const mv = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
  if (mv) { e.preventDefault(); o.x += mv[0]; o.y += mv[1]; refreshObject(o); updateXYFields(o); changed({ markers: false }); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeObject(o); }
});

// ---------- 測試模式 ----------
function setMode(m) {
  if (m === 'test' && !E.proj) return toast('先開啟或建立專案');
  E.mode = m;
  $('#mEdit').classList.toggle('on', m === 'edit'); $('#mTest').classList.toggle('on', m === 'test');
  $('#emain').classList.toggle('testing', m === 'test');
  for (const id of ['#testBar', '#testFrame']) $(id).classList.toggle('hidden', m !== 'test');
  if (m === 'test') {
    const from = $('#testFrom'), cur = from.value;
    from.innerHTML = ''; from.append(h('option', { value: '' }, '整面壁畫（地圖）'), ...E.proj.levels.map((l) => h('option', { value: l.id }, '關卡：' + (l.title?.zh || l.id))));
    from.value = E.proj.levelById[cur] ? cur : '';
    restartTest();
  } else { $('#testFrame').src = 'about:blank'; E.mural?.fitAll(false); }
  if (m === 'test') { E.guide?.destroy(); E.guide = null; }   // 測試畫面有自己的導覽角色
  else if (E.preview3d) { E.previewShown = false; setTimeout(syncPreview, 50); }
  placeIpadFrame();
}
function startTest(levelId) { setMode('test'); $('#testFrom').value = levelId || ''; restartTest(); }
function restartTest() {
  const f = $('#testFrame');
  const onMsg = (e) => {
    if (e.source !== f.contentWindow || e.data?.type !== 'preview-ready') return;
    window.removeEventListener('message', onMsg);
    const json = serialize();
    const files = {}; for (const p of filesOf(json)) if (E.files.has(p)) files[p] = E.files.get(p);
    f.contentWindow.postMessage({ type: 'load', json, files, base: new URL(PROJECT_DIR, location.href).href, level: $('#testFrom').value || null }, '*');
  };
  window.addEventListener('message', onMsg);
  f.src = 'index.html?preview&t=' + Date.now();
}
$('#mEdit').onclick = () => setMode('edit');
$('#mTest').onclick = () => setMode('test');
$('#bRestart').onclick = restartTest;
$('#testFrom').onchange = restartTest;

status('尚未開啟專案');
