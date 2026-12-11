// 使用 Azure 語音（編輯器用）：用微軟官方的瀏覽器語音元件，把英文句子變成 mp3
// 金鑰只放在這個畫面的記憶體裡：不寫進專案、不存進瀏覽器，重新整理或關掉就消失
let KEY = '';
export const azureKey = { get: () => KEY, set: (v) => { KEY = String(v || '').trim(); }, has: () => !!KEY };
export const AZURE_REGIONS = [
  ['eastasia', '東亞（香港）'], ['southeastasia', '東南亞（新加坡）'], ['japaneast', '日本東部'], ['japanwest', '日本西部'],
  ['koreacentral', '南韓中部'], ['eastus', '美國東部'], ['eastus2', '美國東部 2'], ['westus', '美國西部'], ['westus2', '美國西部 2'],
  ['centralus', '美國中部'], ['westeurope', '西歐'], ['northeurope', '北歐'], ['australiaeast', '澳洲東部'], ['centralindia', '印度中部'],
];
// 區域不是秘密，記在這台電腦的瀏覽器，下次不用重選
export const azureRegion = {
  get: () => { try { return localStorage.getItem('mq-azure-region') || 'eastasia'; } catch { return 'eastasia'; } },
  set: (v) => { try { localStorage.setItem('mq-azure-region', v); } catch {} },
};
// 還沒載入聲音清單前先用這幾個（兒童聲、有情緒的聲音）
export const AZURE_VOICES_DEFAULT = [
  { name: 'en-US-AnaNeural', label: 'Ana（美式，女童）', styles: [] },
  { name: 'en-GB-MaisieNeural', label: 'Maisie（英式，女童）', styles: [] },
  { name: 'en-US-JennyNeural', label: 'Jenny（美式，女）', styles: ['cheerful', 'excited', 'friendly', 'hopeful'] },
  { name: 'en-US-AriaNeural', label: 'Aria（美式，女）', styles: ['cheerful', 'excited', 'friendly', 'hopeful'] },
  { name: 'en-US-SaraNeural', label: 'Sara（美式，年輕女生）', styles: ['cheerful', 'excited', 'friendly', 'hopeful'] },
  { name: 'en-US-JaneNeural', label: 'Jane（美式，女）', styles: ['cheerful', 'excited', 'friendly', 'hopeful'] },
  { name: 'en-US-GuyNeural', label: 'Guy（美式，男）', styles: ['cheerful', 'excited', 'friendly', 'hopeful'] },
  { name: 'en-US-JasonNeural', label: 'Jason（美式，男）', styles: ['cheerful', 'excited', 'friendly', 'hopeful'] },
  { name: 'en-US-TonyNeural', label: 'Tony（美式，男）', styles: ['cheerful', 'excited', 'friendly', 'hopeful'] },
];
const CHILD = /AnaNeural|MaisieNeural/;
export const STYLE_ZH = { cheerful: '開心', excited: '興奮', friendly: '友善', hopeful: '充滿希望', chat: '聊天', whispering: '悄悄話', shouting: '大喊', empathetic: '同理', gentle: '溫柔', sad: '難過', angry: '生氣', terrified: '害怕', unfriendly: '冷淡', 'narration-relaxed': '輕鬆旁白', 'customerservice': '客服' };

let sdkP = null;
function loadSdk() {
  if (globalThis.__mqAzureMock) return Promise.resolve(globalThis.__mqAzureMock);   // 自動化測試用
  sdkP ||= new Promise((resolve, reject) => {
    if (window.SpeechSDK) return resolve(window.SpeechSDK);
    const s = document.createElement('script');
    s.src = new URL('../vendor/azure-speech-sdk.min.js', import.meta.url).href;
    s.onload = () => (window.SpeechSDK ? resolve(window.SpeechSDK) : reject(new Error('Azure 語音元件沒有載入')));
    s.onerror = () => { sdkP = null; reject(new Error('Azure 語音元件載入失敗')); };
    document.head.append(s);
  });
  return sdkP;
}
function config(S) {
  if (!KEY) throw new Error('還沒有貼上 Azure 金鑰');
  const c = S.SpeechConfig.fromSubscription(KEY, azureRegion.get());
  c.speechSynthesisOutputFormat = S.SpeechSynthesisOutputFormat.Audio24Khz48KBitRateMonoMp3;
  return c;
}
function friendly(msg) {
  const m = String(msg || '');
  if (/401|Unauthorized|authentication|1006|invalid subscription|Forbidden|403/i.test(m)) return '金鑰或區域不對（請確認金鑰是這個區域的語音服務）';
  if (/429|quota|Too many|throttl/i.test(m)) return '用量太快或本月免費額度已用完，稍等再試';
  if (/network|websocket|Unable to contact|ENOTFOUND|connection|Failed to fetch/i.test(m)) return '連不到 Azure，請確認網路';
  return m || '不明原因';
}
// 連線並取得英文聲音清單（也順便測試金鑰和區域對不對）
export async function azureVoices() {
  const S = await loadSdk();
  const syn = new S.SpeechSynthesizer(config(S), null);
  try {
    const r = await syn.getVoicesAsync('');
    if (r.reason !== S.ResultReason.VoicesListRetrieved) throw new Error(friendly(r.errorDetails));
    return r.voices.filter((v) => /^en-(US|GB)$/.test(v.locale) && !/:/.test(v.shortName)).map((v) => ({
      name: v.shortName, styles: (v.styleList || []).filter(Boolean),
      label: `${v.localName || v.shortName}（${v.locale === 'en-GB' ? '英式' : '美式'}，${CHILD.test(v.shortName) ? (v.gender === 2 ? '男童' : '女童') : v.gender === 2 ? '男' : v.gender === 1 ? '女' : '中性'}）${(v.styleList || []).filter(Boolean).length ? ' 有情緒' : ''}`,
    })).sort((a, b) => (CHILD.test(b.name) - CHILD.test(a.name)) || (b.styles.length > 0) - (a.styles.length > 0) || a.label.localeCompare(b.label));
  } catch (e) { throw new Error(friendly(e.message || e)); }
  finally { syn.close(); }
}
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function azureSsml(text, { voice, style = '', rate = '+0%', pitch = '+0%' }) {
  const lang = /^en-GB/.test(voice) ? 'en-GB' : 'en-US';
  let body = `<prosody rate="${xml(rate)}" pitch="${xml(pitch)}">${xml(text)}</prosody>`;
  if (style) body = `<mstts:express-as style="${xml(style)}">${body}</mstts:express-as>`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${lang}"><voice name="${xml(voice)}">${body}</voice></speak>`;
}
export async function azureSynth(text, opts) {
  const S = await loadSdk();
  const syn = new S.SpeechSynthesizer(config(S), null);
  try {
    const result = await new Promise((res, rej) => syn.speakSsmlAsync(azureSsml(text, opts), res, rej));
    if (result.reason !== S.ResultReason.SynthesizingAudioCompleted) {
      const d = S.CancellationDetails?.fromResult ? S.CancellationDetails.fromResult(result) : null;
      throw new Error(friendly(d?.errorDetails || result.errorDetails));
    }
    return new Blob([result.audioData], { type: 'audio/mpeg' });
  } catch (e) { throw new Error(friendly(e.message || e)); }
  finally { syn.close(); }
}
