// 使用kokoro生成語音（編輯器用）：把英文句子變成 mp3，存進專案的 audio 資料夾
// 學生的 iPad 只是播放做好的 mp3，跟真人錄音一樣，沒有網路也能播
export const VOICES = [
  ['af_heart', '❤️ Heart（女，美式，最自然）'], ['af_bella', 'Bella（女，美式，活潑）'], ['af_nicole', 'Nicole（女，美式，輕聲）'],
  ['af_sarah', 'Sarah（女，美式）'], ['af_kore', 'Kore（女，美式）'], ['af_aoede', 'Aoede（女，美式）'], ['af_nova', 'Nova（女，美式）'], ['af_sky', 'Sky（女，美式）'],
  ['am_puck', 'Puck（男，美式，調皮）'], ['am_fenrir', 'Fenrir（男，美式）'], ['am_michael', 'Michael（男，美式）'], ['am_echo', 'Echo（男，美式）'],
  ['am_liam', 'Liam（男，美式）'], ['am_santa', 'Santa（男，美式，老爺爺）'],
  ['bf_emma', 'Emma（女，英式）'], ['bf_isabella', 'Isabella（女，英式）'], ['bm_george', 'George（男，英式）'], ['bm_fable', 'Fable（男，英式）'],
];
export const TTS_DEFAULTS = {
  engine: 'kokoro', guideVoice: 'af_bella', guideSpeed: 1, voice: 'af_heart', speed: 0.9, lexicon: '',
  // ElevenLabs：貓站長用年輕活潑的聲音加 [excited]；旁白用溫和的聲音
  elModel: 'eleven_v3', elGuideVoice: 'cgSgspJ2msm6clMCkdW9', elGuideTag: '[excited]', elGuideStability: 0.5, elGuideSpeed: 1,
  elVoice: 'EXAVITQu4vr4xnSDxMaL', elTag: '', elStability: 0.5, elSpeed: 0.95,
};
const ENGINES = ['kokoro', 'eleven'];
// 舊設定（例如已經移除的 Azure）一律退回 Kokoro
export const ttsCfg = (proj) => { const c = { ...TTS_DEFAULTS, ...(proj.tts || {}) }; if (!ENGINES.includes(c.engine)) c.engine = 'kokoro'; return c; };

// 唸法對照：每行「原文 = 唸法」，只影響產生語音，畫面上的字不變
export function applyLexicon(text, lexicon = '') {
  let t = String(text || '').replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim();
  for (const line of String(lexicon).split('\n')) {
    const m = line.match(/^\s*(.+?)\s*=\s*(.+?)\s*$/); if (!m) continue;
    const esc = m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`(^|[^A-Za-z])${esc}(?=$|[^A-Za-z])`, 'gi'), (_, pre) => pre + m[2]);
  }
  return t;
}
// 同一句、同一個聲音、同樣語速 → 同一個檔名（重複的句子不會產生兩次）
// ElevenLabs 產生的檔名是 tts-el-xxxx.mp3（學生端看到這種檔案，會在集章總覽標註出處）
export function ttsPath(text, voice, speed, prefix = 'tts-') {
  let h = 0x811c9dc5; const s = `${voice}|${speed}|${text}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `audio/${prefix}${(h >>> 0).toString(16).padStart(8, '0')}.mp3`;
}

let worker = null, seq = 0; const waiting = new Map();
function call(msg, onProgress) {
  // 測試用：自動化測試可以換掉真正的模型
  if (globalThis.__mqTtsMock) return globalThis.__mqTtsMock(msg, onProgress);
  if (!worker) {
    worker = new Worker(new URL('./tts-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.id); if (!w) return;
      if (data.progress) return w.onProgress?.(data.progress);
      waiting.delete(data.id);
      data.error ? w.reject(new Error(data.error)) : w.resolve(data);
    };
    worker.onerror = (e) => { for (const w of waiting.values()) w.reject(new Error(e.message || '語音模型載入失敗')); waiting.clear(); worker = null; };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject, onProgress }); worker.postMessage({ id, ...msg }); });
}
export const loadTTS = (onProgress) => call({ type: 'load' }, onProgress);
export async function synth(text, voice, speed, onProgress) {
  const r = await call({ type: 'synth', text, voice, speed }, onProgress);
  return new Blob([r.mp3], { type: 'audio/mpeg' });
}

// 專案裡所有「有英文、可以放錄音」的地方。role：guide＝貓站長說的，other＝其他角色／旁白
export function audioSlots(p) {
  const out = [];
  const add = (where, role, obj, textKey = 'text', audioKey = 'audio') => {
    // 有 {變數} 的句子每次唸的不一樣，不能事先產生（播放時用 iPad 的電腦語音）
    if (obj && String(obj[textKey] || '').trim() && !/\{[^}]*\}/.test(obj[textKey])) out.push({ where, role, text: obj[textKey], get audio() { return obj[audioKey]; }, set: (v) => { obj[audioKey] = v; } });
  };
  const rules = (where, list) => (list || []).forEach((r, i) => (r.do || []).forEach((a) => {
    if (a.do === 'guideSay') add(`${where}規則「${r.name || i + 1}」`, 'guide', a);
    if (a.do === 'say') add(`${where}規則「${r.name || i + 1}」`, 'other', a);
  }));
  if (p.guide?.greet) add('導覽：打招呼', 'guide', p.guide.greet);
  rules('', p.rules);
  (p.levels || []).forEach((lv) => (lv.steps || []).forEach((s, i) => {
    const w = `${lv.title?.zh || lv.id} 第 ${i + 1} 步`;
    if (s.type === 'speak') add(w, 'other', s);
    if (s.listen) add(w + ' 聽力', 'other', s.listen);
    (s.rounds || []).forEach((r) => add(w + ' 回合', 'guide', r));
    (s.lines || []).forEach((l) => add(w, 'guide', l));
    rules(w + ' ', s.rules);
  }));
  return out;
}
