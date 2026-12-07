"""龍虎塔 2.5D 切層：輸出各圖層 PNG（依外框裁切）與 layout.json。
座標都用裁切圖的像素；換實拍照片時改 SRC、BOX 與多邊形即可。"""
import json, sys, os
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFilter

SRC = sys.argv[1] if len(sys.argv) > 1 else 'src/mural_gemini.jpg'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'out'
BOX = (570, 170, 1070, 500)          # 原圖中的龍虎塔範圍
os.makedirs(OUT, exist_ok=True)

DRAGON = [(44,238),(58,228),(72,218),(78,204),(98,212),(118,200),(130,206),(140,192),(170,190),(200,192),
          (225,205),(245,225),(256,255),(248,285),(236,299),(150,302),(120,300),(60,298),(46,290),(50,272),(44,258)]
DRAGON_HEAD = [(40,238),(56,226),(72,216),(78,202),(98,210),(118,198),(132,204),(150,210),(158,250),(150,300),
               (60,300),(44,292),(48,272),(40,258)]
DRAGON_JAW = [(48,272),(72,267),(110,262),(132,268),(136,284),(128,300),(60,300),(46,292)]
TIGER = [(280,212),(290,205),(305,208),(325,210),(350,205),(362,212),(385,203),(420,205),(450,215),(465,240),
         (469,280),(456,300),(440,312),(420,326),(300,323),(285,310),(278,290),(274,250)]
TIGER_HEAD = [(278,212),(290,203),(305,206),(325,208),(350,203),(364,210),(372,240),(366,296),(348,308),(290,308),(276,292),(272,250)]
TIGER_JAW = [(281,270),(300,281),(330,281),(347,270),(352,290),(342,304),(290,304),(279,292)]

src = Image.open(SRC).convert('RGB').crop(BOX)
W, H = src.size
A = np.array(src).astype(int)
R, G, B = A[..., 0], A[..., 1], A[..., 2]

def poly(points, grow=0):
    m = Image.new('L', (W, H), 0); ImageDraw.Draw(m).polygon(points, fill=255)
    if grow: m = m.filter(ImageFilter.MaxFilter(grow * 2 + 1))
    return np.array(m) > 0

def color_mask(x0, y0, x1, y1):
    m = np.zeros((H, W), bool); m[y0:y1, x0:x1] = True
    sky = (B > R + 50) & (B > G)
    green = (G > R + 15) & (G > B + 5)
    m &= ~sky & ~green
    m = cv2.morphologyEx(m.astype(np.uint8) * 255, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return m > 0

def row_fill(img_arr, hole):
    """逐列：洞左右兩側的顏色做水平內插（天空、水面這類橫向延續的背景很自然）"""
    out = img_arr.astype(float).copy()
    h = cv2.dilate(hole.astype(np.uint8), np.ones((11, 11), np.uint8)) > 0
    xs = np.arange(W)
    for y in range(H):
        ok = ~h[y]
        if ok.sum() < 2: continue
        for c in range(3):
            out[y, h[y], c] = np.interp(xs[h[y]], xs[ok], out[y, ok, c])
    sm = cv2.GaussianBlur(out, (0, 0), sigmaX=6, sigmaY=1.5)
    out[h] = sm[h]
    return out.astype(int)

def fill(img_arr, hole, radius=9):
    bgr = cv2.cvtColor(img_arr.astype(np.uint8), cv2.COLOR_RGB2BGR)
    h = cv2.dilate(hole.astype(np.uint8) * 255, np.ones((5, 5), np.uint8))
    out = cv2.inpaint(bgr, h, radius, cv2.INPAINT_TELEA)
    return cv2.cvtColor(out, cv2.COLOR_BGR2RGB).astype(int)

layout = {'width_px': W, 'height_px': H, 'layers': []}

def save(name, rgb, mask, depth, pad=4, feather=1.0):
    ys, xs = np.where(mask)
    x0, x1 = max(xs.min() - pad, 0), min(xs.max() + pad + 1, W)
    y0, y1 = max(ys.min() - pad, 0), min(ys.max() + pad + 1, H)
    a = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(feather))
    im = Image.fromarray(rgb.astype(np.uint8)).convert('RGBA'); im.putalpha(a)
    im.crop((x0, y0, x1, y1)).save(f'{OUT}/{name}.png')
    layout['layers'].append({'name': name, 'bbox': [int(x0), int(y0), int(x1), int(y1)], 'depth': depth})

m_dragon, m_dhead, m_djaw = poly(DRAGON), poly(DRAGON_HEAD) & poly(DRAGON), poly(DRAGON_JAW) & poly(DRAGON)
m_tiger, m_thead, m_tjaw = poly(TIGER), poly(TIGER_HEAD) & poly(TIGER), poly(TIGER_JAW) & poly(TIGER)
m_pl, m_pr = color_mask(86, 20, 186, 202), color_mask(292, 20, 396, 202)
m_pl &= ~m_dragon; m_pr &= ~m_tiger

# 背景：塔、龍、虎都補掉
bg = row_fill(A, m_pl | m_pr | m_dragon | m_tiger)
save('bg', bg, np.ones((H, W), bool), 0.0, pad=0, feather=0)
save('pagoda_left', A, m_pl, 0.04)
save('pagoda_right', A, m_pr, 0.04)

# 身體：頭的位置補成身體色，避免頭動時露洞
save('dragon_body', fill(A, m_dhead & ~m_djaw, 7), m_dragon & ~m_djaw, 0.08)
save('tiger_body', fill(A, m_thead & ~m_tjaw, 7), m_tiger & ~m_tjaw, 0.08)

# 頭：扣掉下顎（透明），口腔另做一層放在後面
save('dragon_head', A, m_dhead & ~m_djaw, 0.11)
save('dragon_jaw', A, m_djaw, 0.115)
save('tiger_head', A, m_thead & ~m_tjaw, 0.11)
save('tiger_jaw', A, m_tjaw, 0.115)

def mouth(name, m_head, m_jaw, depth, shrink_bottom=0):
    """口腔：抓畫中原本的紅色口腔（舌頭、喉嚨）範圍取凸包，填中心暗、邊緣紅的漸層"""
    region = m_head | m_jaw
    red = region & (R > 110) & (G < 90) & (B < 100) & (R > G + 50)
    red = cv2.morphologyEx(red.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(red)
    big = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])          # 最大一塊紅色＝口腔
    pts = np.column_stack(np.where(lab == big))[:, ::-1].astype(np.int32)
    hull = cv2.convexHull(pts)
    m = np.zeros((H, W), np.uint8); cv2.fillConvexPoly(m, hull, 1)
    m = cv2.dilate(m, np.ones((7, 7), np.uint8)) > 0
    m &= region
    dist = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5)
    t = np.clip(dist / max(dist.max(), 1), 0, 1)[..., None] ** 0.7
    edge, core = np.array([140, 28, 36]), np.array([40, 6, 12])
    rgb = edge * (1 - t) + core * t
    save(name, rgb, m, depth, feather=1.5)

mouth('dragon_mouth', m_dhead, m_djaw, 0.105)
mouth('tiger_mouth', m_thead, m_tjaw, 0.105)

# 動畫樞紐（像素座標）
layout['pivots'] = {
    'dragon_head': [150, 262],   # 脖子
    'dragon_jaw': [134, 272],    # 下顎關節
    'tiger_head': [322, 300],    # 下巴底部
    'tiger_jaw': [314, 272],
}
src.save(f'{OUT}/target_pagoda.png')
json.dump(layout, open(f'{OUT}/layout.json', 'w'), indent=1)
print(json.dumps(layout['layers'], indent=0))
