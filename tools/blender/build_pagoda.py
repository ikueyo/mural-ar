"""在 Blender 建立龍虎塔 2.5D AR 場景並匯出 pagoda.glb
用法：Blender → Scripting → 開啟此檔 → Run Script（或由 Claude 透過 MCP 執行）
座標：壁畫裁切圖寬 = 1（和 MindAR 辨識圖同尺寸），畫面在 XZ 平面、朝 -Y（前視圖），
深度往 -Y 越靠近觀眾；匯出 glTF（Y-up）後就是 Three.js 的 +Z。
"""
import bpy, json, os, math

DIR = os.path.join(os.path.expanduser('~'), 'Documents', 'mural-ar-blender', 'pagoda')
L = json.load(open(os.path.join(DIR, 'layout.json'), encoding='utf-8'))
W, H = L['width_px'], L['height_px']
FPS, END = 24, 120          # 5 秒一循環
DEPTH_SCALE = 1.0           # 整體立體感強弱，想更立體就調大

# ---------- 新場景（不動到原本的場景） ----------
old = bpy.data.scenes.get('PagodaAR')
if old:
    for o in list(old.objects): bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.scenes.remove(old)
for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras):
    for b in list(coll):
        if b.users == 0: coll.remove(b)
sc = bpy.data.scenes.new('PagodaAR')
bpy.context.window.scene = sc
sc.render.fps = FPS; sc.frame_start = 1; sc.frame_end = END
try: sc.render.engine = 'BLENDER_EEVEE'
except TypeError: sc.render.engine = 'BLENDER_EEVEE_NEXT'
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x, sc.render.resolution_y = 1000, int(1000 * H / W)
world = bpy.data.worlds.new('PagodaWorld'); world.color = (0, 0, 0); sc.world = world

def px2xz(x, y):
    return (x / W - 0.5, (H / 2 - y) / W)

def material(name, img_path):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes.get('Principled BSDF')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(img_path, check_existing=True)
    tex.interpolation = 'Linear'
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.0
    bsdf.inputs['Roughness'].default_value = 1.0
    try: m.surface_render_method = 'BLENDED'
    except Exception: m.blend_method = 'BLEND'
    return m

def plane(name, layer, nx=1, nz=1):
    x0, y0, x1, y1 = layer['bbox']
    w, h = (x1 - x0) / W, (y1 - y0) / W
    verts, faces, uvs = [], [], []
    for j in range(nz + 1):
        for i in range(nx + 1):
            verts.append(((i / nx - 0.5) * w, 0, (0.5 - j / nz) * h))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + nx + 1, a + nx + 2, a + 1))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    uv = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (v.x / w + 0.5, v.z / h + 0.5)
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    ob.data.materials.append(material('M_' + name, os.path.join(DIR, name + '.png')))
    cx, cz = px2xz((x0 + x1) / 2, (y0 + y1) / 2)
    ob.location = (cx, -layer['depth'] * DEPTH_SCALE, cz)
    return ob

def pivot(name, px, depth, parent=None):
    e = bpy.data.objects.new(name, None); e.empty_display_size = 0.03
    sc.collection.objects.link(e)
    x, z = px2xz(*px)
    e.location = (x, -depth * DEPTH_SCALE, z)
    if parent:
        e.parent = parent
        e.location = (x - parent.location.x, e.location.y - parent.location.y, z - parent.location.z)
    return e

def attach(child, par):
    wx, wy, wz = child.location
    px, py, pz = par.matrix_world.translation if par.parent else par.location
    child.parent = par
    child.location = (wx - px, wy - py, wz - pz)

layers = {l['name']: l for l in L['layers']}
objs = {}
for n in ['bg', 'pagoda_left', 'pagoda_right']:
    objs[n] = plane(n, layers[n])
objs['dragon_body'] = plane('dragon_body', layers['dragon_body'], 28, 14)
objs['tiger_body'] = plane('tiger_body', layers['tiger_body'], 24, 14)
for n in ['dragon_mouth', 'tiger_mouth', 'dragon_head', 'dragon_jaw', 'tiger_head', 'tiger_jaw']:
    objs[n] = plane(n, layers[n])

# 樞紐階層：頭樞紐 → 頭、下顎樞紐 → 下顎
P = L['pivots']
dh = pivot('dragon_head_pivot', P['dragon_head'], layers['dragon_head']['depth'])
dj = pivot('dragon_jaw_pivot', P['dragon_jaw'], layers['dragon_jaw']['depth'], dh)
th = pivot('tiger_head_pivot', P['tiger_head'], layers['tiger_head']['depth'])
tj = pivot('tiger_jaw_pivot', P['tiger_jaw'], layers['tiger_jaw']['depth'], th)
bpy.context.view_layer.update()
attach(objs['dragon_head'], dh); attach(objs['tiger_head'], th)
attach(objs['dragon_mouth'], dh); attach(objs['tiger_mouth'], th)
for jaw, jp, hp in [(objs['dragon_jaw'], dj, dh), (objs['tiger_jaw'], tj, th)]:
    wx, wy, wz = jaw.location
    jaw.parent = jp
    jaw.location = (wx - (hp.location.x + jp.location.x), wy - (hp.location.y + jp.location.y), wz - (hp.location.z + jp.location.z))

# ---------- 動畫 ----------
def key(ob, path, frame, value):
    if isinstance(value, tuple): getattr(ob, path)[:] = value
    else: setattr(ob, path, value)
    ob.keyframe_insert(path, frame=frame)

def rest(ob, frames):
    loc, rot, scl = tuple(ob.location), tuple(ob.rotation_euler), tuple(ob.scale)
    for f in frames:
        key(ob, 'location', f, loc); key(ob, 'rotation_euler', f, rot); key(ob, 'scale', f, scl)
    return loc

def roar(head, jaw, start, lift, jaw_open, jaw_mode='rotate'):
    """start 起 2.5 秒：先閉嘴蓄力 → 抬頭張大嘴並往前探 → 抖動 → 回原位"""
    s = start
    hl = rest(head, [1, s, s + 60, END]); jl = rest(jaw, [1, s, s + 60, END])
    fwd = -0.06 * DEPTH_SCALE
    # 蓄力（微微低頭、嘴閉一點）
    key(head, 'rotation_euler', s + 8, (0, -lift * 0.3, 0))
    # 怒吼
    for f, a in [(s + 18, 1.0), (s + 26, 0.92), (s + 32, 1.0), (s + 38, 0.92), (s + 44, 1.0)]:
        key(head, 'rotation_euler', f, (0, lift * a, 0))
        key(head, 'scale', f, (1 + 0.16 * a,) * 3)
        key(head, 'location', f, (hl[0], hl[1] + fwd * a, hl[2]))
    if jaw_mode == 'rotate':
        key(jaw, 'rotation_euler', s + 8, (0, 0.06, 0))
        for f, a in [(s + 18, 1.0), (s + 26, 0.85), (s + 32, 1.0), (s + 38, 0.85), (s + 44, 1.0)]:
            key(jaw, 'rotation_euler', f, (0, -jaw_open * a, 0))
    else:
        key(jaw, 'location', s + 8, (jl[0], jl[1], jl[2] + 0.006))
        for f, a in [(s + 18, 1.0), (s + 26, 0.85), (s + 32, 1.0), (s + 38, 0.85), (s + 44, 1.0)]:
            key(jaw, 'location', f, (jl[0], jl[1], jl[2] - jaw_open * a))
            key(jaw, 'scale', f, (1 + 0.04 * a, 1, 1 + 0.15 * a))

roar(dh, dj, 4, lift=0.14, jaw_open=0.24, jaw_mode='rotate')     # 龍：側面，下顎繞關節轉開
roar(th, tj, 46, lift=0.0, jaw_open=0.022, jaw_mode='drop')       # 虎：正面，下顎往下掉

def breathe(ob, amp, waves, phase_keys):
    """兩個形狀鍵交替，做出身體起伏的波動（glTF morph target）"""
    ob.shape_key_add(name='Basis')
    for k, ph in enumerate([0, math.pi / 2]):
        sk = ob.shape_key_add(name=f'wave{k}')
        xs = [v.co.x for v in ob.data.vertices]; mn, mx = min(xs), max(xs)
        for v, d in zip(sk.data, ob.data.vertices):
            t = (d.co.x - mn) / (mx - mn)
            d_z = amp * math.sin(t * math.pi * waves + ph) * (0.4 + 0.6 * (d.co.z - min(v2.co.z for v2 in ob.data.vertices) + 1e-6) / (max(v2.co.z for v2 in ob.data.vertices) - min(v2.co.z for v2 in ob.data.vertices)))
            v.co = (d.co.x, d.co.y, d.co.z + d_z)
    keys = ob.data.shape_keys.key_blocks
    for f, a, b in phase_keys:
        keys['wave0'].value = a; keys['wave0'].keyframe_insert('value', frame=f)
        keys['wave1'].value = b; keys['wave1'].keyframe_insert('value', frame=f)

cyc = [(1, 0, 0), (16, 1, 0), (31, 0, 1), (46, -0.0, 0), (61, 1, 0), (76, 0, 1), (91, 0, 0), (106, 1, 0), (120, 0, 0)]
breathe(objs['dragon_body'], 0.012, 3, cyc)
breathe(objs['tiger_body'], 0.006, 1, [(1, 0, 0), (30, 1, 0), (60, 0, 0), (90, 1, 0), (120, 0, 0)])

# 讓循環平順：所有曲線改成平滑緩入緩出
for ob in sc.objects:
    for data in [ob, getattr(ob.data, 'shape_keys', None)]:
        ad = getattr(data, 'animation_data', None)
        if ad and ad.action:
            try: curves = ad.action.fcurves
            except AttributeError: curves = [c for layer in ad.action.layers for strip in layer.strips for cb in strip.channelbags for c in cb.fcurves]
            for fc in curves:
                for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'

# ---------- 預覽相機 ----------
cam_data = bpy.data.cameras.new('PreviewCam'); cam_data.type = 'ORTHO'; cam_data.ortho_scale = 1.02
cam = bpy.data.objects.new('PreviewCam', cam_data); sc.collection.objects.link(cam)
cam.location = (0, -3, 0); cam.rotation_euler = (math.pi / 2, 0, 0); sc.camera = cam

# ---------- 儲存與匯出 ----------
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(DIR, 'pagoda.blend'))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(DIR, 'pagoda.glb'), export_format='GLB',
    use_active_scene=True, export_cameras=False, export_lights=False,
    export_animations=True, export_animation_mode='SCENE', export_morph=True,
    export_yup=True, export_image_format='AUTO')
result = {'objects': [o.name for o in sc.objects], 'glb': os.path.getsize(os.path.join(DIR, 'pagoda.glb'))}
