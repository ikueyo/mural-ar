// 互動規則引擎：「當（事件）＋如果（條件全部成立）＋就（依序做動作）」
// 規則可放在 project.rules（整面壁畫隨時有效）或某個步驟的 rules（只在那一步有效）
import * as sfx from './sfx.js';

export const EVENTS = {
  tap: '點擊物件／按鈕',
  enter: '進入壁畫時',
  levelStart: '開始某一關時',
  stepStart: '這一步開始時',
  varChange: '變數改變時',
  right: '答對時',
  wrong: '答錯時',
  levelDone: '過關時',
};
export const OPS = { '==': '等於', '!=': '不等於', '>': '大於', '>=': '大於等於', '<': '小於', '<=': '小於等於' };
export const COND_KINDS = { var: '變數', visible: '物件顯示狀態', taps: '物件被點次數', costume: '物件目前造型', stars: '這次過關的星星', levelsDone: '已完成的關卡數' };
export const ACTIONS = {
  move: '移動到', moveBy: '往某方向移動', path: '沿路徑移動',
  hide: '消失', show: '出現', toggle: '切換顯示', effect: '特效動作', anim: '播放去背動畫', stopAnim: '停止去背動畫',
  costume: '換造型', reset: '回到原位',
  say: '說英文', sound: '音效', message: '跳出訊息',
  guideSay: '導覽角色說話', guideIn: '導覽角色跳出來', guideOut: '導覽角色回壁畫',
  setVar: '設定變數', addVar: '變數加減', wait: '等待', completeStep: '完成這一步',
};
export const SOUNDS = { ding: '叮（答對）', buzz: '嗶（答錯）', bell: '鈴鈴（輕軌）', chime: '叮咚（車站）', honk: '叭叭（汽車喇叭）', whoosh: '咻～（高鐵經過）', roar: '吼聲', stamp: '蓋章' };

function compare(a, op, b) {
  const na = Number(a), nb = Number(b);
  const num = !Number.isNaN(na) && !Number.isNaN(nb) && a !== '' && b !== '' && typeof a !== 'boolean';
  const x = num ? na : String(a), y = num ? nb : String(b);
  switch (op) {
    case '==': return x == y; case '!=': return x != y;
    case '>': return x > y; case '>=': return x >= y; case '<': return x < y; case '<=': return x <= y;
  }
  return false;
}

export class Runtime {
  constructor(proj, mural, hooks = {}) {
    this.proj = proj; this.mural = mural; this.hooks = hooks;
    this.vars = {}; this.taps = {}; this.stepRules = [];
    this.resetVars();
  }
  resetVars() {
    this.vars = Object.fromEntries((this.proj.variables || []).map((v) => [v.name, v.initial ?? 0]));
    this.taps = {};
  }
  setStepRules(rules) { this.stepRules = rules || []; }
  // 文字裡的 {變數名稱} 換成目前的值
  fmt(text) {
    return String(text ?? '').replace(/\{([^{}]+)\}/g, (m, k) => (k in this.vars ? String(this.vars[k]) : m));
  }

  // 舊格式 onTap 轉成規則（相容 v0）
  legacyRules() {
    return this.proj.objects.filter((o) => o.onTap?.length).map((o) => ({
      when: { event: 'tap', target: o.id },
      do: o.onTap.map((a) => a.do === 'animate' ? (a.preset === 'drive' ? { do: 'path', target: o.id, points: a.path, ms: a.ms, parallel: true }
        : { do: 'effect', target: o.id, preset: a.preset === 'bounce' || a.preset === 'roar' || a.preset === 'glow' || a.preset === 'spin' || a.preset === 'wiggle' ? a.preset : 'bounce', parallel: true })
        : a.do === 'card' ? { do: 'message', text: a.text || o.label?.zh } : a),
    }));
  }
  rules() { return [...this.legacyRules(), ...(this.proj.rules || []), ...this.stepRules]; }
  hasRule(event, target) { return this.rules().some((r) => r.when?.event === event && r.when.target === target); }

  check(conds = []) {
    return conds.every((c) => {
      const o = this.proj.objById[c.target];
      if (c.kind === 'var') return compare(this.vars[c.var], c.op || '==', c.value);
      if (c.kind === 'visible') return !!o && (o.visible !== false) === (c.value !== false && c.value !== 'false');
      if (c.kind === 'taps') return compare(this.taps[c.target] || 0, c.op || '>=', c.value);
      if (c.kind === 'costume') return !!o && (o.costume || 'default') === c.value;
      if (c.kind === 'stars') return compare(this.facts?.stars ?? 0, c.op || '>=', c.value);
      if (c.kind === 'levelsDone') return compare(this.facts?.levelsDone ?? 0, c.op || '>=', c.value);
      return true;
    });
  }

  // 事件發生
  async dispatch(event, target) {
    if (event === 'tap') this.taps[target] = (this.taps[target] || 0) + 1;
    const hits = this.rules().filter((r) => r.when?.event === event && (r.when.target == null || r.when.target === '' || r.when.target === target));
    const runs = hits.filter((r) => this.check(r.if)).map((r) => this.run(r.do || []));
    this.hooks.onChange?.();
    await Promise.all(runs);
  }

  // 依序執行動作；parallel = true 的動作不用等它做完就接著做下一個
  async run(actions) {
    for (const a of actions) {
      const p = this.exec(a).catch((e) => console.warn('動作失敗', a, e));
      if (!a.parallel) await p;
    }
  }
  async exec(a) {
    const o = this.proj.objById[a.target], m = this.mural;
    const ms = a.ms != null ? Number(a.ms) : undefined;
    switch (a.do) {
      case 'move': if (o) await m.moveTo(o, Number(a.x ?? o.x), Number(a.y ?? o.y), ms ?? 800); break;
      case 'moveBy': if (o) await m.moveTo(o, o.x + Number(a.dx || 0), o.y + Number(a.dy || 0), ms ?? 800); break;
      case 'path': if (o) await m.path(o, a.points || [], ms ?? 2000); break;
      case 'hide': if (o) await m.setVisible(o, false, ms ?? 300); break;
      case 'show': if (o) await m.setVisible(o, true, ms ?? 300); break;
      case 'toggle': if (o) await m.setVisible(o, 'toggle', ms ?? 300); break;
      case 'effect': if (o) await m.effect(o, a.preset || 'bounce', ms); break;
      case 'anim': if (o) await m.playAnim(o, !!a.loop); break;
      case 'stopAnim': if (o) m.stopAnim(o); break;
      case 'costume': if (o) m.setCostume(o, a.name || 'default'); break;
      case 'reset': if (o) m.reset(o); break;
      case 'say': this.hooks.say?.(this.fmt(a.text), a.audio); break;
      case 'sound': sfx[a.name]?.(); break;
      case 'message': this.hooks.message?.(this.fmt(a.text)); break;
      case 'guideIn': await this.hooks.guide?.come(); break;
      case 'guideOut': await this.hooks.guide?.goBack(); break;
      case 'guideSay':
        if (this.hooks.guide?.ok) await this.hooks.guide.say({ ...a, text: this.fmt(a.text), zh: this.fmt(a.zh) });
        else { if (a.text) this.hooks.say?.(this.fmt(a.text), a.audio); if (a.zh || a.text) this.hooks.message?.(this.fmt(a.zh || a.text)); }
        break;
      case 'wait': await new Promise((r) => setTimeout(r, ms ?? 1000)); break;
      case 'setVar': this.setVar(a.var, a.value); break;
      case 'addVar': this.setVar(a.var, Number(this.vars[a.var] || 0) + Number(a.value || 0)); break;
      case 'completeStep': this.hooks.completeStep?.(); break;
    }
    this.hooks.onChange?.();
  }
  setVar(name, value) {
    if (name == null) return;
    const v = value === 'true' ? true : value === 'false' ? false : (value !== '' && !Number.isNaN(Number(value)) ? Number(value) : value);
    if (this.vars[name] === v) return;
    this.vars[name] = v;
    queueMicrotask(() => this.dispatch('varChange', name));
  }
}
