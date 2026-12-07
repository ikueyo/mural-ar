# 貼圖調色：把 3D 模型貼圖的顏色分布（Lab 的平均與標準差）對齊到壁畫裡的去背圖
import sys, numpy as np, cv2
from PIL import Image
tex, ref, out, amt = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
t = np.array(Image.open(tex).convert('RGB')); r = np.array(Image.open(ref).convert('RGBA'))
rp = r[r[..., 3] > 200][:, :3]
tl = cv2.cvtColor(t, cv2.COLOR_RGB2LAB).astype(np.float32)
rl = cv2.cvtColor(rp.reshape(-1, 1, 3), cv2.COLOR_RGB2LAB).astype(np.float32).reshape(-1, 3)
mask = tl[..., 0] > 8                                    # 貼圖空白處（黑色）不算
tm, ts = tl[mask].mean(0), tl[mask].std(0); rm, rs = rl.mean(0), rl.std(0)
print('tex', tm.round(1), ts.round(1), 'ref', rm.round(1), rs.round(1))
res = (tl - tm) / ts * rs + rm
res = tl + (res - tl) * np.array([amt, amt * 0.4, amt * 0.4], np.float32)   # 亮度完全對齊，色彩只調一部分（保留鮮豔）
Image.fromarray(cv2.cvtColor(res.clip(0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)).save(out)
