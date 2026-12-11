// 使用 ElevenLabs 生成語音（編輯器用）：把英文句子送到 ElevenLabs，拿回 mp3
// 金鑰只放在這個畫面的記憶體：不存進專案、不存進瀏覽器，重新整理就要重貼
const API = 'https://api.elevenlabs.io/v1';
let KEY = '';
export const elevenKey = { get: () => KEY, set: (v) => { KEY = String(v || '').trim(); }, has: () => !!KEY };

// 還沒連線時先列出幾個內建聲音（連線後換成帳號裡全部的聲音，包含「我的聲音」）
export const ELEVEN_VOICES_DEFAULT = [
  { id: 'cgSgspJ2msm6clMCkdW9', label: 'Jessica（女，美式，年輕活潑）' },
  { id: 'FGY2WhTYpPnrIDTdsKH5', label: 'Laura（女，美式，年輕）' },
  { id: 'pFZP5JQG7iQjIQuC4Bku', label: 'Lily（女，英式，溫暖）' },
  { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah（女，美式）' },
  { id: 'bIHbv24MWmeRgasZH58o', label: 'Will（男，美式，年輕）' },
  { id: 'IKne3meq5aSn9XLyUdCD', label: 'Charlie（男，澳洲）' },
];
export const ELEVEN_MODELS_DEFAULT = [
  ['eleven_v4', 'Eleven v4（最新，有表情，可加語氣標籤）'],
  ['eleven_v3', 'Eleven v3（有表情，可加語氣標籤）'],
  ['eleven_multilingual_v2', 'Multilingual v2（穩定，可調語速）'],
  ['eleven_flash_v2_5', 'Flash v2.5（速度快，可調語速）'],
];
// v3／v4 系列看得懂 [excited] 這種語氣標籤；語氣標籤只送去產生語音，不會出現在學生畫面上
export const hasTags = (model) => /^eleven_v[34]/.test(model || '');
export const ELEVEN_TAGS = [
  ['', '（不加）'], ['[excited]', '興奮'], ['[cheerfully]', '開朗'], ['[happy]', '開心'],
  ['[curious]', '好奇'], ['[warmly]', '溫柔'], ['[playfully]', '調皮'], ['[whispers]', '小聲說'],
];
// 穩定度：越低越有表情，但偶爾會唸得怪
export const ELEVEN_STABILITY = [['0', '很有表情'], ['0.5', '自然'], ['1', '穩定']];

const GENDER = { female: '女', male: '男', neutral: '中性' };
const ACCENT = { american: '美式', british: '英式', australian: '澳洲', irish: '愛爾蘭', 'english-swedish': '英式' };
const MINE = new Set(['generated', 'cloned', 'professional']);

function friendly(status, body) {
  const d = body?.detail || {}, s = d.status || '', m = d.message || (typeof body?.detail === 'string' ? body.detail : '') || '';
  if (s === 'quota_exceeded') return '這個月的額度用完了（或超過這把金鑰設定的上限）';
  if (s === 'missing_permissions') return '金鑰沒有開需要的權限：請在 ElevenLabs 建金鑰時打開「Text to Speech」和「Voices（讀取）」';
  if (s === 'detected_unusual_activity') return 'ElevenLabs 判定免費帳號有異常使用（用 VPN／代理伺服器時常發生），免費額度被暫停';
  if (s === 'voice_not_found' || status === 404) return '找不到這個聲音，請重新選一個（或確認聲音 ID）';
  if (s === 'invalid_api_key' || status === 401) return '金鑰不對（或已經被停用）';
  if (status === 429) return '同時送出太多句，請等一下再試';
  if (status === 422 || status === 400) return '設定不被接受：' + (m || '請換一個模型或聲音試試');
  return `ElevenLabs 回應錯誤（${status}）` + (m ? '：' + m : '');
}
async function call(path, init = {}) {
  if (!KEY) throw new Error('還沒有貼上 ElevenLabs 金鑰');
  const go = globalThis.__mqElevenMock || fetch;   // 自動化測試可以換掉真正的連線
  let r;
  try { r = await go(API + path, { ...init, headers: { 'xi-api-key': KEY, ...(init.headers || {}) } }); }
  catch { throw new Error('連不到 ElevenLabs，請確認網路'); }
  if (!r.ok) { let b = null; try { b = await r.json(); } catch {} throw new Error(friendly(r.status, b)); }
  return r;
}

// 帳號裡的聲音（我的聲音排前面）
export async function elevenVoices() {
  const j = await (await call('/voices')).json();
  const out = (j.voices || []).map((v) => {
    const L = v.labels || {}, mine = MINE.has(v.category);
    const bits = [GENDER[L.gender] || L.gender, ACCENT[L.accent] || L.accent, L.age, L.description || L.descriptive].filter(Boolean);
    return { id: v.voice_id, mine, label: `${mine ? '⭐ ' : ''}${v.name}${bits.length ? `（${bits.join('，')}）` : ''}` };
  });
  return out.sort((a, b) => (b.mine - a.mine) || a.label.localeCompare(b.label));
}
// 能產生語音、而且會說英文的模型
export async function elevenModels() {
  const j = await (await call('/models')).json();
  const known = Object.fromEntries(ELEVEN_MODELS_DEFAULT);
  return (Array.isArray(j) ? j : []).filter((m) => m.can_do_text_to_speech && (!m.languages?.length || m.languages.some((l) => l.language_id === 'en')))
    .map((m) => [m.model_id, known[m.model_id] || m.name || m.model_id]);
}
// 實際送出的文字：v3／v4 才加語氣標籤
export function elevenText(text, { model, tag = '' }) { return hasTags(model) && tag ? `${tag} ${text}` : text; }
export function elevenBody(text, { model, tag = '', stability = 0.5, speed = 1 }) {
  const st = Number(stability);
  const voice_settings = hasTags(model)
    ? { stability: Number.isFinite(st) ? st : 0.5 }
    : { stability: Number.isFinite(st) ? Math.min(0.9, Math.max(0.2, st)) : 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: Number(speed) || 1 };
  return { text: elevenText(text, { model, tag }), model_id: model, voice_settings };
}
export async function elevenSynth(text, opts) {
  if (!opts.voiceId) throw new Error('還沒有選聲音');
  const r = await call(`/text-to-speech/${encodeURIComponent(opts.voiceId)}?output_format=mp3_44100_64`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' }, body: JSON.stringify(elevenBody(text, opts)),
  });
  const b = await r.blob();
  if (!b.size) throw new Error('ElevenLabs 沒有回傳聲音');
  return new Blob([b], { type: 'audio/mpeg' });
}
