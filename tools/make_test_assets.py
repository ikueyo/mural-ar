"""用 Gemini 重繪圖切出「測試用」素材：乾淨背景 + 跟背景同尺寸的透明 PNG 物件。
正式素材由老師自己去背後放進 projects/boai/，這支腳本只是讓播放器先有東西可以跑。
用法：python3 tools/make_test_assets.py <Gemini圖.jpg> projects/boai
"""
import sys, os
import numpy as np, cv2
from PIL import Image, ImageFilter, ImageDraw

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(f'{OUT}/objects', exist_ok=True)
im = Image.open(SRC).convert('RGB')
W, H = im.size
A = np.array(im).astype(int); R, G, B = A[..., 0], A[..., 1], A[..., 2]
HSV = cv2.cvtColor(np.array(im), cv2.COLOR_RGB2HSV).astype(int)

def poly(points, offset=(0, 0)):
    m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).polygon([(x + offset[0], y + offset[1]) for x, y in points], fill=255)
    return np.array(m) > 0

def box(x0, y0, x1, y1):
    m = np.zeros((H, W), bool); m[y0:y1, x0:x1] = True; return m

def clean(m, close=5, open_=3, keep_largest=True):
    m = cv2.morphologyEx(m.astype(np.uint8) * 255, cv2.MORPH_CLOSE, np.ones((close, close), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((open_, open_), np.uint8))
    if keep_largest:
        n, lab, st, _ = cv2.connectedComponentsWithStats((m > 0).astype(np.uint8))
        if n > 1: m = (lab == 1 + np.argmax(st[1:, cv2.CC_STAT_AREA])).astype(np.uint8) * 255
    # 補內部小洞
    inv = cv2.bitwise_not(m); n, lab, st, _ = cv2.connectedComponentsWithStats((inv > 0).astype(np.uint8))
    for i in range(1, n):
        if st[i, cv2.CC_STAT_AREA] < 400: m[lab == i] = 255
    return m > 0

P = (570, 170)  # 龍虎塔裁切的位移
masks = {}
masks['dragon'] = poly([(44,238),(58,228),(72,218),(78,204),(98,212),(118,200),(130,206),(140,192),(170,190),(200,192),
                        (225,205),(245,225),(256,255),(248,285),(236,299),(150,302),(120,300),(60,298),(46,290),(50,272),(44,258)], P)
masks['tiger'] = poly([(280,212),(290,205),(305,208),(325,210),(350,205),(362,212),(385,203),(420,205),(450,215),(465,240),
                       (469,280),(456,300),(440,312),(420,326),(300,323),(285,310),(278,290),(274,250)], P)
sky = (B > R + 50) & (B > G); green = (G > R + 15) & (G > B + 5)
masks['pagoda_left'] = clean(box(656, 190, 756, 372) & ~sky & ~green) & ~masks['dragon']
masks['pagoda_right'] = clean(box(862, 190, 966, 372) & ~sky & ~green) & ~masks['tiger']
masks['hsr'] = poly([(433,1191),(483,1133),(557,1080),(652,1027),(757,991),(862,975),(1009,969),(1199,956),(1409,941),(1462,941),
                     (1420,1080),(1199,1117),(1009,1156),(841,1185),(683,1217),(578,1238),(483,1233),(441,1215)])
masks['tram'] = poly([(1412,1044),(1435,980),(1480,916),(1516,902),(1653,918),(1771,945),(1818,964),(1824,994),(1807,1012),
                      (1680,1048),(1589,1073),(1507,1085),(1444,1082),(1415,1066)])
masks['hsr'] &= ~masks['tram']
masks['bus'] = poly([(1942,966),(1948,960),(2039,964),(2048,978),(2230,969),(2242,998),(2255,1112),(2244,1130),(2107,1153),
                     (2016,1130),(1962,1118),(1945,1098)])
h, s, v = HSV[..., 0], HSV[..., 1], HSV[..., 2]
brown = (h >= 5) & (h <= 20) & (s > 60) & (s < 200) & (v > 70) & (v < 235)
masks['monkey_1'] = clean(box(795, 775, 940, 915) & brown, close=7)
masks['monkey_2'] = clean(box(452, 1325, 585, 1478) & brown, close=7)

# 物件：跟背景同尺寸的透明 PNG
for name, m in masks.items():
    a = Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    o = im.convert('RGBA'); o.putalpha(a)
    arr = np.array(o); arr[np.array(a) == 0, :3] = 0          # 透明處清成 0，檔案才小
    Image.fromarray(arr).save(f'{OUT}/objects/{name}.png', optimize=True)
    ys, xs = np.where(m); print(f'{name:13s} bbox=({xs.min()},{ys.min()})-({xs.max()},{ys.max()}) px={m.sum()}')

# 背景：所有物件補掉（逐列內插，測試用，正式背景由老師提供）
hole = np.zeros((H, W), bool)
for m in masks.values(): hole |= m
hole = cv2.dilate(hole.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
out = A.astype(float).copy(); xs = np.arange(W)
for y in range(H):
    hy = hole[y]
    if hy.any() and (~hy).sum() > 2:
        for c in range(3): out[y, hy, c] = np.interp(xs[hy], xs[~hy], out[y, ~hy, c])
sm = cv2.GaussianBlur(out, (0, 0), sigmaX=8, sigmaY=2); out[hole] = sm[hole]
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(f'{OUT}/bg.jpg', quality=86)
print('bg.jpg', W, H)
