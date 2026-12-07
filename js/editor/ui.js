// 編輯器用的小工具：建立 DOM、表單欄位
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
export const field = (label, ...input) => h('label', { class: 'field' }, h('span', {}, label), ...input);
export const row = (...kids) => h('div', { class: 'frow' }, ...kids);

export function sel(options, value, onChange, props = {}) {
  const s = h('select', props, ...options.map(([v, t]) => h('option', { value: v ?? '' }, t)));
  s.value = value ?? '';
  s.addEventListener('change', () => onChange(s.value));
  return s;
}
export function txt(value, onChange, props = {}) {
  const i = h('input', { type: 'text', value: value ?? '', ...props });
  i.addEventListener('input', () => onChange(i.value));
  return i;
}
export function area(value, onChange, props = {}) {
  const i = h('textarea', { rows: 2, ...props }); i.value = value ?? '';
  i.addEventListener('input', () => onChange(i.value));
  return i;
}
export function num(value, onChange, props = {}) {
  const i = h('input', { type: 'number', value: value ?? '', step: 'any', ...props });
  i.addEventListener('input', () => onChange(i.value === '' ? undefined : Number(i.value)));
  return i;
}
export function chk(checked, onChange, label = '') {
  const i = h('input', { type: 'checkbox', checked: !!checked });
  i.addEventListener('change', () => onChange(i.checked));
  return h('label', { class: 'chk' }, i, label);
}
export function btn(text, onClick, cls = '') { return h('button', { class: 'ebtn ' + cls, onclick: onClick, type: 'button' }, text); }
export function multi(options, values, onChange) {      // 勾選清單
  const set = new Set(values || []);
  return h('div', { class: 'multi' }, ...options.map(([v, t]) => chk(set.has(v), (on) => {
    on ? set.add(v) : set.delete(v); onChange([...set]);
  }, t)));
}
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
