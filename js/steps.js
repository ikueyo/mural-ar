// 五種關卡步驟：explore / choice / wall / drag / speak
// 每個步驟把畫面畫進 body，完成時呼叫 ctx.complete()
import { hitTest } from './project.js';
import * as sfx from './sfx.js';
import * as db from './db.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const prompt = (s, icon = '') => `<p class="prompt">${icon}${esc(s.prompt)}</p>`;
const hintBtn = (s) => s.hint ? `<button class="link hint-btn">💡 提示</button><p class="hint-text hidden">${esc(s.hint)}</p>` : '';

function wireHint(body) {
  body.querySelector('.hint-btn')?.addEventListener('click', () => body.querySelector('.hint-text').classList.remove('hidden'));
}
function feedback(body, ok, s) {
  const f = body.querySelector('.feedback');
  if (!f) return;
  f.textContent = ok ? (s.feedback?.right || '答對了！') : (s.feedback?.wrong || '再試一次！');
  f.className = 'feedback ' + (ok ? 'right' : 'wrong');
}

export const STEPS = {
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
    body.innerHTML = prompt(s, '✏️ ') + `<div class="options">${s.options.map((o) =>
      `<button class="btn opt">${esc(o)}</button>`).join('')}</div><p class="feedback"></p>` + hintBtn(s);
    wireHint(body);
    body.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => {
      const ok = b.textContent === String(s.answer);
      feedback(body, ok, s);
      if (ok) { b.classList.add('right'); sfx.ding(); body.querySelectorAll('.opt').forEach((x) => (x.disabled = true)); ctx.complete(); }
      else { b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong'); sfx.buzz(); }
    }));
  },

  // 走到真實壁畫前觀察，回來回答
  wall(s, body, ctx) {
    const head = `<div class="wall-badge">🧱 走到壁畫前觀察</div>` + prompt(s);
    const check = (val) => {
      const ok = s.answer == null ? String(val).trim() !== '' : String(val).trim().toLowerCase() === String(s.answer).toLowerCase();
      feedback(body, ok, s);
      if (ok) { sfx.ding(); ctx.complete(); ctx.saveAnswer?.(val); } else sfx.buzz();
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
            sfx.ding(); ctx.say(p.word);
            ctx.mural.highlight(pairs.filter((x) => !x.done).map((x) => x.id));
            feedback(body, true, { feedback: { right: `${ctx.proj.objById[o.id].label.zh} = ${p.word}` } });
            if (pairs.every((x) => x.done)) { ctx.mural.highlight([]); ctx.complete(); }
          } else if (o) {
            sfx.buzz(); feedback(body, false, s);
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

  // 跟著唸並錄音
  speak(s, body, ctx) {
    body.innerHTML = prompt(s, '🎙️ ') + `<p class="say big">${esc(s.text)}</p>
      <div class="row"><button class="btn listen">🔊 聽一次</button><button class="btn rec">● 錄音</button><button class="btn play" disabled>▶ 播放</button></div>
      <p class="msg small rec-msg">錄音只存在這台 iPad。</p>`;
    const key = ctx.recKey;
    let rec, stream, chunks = [], blob, timer;
    const recBtn = body.querySelector('.rec'), playBtn = body.querySelector('.play'), msg = body.querySelector('.rec-msg');
    db.getRec(key).then((b) => { if (b) { blob = b; playBtn.disabled = false; ctx.complete(); } });
    body.querySelector('.listen').addEventListener('click', () => ctx.say(s.text, s.audio));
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
