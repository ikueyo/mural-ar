// 使用kokoro生成語音：在背景執行 Kokoro（不卡住編輯器畫面），把英文句子變成 mp3
// 模型第一次會從 Hugging Face 下載（約 90MB），之後瀏覽器會留著，不用再下載
import { KokoroTTS } from '../vendor/kokoro.web.js';
import { Mp3Encoder } from '../vendor/lamejs.js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let tts = null, loading = null;

function load(progress) {
  // q8 + WebAssembly：檔案最小、每台電腦都能跑；句子很短，速度足夠
  loading ||= KokoroTTS.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback: progress })
    .then((m) => (tts = m)).catch((e) => { loading = null; throw e; });
  return loading;
}

function toMp3(samples, rate) {
  const enc = new Mp3Encoder(1, rate, 64);                 // 單聲道 64kbps：一句約 10～30KB
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) { const s = Math.max(-1, Math.min(1, samples[i])); pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) { const b = enc.encodeBuffer(pcm.subarray(i, i + 1152)); if (b.length) parts.push(b); }
  const end = enc.flush(); if (end.length) parts.push(end);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'load') {
      await load((p) => self.postMessage({ id, progress: p }));
      self.postMessage({ id, ok: true });
    } else if (type === 'synth') {
      await load((p) => self.postMessage({ id, progress: p }));
      const a = await tts.generate(data.text, { voice: data.voice, speed: data.speed });
      const mp3 = toMp3(a.audio, a.sampling_rate);
      self.postMessage({ id, ok: true, mp3, seconds: a.audio.length / a.sampling_rate }, [mp3.buffer]);
    }
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
