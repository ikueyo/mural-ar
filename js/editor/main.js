// 互動教材編輯器：編輯模式／測試模式
import { loadProject, prepareObject, indexProject, landmarkBox, filesOf, PROJECT_DIR } from '../project.js';
import { Mural, IDLE_NAMES } from '../mural.js';
import { Runtime } from '../runtime.js';
import * as sfx from '../sfx.js';
import { h, field, row, sel, txt, num, chk, btn, multi, area } from './ui.js';
import { ruleEditor, ruleSummary, stepEditor, STEP_TYPES } from './forms.js';

const $ = (s) => document.querySelector(s);
const E = window.E = {
  proj: null, files: new Map(), urls: new Map(), dir: null, dirty: new Set(), mural: null,
  sel: null, tab: 'objects', undo: [], stepOpen: 0, mode: 'edit',
};

// ---------- 小工具 ----------
function toast(t, ms = 2400) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), ms); }
E.toast = toast;
function status(t, dirty) { const s = $('#status'); s.textContent = t; s.classList.toggle('dirty', !!dirty); }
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

// ---------- 存檔格式 ----------
const OBJ_KEYS = ['id', 'label', 'kind', 'image', 'x', 'y', 'w', 'h', 'visible', 'locked', 'idle', 'costumes', 'anim', 'button'];
function serialize(p = E.proj) {
  const clean = (v) => JSON.parse(JSON.stringify(v ?? null));
  return {
    format: 'mural-levels/1', id: p.id, title: p.title, canvas: p.canvas, entry: p.entry,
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
  E.mural?.destroy();
  $('#empty').classList.add('hidden');
  E.mural = new Mural($('#canvas'), proj, {
    edit: true,
    onSelect: (o) => select(o ? { type: 'object', id: o.id } : null),
    onDragging: (o) => updateXYFields(o),
    onMoved: (o) => { o.home = { ...o.home, x: o.x, y: o.y }; changed(); },
  });
  refreshMarkers();
  E.mural.fitAll(false);
  if (!keepUndo) { E.undo = [JSON.stringify(serialize())]; }
  E.sel = selectId ? E.sel : null;
  renderList(); renderProps();
  status(dir ? `資料夾：${dir.name}` : '尚未選擇儲存位置', E.dirty.size > 0);
}

let undoTimer;
function changed({ list = false, props = false, markers = true } = {}) {
  indexProject(E.proj);
  if (markers) refreshMarkers();
  E.dirty.add('project.json');
  status('有未儲存的修改', true);
  if (list) renderList();
  if (props) renderProps();
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => {
    const snap = JSON.stringify(serialize());
    if (snap !== E.undo.at(-1)) { E.undo.push(snap); if (E.undo.length > 60) E.undo.shift(); }
  }, 400);
}
E.changed = changed;
async function undo() {
  if (E.undo.length < 2) return toast('沒有可以復原的步驟');
  E.undo.pop();
  const keepSel = E.sel;
  await openProject(JSON.parse(E.undo.at(-1)), E.files, E.dir, { keepUndo: true });
  E.sel = keepSel; renderList(); renderProps();
  E.dirty.add('project.json'); status('已復原（尚未儲存）', true);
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
$('#bOpen').onclick = async () => {
  if (!window.showDirectoryPicker) return toast('這個瀏覽器不支援直接開資料夾，請用電腦版 Chrome，或改用「匯入 zip」');
  if (!(await confirmDiscard())) return;
  try {
    const dir = await showDirectoryPicker({ mode: 'readwrite', id: 'mural-project' });
    const files = await readDir(dir);
    if (!files.has('project.json')) return toast('這個資料夾裡沒有 project.json，請選專案資料夾（例如 projects/boai）');
    const json = JSON.parse(await files.get('project.json').text());
    files.delete('project.json');
    E.dirty = new Set();
    await openProject(json, files, dir);
    toast(`已開啟「${dir.name}」`);
  } catch (e) { if (e.name !== 'AbortError') toast('開啟失敗：' + e.message); }
};
$('#bWeb').onclick = async () => {
  if (!(await confirmDiscard())) return;
  try {
    status('下載網站版本…');
    const json = await (await fetch(PROJECT_DIR + 'project.json', { cache: 'reload' })).json();
    const files = new Map();
    for (const p of filesOf(json)) {
      if (p === 'project.json') continue;
      const r = await fetch(PROJECT_DIR + p); if (r.ok) files.set(p, await r.blob());
    }
    E.dirty = new Set(['project.json', ...files.keys()]);
    await openProject(json, files, null);
    toast('已載入網站版本；按「儲存」時請選一個資料夾存放');
  } catch (e) { toast('載入失敗：' + e.message); }
};
async function save() {
  if (!E.proj) return;
  try {
    if (!E.dir) {
      if (!window.showDirectoryPicker) return exportZip();
      E.dir = await showDirectoryPicker({ mode: 'readwrite', id: 'mural-project' });
      E.dirty = new Set(['project.json', ...E.files.keys()]);
    }
    status('儲存中…', true);
    let n = 0;
    for (const p of E.dirty) { if (p !== 'project.json' && E.files.has(p)) { await writeFile(E.dir, p, E.files.get(p)); n++; } }
    await writeFile(E.dir, 'project.json', new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' }));
    E.dirty.clear();
    status(`已儲存到「${E.dir.name}」 ${new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`);
    toast(`已儲存（project.json${n ? ` 與 ${n} 個素材檔` : ''}）`);
  } catch (e) { if (e.name !== 'AbortError') toast('儲存失敗：' + e.message); }
}
$('#bSave').onclick = save;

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

// ---------- 參照更新（改 id 時） ----------
function renameRefs(kind, from, to) {
  const keys = kind === 'object' ? ['target', 'require', 'objects', 'highlight'] : kind === 'var' ? ['var'] : kind === 'level' ? ['unlock', 'level', 'target'] : [];
  const walk = (v, key) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = walk(v[k], k); return v; }
    return keys.includes(key) && v === from ? to : v;
  };
  walk(E.proj.rules); walk(E.proj.levels); walk(E.proj.landmarks);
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
}
const isSel = (type, id) => E.sel?.type === type && E.sel.id === id;
function renderList() {
  const L = $('#list'); L.innerHTML = '';
  if (!E.proj) return;
  const p = E.proj;
  if (E.tab === 'objects') {
    L.append(h('div', { class: 'acts-row' }, btn('＋ 匯入圖片／動畫', () => $('#fImg').click(), 'add'), btn('＋ 按鈕', addButton, 'add'), btn('🖼 更換背景', changeBackground, 'small')));
    L.append(h('p', { class: 'muted' }, '清單越下面的物件疊在越上層'));
    p.objects.forEach((o, i) => {
      const thumb = o.kind === 'button' ? h('span', { class: 'tag' }, '🔘') : (() => { const c = h('canvas', { width: 36, height: 28 }); const g = c.getContext('2d'); const k = Math.min(36 / o.nw, 28 / o.nh); g.drawImage(o._costumes.default.canvas, (36 - o.nw * k) / 2, (28 - o.nh * k) / 2, o.nw * k, o.nh * k); return c; })();
      L.append(h('div', { class: 'item' + (isSel('object', o.id) ? ' on' : ''), onclick: () => select({ type: 'object', id: o.id }) },
        thumb, h('span', { class: 'nm' }, o.label?.zh || o.id), o.anim ? h('span', { class: 'tag', title: '有去背動畫' }, '🎞') : null,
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
    }, 'add')));
    for (const lv of p.levels) L.append(h('div', { class: 'item' + (isSel('level', lv.id) ? ' on' : ''), onclick: () => select({ type: 'level', id: lv.id }) },
      '🎯', h('span', { class: 'nm' }, lv.title?.zh || lv.id), h('span', { class: 'tag' }, `${lv.steps.length} 步`)));
  }
  if (E.tab === 'vars') {
    L.append(h('p', { class: 'muted' }, '變數用來記分數、記住學生找到幾個東西等等，可以在規則的「如果」裡判斷。'));
    p.variables.forEach((v, i) => L.append(h('div', { class: 'vrow' },
      txt(v.name, (val) => { renameRefs('var', v.name, val); v.name = val; changed(); }, { placeholder: '名稱' }),
      txt(String(v.initial ?? 0), (val) => { v.initial = val === 'true' ? true : val === 'false' ? false : (val !== '' && !isNaN(val) ? Number(val) : val); changed(); }, { placeholder: '初始值', class: 'w-s' }),
      btn('✕', () => { p.variables.splice(i, 1); changed({ list: true }); }, 'icon'))));
    L.append(btn('＋ 變數', () => { p.variables.push({ name: uniqueId('分數', new Set(p.variables.map((v) => v.name))), initial: 0 }); changed({ list: true }); }, 'add'));
  }
  if (E.tab === 'rules') {
    L.append(h('p', { class: 'muted' }, '這裡是整面壁畫隨時有效的規則。只在某一步有效的規則，請到「關卡」→ 自訂步驟裡設定。'));
    L.append(h('div', { class: 'acts-row' }, btn('＋ 規則', () => { p.rules.push({ name: '', when: { event: 'tap' }, if: [], do: [] }); changed({ list: true }); select({ type: 'rule', id: p.rules.length - 1 }); }, 'add')));
    p.rules.forEach((r, i) => L.append(h('div', { class: 'item' + (isSel('rule', i) ? ' on' : ''), onclick: () => select({ type: 'rule', id: i }) },
      '⚡', h('span', { class: 'nm', title: ruleSummary(E, r) }, r.name || ruleSummary(E, r)))));
  }
}

async function changeBackground() {
  const f = await pickFile('image/*'); if (!f) return;
  const img = await createImageBitmap(f);
  const path = 'bg.' + extOf(f.name);
  putFile(path, f);
  const json = serialize(); json.canvas.background = path;
  if (img.width !== json.canvas.width || img.height !== json.canvas.height) {
    if (!confirm(`新背景的尺寸（${img.width}×${img.height}）和原本（${json.canvas.width}×${json.canvas.height}）不同。\n全畫布物件可能會對不齊，確定要換嗎？`)) return;
    json.canvas.width = img.width; json.canvas.height = img.height;
  }
  await openProject(json, E.files, E.dir, { keepUndo: true }); changed();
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
  if (s.type === 'rule') {
    const r = E.proj.rules[s.id]; if (!r) return;
    P.append(h('h3', {}, '⚡ 規則'), ruleEditor(E, r, () => changed(), () => { E.proj.rules.splice(s.id, 1); E.sel = null; changed({ list: true, props: true }); }));
  }
}
function renderProjectProps(P) {
  const p = E.proj;
  P.append(h('h3', {}, '專案設定'),
    field('中文標題', txt(p.title?.zh, (v) => { p.title = { ...p.title, zh: v }; changed(); })),
    field('英文標題', txt(p.title?.en, (v) => { p.title = { ...p.title, en: v }; changed(); })),
    field('畫布尺寸', h('span', { class: 'muted' }, `${p.canvas.width} × ${p.canvas.height}（跟背景圖一樣）`)),
    field('掃描辨識圖張數', num(p.entry?.targetCount, (v) => { p.entry = { ...p.entry, targetCount: v }; changed(); })),
    h('div', { class: 'note' }, '點畫布上的物件、或左側清單的項目來編輯。物件素材請用「跟背景同尺寸、物件留在原位的透明 PNG」，匯入後會自動對齊。'));
}

function renderObjectProps(P, o) {
  if (!o) return;
  const set = (k, refresh = true) => (v) => { o[k] = v; if (refresh) refreshObject(o); changed(); };
  const head = h('h3', {}, o.kind === 'button' ? '🔘 按鈕' : '🖼 物件', h('span', {},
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
      if (k === 'w' && o.kind !== 'button' && keepRatio) { o.h = Math.round(v * o.nh / o.nw); }
      if (k === 'h' && o.kind !== 'button' && keepRatio) { o.w = Math.round(v * o.nw / o.nh); }
      o[k] = v; refreshObject(o); updateXYFields(o); changed(); }, { 'data-k': k })))),
    row(chk(keepRatio, (v) => (keepRatio = v), '鎖定比例'), o.kind !== 'button' ? btn('原始大小', () => { o.w = o.nw; o.h = o.nh; if (o.full) { o.x = o.srcBox.x; o.y = o.srcBox.y; } refreshObject(o); updateXYFields(o); changed(); }, 'small') : null),
    row(chk(o.visible !== false, (v) => { o.visible = v; refreshObject(o); changed(); renderListSoon(); }, '一開始就顯示'),
      chk(o.locked, (v) => { o.locked = v || undefined; changed(); renderListSoon(); }, '鎖定（不能拖曳）')),
    field('平常的小動作', sel(Object.entries(IDLE_NAMES), o.idle || 'none', (v) => { o.idle = v === 'none' ? undefined : v; refreshObject(o); changed(); })));

  if (o.kind === 'button') {
    const b = o.button ||= {};
    const bset = (k) => (v) => { b[k] = v; E.mural.renderContent(o); changed(); };
    P.append(h('div', { class: 'sec' }, h('h4', {}, '按鈕樣式'),
      field('文字', txt(b.text, bset('text'))),
      row(field('底色', h('input', { type: 'color', value: b.bg || '#f08a24', oninput: (e) => bset('bg')(e.target.value) })),
        field('字色', h('input', { type: 'color', value: b.color || '#ffffff', oninput: (e) => bset('color')(e.target.value) })),
        field('字大小', num(b.size, bset('size'))), field('圓角', num(b.radius, bset('radius'))))));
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
  const rs = h('div', { class: 'sec' }, h('h4', {}, `點擊「${o.label?.zh || o.id}」時`));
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
  if (!confirm(`確定刪除「${o.label?.zh || o.id}」？${used ? '\n（有規則、關卡或地標用到它，那些設定會失效）' : ''}`)) return;
  E.proj.objects.splice(E.proj.objects.indexOf(o), 1); E.mural.removeObject(o);
  E.sel = null; changed({ list: true, props: true });
}

function renderLandmarkProps(P, lm) {
  if (!lm) return;
  const p = E.proj;
  P.append(h('h3', {}, '📍 地標', btn('刪除', () => { if (!confirm('確定刪除這個地標？')) return; p.landmarks.splice(p.landmarks.indexOf(lm), 1); E.sel = null; changed({ list: true, props: true }); }, 'danger small')),
    row(field('中文名稱', txt(lm.name?.zh, (v) => { lm.name = { ...lm.name, zh: v }; changed(); renderListSoon(); })), field('英文名稱', txt(lm.name?.en, (v) => { lm.name = { ...lm.name, en: v }; changed(); }))),
    field('包含哪些物件（點地標時畫面會放大到這些物件）', multi(p.objects.map((o) => [o.id, o.label?.zh || o.id]), lm.objects, (v) => { lm.objects = v; E.mural.highlight(v); changed(); })),
    field('連到哪一關', sel([['', '（還沒有）'], ...p.levels.map((l) => [l.id, l.title?.zh || l.id])], lm.level, (v) => {
      lm.level = v; const lv = p.levelById[v]; if (lv) lv.landmark = lm.id; changed();
    })),
    field('地圖標記位置', row(h('span', { class: 'muted' }, lm.marker ? `(${lm.marker.join(', ')})` : '自動（物件範圍上方）'),
      btn('📍 在畫面上選', async () => { const pt = await E.pick('點一下標記要放的位置'); if (pt) { lm.marker = [pt.x, pt.y]; changed({ props: true }); } }, 'small'),
      lm.marker ? btn('改回自動', () => { delete lm.marker; changed({ props: true }); }, 'small') : null)));
}

function renderLevelProps(P, lv) {
  if (!lv) return;
  const p = E.proj;
  P.append(h('h3', {}, '🎯 關卡', h('span', {}, btn('▶ 測試這一關', () => startTest(lv.id), 'small'), ' ',
    btn('刪除', () => { if (!confirm('確定刪除這一關？')) return; p.levels.splice(p.levels.indexOf(lv), 1); E.sel = null; changed({ list: true, props: true }); }, 'danger small'))),
    row(field('中文標題', txt(lv.title?.zh, (v) => { lv.title = { ...lv.title, zh: v }; changed(); renderListSoon(); })), field('英文標題', txt(lv.title?.en, (v) => { lv.title = { ...lv.title, en: v }; changed(); }))),
    row(field('屬於哪個地標', sel([['', '（選地標）'], ...p.landmarks.map((l) => [l.id, l.name?.zh || l.id])], lv.landmark, (v) => {
      lv.landmark = v; const lm = p.landmarkById[v]; if (lm) lm.level = lv.id; changed();
    })), field('過關獎勵單字', txt(lv.reward?.word, (v) => { lv.reward = { stamp: true, ...lv.reward, word: v }; changed(); }))),
    field('要先完成哪些關卡才解鎖', multi(p.levels.filter((x) => x !== lv).map((l) => [l.id, l.title?.zh || l.id]), lv.unlock, (v) => { lv.unlock = v; changed(); })));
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
    lv.steps.push(s); E.stepOpen = lv.steps.length - 1; changed({ props: true });
  }, 'add')));
  P.append(box);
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
  const rt = new Runtime(E.proj, E.mural, { say: (t, a) => sfx.say(t, a ? url(a) : null), message: (t) => toast('訊息：' + t), completeStep: () => toast('（完成這一步）') });
  await rt.run(JSON.parse(JSON.stringify(actions)));
  setTimeout(() => E.resetAll(), 900);
};
E.resetAll = () => {
  if (!trySnap) return;
  for (const [o, s] of trySnap) { E.mural.stopAnim(o); o.x = s.x; o.y = s.y; o.visible = s.visible; E.mural.place(o); E.mural.applyVisible(o); if (o.kind !== 'button' && (o.costume || 'default') !== (s.costume || 'default')) E.mural.setCostume(o, s.costume || 'default'); }
  trySnap = null;
};

// ---------- 鍵盤 ----------
window.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); return; }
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
