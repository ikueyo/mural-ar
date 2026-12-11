// 編輯器右側的屬性表單：規則（當／如果／就）、步驟、關卡、地標、物件
import { h, field, row, sel, txt, area, num, chk, btn, multi } from './ui.js';
import { EVENTS, OPS, COND_KINDS, ACTIONS, SOUNDS } from '../runtime.js';
import { EFFECTS, IDLE_NAMES } from '../mural.js';
import { MOTIONS } from '../guide.js';
import * as sfx from '../sfx.js';

// 清單、選單顯示用的物件名稱：中文名稱；同名的自動加編號（台灣獼猴 1、2、3）
export function dispName(p, o) {
  if (!o) return '';
  const base = o.label?.zh || o.id;
  const same = p.objects.filter((x) => (x.label?.zh || x.id) === base);
  return same.length > 1 ? `${base} ${same.indexOf(o) + 1}` : base;
}
// 規則的顯示名稱：名稱裡的物件代號（monkey_1）換成中文名稱
export function ruleTitle(E, r) {
  let n = r.name || ruleSummary(E, r);
  for (const o of [...E.proj.objects].sort((a, b) => b.id.length - a.id.length)) {
    const esc = o.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    n = n.replace(new RegExp(`(?<![A-Za-z0-9_])${esc}(?![A-Za-z0-9_])`, 'g'), dispName(E.proj, o));
  }
  return n;
}
// 錄音檔欄位：📁 選電腦上的錄音（複製到專案的 audio 資料夾）、▶ 播放；也可以直接打路徑
export function audioIn(E, value, onChange, { cls = 'w-file', text = null, role = 'other' } = {}) {
  const input = txt(value, (v) => onChange(v.trim() || undefined), { placeholder: '錄音檔（選填）', class: cls });
  const pick = btn('📁', async () => {
    const f = await E.pickFile('audio/*,.mp3,.m4a,.wav,.aac');
    if (!f) return;
    const name = f.name.replace(/[^\w.\-]+/g, '_'), path = `audio/${name}`;
    E.putFile(path, f); input.value = path; onChange(path);
  }, 'icon');
  pick.title = '選錄音檔（會複製到專案的 audio 資料夾，存檔時一起存）';
  const play = btn('▶', () => { if (input.value.trim()) new Audio(E.url(input.value.trim())).play().catch(() => alert('播放不了：找不到這個錄音檔，或格式不支援')); }, 'icon');
  play.title = '播放錄音';
  // 使用kokoro生成語音：把旁邊的英文句子變成 mp3（貓站長說的用站長的聲音）
  const gen = text && btn('🤖', async () => {
    const t = String(text() || '').trim();
    if (!t) return alert('先在旁邊打好英文句子，再按 🤖 產生語音。');
    gen.disabled = true;
    try { const path = await E.ttsMake(t, role); if (path) { input.value = path; onChange(path); new Audio(E.url(path)).play().catch(() => {}); } }
    finally { gen.disabled = false; }
  }, 'icon');
  if (gen) gen.title = '產生語音（' + (role === 'guide' ? '貓站長的聲音' : '其他角色／旁白的聲音') + '；語音來源在「導覽」分頁設定）';
  return h('span', { class: 'audio-in' }, input, ...(gen ? [gen] : []), pick, play);
}
// 英文欄位旁的 🔊 試聽（用跟 iPad 一樣的語音唸一次）
export function withListen(input) {
  const b = btn('🔊', () => { const t = input.value.replace(/\{[^}]*\}/g, '').trim(); if (t) { sfx.unlockAudio?.(); sfx.say(t); } else sfx.buzz?.(); }, 'icon listen');
  b.title = '試聽（跟學生 iPad 上唸的一樣）';
  return h('span', { class: 'with-listen' }, input, b);
}

const objName = (E, o) => `${E.proj.objById[o.id] ? dispName(E.proj, o) : o.label?.zh || o.id}${o.kind === 'button' ? '（按鈕）' : o.kind === 'hotspot' ? '（熱點）' : ''}`;
const objOpts = (E, filter = () => true) => E.proj.objects.filter(filter).map((o) => [o.id, objName(E, o)]);
const varOpts = (E) => (E.proj.variables || []).map((v) => [v.name, v.name]);
const levelOpts = (E) => E.proj.levels.map((l) => [l.id, l.title?.zh || l.id]);

// ---------- 條件 ----------
export function condEditor(E, list, onChange) {
  const box = h('div', { class: 'conds' });
  const draw = () => {
    box.innerHTML = '';
    list.forEach((c, i) => {
      const set = (k) => (v) => { c[k] = v; onChange(); };
      const parts = [sel(Object.entries(COND_KINDS), c.kind, (v) => { list[i] = { kind: v }; onChange(); draw(); }, { class: 'w-kind' })];
      if (c.kind === 'var') parts.push(sel([['', '（選變數）'], ...varOpts(E)], c.var, set('var')), sel(Object.entries(OPS), c.op || '==', set('op')), txt(c.value, set('value'), { placeholder: '值', class: 'w-s' }));
      if (c.kind === 'visible') parts.push(sel([['', '（選物件）'], ...objOpts(E)], c.target, set('target')), sel([['true', '顯示中'], ['false', '隱藏中']], String(c.value ?? true), (v) => { c.value = v === 'true'; onChange(); }));
      if (c.kind === 'stars') parts.push(sel(Object.entries(OPS), c.op || '>=', set('op')), num(c.value, set('value'), { class: 'w-s' }), '顆（只在「過關時」有意義）');
      if (c.kind === 'levelsDone') parts.push(sel(Object.entries(OPS), c.op || '>=', set('op')), num(c.value, set('value'), { class: 'w-s' }), '關');
      if (c.kind === 'taps') parts.push(sel([['', '（選物件）'], ...objOpts(E)], c.target, set('target')), sel(Object.entries(OPS), c.op || '>=', set('op')), num(c.value, set('value'), { class: 'w-s' }), '次');
      if (c.kind === 'costume') {
        const o = E.proj.objById[c.target];
        parts.push(sel([['', '（選物件）'], ...objOpts(E, (x) => x.costumes?.length)], c.target, (v) => { c.target = v; onChange(); draw(); }),
          sel([['default', '原本的樣子'], ...(o?.costumes || []).map((x) => [x.name, x.name])], c.value || 'default', set('value')));
      }
      parts.push(btn('✕', () => { list.splice(i, 1); onChange(); draw(); }, 'icon'));
      box.append(h('div', { class: 'cond' }, ...parts));
    });
    box.append(btn('＋ 條件', () => { list.push({ kind: 'var', op: '==' }); onChange(); draw(); }, 'add'));
  };
  draw();
  return box;
}

// ---------- 動作 ----------
function actionFields(E, a, onChange, redraw) {
  const set = (k) => (v) => { a[k] = v; onChange(); };
  const target = (filter) => sel([['', '（選物件）'], ...objOpts(E, filter)], a.target, (v) => { a.target = v; onChange(); redraw(); });
  const ms = (label = '秒數', def) => [label, num(a.ms != null ? a.ms / 1000 : def, (v) => { a.ms = v == null ? undefined : Math.round(v * 1000); onChange(); }, { class: 'w-s', placeholder: def })];
  const o = E.proj.objById[a.target];
  switch (a.do) {
    case 'move': return [target(), 'x', num(a.x, set('x'), { class: 'w-s' }), 'y', num(a.y, set('y'), { class: 'w-s' }),
      btn('📍 在畫面上選', async () => { const p = await E.pick('點一下要移到的位置（物件中心）'); const ob = E.proj.objById[a.target];
        a.x = Math.round(p.x - (ob?.w || 0) / 2); a.y = Math.round(p.y - (ob?.h || 0) / 2); onChange(); redraw(); }, 'small'), ...ms('秒', 0.8)];
    case 'moveBy': return [target(), '→', num(a.dx, set('dx'), { class: 'w-s', placeholder: '右+ 左-' }), '↓', num(a.dy, set('dy'), { class: 'w-s', placeholder: '下+ 上-' }), ...ms('秒', 0.8)];
    case 'path': return [target(), txt((a.points || []).map((p) => p.join(',')).join('  '), (v) => {
        a.points = v.trim().split(/\s+/).filter(Boolean).map((p) => p.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite)); onChange();
      }, { placeholder: '0,0  -100,30  0,0', class: 'w-m', title: '相對起點的位移，每組「x,y」用空格隔開' }),
      btn('📍 依序點選', async () => {
        const ob = E.proj.objById[a.target]; if (!ob) return E.toast('先選物件');
        const cx = ob.x + ob.w / 2, cy = ob.y + ob.h / 2, pts = [[0, 0]];
        for (;;) { const p = await E.pick(`點下第 ${pts.length + 1} 個位置；按 Esc 結束`, true); if (!p) break; pts.push([Math.round(p.x - cx), Math.round(p.y - cy)]); }
        a.points = pts; onChange(); redraw();
      }, 'small'), ...ms('秒', 2)];
    case 'hide': case 'show': case 'toggle': return [target(), ...ms('淡入淡出秒數', 0.3)];
    case 'effect': return [target(), sel(Object.entries(EFFECTS).map(([k, v]) => [k, v[0]]), a.preset || 'bounce', set('preset')), ...ms('秒', '')];
    case 'anim': return [target((x) => x.anim?.image), chk(a.loop, set('loop'), '循環播放')];
    case 'stopAnim': return [target((x) => x.anim?.image)];
    case 'costume': return [target((x) => x.costumes?.length), sel([['default', '原本的樣子'], ...(o?.costumes || []).map((c) => [c.name, c.name])], a.name || 'default', set('name'))];
    case 'reset': return [target()];
    case 'say': return [h('span', { class: 'full' }, withListen(txt(a.text, set('text'), { placeholder: 'English sentence（可用 {變數}）', class: 'w-m' }))), audioIn(E, a.audio, set('audio'), { text: () => a.text, cls: 'w-file' })];
    case 'sound': return [sel(Object.entries(SOUNDS), a.name || 'ding', set('name'))];
    case 'message': return [txt(a.text, set('text'), { placeholder: '要顯示的文字（可用 {變數} 插入數值）', class: 'w-m' })];
    case 'setVar': return [sel([['', '（選變數）'], ...varOpts(E)], a.var, set('var')), '＝', txt(a.value, set('value'), { class: 'w-s' })];
    case 'addVar': return [sel([['', '（選變數）'], ...varOpts(E)], a.var, set('var')), '加', num(a.value, set('value'), { class: 'w-s', placeholder: '1 或 -1' })];
    case 'wait': return [...ms('秒', 1)];
    case 'guideSay': return [
      E.proj.guide?.object ? null : h('span', { class: 'muted' }, '（先到「導覽」分頁選導覽角色）'),
      h('span', { class: 'full' }, withListen(txt(a.text, set('text'), { placeholder: 'English（會唸出來，可用 {變數}）', class: 'w-m' }))),
      h('span', { class: 'full' }, txt(a.zh, set('zh'), { placeholder: '中文字幕（選填）', class: 'w-m' })),
      sel(Object.entries(MOTIONS), a.motion || 'talk', set('motion')),
      sel([['', '（不指東西）'], ...objOpts(E)], a.point, set('point'), { title: '說話時指著哪個物件（物件會發光）' }),
      audioIn(E, a.audio, set('audio'), { text: () => a.text, role: 'guide', cls: 'w-file' })];
    case 'guideIn': case 'guideOut': return [E.proj.guide?.object ? null : h('span', { class: 'muted' }, '（先到「導覽」分頁選導覽角色）')];
    default: return [];
  }
}
export function actionsEditor(E, list, onChange, defaultTarget) {
  const box = h('div', { class: 'acts' });
  const draw = () => {
    box.innerHTML = '';
    list.forEach((a, i) => {
      const line = h('div', { class: 'act' },
        h('span', { class: 'num' }, i + 1),
        sel(Object.entries(ACTIONS), a.do, (v) => { list[i] = { do: v, target: a.target }; onChange(); draw(); }, { class: 'w-kind' }),
        ...actionFields(E, a, onChange, draw),
        chk(a.parallel, (v) => { a.parallel = v || undefined; onChange(); }, '同時'),
        btn('↑', () => { if (i) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; onChange(); draw(); } }, 'icon'),
        btn('✕', () => { list.splice(i, 1); onChange(); draw(); }, 'icon'));
      box.append(line);
    });
    box.append(row(btn('＋ 動作', () => { list.push({ do: 'effect', preset: 'bounce', target: list.at(-1)?.target || defaultTarget }); onChange(); draw(); }, 'add'),
      btn('▶ 試跑這些動作', () => E.tryRun(list), 'small'), btn('↺ 全部回原位', () => E.resetAll(), 'small')));
  };
  draw();
  return box;
}

// ---------- 一條規則 ----------
export function ruleEditor(E, rule, onChange, onDelete) {
  rule.when ??= { event: 'tap' }; rule.if ??= []; rule.do ??= [];
  const box = h('div', { class: 'rule' });
  const draw = () => {
    box.innerHTML = '';
    const w = rule.when;
    let targetSel = null;
    if (w.event === 'tap') targetSel = sel([['', '（選物件／按鈕）'], ...objOpts(E)], w.target, (v) => { w.target = v; onChange(); });
    if (w.event === 'levelStart') targetSel = sel([['', '（選關卡）'], ...levelOpts(E)], w.target, (v) => { w.target = v; onChange(); });
    if (w.event === 'levelDone') targetSel = sel([['', '（任何關卡）'], ...levelOpts(E)], w.target, (v) => { w.target = v; onChange(); }, { title: '蓋完章、回到壁畫後觸發；可加條件「這次過關的星星」說不同的話' });
    if (w.event === 'right' || w.event === 'wrong') targetSel = sel([['', '（任何關卡）'], ...levelOpts(E)], w.target, (v) => { w.target = v; onChange(); }, { title: '只在這一關答對／答錯時；要限定某一步，請把規則加在那一步的「這一步的規則」' });
    if (w.event === 'varChange') targetSel = sel([['', '（選變數）'], ...varOpts(E)], w.target, (v) => { w.target = v; onChange(); });
    box.append(
      h('div', { class: 'rule-head' }, txt(rule.name, (v) => { rule.name = v; onChange(); }, { placeholder: '規則名稱（選填）', class: 'rname' }),
        onDelete ? btn('刪除規則', onDelete, 'danger small') : null),
      h('div', { class: 'clause' }, h('b', { class: 'kw when' }, '當'), sel(Object.entries(EVENTS), w.event, (v) => { rule.when = { event: v }; onChange(); draw(); }), targetSel),
      h('div', { class: 'clause' }, h('b', { class: 'kw if' }, '如果'), rule.if.length ? null : h('span', { class: 'muted' }, '（沒有條件＝一定執行）'), condEditor(E, rule.if, onChange)),
      h('div', { class: 'clause' }, h('b', { class: 'kw do' }, '就'), actionsEditor(E, rule.do, onChange, w.event === 'tap' ? w.target : undefined)));
  };
  draw();
  return box;
}
export function ruleSummary(E, r) {
  const w = r.when || {};
  const t = w.event === 'tap' ? objName(E, E.proj.objById[w.target] || { id: w.target || '?' }) : w.event === 'levelStart' || w.event === 'levelDone' || w.event === 'right' || w.event === 'wrong' ? (w.target ? E.proj.levelById[w.target]?.title?.zh || '?' : '') : (w.target || '');
  return `當 ${EVENTS[w.event] || w.event}${t ? '「' + t + '」' : ''}${r.if?.length ? `，如果 ${r.if.length} 個條件` : ''}，就做 ${r.do?.length || 0} 個動作`;
}

// ---------- 步驟 ----------
export const STEP_TYPES = {
  explore: '點點看', choice: '單選題', wall: '到牆前觀察', drag: '拖拉配對', speak: '朗讀錄音',
  hotspot: '找出熱點', order: '排序', fill: '填空', memory: '記憶翻牌', photo: '拍照任務', scan: '掃描解鎖',
  listenTap: '聽指令快點', guide: '貓站長說話',
  custom: '自訂（規則＋判斷式）',
};
// 可以設定「限時」的步驟類型（跟學生端 app.js 的 TIMED 一致）
export const TIMED_STEPS = new Set(['choice', 'wall', 'drag', 'hotspot', 'order', 'fill', 'memory']);
const lines = (arr) => (arr || []).join('\n');
const unlines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
export function stepEditor(E, s, onChange) {
  const set = (k) => (v) => { s[k] = v; onChange(); };
  const box = h('div', { class: 'step-ed' });
  const draw = () => {
    box.innerHTML = '';
    box.append(field('題目／說明（可用 {變數名稱} 插入數值）', area(s.prompt, set('prompt'))));
    if (s.type === 'explore') box.append(field('要點過的物件', multi(objOpts(E), s.require, set('require'))));
    if (s.type === 'choice' || (s.type === 'wall' && s.input === 'choice')) {
      box.append(field('選項（每行一個）', area((s.options || []).join('\n'), (v) => { s.options = v.split('\n').map((x) => x.trim()).filter(Boolean); onChange(); }, { rows: 3, onblur: draw })),
        field('正確答案', sel([['', '（選一個）'], ...(s.options || []).map((o) => [o, o])], s.answer, set('answer'))));
    }
    if (s.type === 'choice') {
      const L = s.listen || {};
      const setL = (k) => (v) => { s.listen = { ...s.listen, [k]: v || undefined }; if (!s.listen.sound && !s.listen.text) delete s.listen; onChange(); };
      box.append(field('聽力題（選填）：先播聲音或唸一句英文，再作答', row(
        sel([['', '（不播音效）'], ...Object.entries(SOUNDS)], L.sound, setL('sound')),
        withListen(txt(L.text, setL('text'), { placeholder: '或唸這句英文', class: 'w-m' })), audioIn(E, L.audio, setL('audio'), { text: () => L.text }))));
    }
    if (s.type === 'wall') {
      box.prepend(field('回答方式', sel([['number', '輸入數字'], ['choice', '選項'], ['text', '輸入文字']], s.input || 'number', (v) => { s.input = v; onChange(); draw(); })));
      if (s.input !== 'choice') box.append(field('正確答案（空白＝任何答案都算對）', txt(s.answer ?? '', (v) => { s.answer = v === '' ? null : (s.input === 'number' ? Number(v) : v); onChange(); })));
    }
    if (s.type === 'choice' || s.type === 'wall') box.append(row(field('答對時說', txt(s.feedback?.right, (v) => { s.feedback = { ...s.feedback, right: v }; onChange(); })),
      field('答錯時說', txt(s.feedback?.wrong, (v) => { s.feedback = { ...s.feedback, wrong: v }; onChange(); }))));
    if (s.type === 'drag') {
      s.pairs ??= [];
      const list = h('div', { class: 'pairs' });
      s.pairs.forEach((p, i) => list.append(row(sel([['', '（物件）'], ...objOpts(E)], p[0], (v) => { p[0] = v; onChange(); }), '←', txt(p[1], (v) => { p[1] = v; onChange(); }, { placeholder: '英文單字' }),
        btn('✕', () => { s.pairs.splice(i, 1); onChange(); draw(); }, 'icon'))));
      list.append(btn('＋ 配對', () => { s.pairs.push(['', '']); onChange(); draw(); }, 'add'));
      box.append(field('把單字拖到物件上', list));
    }
    if (s.type === 'guide') {
      s.lines = s.lines || [];
      const list = h('div', { class: 'gs-ed' });
      s.lines.forEach((l, i) => {
        const up = (k) => (v) => { l[k] = v; onChange(); };
        list.append(h('div', { class: 'round' },
          h('div', { class: 'round-head' }, h('b', {}, `第 ${i + 1} 句`),
            i > 0 ? btn('↑', () => { [s.lines[i - 1], s.lines[i]] = [s.lines[i], s.lines[i - 1]]; onChange(); draw(); }, 'small') : null,
            btn('✕', () => { s.lines.splice(i, 1); onChange(); draw(); }, 'small danger')),
          field('英文', withListen(txt(l.text, up('text'), { placeholder: 'Welcome to the MRT station!' }))),
          field('中文字幕（選填）', txt(l.zh, up('zh'))),
          row(field('動作', sel(Object.entries(MOTIONS), l.motion || 'talk', up('motion'))),
            field('指著哪個物件（選填）', sel([['', '（不指）'], ...objOpts(E)], l.point, up('point')))),
          field('錄音檔（選填，沒有就用電腦語音）', audioIn(E, l.audio, up('audio'), { text: () => l.text, role: 'guide' }))));
      });
      box.append(field('站長依序說這幾句（說完學生才能按「下一步」）', list),
        row(btn('＋ 一句', () => { s.lines.push({ text: '', zh: '', motion: 'talk' }); onChange(); draw(); }, 'add'),
          btn('▶ 試聽這幾句', () => E.tryRun(s.lines.filter((l) => l.text || l.zh).map((l) => ({ do: 'guideSay', ...l }))), 'small')),
        h('p', { class: 'muted' }, '站長會 3D 跳出來說話；在「站長回到壁畫裡」的關卡，說完、進下一步時會自動回去。上面的「題目／說明」可留空。'));
    }
    if (s.type === 'speak') box.append(field('要唸的句子', withListen(txt(s.text, set('text')))), field('示範錄音檔（選填）', audioIn(E, s.audio, set('audio'), { text: () => s.text })));
    if (s.type === 'hotspot') {
      box.append(field('要找到的物件或熱點', multi(objOpts(E), s.targets, set('targets'))),
        field('完成條件', sel([['all', '全部都找到'], ['any', '找到其中一個']], s.mode || 'all', set('mode'))),
        row(field('全部找到時說', txt(s.feedback?.right, (v) => { s.feedback = { ...s.feedback, right: v }; onChange(); })),
          field('點錯時說', txt(s.feedback?.wrong, (v) => { s.feedback = { ...s.feedback, wrong: v }; onChange(); }))),
        h('p', { class: 'muted' }, '點錯 3 次以上會自動顯示提示。要找的地方不想被看出來，可以在物件分頁新增「隱形熱點」。'));
    }
    if (s.type === 'order') {
      box.append(field('項目（照正確順序，每行一個；學生看到的是打亂的）', area(lines(s.items), (v) => { s.items = unlines(v); onChange(); }, { rows: 4 })));
    }
    if (s.type === 'fill') {
      box.append(field('句子（用 ___ 三個底線表示空格）', txt(s.text, set('text'), { placeholder: 'I go by ___.' })),
        field('正確答案（照空格順序，每行一個）', area(lines(s.answers), (v) => { s.answers = unlines(v); onChange(); })),
        field('字卡（每行一個；空白＝用答案當字卡）', area(lines(s.bank), (v) => { s.bank = unlines(v); onChange(); }, { rows: 3 })));
    }
    if (s.type === 'memory') {
      s.pairs ??= [];
      const list = h('div', { class: 'pairs' });
      s.pairs.forEach((p, i) => list.append(row(sel([['', '（物件圖卡）'], ...objOpts(E, (o) => o.kind === 'image')], p[0], (v) => { p[0] = v; onChange(); }), '↔', txt(p[1], (v) => { p[1] = v; onChange(); }, { placeholder: '英文字卡' }),
        btn('✕', () => { s.pairs.splice(i, 1); onChange(); draw(); }, 'icon'))));
      list.append(btn('＋ 一對牌', () => { s.pairs.push(['', '']); onChange(); draw(); }, 'add'));
      box.append(field('牌組（每對＝一張物件圖卡＋一張英文字卡）', list));
    }
    if (s.type === 'listenTap') {
      s.rounds ??= [];
      box.append(row(
        field('模式', sel([['normal', '一般：唸什麼就點什麼'], ['simon', 'Mikan says：沒說 Mikan says 就不能點']], s.mode || 'normal', (v) => { s.mode = v; onChange(); draw(); })),
        field('每回合幾秒', num(s.seconds ?? 5, set('seconds'), { class: 'w-s' })),
        field('答對幾回合過關', num(s.pass ?? '', set('pass'), { class: 'w-s', placeholder: '6 成' }))),
        row(chk(s.speedUp, (v) => { s.speedUp = v || undefined; onChange(); }, ' 越來越快（每回合少 12%）'),
          chk(s.shuffle !== false, (v) => { s.shuffle = v ? undefined : false; onChange(); }, ' 回合順序打亂'),
          chk(s.showText, (v) => { s.showText = v || undefined; onChange(); }, ' 同時顯示英文字（比較簡單）')));
      const list = h('div', { class: 'rounds' });
      s.rounds.forEach((r, i) => list.append(h('div', { class: 'round' }, h('b', {}, `第 ${i + 1} 回合`),
        withListen(txt(r.text, (v) => { r.text = v; onChange(); }, { placeholder: s.mode === 'simon' ? (r.trap ? 'Tap the bus!（陷阱：沒說 Mikan says）' : 'Mikan says, tap the bus!') : 'Tap the red bus!', class: 'w-m' })),
        r.trap ? h('span', { class: 'muted' }, '（陷阱回合：不要點任何東西）') : sel([['', '（要點哪個）'], ...objOpts(E)], r.target, (v) => { r.target = v; onChange(); }),
        s.mode === 'simon' ? chk(r.trap, (v) => { r.trap = v || undefined; onChange(); draw(); }, ' 陷阱') : null,
        audioIn(E, r.audio, (v) => { r.audio = v; onChange(); }, { text: () => r.text, role: 'guide' }),
        btn('✕', () => { s.rounds.splice(i, 1); onChange(); draw(); }, 'icon'))));
      list.append(btn('＋ 回合', () => { s.rounds.push({ text: '', target: '' }); onChange(); draw(); }, 'add'));
      box.append(field('回合（貓站長唸一句，學生在時間內點對）', list),
        h('p', { class: 'muted' }, s.mode === 'simon' ? '一般回合的句子要用 Mikan says 開頭；勾「陷阱」的回合句子不加 Mikan says，學生要忍住不點，時間到才算對。' : '點錯或時間到都算這回合失敗；答對的回合數達到門檻就過關，沒達到可以再挑戰。'));
    }
    if (TIMED_STEPS.has(s.type)) box.append(field('限時（秒，空白＝不限時；時間到算答錯一次，這一步重來）', num(s.seconds ?? '', (v) => { s.seconds = v === '' || v == null || Number(v) <= 0 ? undefined : Number(v); onChange(); }, { class: 'w-s' })));
    if (s.type === 'photo') box.append(h('p', { class: 'muted' }, '學生按「拍照」會打開 iPad 相機，照片只存在那台 iPad，老師在「集章」裡可以看到。'));
    if (s.type === 'scan') {
      const n = E.proj.entry?.targetCount || 1;
      box.append(field('要掃描的辨識圖', sel(Array.from({ length: n }, (_, i) => [String(i), `第 ${i + 1} 張（scan 資料夾裡第 ${i + 1} 張圖）`]), String(s.target ?? 0), (v) => { s.target = Number(v); onChange(); })),
        h('p', { class: 'muted' }, '辨識圖放在 scan 資料夾，用 npm run targets 編譯成 targets.mind；張數在「專案設定」裡設定。學生端也有「請老師幫忙略過」的備用按鈕。'));
    }
    if (s.type === 'custom') {
      s.rules ??= []; s.done ??= [];
      box.append(field('要發光提示的物件', multi(objOpts(E), s.highlight, set('highlight'))));
      const rb = h('div', { class: 'rules' });
      s.rules.forEach((r, i) => rb.append(ruleEditor(E, r, onChange, () => { s.rules.splice(i, 1); onChange(); draw(); })));
      rb.append(btn('＋ 這一步的規則', () => { s.rules.push({ when: { event: 'tap' }, if: [], do: [] }); onChange(); draw(); }, 'add'));
      box.append(h('h4', {}, '這一步的規則（只在這一步有效）'), rb,
        h('h4', {}, '完成條件（全部成立就完成這一步；也可以用動作「完成這一步」）'), condEditor(E, s.done, onChange));
    }
    box.append(field('提示（選填）', txt(s.hint, set('hint'))));
    // 任何步驟都可以加「這一步的規則」：例如答對時讓大港橋轉動、答錯時猴子大笑
    if (s.type !== 'custom') {
      s.rules ??= [];
      const rb = h('div', { class: 'rules' });
      s.rules.forEach((r, i) => rb.append(ruleEditor(E, r, onChange, () => { s.rules.splice(i, 1); if (!s.rules.length) delete s.rules; onChange(); draw(); })));
      rb.append(btn('＋ 這一步的規則', () => { (s.rules ??= []).push({ when: { event: 'right' }, if: [], do: [] }); onChange(); draw(); }, 'add'));
      const det = h('details', { class: 'step-rules', open: s.rules.length > 0 },
        h('summary', {}, `⚡ 這一步的規則（${s.rules.length} 條，選填）`),
        h('p', { class: 'muted' }, '只在這一步有效。常用：「當 答對時」讓東西動起來、「當 答錯時」讓猴子大笑。'), rb);
      if (!s.rules.length) delete s.rules;
      box.append(det);
    }
  };
  draw();
  return box;
}
