// 掃描壁畫：進入網站時（任何一張辨識圖都可以），以及「掃描解鎖」步驟（指定某一張）
import { MindARThree } from '../vendor/mindar-image-three.prod.js';
import { PROJECT_DIR } from './project.js';

let mindar = null, running = false, handler = null, accept = null;

// container：放相機畫面的元素（同一個元素可以搬到不同畫面裡用）
// opts.accept(i)：回傳 true 才算掃到；沒給就是任何一張都可以
export async function startScan(container, entry, onFound, onStatus = () => {}, opts = {}) {
  handler = onFound; accept = opts.accept || null;
  if (!mindar) {
    mindar = new MindARThree({
      container, imageTargetSrc: opts.targetsUrl || PROJECT_DIR + entry.targets, maxTrack: 1,
      uiLoading: 'no', uiScanning: 'no', uiError: 'no',
    });
    for (let i = 0; i < (entry.targetCount || 1); i++) {
      mindar.addAnchor(i).onTargetFound = () => {
        if (!running) return;
        if (accept && !accept(i)) { onStatus('這不是要找的地方，再找找看'); return; }
        running = false;
        setTimeout(() => { try { mindar.stop(); } catch {} handler?.(i); }, 0);   // 不在辨識迴圈裡直接關相機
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
