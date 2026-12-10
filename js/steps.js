// 關卡步驟：explore / choice / wall / drag / speak / custom / hotspot / order / fill / memory / photo / scan / listenTap
// 每個步驟把畫面畫進 body，完成時呼叫 ctx.complete()
import { hitTest } from './project.js';
import * as sfx from './sfx.js';
import * as db from './db.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 文字裡的 {變數} 由 app 設定的格式化函式代換；data-tpl 讓變數改變時可以即時更新
let fmt = (t) => String(t ?? '');
export function setFormatter(f) { fmt = f; }
export function refreshTemplates(root = document) {
  root.querySelectorAll('[data-tpl]').forEach((el) => { el.textContent = (el.dataset.icon || '') + fmt(el.dataset.tpl); });
}
const tpl = (text, icon = '', cls = 'prompt', tag = 'p') => `<${tag} class="${cls}" data-tpl="${esc(text)}" data-icon="${esc(icon)}">${esc(icon + fmt(text))}</${tag}>`;
const prompt = (s, icon = '') => tpl(s.prompt, icon);
const hintBtn = (s) => s.hint ? `<button class="link hint-btn">💡 提示</button><p class="hint-text hidden">${esc(fmt(s.hint))}</p>` : '';
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
// 物件縮圖（記憶翻牌、排序用）
function thumb(o, size = 72) {
  const c = document.createElement('canvas'); c.width = c.height = size; c.className = 'thumb-c';
  const g = c.getContext('2d');
  if (o?.kind === 'image' && o._costumes?.default) {
    const src = o._costumes.default, k = Math.min(size / src.nw, size / src.nh);
    g.drawImage(src.canvas, (size - src.nw * k) / 2, (size - src.nh * k) / 2, src.nw * k, src.nh * k);
  } else { g.fillStyle = '#f08a24'; g.beginPath(); g.arc(size / 2, size / 2, size / 3, 0, 7); g.fill(); }
  return c;
}

// 答錯：音效＋通知 app（扣星星、連擊歸零、「答錯時」規則、答錯太多次導覽角色出來提示）
const oops = (ctx) => { sfx.buzz(); ctx.miss?.(); };
// 答對：音效＋通知 app（連擊、得分飄字、「答對時」規則）
const good = (ctx) => { sfx.ding(); ctx.right?.(); };

function wireHint(body) {
  body.querySelector('.hint-btn')?.addEventListener('click', () => body.querySelector('.hint-text').classList.remove('hidden'));
}
function feedback(body, ok, s) {
  const f = body.querySelector('.feedback');
  if (!f) return;
  f.textContent = fmt(ok ? (s.feedback?.right || '答對了！') : (s.feedback?.wrong || '再試一次！'));
  f.className = 'feedback ' + (ok ? 'right' : 'wrong');
}

export const STEPS = {
  // 聽指令快點：每回合唸一句英文，限時內點對壁畫上的東西；Mikan says 模式有「陷阱回合」（沒說 Mikan says，不能點）
  listenTap(s, body, ctx) {
    const all = (s.rounds || []).filter((r) => r.text?.trim() && (r.trap || r.target));
    if (!all.length) { body.innerHTML = prompt(s) + '<p class="msg small">（這一步還沒有設定回合）</p>'; ctx.complete(); return; }
    const base = Math.max(1.5, Number(s.seconds) || 5);
    const pass = Math.min(all.length, Math.max(1, Number(s.pass) || Math.ceil(all.length * 0.6)));
    let rounds, i, score, results, live = false, timer = 0, r = null;
    const stop = () => { clearTimeout(timer); live = false; };
    ctx.cleanup = stop;
    ctx.exclusive = true;
    const draw = (msg = '', cls = '') => {
      body.innerHTML = prompt(s, '👂 ') + (s.mode === 'simon' ? '<p class="lt-rule">🐱 Mikan says 模式：貓站長有說「Mikan says」才可以點！</p>' : '') +
        `<div class="lt-top"><b>第 ${Math.min(i + 1, rounds.length)} / ${rounds.length} 回合</b><span>過關要答對 ${pass} 回合</span></div>` +
        `<div class="timebar lt-bar"><i></i></div>` +
        `<div class="lt-dots">${rounds.map((_, k) => `<i class="${results[k] === true ? 'ok' : results[k] === false ? 'no' : k === i ? 'now' : ''}"></i>`).join('')}</div>` +
        `<p class="lt-say">${r && (s.showText || !live) ? esc(fmt(r.text)) : live ? '🔊 仔細聽！' : ''}</p>` +
        (live ? '<button class="btn listen-btn lt-again">🔊 再聽一次</button>' : '') +
        `<p class="feedback ${cls}">${esc(msg)}</p>`;
      body.querySelector('.lt-again')?.addEventListener('click', () => r && ctx.say(fmt(r.text), r.audio));
    };
    const start = () => { rounds = s.shuffle === false ? [...all] : shuffle(all); i = -1; score = 0; results = []; next(); };
    const next = () => {
      i++;
      if (i >= rounds.length) return finish();
      r = rounds[i]; live = true; draw();
      ctx.say(fmt(r.text), r.audio);
      const sec = s.speedUp ? Math.max(1.5, base * (1 - 0.12 * i)) : base;
      const bar = body.querySelector('.lt-bar i');
      bar.style.transition = 'none'; bar.style.width = '100%'; void bar.offsetWidth;
      bar.style.transition = `width ${sec}s linear`; bar.style.width = '0%';
      timer = setTimeout(() => (r.trap ? win("Good! Mikan didn't say.") : lose("Time's up! 時間到！")), sec * 1000);
    };
    const win = (msg = 'Great!') => {
      stop(); score++; results[i] = true; sfx.ding(); ctx.right?.();
      const o = ctx.proj.objById[r.target]; if (o && !r.trap) ctx.mural.effect(o, 'bounce');
      draw(msg, 'right'); timer = setTimeout(next, 1000);
    };
    const lose = (msg) => {
      stop(); results[i] = false; sfx.buzz(); ctx.miss?.({ quiet: true });
      if (r.target && !r.trap) ctx.mural.highlight([r.target]);
      draw(msg, 'wrong'); timer = setTimeout(() => { ctx.mural.highlight([]); next(); }, 1500);
    };
    const finish = () => {
      r = null; draw();
      if (score >= pass) { feedback(body, true, { feedback: { right: `通過！答對 ${score} / ${rounds.length} 回合` } }); ctx.complete(); }
      else {
        feedback(body, false, { feedback: { wrong: `答對 ${score} / ${rounds.length} 回合，再挑戰一次！` } });
        const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = '🔁 再挑戰一次';
        b.onclick = start; body.appendChild(b);
      }
    };
    ctx.onObjectTap = (o) => {
      if (!live) return;
      if (r.trap) lose("Oops! Mikan didn't say! 沒說 Mikan says 不能點");
      else if (o.id === r.target) win();
      else lose(`不是這個喔！`);
    };
    start();
  },


  // 在數位壁畫上點點看
  explore(s, body, ctx) {
    const need = s.require || [];
    const seen = new Set();
    const draw = () => {
      body.innerHTML = prompt(s, '👆 ') + `<ul class="checks">${need.map((id) => {
        const o = ctx.proj.objById[id];
        return `<li class="${seen.has(id) ? 'on' : ''}">${seen.has(id) ? '✅' : '⬜'} ${esc(o?.label?.zh)} <i>${esc(o?.label?.en)}</i></li>`;
      }).join('')}</ul>` + hintBtn(s);
      wireHint(body);
    };
    draw();
    ctx.mural.highlight(need);
    ctx.onObjectTap = (o) => {
      if (!need.includes(o.id) || seen.has(o.id)) return;
      seen.add(o.id); draw();
      ctx.mural.highlight(need.filter((id) => !seen.has(id)));
      if (seen.size === need.length) { ctx.mural.highlight([]); ctx.complete(); }
    };
    if (!need.length) ctx.complete();
  },

  // 單選題
  choice(s, body, ctx) {
    // 聽力題：listen = { sound: 'bell' } 播音效，或 { text: 'It is fast.' } 唸英文；一開始自動播一次
    const listen = s.listen && (s.listen.sound || s.listen.text) ? s.listen : null;
    const play = () => (listen.sound ? sfx[listen.sound]?.() : ctx.say(fmt(listen.text), listen.audio));
    body.innerHTML = prompt(s, listen ? '👂 ' : '✏️ ') + (listen ? '<button class="btn listen-btn">🔊 再聽一次</button>' : '') + `<div class="options">${s.options.map((o) =>
      `<button class="btn opt">${esc(o)}</button>`).join('')}</div><p class="feedback"></p>` + hintBtn(s);
    wireHint(body);
    if (listen) { body.querySelector('.listen-btn').addEventListener('click', play); setTimeout(play, 500); }
    body.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => {
      const ok = b.textContent === String(s.answer);
      feedback(body, ok, s);
      if (ok) { b.classList.add('right'); good(ctx); body.querySelectorAll('.opt').forEach((x) => (x.disabled = true)); ctx.complete(); }
      else { b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong'); oops(ctx); }
    }));
  },

  // 走到真實壁畫前觀察，回來回答
  wall(s, body, ctx) {
    const head = `<div class="wall-badge">🧱 走到壁畫前觀察</div>` + prompt(s);
    const check = (val) => {
      const ok = s.answer == null ? String(val).trim() !== '' : String(val).trim().toLowerCase() === String(s.answer).toLowerCase();
      feedback(body, ok, s);
      if (ok) { good(ctx); ctx.complete(); ctx.saveAnswer?.(val); } else oops(ctx);
      return ok;
    };
    if (s.input === 'choice') {
      body.innerHTML = head + `<div class="options">${s.options.map((o) => `<button class="btn opt">${esc(o)}</button>`).join('')}</div><p class="feedback"></p>` + hintBtn(s);
      body.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => {
        if (check(b.textContent)) { b.classList.add('right'); body.querySelectorAll('.opt').forEach((x) => (x.disabled = true)); }
        else { b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong'); }
      }));
    } else if (s.input === 'number') {
      body.innerHTML = head + `<div class="numpad"><output class="num">&nbsp;</output>
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, '✓'].map((k) => `<button class="btn key" data-k="${k}">${k}</button>`).join('')}
        </div><p class="feedback"></p>` + hintBtn(s);
      let v = '';
      const out = body.querySelector('.num');
      body.querySelectorAll('.key').forEach((b) => b.addEventListener('click', () => {
        const k = b.dataset.k;
        if (k === '⌫') v = v.slice(0, -1);
        else if (k === '✓') { if (v && check(v)) body.querySelectorAll('.key').forEach((x) => (x.disabled = true)); return; }
        else if (v.length < 3) v += k;
        out.textContent = v || ' ';
      }));
    } else {
      body.innerHTML = head + `<input class="text-in" autocomplete="off" autocapitalize="none"><button class="btn primary ok-btn">確定</button><p class="feedback"></p>` + hintBtn(s);
      body.querySelector('.ok-btn').addEventListener('click', () => check(body.querySelector('.text-in').value));
    }
    wireHint(body);
    if (s.answer == null) body.insertAdjacentHTML('beforeend', '<p class="msg small">（這題的答案還沒設定，輸入任何答案都會通過）</p>');
  },

  // 把英文單字拖到壁畫上對應的物件
  drag(s, body, ctx) {
    const pairs = s.pairs.map(([id, word]) => ({ id, word, done: false }));
    const words = [...pairs].sort(() => Math.random() - 0.5);
    body.innerHTML = prompt(s, '🖐️ ') + `<div class="chips">${words.map((p) =>
      `<button class="chip" data-word="${esc(p.word)}">${esc(p.word)}</button>`).join('')}</div><p class="feedback"></p>` + hintBtn(s);
    wireHint(body);
    ctx.mural.highlight(pairs.map((p) => p.id));
    body.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('pointerdown', (e) => {
        if (chip.classList.contains('placed')) return;
        e.preventDefault();
        const ghost = chip.cloneNode(true); ghost.classList.add('ghost'); document.body.appendChild(ghost);
        const move = (ev) => { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; };
        move(e); chip.classList.add('dragging');
        const up = (ev) => {
          window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
          ghost.remove(); chip.classList.remove('dragging');
          const w = ctx.mural.toWorld(ev.clientX, ev.clientY);
          const o = hitTest(ctx.proj, w.x, w.y, 14 / ctx.mural.s);
          const p = pairs.find((x) => x.word === chip.dataset.word);
          if (o && o.id === p.id) {
            p.done = true; chip.classList.add('placed'); chip.textContent = `✅ ${p.word}`;
            good(ctx); ctx.say(p.word);
            ctx.mural.highlight(pairs.filter((x) => !x.done).map((x) => x.id));
            feedback(body, true, { feedback: { right: `${ctx.proj.objById[o.id].label.zh} = ${p.word}` } });
            if (pairs.every((x) => x.done)) { ctx.mural.highlight([]); ctx.complete(); }
          } else if (o) {
            oops(ctx); feedback(body, false, s);
          }
        };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      });
    });
  },

  // 自訂步驟：互動全部由這一步的規則決定；完成條件是一組判斷式（全部成立就完成）
  custom(s, body, ctx) {
    body.innerHTML = prompt(s, s.icon || '⭐ ') + '<p class="feedback"></p>' + hintBtn(s);
    wireHint(body);
    if (s.highlight?.length) ctx.mural.highlight(s.highlight);
    const done = s.done || [];
    ctx.onChange = () => {
      if (done.length && ctx.rt.check(done)) { ctx.mural.highlight([]); ctx.complete(); }
    };
    ctx.onChange();
  },

  // 找出熱點：在數位壁畫上點出指定的物件或熱點（點錯會提示）
  hotspot(s, body, ctx) {
    const targets = s.targets || [], need = s.mode === 'any' ? 1 : targets.length;
    const found = new Set(); let miss = 0;
    const draw = () => {
      body.innerHTML = prompt(s, '🔍 ') + `<p class="count">找到 <b>${found.size}</b> / ${need}</p><p class="feedback"></p>` + hintBtn(s);
      wireHint(body);
    };
    draw();
    const wrong = () => {
      miss++; oops(ctx);
      const f = body.querySelector('.feedback'); f.className = 'feedback wrong'; f.textContent = fmt(s.feedback?.wrong || '不是這裡，再找找看！');
      if (s.hint && miss >= 3) body.querySelector('.hint-text')?.classList.remove('hidden');
    };
    ctx.onObjectTap = (o) => {
      if (!targets.includes(o.id)) return wrong();
      if (found.has(o.id)) return;
      found.add(o.id); o.el.classList.add('found'); good(ctx); ctx.mural.effect(o, 'pulse');
      draw();
      if (found.size >= need) { const f = body.querySelector('.feedback'); f.className = 'feedback right'; f.textContent = fmt(s.feedback?.right || '全部找到了！'); ctx.complete(); }
    };
    ctx.onEmptyTap = wrong;
    ctx.cleanup = () => targets.forEach((id) => ctx.proj.objById[id]?.el.classList.remove('found'));
  },

  // 排序：依序點選，排成正確的順序（items 的原本順序就是答案）
  order(s, body, ctx) {
    const items = (s.items || []).map((v, i) => ({ v, i }));
    let pool = shuffle(items), placed = [];
    if (pool.length > 1 && pool.every((x, k) => x.v === items[k].v)) pool.reverse();
    const label = (x) => (s.objects ? (ctx.proj.objById[x.v]?.label?.en || ctx.proj.objById[x.v]?.label?.zh || x.v) : x.v);
    const chip = (x, where) => {
      const b = document.createElement('button'); b.className = 'chip order-chip';
      if (s.objects) b.append(thumb(ctx.proj.objById[x.v], 44));
      b.append(document.createTextNode(fmt(label(x))));
      b.onclick = () => {
        if (where === 'pool') { pool = pool.filter((y) => y !== x); placed.push(x); }
        else { placed = placed.filter((y) => y !== x); pool.push(x); }
        draw(); check();
      };
      return b;
    };
    const draw = () => {
      body.innerHTML = prompt(s, '🔢 ') + '<div class="slots"></div><div class="chips pool"></div><p class="feedback"></p>' + hintBtn(s);
      const slots = body.querySelector('.slots');
      items.forEach((_, k) => {
        const d = document.createElement('div'); d.className = 'slot'; d.dataset.n = k + 1;
        if (placed[k]) d.append(chip(placed[k], 'slot')); slots.append(d);
      });
      pool.forEach((x) => body.querySelector('.pool').append(chip(x, 'pool')));
      wireHint(body);
    };
    const check = () => {
      if (placed.length < items.length) return;
      if (placed.every((x, k) => x.v === items[k].v)) { feedback(body, true, s); good(ctx); body.querySelectorAll('.chip').forEach((b) => (b.disabled = true)); ctx.complete(); }
      else {
        oops(ctx); feedback(body, false, s);
        body.querySelectorAll('.slot').forEach((d, k) => d.classList.toggle('bad', placed[k]?.v !== items[k].v));
      }
    };
    draw();
  },

  // 填空：句子裡的 ___ 用字卡填入（沒給字卡就用答案加干擾選項）
  fill(s, body, ctx) {
    const parts = String(fmt(s.text || '')).split(/_{3,}/);
    const answers = s.answers || [];
    const bank = shuffle([...new Set([...(s.bank?.length ? s.bank : answers), ...(s.distractors || [])])]);
    const filled = new Array(parts.length - 1).fill(null);
    const draw = () => {
      const sent = parts.map((t, k) => esc(t) + (k < filled.length
        ? `<button class="blank ${filled[k] ? 'on' : ''}" data-k="${k}">${filled[k] ? esc(filled[k]) : '&nbsp;'}</button>` : '')).join('');
      body.innerHTML = prompt(s, '✍️ ') + `<p class="sentence">${sent}</p><div class="chips">${bank.map((w) =>
        `<button class="chip" ${filled.includes(w) && answers.filter((a) => a === w).length <= filled.filter((f) => f === w).length ? 'disabled' : ''}>${esc(w)}</button>`).join('')}</div><p class="feedback"></p>` + hintBtn(s);
      wireHint(body);
      body.querySelectorAll('.blank').forEach((b) => (b.onclick = () => { filled[b.dataset.k] = null; draw(); }));
      body.querySelectorAll('.chip').forEach((b) => (b.onclick = () => {
        const k = filled.indexOf(null); if (k < 0) return;
        filled[k] = b.textContent; draw(); check();
      }));
    };
    const check = () => {
      if (filled.includes(null)) return;
      const bad = filled.map((w, k) => String(w).toLowerCase() !== String(answers[k] ?? '').toLowerCase());
      if (!bad.some(Boolean)) {
        body.querySelectorAll('.chip').forEach((b) => (b.disabled = true));
        body.querySelectorAll('.blank').forEach((b) => { b.disabled = true; b.classList.add('ok'); });
        feedback(body, true, s); good(ctx); ctx.say(parts.map((t, k) => t + (filled[k] || '')).join('')); ctx.complete();
      } else {
        oops(ctx);
        setTimeout(() => { bad.forEach((b, k) => { if (b) filled[k] = null; }); draw(); feedback(body, false, s); }, 600);
        body.querySelectorAll('.blank').forEach((b, k) => b.classList.toggle('bad', bad[k]));
      }
    };
    if (!filled.length) { body.innerHTML = prompt(s) + '<p class="msg small">（這題的句子裡沒有 ___ 空格）</p>'; ctx.complete(); return; }
    draw();
  },

  // 記憶翻牌：物件圖卡和英文字卡配成對
  memory(s, body, ctx) {
    const pairs = (s.pairs || []).filter((p) => p[0] && p[1]);
    const cards = shuffle(pairs.flatMap(([id, word], k) => [{ k, kind: 'img', id }, { k, kind: 'word', word }]));
    let open = [], done = 0, lock = false, tries = 0;
    body.innerHTML = prompt(s, '🃏 ') + `<p class="count">翻了 <b>0</b> 次</p><div class="memory" style="--cols:${cards.length > 8 ? 4 : cards.length > 6 ? 4 : 3}"></div><p class="feedback"></p>` + hintBtn(s);
    wireHint(body);
    const grid = body.querySelector('.memory');
    for (const c of cards) {
      const b = document.createElement('button'); b.className = 'mcard'; b.dataset.k = c.k; b.dataset.kind = c.kind;
      const face = document.createElement('div'); face.className = 'face';
      if (c.kind === 'img') face.append(thumb(ctx.proj.objById[c.id], 64)); else face.textContent = c.word;
      b.append(face, Object.assign(document.createElement('div'), { className: 'back', textContent: '?' }));
      b.onclick = () => {
        if (lock || b.classList.contains('up')) return;
        b.classList.add('up'); open.push([c, b]);
        if (c.kind === 'word') ctx.say(c.word);
        if (open.length < 2) return;
        tries++; body.querySelector('.count b').textContent = tries;
        const [[c1, b1], [c2, b2]] = open; open = [];
        if (c1.k === c2.k && c1.kind !== c2.kind) {
          b1.classList.add('matched'); b2.classList.add('matched'); good(ctx); done++;
          if (done === pairs.length) { feedback(body, true, s); ctx.complete(); }
        } else { lock = true; setTimeout(() => { b1.classList.remove('up'); b2.classList.remove('up'); lock = false; }, 900); }
      };
      grid.append(b);
    }
    if (!pairs.length) ctx.complete();
  },

  // 拍照任務：到牆前拍下指定的細節，照片存在這台 iPad
  photo(s, body, ctx) {
    const key = ctx.recKey + ':photo';
    body.innerHTML = `<div class="wall-badge">🧱 走到壁畫前拍照</div>` + prompt(s) +
      `<label class="btn primary camera-btn">📷 拍照<input type="file" accept="image/*" capture="environment" hidden></label>
       <img class="photo-preview hidden" alt="拍好的照片"><p class="msg small">照片只存在這台 iPad，老師可以在「集章」裡看到。</p>` + hintBtn(s);
    wireHint(body);
    const img = body.querySelector('.photo-preview'), input = body.querySelector('input');
    const showBlob = (b) => { img.src = URL.createObjectURL(b); img.classList.remove('hidden'); body.querySelector('.camera-btn').firstChild.textContent = '📷 重拍'; };
    db.getRec(key).then((b) => { if (b) { showBlob(b); ctx.complete(); } });
    input.onchange = async () => {
      const f = input.files[0]; if (!f) return;
      const b = await shrinkPhoto(f);
      await db.setRec(key, b); showBlob(b); sfx.ding(); ctx.complete();
    };
  },

  // 貓站長說話：站長（3D）跳出來，依序說完這幾句，說完才能按「下一步」
  // 這一關設定成「站長回到壁畫裡」時，離開這一步會自動回去
  guide(s, body, ctx) {
    const lines = (s.lines || []).filter((l) => l.text || l.zh);
    body.innerHTML = (s.prompt ? prompt(s, '🐱 ') : '') +
      `<ol class="gs-lines">${lines.map((l) => `<li><b>${esc(fmt(l.text || ''))}</b>${l.zh ? `<span>${esc(fmt(l.zh))}</span>` : ''}</li>`).join('')}</ol>
       <button class="btn small gs-replay hidden">🔁 再聽一次</button>`;
    const g = ctx.guide, items = [...body.querySelectorAll('.gs-lines li')], replay = body.querySelector('.gs-replay');
    if (!g?.ok || !lines.length) { items.forEach((li) => li.classList.add('said')); ctx.complete(); return; }
    let run = 0, alive = true;
    const wasHome = g.home;
    const play = async () => {
      const my = ++run; replay.classList.add('hidden');
      g.home = false;                                   // 站長回到壁畫裡的關卡：這一步先跳出來（3D）
      for (let i = 0; i < lines.length; i++) {
        if (!alive || my !== run) return;
        items.forEach((li, k) => { li.classList.toggle('now', k === i); li.classList.toggle('said', k < i); });
        const l = lines[i];
        await g.say({ text: fmt(l.text || ''), zh: fmt(l.zh || ''), motion: l.motion, point: l.point, audio: l.audio });
      }
      if (!alive || my !== run) return;
      items.forEach((li) => { li.classList.remove('now'); li.classList.add('said'); });
      replay.classList.remove('hidden'); ctx.complete();
    };
    replay.onclick = play;
    ctx.cleanup = () => { alive = false; run++; if (wasHome || ctx.level?.guideHome) g.setHome(true); };
    play();
  },

  // 掃描解鎖：到壁畫前掃描指定的地方，掃到才算完成
  scan(s, body, ctx) {
    body.innerHTML = `<div class="wall-badge">🧱 走到壁畫前掃描</div>` + prompt(s, '📷 ') +
      `<button class="btn primary scan-btn">📷 開始掃描</button><p class="feedback"></p>` + hintBtn(s) +
      `<button class="link small skip-scan">掃描有問題？請老師幫忙略過</button>`;
    wireHint(body);
    const done = () => { feedback(body, true, s); sfx.stamp(); body.querySelector('.scan-btn').disabled = true; ctx.complete(); };
    body.querySelector('.scan-btn').onclick = async () => {
      try { await ctx.scan(Number(s.target ?? 0)); done(); }
      catch (e) { if (e?.message) { const f = body.querySelector('.feedback'); f.className = 'feedback wrong'; f.textContent = e.message; } }
    };
    body.querySelector('.skip-scan').onclick = async () => { if (await ctx.confirm('確定要略過這一步的掃描嗎？')) done(); };
  },

  // 跟著唸並錄音
  speak(s, body, ctx) {
    body.innerHTML = prompt(s, '🎙️ ') + `<p class="say big">${esc(fmt(s.text))}</p>
      <div class="row"><button class="btn listen">🔊 聽一次</button><button class="btn rec">● 錄音</button><button class="btn play" disabled>▶ 播放</button></div>
      <p class="msg small rec-msg">錄音只存在這台 iPad。</p>`;
    const key = ctx.recKey;
    let rec, stream, chunks = [], blob, timer;
    const recBtn = body.querySelector('.rec'), playBtn = body.querySelector('.play'), msg = body.querySelector('.rec-msg');
    db.getRec(key).then((b) => { if (b) { blob = b; playBtn.disabled = false; ctx.complete(); } });
    body.querySelector('.listen').addEventListener('click', () => ctx.say(fmt(s.text), s.audio));
    const stop = () => { clearTimeout(timer); if (rec?.state === 'recording') rec.stop(); recBtn.classList.remove('on'); recBtn.textContent = '● 錄音'; };
    ctx.cleanup = stop;
    recBtn.addEventListener('click', async () => {
      if (rec?.state === 'recording') return stop();
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const type = ['audio/mp4', 'audio/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t));
        rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined); chunks = [];
        rec.ondataavailable = (e) => chunks.push(e.data);
        rec.onstop = async () => {
          blob = new Blob(chunks, { type: rec.mimeType }); await db.setRec(key, blob);
          stream.getTracks().forEach((t) => t.stop());
          playBtn.disabled = false; msg.textContent = '✅ 錄好了，可以播放確認。'; ctx.complete();
        };
        rec.start(); recBtn.classList.add('on'); recBtn.textContent = '■ 停止'; msg.textContent = '錄音中…（最多 10 秒）';
        timer = setTimeout(stop, 10000);
      } catch (e) {
        msg.textContent = '無法使用麥克風（' + (e.message || e) + '），請大聲唸給組員聽就好。'; ctx.complete();
      }
    });
    playBtn.addEventListener('click', () => blob && new Audio(URL.createObjectURL(blob)).play());
  },
};

// 照片縮到長邊 1280 像素，避免 iPad 空間被塞滿
async function shrinkPhoto(file, max = 1280) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || file), 'image/jpeg', 0.82));
  } catch { return file; }
}
