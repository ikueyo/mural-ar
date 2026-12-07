# Hunyuan3D 匯出的 GLB → 加上法線、貼圖縮成 1024 JPEG、索引改 uint16，檔案變小、iPad 好載入
import struct, json, io, sys
import numpy as np
from PIL import Image
src, dst, size = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1024
tex_override = sys.argv[4] if len(sys.argv) > 4 else None   # 選用：換上調色過的貼圖
b = open(src, 'rb').read()
L = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20+L]); B = b[20+L+8:]
def acc(i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(B, dt, a['count'] * n, off).reshape(a['count'], n) if n > 1 else np.frombuffer(B, dt, a['count'], off)
p = j['meshes'][0]['primitives'][0]
pos = acc(p['attributes']['POSITION']).astype(np.float32); uv = acc(p['attributes']['TEXCOORD_0']).astype(np.float32)
idx = acc(p['indices']).astype(np.uint32).reshape(-1, 3)
# 法線（面法線依面積加權平均到頂點）
fn = np.cross(pos[idx[:, 1]] - pos[idx[:, 0]], pos[idx[:, 2]] - pos[idx[:, 0]])
nrm = np.zeros_like(pos); [np.add.at(nrm, idx[:, k], fn) for k in range(3)]
nrm /= np.linalg.norm(nrm, axis=1, keepdims=True).clip(1e-8)
bv = j['bufferViews'][j['images'][0]['bufferView']]
img = Image.open(io.BytesIO(B[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])).convert('RGB')
if tex_override: img = Image.open(tex_override).convert('RGB')
if img.width > size: img = img.resize((size, size), Image.LANCZOS)
jb = io.BytesIO(); img.save(jb, 'JPEG', quality=88); jpg = jb.getvalue()
ind = idx.astype(np.uint16 if len(pos) < 65536 else np.uint32).ravel()
chunks, views, accs = [], [], []
def add(data, target=None):
    off = sum(len(c) for c in chunks); data = data + b'\0' * (-len(data) % 4); chunks.append(data)
    v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
    if target: v['target'] = target
    views.append(v); return len(views) - 1
def addacc(arr, typ, ctype, target, mm=False):
    a = {'bufferView': add(arr.tobytes(), target), 'componentType': ctype, 'count': len(arr) if arr.ndim > 1 else arr.size, 'type': typ}
    if mm: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    accs.append(a); return len(accs) - 1
aP = addacc(pos, 'VEC3', 5126, 34962, True); aN = addacc(nrm.astype(np.float32), 'VEC3', 5126, 34962); aT = addacc(uv, 'VEC2', 5126, 34962)
aI = addacc(ind, 'SCALAR', 5123 if ind.dtype == np.uint16 else 5125, 34963)
vImg = add(jpg)
g = {'asset': {'version': '2.0', 'generator': 'Mural Quest opt.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
     'nodes': [{'name': 'mikan', 'mesh': 0}],
     'meshes': [{'primitives': [{'attributes': {'POSITION': aP, 'NORMAL': aN, 'TEXCOORD_0': aT}, 'indices': aI, 'material': 0}]}],
     'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 1}}],
     'textures': [{'source': 0, 'sampler': 0}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
     'images': [{'bufferView': vImg, 'mimeType': 'image/jpeg'}],
     'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': sum(len(c) for c in chunks)}]}
js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); bin_ = b''.join(chunks)
out = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(bin_)) + b'BIN\0' + bin_
open(dst, 'wb').write(out); print(len(b), '→', len(out), 'bytes;', len(pos), 'verts', len(idx), 'tris')
