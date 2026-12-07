"""從壁畫照片裁出辨識圖與動畫切層。
壁畫完成、換成高解析正射照片後：改 SRC 與 BOXES（原圖像素座標），
多邊形與橢圓座標都用「裁切圖的相對比例 0–1」，所以不必重算。
用法：python3 tools/make_layers.py <壁畫照片>
"""
import sys, json
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFilter

SRC = sys.argv[1] if len(sys.argv) > 1 else 'mural.jpg'
OUT = 'assets'
UP = 2  # 切層放大倍率

# 裁切框（原圖像素）
BOXES = {
    'station': (991, 744, 1275, 876),
    # 龍虎塔改由 tools/blender/ 的流程產生（Blender 2.5D 模型）
    'tram':    (1390, 941, 1741, 1105),
}

def rel(poly, w, h):
    return [(x * w, y * h) for x, y in poly]

def poly_mask(size, poly, feather=1.5, dilate=0):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).polygon(poly, fill=255)
    if dilate:
        m = m.filter(ImageFilter.MaxFilter(dilate * 2 + 1))
    return m.filter(ImageFilter.GaussianBlur(feather))

def ellipse_mask(size, cx, cy, rx, ry, feather=3):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255)
    return m.filter(ImageFilter.GaussianBlur(feather))

def rgba(img, mask):
    out = img.convert('RGBA'); out.putalpha(mask); return out

def column_fill(img, mask):
    """逐欄用洞上緣與下緣的顏色做漸層補洞，比 inpaint 的拖影乾淨。"""
    a = np.array(img.convert('RGB')).astype(float)
    m = np.array(mask) > 20
    out = a.copy()
    H = a.shape[0]
    for x in range(a.shape[1]):
        ys = np.where(m[:, x])[0]
        if len(ys) == 0: continue
        y0, y1 = max(ys[0] - 2, 0), min(ys[-1] + 2, H - 1)
        top = a[max(y0 - 3, 0):y0 + 1, x].mean(0); bot = a[y1:min(y1 + 4, H), x].mean(0)
        k = np.linspace(0, 1, y1 - y0 + 1)[:, None]
        out[y0:y1 + 1, x] = top * (1 - k) + bot * k
    out = cv2.GaussianBlur(out, (0, 0), sigmaX=10, sigmaY=2)
    out = out + np.random.default_rng(1).normal(0, 4, out.shape)
    res = np.where(m[..., None], out, a)
    return Image.fromarray(np.clip(res, 0, 255).astype(np.uint8))

def inpaint(img, mask, r=7):
    a = cv2.cvtColor(np.array(img.convert('RGB')), cv2.COLOR_RGB2BGR)
    m = (np.array(mask) > 20).astype(np.uint8) * 255
    m = cv2.dilate(m, np.ones((5, 5), np.uint8))
    res = cv2.inpaint(a, m, r, cv2.INPAINT_TELEA)
    return Image.fromarray(cv2.cvtColor(res, cv2.COLOR_BGR2RGB))

src = Image.open(SRC).convert('RGB')
meta = {}
for name, box in BOXES.items():
    crop = src.crop(box)
    crop.save(f'{OUT}/targets/{name}.png')           # 辨識圖用原解析度
    big = crop.resize((crop.width * UP, crop.height * UP), Image.LANCZOS)
    W, H = big.size
    meta[name] = {'aspect': H / W}

    if name == 'tram':
        poly = rel([(.270,.146),(.399,.152),(.541,.213),(.684,.293),(.812,.378),(.855,.439),
                    (.858,.561),(.826,.610),(.684,.683),(.513,.762),(.370,.835),(.228,.835),
                    (.157,.762),(.125,.659),(.142,.561),(.185,.378),(.228,.232)], W, H)
        m = poly_mask(big.size, poly, 1.2)
        rgba(big, m).save(f'{OUT}/layers/tram_body.png')
        hole = poly_mask(big.size, poly, 4, dilate=4)
        rgba(column_fill(big, hole), hole).save(f'{OUT}/layers/tram_patch.png')

    if name == 'pagoda':
        # 龍頭、虎頭（裁切圖相對座標的橢圓）
        for key, (cx, cy, rx, ry) in {'dragon': (.125, .79, .10, .19), 'tiger': (.555, .78, .095, .19)}.items():
            m = ellipse_mask(big.size, cx * W, cy * H, rx * W, ry * H, feather=4)
            rgba(big, m).save(f'{OUT}/layers/{key}_head.png')
            meta[name][key] = [cx, cy]

    if name == 'station':
        # 屋頂帶狀範圍（上緣含樹叢、下緣到屋簷），再扣掉深藍天空
        xs = np.array([0, .07, .14, .21, .28, .35, .42, .49, .56, .63, .70, .77, .84, .92, 1.0])
        top = np.array([.20, .10, .06, .10, .14, .16, .16, .08, .02, .02, .02, .04, .08, .14, .20])
        bot = np.array([.45, .43, .40, .39, .39, .40, .42, .39, .35, .31, .31, .33, .36, .40, .43])
        X = np.arange(W) / W
        t = np.interp(X, xs, top) * H; b_ = np.interp(X, xs, bot) * H
        Y = np.arange(H)[:, None]
        band = (Y >= t[None, :]) & (Y <= b_[None, :])
        a = np.array(big).astype(int)
        r, g, b = a[..., 0], a[..., 1], a[..., 2]
        bright = (r + g + b) / 3
        sky = (b > r + 25) & (bright < 95) & ~((g > b) & (g > 60))
        roof = band & ~sky
        roof = roof.astype(np.uint8) * 255
        roof = cv2.morphologyEx(roof, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        roof = cv2.morphologyEx(roof, cv2.MORPH_CLOSE, np.ones((11, 11), np.uint8))
        m = Image.fromarray(roof).filter(ImageFilter.GaussianBlur(1.2))
        rgba(big, m).save(f'{OUT}/layers/station_roof.png')
        # 站徽（矩形）
        lx0, ly0, lx1, ly1 = .348, .55, .482, .83
        logo = big.crop((int(lx0 * W), int(ly0 * H), int(lx1 * W), int(ly1 * H)))
        logo.save(f'{OUT}/layers/station_logo.png')
        meta[name]['logo'] = [lx0, ly0, lx1, ly1]
        # 背景：把屋頂與站徽補掉，視差時才不會看到重影
        hole = Image.fromarray(roof).filter(ImageFilter.MaxFilter(5))
        lm = Image.new('L', big.size, 0)
        ImageDraw.Draw(lm).rectangle([lx0 * W, ly0 * H, lx1 * W, ly1 * H], fill=255)
        hole = Image.fromarray(np.maximum(np.array(hole), np.array(lm)))
        inpaint(big, hole).save(f'{OUT}/layers/station_bg.png')

json.dump(meta, open(f'{OUT}/layers/meta.json', 'w'), indent=1)
print(json.dumps(meta, indent=1))
