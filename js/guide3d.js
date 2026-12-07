// 導覽角色的 3D 版：載入 GLB，畫在透明背景的 canvas 上
// - 有骨架動作：動作名稱含有 idle / talk / wave… 等字就會用上；也可以在 project.guide.clips 手動指定
// - 沒有骨架（例如 Hunyuan3D、Tripo 剛生成的靜態模型）：用「整隻一起動」的程式動作——
//   呼吸、說話時上下點、揮手時左右擺、指向時轉身、歡呼時跳起來轉一圈
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const KEYS = {
  idle: ['idle', 'stand', 'breath', 'wait'],
  talk: ['talk', 'speak', 'chat', 'yes', 'nod'],
  wave: ['wave', 'hello', 'hi', 'greet'],
  point: ['point', 'show', 'punch'],
  cheer: ['cheer', 'jump', 'victory', 'happy', 'clap', 'dance', 'thumb'],
  think: ['think', 'look', 'confus', 'no'],
  nod: ['nod', 'yes', 'agree'],
};

export function clipFor(names, motion, manual = {}) {
  if (manual[motion] && names.includes(manual[motion])) return manual[motion];
  const low = names.map((n) => n.toLowerCase());
  for (const k of KEYS[motion] || [motion]) { const i = low.findIndex((n) => n.includes(k)); if (i >= 0) return names[i]; }
  return null;
}

export async function createModelView(url, cfg = {}) {
  const gltf = await new GLTFLoader().loadAsync(url);
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 2.2), new THREE.AmbientLight(0xffffff, 0.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1.5, 3, 4); scene.add(sun);

  // 模型統一成 1.8 單位高、腳踩在 y = 0、面向鏡頭
  const model = gltf.scene;
  // AI 生成的模型常常沒有法線，補上才會有正常的明暗
  model.traverse((m) => { if (m.isMesh && !m.geometry.attributes.normal) m.geometry.computeVertexNormals(); });
  model.rotation.y = THREE.MathUtils.degToRad(Number(cfg.modelYaw) || 0);
  // precise：骨架模型要用套上骨架後的頂點算範圍，不然會算出超大的框
  const bounds = () => { model.updateMatrixWorld(true); return new THREE.Box3().setFromObject(model, true); };
  let box = bounds(), size = box.getSize(new THREE.Vector3());
  const k = 1.8 / (size.y || 1); model.scale.setScalar(k);
  box = bounds(); const c = box.getCenter(new THREE.Vector3());
  model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
  if (cfg.look === 'toon' || cfg.look === 'flat') model.traverse((m) => {
    if (!m.isMesh || !m.material) return;
    const o = { map: m.material.map, color: m.material.color, transparent: m.material.transparent };
    m.material = cfg.look === 'flat' ? new THREE.MeshBasicMaterial(o) : new THREE.MeshToonMaterial(o);
  });
  // rig：包住模型、以腳底中心為軸，程式動作都套在這一層
  const rig = new THREE.Group(); rig.add(model); scene.add(rig);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  const fit = (aspect) => {
    camera.aspect = aspect;
    const vfov = THREE.MathUtils.degToRad(camera.fov), need = Math.max(2.1, 2.1 * (0.9 / aspect));   // 上方留空間給跳躍
    const dist = (need / 2) / Math.tan(vfov / 2);
    camera.position.set(0, 1.0, dist); camera.lookAt(0, 1.0, 0); camera.updateProjectionMatrix();
  };

  const mixer = new THREE.AnimationMixer(model);
  const names = gltf.animations.map((a) => a.name);
  const actions = Object.fromEntries(gltf.animations.map((a) => [a.name, mixer.clipAction(a)]));
  let current = null;
  const hasIdle = !!(clipFor(names, 'idle', cfg.clips) || names[0]);
  const PROC_MS = { wave: 1300, point: 1700, cheer: 1300, think: 1900, nod: 1000, spin: 1100 };
  let proc = { name: 'idle' };
  const play = (motion, loop = false) => {
    const name = clipFor(names, motion, cfg.clips) || (motion === 'idle' ? names[0] : null);
    const next = name && actions[name];
    // 沒有這個骨架動作：改用整隻一起動的程式動作
    proc = !next && motion !== 'idle' ? { name: motion, t0: clock.elapsedTime, dur: (PROC_MS[motion] || 1000) / 1000, loop: loop || motion === 'talk' } : { name: 'idle' };
    if (!next) { if (motion !== 'idle' && current) play.idleClip(); return; }
    const once = motion !== 'idle' && !loop;
    next.reset(); next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); next.clampWhenFinished = once;
    next.enabled = true; next.setEffectiveWeight(1);
    if (current && current !== next) current.crossFadeTo(next, 0.3, false);
    next.play(); current = next;
    if (once) {
      const onDone = (e) => { if (e.action === next) { mixer.removeEventListener('finished', onDone); if (current === next) play('idle'); } };
      mixer.addEventListener('finished', onDone);
    }
  };
  play.idleClip = () => { const n = clipFor(names, 'idle', cfg.clips) || names[0], a = n && actions[n]; if (a && a !== current) { a.reset().play(); current?.crossFadeTo(a, 0.3, false); current = a; } };

  // 程式動作：每一格算出 rig 的旋轉、位置、縮放
  const side = cfg.dock === 'right' ? -1 : 1;           // 稍微轉向對話框那一側
  const env = (k, a = 0.2) => (k < a ? k / a : k > 1 - a ? (1 - k) / a : 1);   // 淡入、維持、淡出
  const pose = (t) => {
    let rx = 0, ry = side * 0.22, rz = 0, py = 0, sy = 1, sxz = 1;
    if (!hasIdle) { sy += 0.012 * Math.sin(t * 2.4); sxz -= 0.006 * Math.sin(t * 2.4); rz += 0.025 * Math.sin(t * 0.8); }
    let k = proc.t0 != null ? (t - proc.t0) / proc.dur : 0;
    if (proc.loop) k %= 1; else if (k >= 1) { proc = { name: 'idle' }; k = 0; }
    const e = Math.sin(Math.PI * k);
    switch (proc.name) {
      case 'talk': py += 0.015 * Math.abs(Math.sin(t * 8)); rx += 0.03 * Math.sin(t * 8); rz += 0.02 * Math.sin(t * 4); break;
      case 'wave': rz += 0.14 * Math.sin(k * Math.PI * 4) * e; py += 0.03 * e; break;
      case 'point': ry += side * 0.55 * env(k); rz -= side * 0.08 * env(k); break;
      case 'cheer': py += 0.2 * Math.abs(Math.sin(k * Math.PI * 2)); ry += k * Math.PI * 2; break;
      case 'think': rz += 0.13 * env(k); ry -= side * 0.3 * env(k); break;
      case 'nod': rx += 0.16 * Math.max(0, Math.sin(k * Math.PI * 4)); break;
      case 'spin': ry += (1 - Math.pow(1 - k, 3)) * Math.PI * 2; break;            // 跳出／飛回時轉一圈
    }
    rig.rotation.set(rx, ry, rz); rig.position.y = py; rig.scale.set(sxz, sy, sxz);
  };

  const clock = new THREE.Clock();
  let raf = 0;
  const loop = () => { raf = requestAnimationFrame(loop); mixer.update(Math.min(clock.getDelta(), 0.05)); pose(clock.elapsedTime); renderer.render(scene, camera); };
  // 先編譯著色器、畫一格：第一次跳出來時才不會卡一下
  fit(1); renderer.compile(scene, camera); renderer.setSize(4, 4, false); pose(0); renderer.render(scene, camera);

  return {
    canvas, names, procedural: !names.length,
    resize(w, h) { renderer.setSize(Math.round(w), Math.round(h), false); fit(w / h); },
    start() { if (!raf) { clock.getDelta(); loop(); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
    play,
    dispose() { this.stop(); renderer.dispose(); },
  };
}
