// 音效全部用 Web Audio 即時合成，不需要音檔，離線也能用
let ctx;
export function unlockAudio() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, start, dur, type = 'sine', vol = 0.3) {
  const c = unlockAudio();
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, c.currentTime + start);
  g.gain.linearRampToValueAtTime(vol, c.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + start); o.stop(c.currentTime + start + dur + 0.05);
}

// 車站廣播「叮咚」
export function chime() {
  [659, 523, 392, 523].forEach((f, i) => tone(f, i * 0.32, 0.9, 'sine', 0.25));
}

// 輕軌鈴聲
export function bell() {
  [0, 0.28].forEach((t) => { tone(1318, t, 0.6, 'triangle', 0.25); tone(1760, t, 0.4, 'sine', 0.12); });
}

// 龍虎吼聲：濾波雜訊 + 低頻鋸齒波
export function roar() {
  const c = unlockAudio();
  const len = c.sampleRate * 1.4;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const n = c.createBufferSource(); n.buffer = buf;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass';
  lp.frequency.setValueAtTime(300, c.currentTime);
  lp.frequency.linearRampToValueAtTime(900, c.currentTime + 0.4);
  lp.frequency.linearRampToValueAtTime(200, c.currentTime + 1.4);
  const g = c.createGain();
  g.gain.setValueAtTime(0, c.currentTime);
  g.gain.linearRampToValueAtTime(0.8, c.currentTime + 0.15);
  g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 1.4);
  n.connect(lp).connect(g).connect(c.destination); n.start();
  const o = c.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(90, c.currentTime);
  o.frequency.linearRampToValueAtTime(140, c.currentTime + 0.4);
  o.frequency.linearRampToValueAtTime(60, c.currentTime + 1.3);
  const og = c.createGain();
  og.gain.setValueAtTime(0, c.currentTime);
  og.gain.linearRampToValueAtTime(0.25, c.currentTime + 0.15);
  og.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 1.3);
  o.connect(og).connect(c.destination); o.start(); o.stop(c.currentTime + 1.4);
}

export function ding() { tone(880, 0, 0.25, 'sine', 0.3); tone(1320, 0.12, 0.5, 'sine', 0.3); }
export function buzz() { tone(160, 0, 0.3, 'square', 0.12); }
export function stamp() { tone(120, 0, 0.15, 'square', 0.25); [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.15 + i * 0.09, 0.4, 'triangle', 0.2)); }

// 語音：有錄好的 mp3 就用（解碼成 Web Audio，避開 iOS 自動播放限制）；
// 沒有檔案就用 iPad 內建英文語音（離線可用）
const voiceBufs = {};
export async function preloadVoices(srcs) {
  const c = unlockAudio();
  await Promise.all(srcs.map(async (src) => {
    try {
      const r = await fetch(src);
      if (r.ok) voiceBufs[src] = await c.decodeAudioData(await r.arrayBuffer());
    } catch { /* 沒有音檔 */ }
  }));
}
// iOS 要在使用者點按時先「暖機」一次語音合成
export function primeSpeech() {
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch {}
}
let voiceNode;
export function say(text, src) {
  speechSynthesis.cancel();
  try { voiceNode?.stop(); } catch {}
  const buf = voiceBufs[src];
  if (buf) {
    const c = unlockAudio();
    voiceNode = c.createBufferSource(); voiceNode.buffer = buf;
    voiceNode.connect(c.destination); voiceNode.start();
    return;
  }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.rate = 0.85;
  const v = speechSynthesis.getVoices().find((v) => v.lang === 'en-US' && v.localService);
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
