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
  const STAND = 0.42;                                  // 手放下來的角度（弧度）
  const PROC_MS = { wave: 1300, point: 1700, cheer: 1300, think: 1900, nod: 1000, spin: 1100, jump: 1100, fall: 900 };
  let proc = { name: 'idle' };
  const play = (motion, loop = false, ms = 0) => {
    const name = clipFor(names, motion, cfg.clips) || (motion === 'idle' ? names[0] : null);
    const next = name && actions[name];
    // 沒有這個骨架動作：改用整隻一起動的程式動作
    proc = !next && motion !== 'idle' ? { name: motion, t0: clock.elapsedTime, dur: (ms || PROC_MS[motion] || 1000) / 1000, loop: loop || motion === 'talk' } : { name: 'idle' };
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
  // Mural Quest 簡易骨架（骨頭名稱 mq_*，靜止時沒有旋轉）：用程式轉動頭、手、身體
  const bones = {};
  model.traverse((o) => { if (o.isBone && /^mq_/.test(o.name)) bones[o.name.slice(3)] = o; });
  const rigged = !!(bones.head && bones.upperarm_L && bones.upperarm_R);
  const S = side > 0 ? 'L' : 'R', O = side > 0 ? 'R' : 'L';   // S：靠對話框那一側的手（指路、揮手用），O：另一隻手
  const sgn = (n) => (n === 'L' ? 1 : -1);                     // 左手（+x）往上舉是 +z 旋轉，右手相反
  const pose = (t) => {
    let rx = 0, ry = side * 0.22, rz = 0, py = 0, sy = 1, sxz = 1;
    if (!hasIdle) { sy += 0.012 * Math.sin(t * 2.4); sxz -= 0.006 * Math.sin(t * 2.4); rz += 0.025 * Math.sin(t * 0.8); }
    let k = proc.t0 != null ? (t - proc.t0) / proc.dur : 0;
    if (proc.loop) k %= 1; else if (k >= 1) { proc = { name: 'idle' }; k = 0; }
    const e = Math.sin(Math.PI * k), en = env(k);
    // 骨頭角度（x：往前／後、y：左右轉、z：側邊舉起）
    const B = { head: [0, 0, 0], spine: [0, 0, 0], hips: [0, 0, 0], leg_L: [0, 0, 0], leg_R: [0, 0, 0], upperarm_L: [0, 0, 0], forearm_L: [0, 0, 0], upperarm_R: [0, 0, 0], forearm_R: [0, 0, 0] };
    // 手正在做動作的程度（0～1）：沒在用的手就放下來，回到自然站姿
    const busy = { L: 0, R: 0 };
    const arm = (n, up, fwd = 0, bend = 0, fbend = 0) => { const g = sgn(n); B['upperarm_' + n][2] += g * up; B['upperarm_' + n][0] -= fwd; B['forearm_' + n][2] += g * bend; B['forearm_' + n][0] -= fbend; };
    if (rigged) {
      // 待機：呼吸、偶爾左右看、手輕輕擺
      B.spine[0] += 0.02 * Math.sin(t * 2.4);
      B.head[1] += 0.3 * Math.pow(Math.sin(t * 0.45), 3); B.head[2] += 0.04 * Math.sin(t * 0.9);
      arm('L', 0.06 * Math.sin(t * 1.3)); arm('R', 0.06 * Math.sin(t * 1.3 + 0.8));
    }
    switch (proc.name) {
      case 'talk':
        py += 0.015 * Math.abs(Math.sin(t * 8));
        if (rigged) { B.head[0] += 0.1 * Math.sin(t * 8); B.head[2] += 0.05 * Math.sin(t * 4); arm(S, 0.25 + 0.15 * Math.sin(t * 4), 0.2, 0.3 * Math.sin(t * 4)); busy[S] = 1; }
        else { rx += 0.03 * Math.sin(t * 8); rz += 0.02 * Math.sin(t * 4); }
        break;
      case 'wave':
        if (rigged) { busy[S] = en; arm(S, 0.75 * en, 0.3 * en, (0.95 + 0.35 * Math.sin(k * Math.PI * 6)) * Math.sqrt(en)); B.head[2] -= sgn(S) * 0.12 * en; rz -= side * 0.04 * en; py += 0.02 * e; }
        else { rz += 0.14 * Math.sin(k * Math.PI * 4) * e; py += 0.03 * e; }
        break;
      case 'point':
        if (rigged) { busy[S] = en; arm(S, 0.85 * en, 0.35 * en, 0.1 * en); B.head[1] += side * 0.35 * en; ry += side * 0.2 * en; }
        else { ry += side * 0.55 * en; rz -= side * 0.08 * en; }
        break;
      case 'cheer':
        py += 0.2 * Math.abs(Math.sin(k * Math.PI * 2));
        if (!rigged) ry += k * Math.PI * 2;                         // 有骨架時正面舉雙手跳，看得比較清楚
        // 雙手舉成 V 字、手肘往上彎、上下揮拳（不要直直舉過頭，肩膀會折到）
        if (rigged) {
          busy.L = busy.R = en; const pump = 0.12 * Math.sin(k * Math.PI * 8) * en;
          arm('L', (0.6 * en) + pump, 0.3 * en, 1.2 * Math.sqrt(en)); arm('R', (0.6 * en) - pump, 0.3 * en, 1.2 * Math.sqrt(en));
          B.head[0] -= 0.1 * en;
        }
        break;
      case 'think':
        if (rigged) { busy[O] = en; arm(O, -0.3 * en, 1.4 * en, 0, 1.3 * en); B.head[2] += sgn(O) * -0.16 * en; B.head[0] += 0.06 * en; ry -= side * 0.15 * en; }
        else { rz += 0.13 * en; ry -= side * 0.3 * en; }
        break;
      case 'nod':
        if (rigged) B.head[0] += 0.28 * Math.max(0, Math.sin(k * Math.PI * 4));
        else rx += 0.16 * Math.max(0, Math.sin(k * Math.PI * 4));
        break;
      case 'spin':                                                   // 跳出／飛回時轉一圈
        ry += (1 - Math.pow(1 - k, 3)) * Math.PI * 2;
        if (rigged) { arm('L', 0.2 * e, 0.15 * e, 0.4 * e); arm('R', 0.2 * e, 0.15 * e, 0.4 * e); B.leg_L[0] += 0.25 * e; B.leg_R[0] -= 0.25 * e; }
        break;
      case 'jump': {                                                 // 跳躍：蹲下蓄力 → 起跳舉手 → 落地壓扁 → 站好
        const crouch = k < 0.22 ? Math.sin((k / 0.22) * Math.PI / 2) : k < 0.3 ? 1 - (k - 0.22) / 0.08 : 0;
        const air = k >= 0.28 && k < 0.72 ? Math.sin(((k - 0.28) / 0.44) * Math.PI) : 0;
        const land = k >= 0.72 && k < 0.9 ? Math.sin(((k - 0.72) / 0.18) * Math.PI) : 0;
        sy -= 0.1 * crouch + 0.08 * land; sxz += 0.06 * crouch + 0.05 * land; py += 0.05 * air;   // 往上跳的位移由畫面元素負責（不會被 3D 畫布切到頭）
        rx += 0.08 * crouch - 0.06 * air;
        if (rigged) {
          busy.L = busy.R = Math.max(crouch, air, land);
          arm('L', -0.2 * crouch + 0.6 * air, -0.4 * crouch + 0.3 * air, 1.1 * Math.sqrt(air)); arm('R', -0.2 * crouch + 0.6 * air, -0.4 * crouch + 0.3 * air, 1.1 * Math.sqrt(air));
          B.leg_L[0] += 0.3 * air; B.leg_R[0] -= 0.15 * air; B.spine[0] += 0.12 * crouch - 0.08 * air; B.head[0] += 0.1 * crouch - 0.12 * air;
        }
        break;
      }
      case 'fall': {                                                 // 落下：從高處掉下來，手腳亂揮，最後落地壓扁
        const f = Math.min(1, k / 0.8), land = k >= 0.8 ? Math.sin(((k - 0.8) / 0.2) * Math.PI) : 0, fe = env(f, 0.15) * (1 - land);
        sy -= 0.12 * land; sxz += 0.08 * land; rx -= 0.1 * fe;
        if (rigged) {
          busy.L = busy.R = Math.max(fe, land);
          arm('L', 0.55 * fe + 0.15 * land, 0.25 * fe, (1.0 + 0.3 * Math.sin(t * 22)) * Math.sqrt(fe)); arm('R', 0.55 * fe + 0.15 * land, 0.25 * fe, (1.0 + 0.3 * Math.sin(t * 22 + 1.3)) * Math.sqrt(fe));
          B.leg_L[0] += 0.35 * Math.sin(t * 18) * fe; B.leg_R[0] -= 0.35 * Math.sin(t * 18) * fe;
          B.head[0] -= 0.18 * fe; B.spine[0] += 0.1 * land;
        }
        break;
      }
    }
    // 自然站姿：沒在做動作的手放下來貼近身體、手肘微彎（模型原本是手張開的 A 字形）
    if (rigged) for (const n of ['L', 'R']) { const r = 1 - Math.min(1, busy[n]); arm(n, -STAND * r, 0.05 * r, 0, 0.18 * r); }
    rig.rotation.set(rx, ry, rz); rig.position.y = py; rig.scale.set(sxz, sy, sxz);
    if (rigged) for (const [n, [x, y, z]] of Object.entries(B)) bones[n]?.rotation.set(x, y, z);
  };

  const clock = new THREE.Clock();
  let raf = 0;
  const loop = () => { raf = requestAnimationFrame(loop); mixer.update(Math.min(clock.getDelta(), 0.05)); pose(clock.elapsedTime); renderer.render(scene, camera); };
  // 先編譯著色器、畫一格：第一次跳出來時才不會卡一下
  fit(1); renderer.compile(scene, camera); renderer.setSize(4, 4, false); pose(0); renderer.render(scene, camera);

  // 點擊判斷：(nx, ny) 是畫布上 0～1 的位置，有點到模型本體才算（透明處讓給後面的壁畫）
  const ray = new THREE.Raycaster(), meshes = []; model.traverse((m) => m.isMesh && meshes.push(m));
  const hit = (nx, ny) => {
    scene.updateMatrixWorld(true);
    for (const m of meshes) { m.boundingSphere = null; m.boundingBox = null; }   // 骨架動過，範圍要重算
    ray.setFromCamera(new THREE.Vector2(nx * 2 - 1, 1 - ny * 2), camera);
    return ray.intersectObjects(meshes, false).length > 0;
  };
  // 預覽用：把動作停在某個進度（0～1）畫一格
  const seek = (motion, k, t = 0) => { proc = motion === 'idle' ? { name: 'idle' } : { name: motion, t0: t - k, dur: 1, loop: false }; pose(t); renderer.render(scene, camera); };
  return {
    hit, seek,
    canvas, names, procedural: !names.length, rigged,
    resize(w, h) { renderer.setSize(Math.round(w), Math.round(h), false); fit(w / h); },
    start() { if (!raf) { clock.getDelta(); loop(); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
    play,
    dispose() { this.stop(); renderer.dispose(); },
  };
}
