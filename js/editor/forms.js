// 編輯器右側的屬性表單：規則（當／如果／就）、步驟、關卡、地標、物件
import { h, field, row, sel, txt, area, num, chk, btn, multi } from './ui.js';
import { EVENTS, OPS, COND_KINDS, ACTIONS, SOUNDS } from '../runtime.js';
import { EFFECTS, IDLE_NAMES } from '../mural.js';

const objName = (o) => `${o.label?.zh || o.id}${o.kind === 'button' ? '（按鈕）' : ''}`;
const objOpts = (E, filter = () => true) => E.proj.objects.filter(filter).map((o) => [o.id, objName(o)]);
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
    case 'say': return [txt(a.text, set('text'), { placeholder: 'English sentence', class: 'w-m' }), txt(a.audio, set('audio'), { placeholder: '錄音檔（選填）audio/xx.mp3', class: 'w-m' })];
    case 'sound': return [sel(Object.entries(SOUNDS), a.name || 'ding', set('name'))];
    case 'message': return [txt(a.text, set('text'), { placeholder: '要顯示的文字', class: 'w-m' })];
    case 'setVar': return [sel([['', '（選變數）'], ...varOpts(E)], a.var, set('var')), '＝', txt(a.value, set('value'), { class: 'w-s' })];
    case 'addVar': return [sel([['', '（選變數）'], ...varOpts(E)], a.var, set('var')), '加', num(a.value, set('value'), { class: 'w-s', placeholder: '1 或 -1' })];
    case 'wait': return [...ms('秒', 1)];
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
  const t = w.event === 'tap' ? objName(E.proj.objById[w.target] || { id: w.target || '?' }) : w.event === 'levelStart' ? (E.proj.levelById[w.target]?.title?.zh || '?') : (w.target || '');
  return `當 ${EVENTS[w.event] || w.event}${t ? '「' + t + '」' : ''}${r.if?.length ? `，如果 ${r.if.length} 個條件` : ''}，就做 ${r.do?.length || 0} 個動作`;
}

// ---------- 步驟 ----------
export const STEP_TYPES = { explore: '點點看', choice: '單選題', wall: '到牆前觀察', drag: '拖拉配對', speak: '朗讀錄音', custom: '自訂（規則＋判斷式）' };
export function stepEditor(E, s, onChange) {
  const set = (k) => (v) => { s[k] = v; onChange(); };
  const box = h('div', { class: 'step-ed' });
  const draw = () => {
    box.innerHTML = '';
    box.append(field('題目／說明', area(s.prompt, set('prompt'))));
    if (s.type === 'explore') box.append(field('要點過的物件', multi(objOpts(E), s.require, set('require'))));
    if (s.type === 'choice' || (s.type === 'wall' && s.input === 'choice')) {
      box.append(field('選項（每行一個）', area((s.options || []).join('\n'), (v) => { s.options = v.split('\n').map((x) => x.trim()).filter(Boolean); onChange(); }, { rows: 3, onblur: draw })),
        field('正確答案', sel([['', '（選一個）'], ...(s.options || []).map((o) => [o, o])], s.answer, set('answer'))));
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
    if (s.type === 'speak') box.append(field('要唸的句子', txt(s.text, set('text'))), field('示範錄音檔（選填）', txt(s.audio, set('audio'), { placeholder: 'audio/xx.mp3' })));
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
  };
  draw();
  return box;
}
