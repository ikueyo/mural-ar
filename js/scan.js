// 掃描壁畫進入：任何一張辨識圖被找到就算成功
import { MindARThree } from '../vendor/mindar-image-three.prod.js';
import { PROJECT_DIR } from './project.js';

let mindar = null, running = false;

export async function startScan(container, entry, onFound, onStatus) {
  if (!mindar) {
    mindar = new MindARThree({
      container, imageTargetSrc: PROJECT_DIR + entry.targets, maxTrack: 1,
      uiLoading: 'no', uiScanning: 'no', uiError: 'no',
    });
    for (let i = 0; i < (entry.targetCount || 1); i++) {
      mindar.addAnchor(i).onTargetFound = () => {
        if (!running) return;
        running = false;
        setTimeout(() => { try { mindar.stop(); } catch {} onFound(i); }, 0);   // 不在辨識迴圈裡直接關相機
      };
    }
    mindar.renderer.setAnimationLoop(() => mindar.renderer.render(mindar.scene, mindar.camera));
  }
  await mindar.start(); running = true;
  onStatus('把 iPad 對準壁畫');
}

export function stopScan() {
  if (mindar && running) { running = false; try { mindar.stop(); } catch {} }
}
