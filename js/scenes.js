// 每個地標的 2.5D 動畫。座標：辨識圖寬 = 1、高 = aspect，原點在圖中心
import * as THREE from 'three';
import * as sfx from './sfx.js';

const loader = new THREE.TextureLoader();
const L = 'assets/layers/';
const DUR = 5; // 動畫秒數

function tex(name) {
  const t = loader.load(L + name);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function plane(texName, w, h, seg = 1, opts = {}) {
  const m = new THREE.MeshBasicMaterial({ map: tex(texName), transparent: true, depthWrite: false, side: THREE.DoubleSide, ...opts });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h, seg, Math.max(1, seg >> 3)), m);
}
// 把裁切圖的相對座標 (u,v) 轉成錨點座標
const uv2xy = (u, v, a) => [u - 0.5, (0.5 - v) * a];

const ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
const bump = (t, a, b) => ease((t - a) / 0.5) * (1 - ease((t - b) / 0.5)); // a 到 b 之間為 1，前後平滑

function textSprite(text, color = '#ffcc00') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  g.font = '900 110px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 16; g.strokeStyle = '#1b2440'; g.strokeText(text, 256, 84);
  g.fillStyle = color; g.fillText(text, 256, 84);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.scale.set(0.32, 0.1, 1);
  return s;
}

// ---------- 高雄車站：屋頂浮起波動、站徽飛出旋轉（視差） ----------
function station(meta) {
  const a = meta.aspect, g = new THREE.Group();
  const bg = plane('station_bg.png', 1, a, 1, { transparent: false }); bg.renderOrder = 0; g.add(bg);
  const roof = plane('station_roof.png', 1, a, 48); roof.renderOrder = 2; g.add(roof);
  const [x0, y0, x1, y1] = meta.logo;
  const logo = plane('station_logo.png', x1 - x0, (y1 - y0) * a);
  const [lx, ly] = uv2xy((x0 + x1) / 2, (y0 + y1) / 2, a);
  logo.position.set(lx, ly, 0.002); logo.renderOrder = 3; g.add(logo);
  const pos = roof.geometry.attributes.position, base = pos.array.slice();
  return {
    group: g,
    start() { sfx.chime(); },
    update(t) {
      const k = bump(t, 0.2, DUR - 0.6);
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3];
        pos.array[i * 3 + 2] = k * (0.06 + 0.025 * Math.sin(x * 9 + t * 3));
      }
      pos.needsUpdate = true;
      const p = bump(t, 0.8, DUR - 0.8);
      logo.position.z = 0.002 + p * 0.22;
      logo.scale.setScalar(1 + p * 0.8);
      logo.rotation.y = p * ease((t - 1.2) / 2.2) * Math.PI * 2;
    },
  };
}

// ---------- 輕軌：列車開出畫面再從另一頭開回來 ----------
function tram(meta) {
  const a = meta.aspect, g = new THREE.Group();
  const patch = plane('tram_patch.png', 1, a); patch.position.z = 0.001; patch.renderOrder = 1; patch.visible = false; g.add(patch);
  const body = plane('tram_body.png', 1, a); body.renderOrder = 2;
  const holder = new THREE.Group(); holder.add(body); g.add(holder);
  const label = textSprite('Ding ding!', '#ffffff'); label.position.set(0.25, a * 0.55, 0.1); label.visible = false; g.add(label);
  return {
    group: g,
    start() { sfx.bell(); },
    update(t) {
      // 列車「跳出牆面」往左前方開一小段，再倒回原位（露出的牆面用補洞圖蓋住）
      let x = 0, z = 0, s = 1;
      const out = bump(t, 0.1, 3.4);
      x = -0.22 * out + 0.006 * Math.sin(t * 40) * out; // 行駛時的震動
      z = 0.30 * out; s = 1 + 0.25 * out;
      holder.position.set(x, 0, 0.004 + z); holder.scale.setScalar(s);
      patch.visible = out > 0.01;
      label.visible = t > 0.3 && t < 3.2;
      if (t > 2.6 && !this._bell2) { this._bell2 = true; sfx.bell(); }
    },
    reset() { this._bell2 = false; },
  };
}

// ---------- 龍虎塔：龍頭、虎頭張口怒吼 ----------
function pagoda(meta) {
  const a = meta.aspect, g = new THREE.Group();
  const heads = ['dragon', 'tiger'].map((k, i) => {
    const [u, v] = meta[k];
    const [x, y] = uv2xy(u, v, a);
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0.003);
    const p = plane(`${k}_head.png`, 1, a); p.position.set(-x, -y, 0); p.renderOrder = 2 + i;
    pivot.add(p); g.add(pivot);
    const txt = textSprite('ROAR!', i ? '#ffcc00' : '#7cf08a'); txt.position.set(x, y + a * 0.42, 0.12); txt.visible = false; g.add(txt);
    return { pivot, txt, delay: i * 1.4 };
  });
  return {
    group: g,
    start() { sfx.roar(); setTimeout(() => sfx.roar(), 1400); },
    update(t) {
      heads.forEach(({ pivot, txt, delay }) => {
        const tt = t - delay;
        const k = bump(tt, 0, 1.6);
        const shake = k * 0.012 * Math.sin(tt * 60);
        pivot.scale.setScalar(1 + k * 0.7);
        pivot.position.z = 0.003 + k * 0.15;
        pivot.rotation.z = shake * 4;
        txt.visible = tt > 0.1 && tt < 1.8;
        txt.scale.set(0.32 * (1 + k * 0.2), 0.1 * (1 + k * 0.2), 1);
      });
    },
  };
}

const BUILDERS = { station, tram, pagoda };

export function buildScene(id, meta) {
  const s = BUILDERS[id](meta[id]);
  let t0 = null;
  return {
    group: s.group,
    play() { t0 = performance.now(); s.reset?.(); s.start(); },
    tick() {
      const t = t0 == null ? DUR + 1 : (performance.now() - t0) / 1000;
      s.update(Math.min(t, DUR + 1));
      return t0 != null && t < DUR;
    },
  };
}
export const ANIM_SECONDS = DUR;
