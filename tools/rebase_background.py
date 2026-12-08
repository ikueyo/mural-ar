# 換背景（尺寸、構圖不同）時，把專案裡所有物件的位置換算到新背景上
#
#   python3 tools/rebase_background.py projects/boai 新背景.jpg [--hotspot pagoda_left,pagoda_right] [--add 物件.png ...]
#
# 1. 用特徵點比對舊背景和新背景，算出「縮放＋位移」
# 2. 全畫布去背圖：裁成只剩角色的小圖（保留原解析度），位置、大小換算到新座標
# 3. 熱點、按鈕、地標標記、規則裡的座標（移動、路徑）一起換算
# 4. --hotspot：新背景已經畫了這些東西（例如龍虎塔），把物件改成看不見的熱點，點了照樣有反應
# 5. --add：額外加入的全畫布去背圖（舊背景座標），例如原本畫在背景裡、新背景沒有的角色
import sys, json, argparse, shutil, os
import numpy as np, cv2
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('project'); ap.add_argument('newbg')
ap.add_argument('--hotspot', default='')
ap.add_argument('--add', nargs='*', default=[], help='id=路徑.png，舊背景座標的全畫布去背圖')
ap.add_argument('--matrix', help='手動指定 s,tx,ty（不做自動比對）')
a = ap.parse_args()
D = a.project.rstrip('/') + '/'
P = json.load(open(D + 'project.json'))
old_bg = D + P['canvas']['background']
OW, OH = P['canvas']['width'], P['canvas']['height']

# ---------- 1. 比對 ----------
if a.matrix:
    s, tx, ty = map(float, a.matrix.split(','))
else:
    ga = cv2.cvtColor(cv2.imread(old_bg), cv2.COLOR_BGR2GRAY); gb = cv2.cvtColor(cv2.imread(a.newbg), cv2.COLOR_BGR2GRAY)
    sift = cv2.SIFT_create(8000)
    ka, da = sift.detectAndCompute(ga, None); kb, db = sift.detectAndCompute(gb, None)
    good = [m for m, n in cv2.BFMatcher().knnMatch(da, db, k=2) if m.distance < 0.75 * n.distance]
    pa = np.float32([ka[g.queryIdx].pt for g in good]); pb = np.float32([kb[g.trainIdx].pt for g in good])
    M, inl = cv2.estimateAffinePartial2D(pa, pb, method=cv2.RANSAC, ransacReprojThreshold=6)
    s = float(np.hypot(M[0, 0], M[1, 0])); tx, ty = float(M[0, 2]), float(M[1, 2])
    print(f'比對：{int(inl.sum())}/{len(good)} 個特徵點吻合，縮放 {s:.4f}，位移 ({tx:.1f}, {ty:.1f})')
X = lambda v: round(v * s + tx, 1)
Y = lambda v: round(v * s + ty, 1)
S = lambda v: round(v * s, 1)

new = Image.open(a.newbg); NW, NH = new.size
hot = set(filter(None, a.hotspot.split(',')))

def crop_full(path):
    im = Image.open(path).convert('RGBA')
    if im.size != (OW, OH): return None, None
    al = np.array(im)[:, :, 3]; al[al < 10] = 0
    ys, xs = np.nonzero(al)
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    return im.crop(box), box

# ---------- 2. 額外加入的物件 ----------
for spec in a.add:
    oid, path = spec.split('=', 1)
    if any(o['id'] == oid for o in P['objects']): continue
    dst = f'objects/{oid}.png'; shutil.copy(path, D + dst)
    P['objects'].append({'id': oid, 'image': dst})

# ---------- 3. 物件 ----------
for o in P['objects']:
    k = o.get('kind', 'image')
    if k in ('hotspot', 'button'):
        o['x'], o['y'], o['w'], o['h'] = X(o['x']), Y(o['y']), S(o['w']), S(o['h'])
        if k == 'button' and o.get('button'):                  # 按鈕字的大小、圓角也一起縮放
            for kk in ('size', 'radius'):
                if kk in o['button']: o['button'][kk] = S(o['button'][kk])
        continue
    if 'x' in o and 'w' in o and not o.get('_full'):           # 原本就是貼紙（指定位置大小）
        pass
    cimg, box = crop_full(D + o['image'])
    if cimg is None:                                           # 不是全畫布圖：只換算位置大小
        for kk, f in (('x', X), ('y', Y), ('w', S), ('h', S)):
            if kk in o: o[kk] = f(o[kk])
        continue
    if o['id'] in hot:                                         # 新背景已經畫了 → 看不見的熱點
        o.update(kind='hotspot', shape='rect', look='none', x=X(box[0]), y=Y(box[1]), w=S(box[2] - box[0]), h=S(box[3] - box[1]))
        o.pop('image', None); o.pop('idle', None)
        print(f'{o["id"]}：改成熱點'); continue
    cimg.save(D + o['image'])
    for c in o.get('costumes', []):
        ci = Image.open(D + c['image']).convert('RGBA')
        if ci.size == (OW, OH): ci.crop(box).save(D + c['image'])
    o.update(x=X(box[0]), y=Y(box[1]), w=S(box[2] - box[0]), h=S(box[3] - box[1]))

# ---------- 4. 地標標記、規則座標 ----------
for l in P.get('landmarks', []):
    if 'marker' in l: l['marker'] = [X(l['marker'][0]), Y(l['marker'][1])]
def fix_actions(acts):
    for act in acts or []:
        d = act.get('do')
        if d == 'move':
            if 'x' in act: act['x'] = X(act['x'])
            if 'y' in act: act['y'] = Y(act['y'])
        if d == 'moveBy':
            for kk in ('dx', 'dy'):
                if kk in act: act[kk] = S(act[kk])
        if d == 'path' and 'points' in act:
            act['points'] = [[S(px), S(py)] for px, py in act['points']]
for r in P.get('rules', []): fix_actions(r.get('do'))
for lv in P.get('levels', []):
    for st in lv.get('steps', []):
        for r in st.get('rules', []) or []: fix_actions(r.get('do'))

# ---------- 5. 新背景 ----------
ext = os.path.splitext(a.newbg)[1].lower() or '.jpg'
bgname = 'bg' + ext
shutil.copy(a.newbg, D + bgname)
P['canvas'] = {'width': NW, 'height': NH, 'background': bgname}
json.dump(P, open(D + 'project.json', 'w'), ensure_ascii=False, indent=1)
print(f'完成：畫布 {OW}×{OH} → {NW}×{NH}')
