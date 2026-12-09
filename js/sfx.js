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

// 汽車喇叭「叭叭」
export function honk() { [0, 0.32].forEach((t) => { tone(392, t, 0.22, 'square', 0.12); tone(494, t, 0.22, 'square', 0.1); }); }

// 高鐵呼嘯而過：濾波雜訊由弱變強再變弱
export function whoosh() {
  const c = unlockAudio(), len = c.sampleRate * 1.6, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const n = c.createBufferSource(); n.buffer = buf;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
  bp.frequency.setValueAtTime(400, c.currentTime); bp.frequency.exponentialRampToValueAtTime(2200, c.currentTime + 0.8); bp.frequency.exponentialRampToValueAtTime(500, c.currentTime + 1.6);
  const g = c.createGain(); g.gain.setValueAtTime(0.001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.6, c.currentTime + 0.75); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 1.6);
  n.connect(bp).connect(g).connect(c.destination); n.start();
}
export function ding() { tone(880, 0, 0.25, 'sine', 0.3); tone(1320, 0.12, 0.5, 'sine', 0.3); }
export function buzz() { tone(160, 0, 0.3, 'square', 0.12); }
// 連擊：往上的三連音；倒數：滴答；時間到：下降的兩聲
export function combo() { [784, 988, 1319].forEach((f, i) => tone(f, i * 0.07, 0.18, 'triangle', 0.22)); }
export function tick() { tone(1000, 0, 0.05, 'square', 0.08); }
export function timeUp() { tone(440, 0, 0.18, 'sawtooth', 0.12); tone(330, 0.18, 0.3, 'sawtooth', 0.12); }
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

// 導覽角色跳出畫面的「咻～啵」
export function pop() {
  const c = unlockAudio(), o = c.createOscillator(), g = c.createGain();
  o.type = "sine"; o.frequency.setValueAtTime(320, c.currentTime); o.frequency.exponentialRampToValueAtTime(1400, c.currentTime + 0.32);
  g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.22, c.currentTime + 0.05); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.4);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.45);
  tone(1568, 0.36, 0.25, "triangle", 0.18);
}
// 跳出前的「蓄力」：快速上升的閃亮音
export function charge() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.07, 0.18, 'triangle', 0.12)); }
export function popBack() { tone(1200, 0, 0.12, "triangle", 0.15); tone(700, 0.1, 0.25, "sine", 0.15); }

// 說完才 resolve（給導覽角色等待用）；沒有語音或語音沒反應時，用文字長度估計
export function sayAsync(text, src, { rate = 0.85 } = {}) {
  const guess = 600 + String(text || "").length * 70;
  speechSynthesis.cancel();
  try { voiceNode?.stop(); } catch {}
  const buf = voiceBufs[src];
  if (buf) {
    const c = unlockAudio();
    voiceNode = c.createBufferSource(); voiceNode.buffer = buf; voiceNode.connect(c.destination);
    const n = voiceNode;
    return new Promise((ok) => { n.onended = ok; n.start(); setTimeout(ok, buf.duration * 1000 + 500); });
  }
  if (!("speechSynthesis" in window)) return new Promise((ok) => setTimeout(ok, guess));
  return new Promise((ok) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US"; u.rate = rate;
    const v = speechSynthesis.getVoices().find((v) => v.lang === "en-US" && v.localService);
    if (v) u.voice = v;
    let started = false, done = false;
    const end = () => { if (!done) { done = true; ok(); } };
    u.onstart = () => (started = true); u.onend = end; u.onerror = end;
    speechSynthesis.speak(u);
    setTimeout(() => { if (!started) end(); }, 1500);       // 沒有語音引擎（或被擋）時不要卡住
    setTimeout(end, guess * 3 + 4000);
  });
}
export function stopSpeech() { speechSynthesis.cancel(); try { voiceNode?.stop(); } catch {} }
