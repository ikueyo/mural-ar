// 導覽角色的 3D 版：載入 GLB（含骨架動作），畫在透明背景的 canvas 上
// 動作名稱自動對應：檔案裡的動作名稱含有 idle / talk / wave… 等字就會用上；
// 也可以在 project.guide.clips 手動指定，例如 { "wave": "Armature|Hello" }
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
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1.5, 3, 4); scene.add(sun);

  // 模型統一成 1.8 單位高、腳踩在 y = 0、面向鏡頭
  const model = gltf.scene;
  model.rotation.y = THREE.MathUtils.degToRad(Number(cfg.modelYaw) || 0);
  // precise：骨架模型要用套上骨架後的頂點算範圍，不然會算出超大的框
  const bounds = () => { model.updateMatrixWorld(true); return new THREE.Box3().setFromObject(model, true); };
  let box = bounds(), size = box.getSize(new THREE.Vector3());
  const k = 1.8 / (size.y || 1); model.scale.setScalar(k);
  box = bounds(); const c = box.getCenter(new THREE.Vector3());
  model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
  if (cfg.look === 'toon') model.traverse((m) => {
    if (m.isMesh && m.material) m.material = new THREE.MeshToonMaterial({ map: m.material.map, color: m.material.color, transparent: m.material.transparent });
  });
  scene.add(model);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  const fit = (aspect) => {
    camera.aspect = aspect;
    const vfov = THREE.MathUtils.degToRad(camera.fov), need = Math.max(1.95, 1.95 * (0.9 / aspect));
    const dist = (need / 2) / Math.tan(vfov / 2);
    camera.position.set(0, 0.95, dist); camera.lookAt(0, 0.92, 0); camera.updateProjectionMatrix();
  };

  const mixer = new THREE.AnimationMixer(model);
  const names = gltf.animations.map((a) => a.name);
  const actions = Object.fromEntries(gltf.animations.map((a) => [a.name, mixer.clipAction(a)]));
  let current = null;
  const play = (motion, loop = false) => {
    const name = clipFor(names, motion, cfg.clips) || (motion === 'idle' ? names[0] : null);
    const next = name && actions[name];
    if (!next) { if (motion !== 'idle') play('idle'); return; }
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

  const clock = new THREE.Clock();
  let raf = 0;
  const loop = () => { raf = requestAnimationFrame(loop); mixer.update(Math.min(clock.getDelta(), 0.05)); renderer.render(scene, camera); };
  return {
    canvas, names,
    resize(w, h) { renderer.setSize(Math.round(w), Math.round(h), false); fit(w / h); },
    start() { if (!raf) { clock.getDelta(); loop(); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
    play,
    dispose() { this.stop(); renderer.dispose(); },
  };
}
