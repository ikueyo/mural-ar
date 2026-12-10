// 內容檢查：找出會讓學生卡住、或點了沒反應的設定
// 每個問題：{ sev: 'error' | 'warn', where, text, go: { type, id, step? } }
//   error＝學生一定會遇到問題（卡關、點了沒反應）；warn＝可能是故意的，請確認
import { STEP_TYPES } from './forms.js';

const NEEDS_TARGET = new Set(['move', 'moveBy', 'path', 'hide', 'show', 'toggle', 'effect', 'anim', 'stopAnim', 'costume']);

export function checkProject(p, name) {
  const out = [];
  const add = (sev, where, text, go) => out.push({ sev, where, text, go });
  const obj = (id) => !id || !!p.objById[id];
  const objList = (ids) => (ids || []).filter((id) => !p.objById[id]);
  const varNames = new Set((p.variables || []).map((v) => v.name));

  // 規則（整面壁畫的規則、自訂步驟裡的規則共用）
  const checkRule = (r, where, go) => {
    const w = r.when || {};
    if (w.event === 'tap' && !w.target) add('error', where, '「當點擊」還沒選要點的物件', go);
    if ((w.event === 'right' || w.event === 'wrong' || w.event === 'levelStart' || w.event === 'levelDone') && w.target && !p.levelById[w.target]) add('error', where, '限定的關卡已經被刪除', go);
    else if (w.target && !obj(w.target)) add('error', where, `要點的物件已經被刪除（${w.target}）`, go);
    for (const c of r.if || []) {
      if (c.target && !obj(c.target)) add('error', where, `條件裡的物件已經被刪除（${c.target}）`, go);
      if (c.kind === 'var' && c.var && !varNames.has(c.var)) add('error', where, `條件用到不存在的記號「${c.var}」`, go);
    }
    if (!(r.do || []).length) add('warn', where, '還沒有任何動作，觸發了也不會有反應', go);
    for (const a of r.do || []) {
      if (NEEDS_TARGET.has(a.do) && !a.target) add('error', where, `動作「${a.do}」還沒選物件`, go);
      if (a.target && a.target !== 'all' && !obj(a.target)) add('error', where, `動作裡的物件已經被刪除（${a.target}）`, go);
      if (a.point && !obj(a.point)) add('error', where, `導覽角色指向的物件已經被刪除（${a.point}）`, go);
      if ((a.do === 'say' || a.do === 'message') && !a.text?.trim()) add('error', where, '「說英文／跳出訊息」的內容是空的', go);
      if (a.do === 'guideSay' && !a.text?.trim() && !a.zh?.trim()) add('error', where, '導覽角色要說的話是空的', go);
      if (/^guide/.test(a.do || '') && !p.guide?.object) add('error', where, '用到導覽角色，但還沒在「導覽」分頁設定導覽角色', go);
      if ((a.do === 'setVar' || a.do === 'addVar') && a.var && !varNames.has(a.var)) add('error', where, `用到不存在的記號「${a.var}」`, go);
    }
  };

  // 關卡與步驟
  for (const lv of p.levels) {
    const L = `關卡「${lv.title?.zh || lv.id}」`, go = { type: 'level', id: lv.id };
    if (!lv.landmark) add('error', L, '還沒選地標：地圖上找不到這一關', go);
    else if (!p.landmarkById[lv.landmark]) add('error', L, '選的地標已經被刪除', go);
    if (!lv.steps.length) add('error', L, '還沒有任何步驟', go);
    for (const u of lv.unlock || []) if (!p.levelById[u]) add('warn', L, `解鎖條件裡的關卡已經被刪除（${u}）`, go);
    lv.steps.forEach((s, i) => {
      const W = `${L} 第 ${i + 1} 步（${STEP_TYPES[s.type] || s.type}）`, g = { ...go, step: i };
      const missing = (ids, what) => { const m = objList(ids); if (m.length) add('error', W, `${what}裡有已刪除的物件（${m.join('、')}）`, g); };
      if (!s.prompt?.trim() && s.type !== 'custom') add('warn', W, '題目／說明是空的', g);
      const choice = () => {
        if ((s.options || []).length < 2) add('error', W, '選項少於 2 個', g);
        else if (!s.answer) add('error', W, '還沒選正確答案', g);
        else if (!s.options.includes(s.answer)) add('error', W, '正確答案不在選項裡（選項改過了？）', g);
      };
      switch (s.type) {
        case 'explore': if (!(s.require || []).length) add('error', W, '還沒選要點的物件', g); missing(s.require, '要點的物件'); break;
        case 'choice': choice(); break;
        case 'wall':
          if (s.input === 'choice') choice();
          else if (s.answer == null || s.answer === '') add('warn', W, '正確答案是空的：學生回答什麼都算對', g);
          break;
        case 'drag':
          if (!(s.pairs || []).length) add('error', W, '還沒有任何配對', g);
          if ((s.pairs || []).some((x) => !x[0] || !x[1]?.trim())) add('error', W, '有配對沒填完整（物件或單字是空的）', g);
          missing((s.pairs || []).map((x) => x[0]).filter(Boolean), '配對');
          break;
        case 'speak': if (!s.text?.trim()) add('error', W, '要唸的句子是空的', g); break;
        case 'hotspot': if (!(s.targets || []).length) add('error', W, '還沒選要找的物件', g); missing(s.targets, '要找的物件'); break;
        case 'order': if ((s.items || []).length < 2) add('error', W, '排序項目少於 2 個', g); break;
        case 'fill': {
          const blanks = (s.text?.match(/___/g) || []).length;
          if (!blanks) add('error', W, '句子裡沒有空格（用 ___ 三個底線）', g);
          else if ((s.answers || []).length !== blanks) add('error', W, `有 ${blanks} 個空格，但填了 ${(s.answers || []).length} 個答案`, g);
          break;
        }
        case 'memory':
          if ((s.pairs || []).length < 2) add('error', W, '牌組少於 2 對', g);
          if ((s.pairs || []).some((x) => !x[0] || !x[1]?.trim())) add('error', W, '有一對牌沒填完整', g);
          missing((s.pairs || []).map((x) => x[0]).filter(Boolean), '牌組');
          break;
        case 'guide': {
          const ls = (s.lines || []).filter((l) => l.text?.trim() || l.zh?.trim());
          if (!ls.length) add('error', W, '站長還沒有要說的話', g);
          (s.lines || []).forEach((l, k) => { if (l.point && !obj(l.point)) add('error', W, `第 ${k + 1} 句要指的物件已經被刪除（${l.point}）`, g); });
          break;
        }
        case 'listenTap': {
          const rs = s.rounds || [];
          if (!rs.length) add('error', W, '還沒有任何回合', g);
          rs.forEach((r, k) => {
            if (!r.text?.trim()) add('error', W, `第 ${k + 1} 回合沒有要唸的句子`, g);
            if (!r.trap && !r.target) add('error', W, `第 ${k + 1} 回合還沒選要點的東西`, g);
            if (r.target && !obj(r.target)) add('error', W, `第 ${k + 1} 回合要點的物件已經被刪除（${r.target}）`, g);
            if (s.mode === 'simon' && !r.trap && r.text && !/mikan says/i.test(r.text)) add('warn', W, `第 ${k + 1} 回合不是陷阱，但句子沒有 Mikan says`, g);
          });
          if (Number(s.pass) > rs.length) add('error', W, `過關門檻 ${s.pass} 回合，比回合數 ${rs.length} 還多`, g);
          break;
        }
        case 'custom': {
          const finishes = (s.done || []).length || (s.rules || []).some((r) => (r.do || []).some((a) => a.do === 'completeStep'));
          if (!finishes) add('error', W, '沒有完成條件，也沒有「完成這一步」的動作：學生會卡在這一步', g);
          (s.rules || []).forEach((r, k) => checkRule(r, `${W} 的第 ${k + 1} 條規則`, g));
          missing(s.highlight, '發光提示');
          break;
        }
      }
      if (s.type !== 'custom') (s.rules || []).forEach((r, k) => checkRule(r, `${W} 的第 ${k + 1} 條規則`, g));
    });
  }

  // 地標
  for (const lm of p.landmarks) {
    const L = `地標「${lm.name?.zh || lm.id}」`, go = { type: 'landmark', id: lm.id };
    if (!lm.level) add('warn', L, '還沒連到任何關卡：學生點了只會看到說明', go);
    else if (!p.levelById[lm.level]) add('error', L, '連到的關卡已經被刪除', go);
    const m = objList(lm.objects); if (m.length) add('warn', L, `包含的物件已經被刪除（${m.join('、')}）`, go);
  }

  // 整面壁畫的規則
  (p.rules || []).forEach((r, i) => checkRule(r, `規則「${name(r)}」`, { type: 'rule', id: i }));

  // 導覽角色
  if (p.guide?.object && !p.objById[p.guide.object]) add('error', '導覽角色', '當導覽角色的物件已經被刪除', { type: 'guide', id: 0 });
  if (p.guide?.greet && !p.guide.greet.text?.trim() && !p.guide.greet.zh?.trim()) add('warn', '導覽角色', '開場白是空的', { type: 'guide', id: 0 });

  return out.sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'error' ? -1 : 1));
}
