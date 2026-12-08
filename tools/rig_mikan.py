# 貓站長簡易骨架：依身材比例放骨頭，依身體部位算蒙皮權重，輸出含骨架的 GLB（沒有動畫，動作由網頁程式驅動）
import sys, struct, json, io, numpy as np
sys.path.insert(0, '.')
from glb_load import load
src, dst = sys.argv[1], sys.argv[2]
P, N, T, I, jpg = load(src)
x, y, z = P[:, 0], P[:, 1], P[:, 2]
def ss(a, b, v):  # smoothstep，a<b 時 v 由 a 到 b 從 0 變 1
    t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
# 骨頭（名稱、父骨、關節位置）— glTF 座標：x 右、y 上、z 朝鏡頭
J = [('mq_root', None, (0, -1.0, 0.1)),
     ('mq_hips', 'mq_root', (0, -0.45, 0.1)),
     ('mq_spine', 'mq_hips', (0, -0.25, 0.1)),
     ('mq_head', 'mq_spine', (0, 0.1, 0.12)),
     ('mq_upperarm_L', 'mq_spine', (0.30, 0.03, 0.08)), ('mq_forearm_L', 'mq_upperarm_L', (0.47, -0.14, 0.08)),
     ('mq_upperarm_R', 'mq_spine', (-0.30, 0.03, 0.08)), ('mq_forearm_R', 'mq_upperarm_R', (-0.47, -0.14, 0.08)),
     ('mq_leg_L', 'mq_hips', (0.17, -0.55, 0.12)), ('mq_leg_R', 'mq_hips', (-0.17, -0.55, 0.12))]
idx = {n: i for i, (n, _, _) in enumerate(J)}
pos = {n: np.array(p, np.float32) for n, _, p in J}
W = np.zeros((len(P), len(J)), np.float32)
# 權重：沿著模型表面的距離（測地距離）。從每根骨頭的「種子區」出發，表面上走得到、又最近的骨頭權重最大。
# 用表面距離而不是直線距離，包包、背帶貼著身體，就不會被旁邊的手臂拉走。
import scipy.sparse as sp
from scipy.sparse.csgraph import dijkstra
key = np.round(P / 1e-4).astype(np.int64)                      # UV 接縫的重複頂點先合併
_, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); nU = inv.max() + 1
PU = np.zeros((nU, 3), np.float32); PU[inv] = P
Iw = inv[I]; E = np.vstack([Iw[:, [0, 1]], Iw[:, [1, 2]], Iw[:, [2, 0]]])
L = np.linalg.norm(PU[E[:, 0]] - PU[E[:, 1]], axis=1) + 1e-6
G = sp.coo_matrix((L, (E[:, 0], E[:, 1])), shape=(nU, nU)).tocsr(); G = G.maximum(G.T)
ux, uy, uz = PU[:, 0], PU[:, 1], PU[:, 2]
def segd(a, b):
    a, b = np.array(a, np.float32), np.array(b, np.float32); ab = b - a
    t = np.clip(((PU - a) @ ab) / (ab @ ab), 0, 1); return np.linalg.norm(PU - (a + t[:, None] * ab), axis=1)
seeds = {
    'mq_head': uy > 0.32,
    'mq_spine': ((np.abs(ux) < 0.24) & (uy > -0.2) & (uy < 0.05)) | ((np.abs(ux) < 0.36) & (uy > -0.36) & (uy < -0.1)),   # 含背心兩側（腋下以下）
    'mq_hips': (np.abs(ux) < 0.28) & (uy > -0.55) & (uy < -0.4),
    'mq_leg_L': (uy < -0.78) & (ux > 0.05), 'mq_leg_R': (uy < -0.78) & (ux < -0.05),
}
for s_, g in (('L', 1), ('R', -1)):
    arm_ok = (uz < 0.25) & (uy > -0.4)                          # 排除前面的包包
    seeds['mq_upperarm_' + s_] = (segd((0.30 * g, 0.03, 0.08), (0.47 * g, -0.14, 0.08)) < 0.1) & (ux * g > 0.38) & arm_ok
    seeds['mq_forearm_' + s_] = (((ux * g) > 0.62) | ((segd((0.50 * g, -0.17, 0.08), (0.62 * g, -0.28, 0.08)) < 0.09) & (ux * g > 0.52))) & arm_ok
D = np.full((nU, len(J)), np.inf, np.float32)
for n_, m_ in seeds.items():
    D[:, idx[n_]] = dijkstra(G, directed=False, indices=np.where(m_)[0], min_only=True)
sigma = 0.025
dmin = D.min(1, keepdims=True)
WU = np.exp(-(D - dmin) / sigma); WU[(D - dmin) > 5 * sigma] = 0
# 手臂再加一道位置限制：離開身體才算手臂；腋下以下、靠身體的部分（背心側邊、背帶、包包）不跟手臂動
for s_, g in (('L', 1), ('R', -1)):
    gx = ux * g
    lim = ss(0.30, 0.40, gx) * (1 - (1 - ss(0.44, 0.50, gx)) * (1 - ss(-0.16, -0.08, uy)))
    for b_ in ('mq_upperarm_', 'mq_forearm_'): WU[:, idx[b_ + s_]] *= lim
WU[:, idx['mq_spine']] += 1e-4
W = WU[inv].astype(np.float32)
print('種子數', {k: int(v.sum()) for k, v in seeds.items()})
# 每個頂點取最大的 4 個權重、正規化
top = np.argsort(-W, axis=1)[:, :4]; tw = np.take_along_axis(W, top, 1)
tw[tw.sum(1) == 0, 0] = 1; tw /= tw.sum(1, keepdims=True)
joints = top.astype(np.uint16); weights = tw.astype(np.float32)
print('權重統計（各骨頭主導的頂點數）:', {n: int((top[:, 0] == i).sum()) for n, i in idx.items()})
# ---------- 寫 GLB ----------
chunks, views, accs = [], [], []
def add(data, target=None):
    off = sum(len(c) for c in chunks); data = data + b'\0' * (-len(data) % 4); chunks.append(data)
    v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
    if target: v['target'] = target
    views.append(v); return len(views) - 1
def addacc(arr, typ, ctype, target=None, mm=False):
    a = {'bufferView': add(arr.tobytes(), target), 'componentType': ctype, 'count': len(arr), 'type': typ}
    if mm: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    accs.append(a); return len(accs) - 1
aP = addacc(P, 'VEC3', 5126, 34962, True); aN = addacc(N, 'VEC3', 5126, 34962); aT = addacc(T, 'VEC2', 5126, 34962)
aJ = addacc(joints, 'VEC4', 5123, 34962); aW = addacc(weights, 'VEC4', 5126, 34962)
ind = I.astype(np.uint16).ravel(); accs.append({'bufferView': add(ind.tobytes(), 34963), 'componentType': 5123, 'count': ind.size, 'type': 'SCALAR'}); aI = len(accs) - 1
ibm = np.zeros((len(J), 16), np.float32)
for i, (n, _, p) in enumerate(J):
    m = np.eye(4, dtype=np.float32); m[:3, 3] = -np.array(p); ibm[i] = m.T.ravel()   # glTF 矩陣是 column-major
aIBM = addacc(ibm, 'MAT4', 5126)
vImg = add(jpg)
nodes = [{'name': 'mikan_mesh', 'mesh': 0, 'skin': 0}]
for n, par, p in J:
    pp = pos[par] if par else np.zeros(3, np.float32)
    nodes.append({'name': n, 'translation': (np.array(p) - pp).astype(float).tolist()})
for i, (n, par, _) in enumerate(J):
    kids = [k + 1 for k, (_, pr, _) in enumerate(J) if pr == n]
    if kids: nodes[i + 1]['children'] = kids
g = {'asset': {'version': '2.0', 'generator': 'Mural Quest rig.py'}, 'scene': 0, 'scenes': [{'nodes': [0, 1]}], 'nodes': nodes,
     'skins': [{'joints': list(range(1, len(J) + 1)), 'inverseBindMatrices': aIBM, 'skeleton': 1}],
     'meshes': [{'primitives': [{'attributes': {'POSITION': aP, 'NORMAL': aN, 'TEXCOORD_0': aT, 'JOINTS_0': aJ, 'WEIGHTS_0': aW}, 'indices': aI, 'material': 0}]}],
     'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 1}}],
     'textures': [{'source': 0, 'sampler': 0}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
     'images': [{'bufferView': vImg, 'mimeType': 'image/jpeg'}], 'accessors': accs, 'bufferViews': views,
     'buffers': [{'byteLength': sum(len(c) for c in chunks)}]}
js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); bin_ = b''.join(chunks)
open(dst, 'wb').write(b'glTF' + struct.pack('<II', 2, 28 + len(js) + len(bin_)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(bin_)) + b'BIN\0' + bin_)
print('寫出', dst, 28 + len(js) + len(bin_), 'bytes')
