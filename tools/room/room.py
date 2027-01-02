# hypechess - the match room, modelled and rendered in Blender 5 (AGPL-3.0-or-later)
# blender -b -P room.py -- final 300 1   the room (out/room-final.png) and where things are in it (out/room.json)
# blender -b -P room.py -- men 90 1      every piece on every square (out/men.webp, out/men.json)
# blender -b -P room.py -- look 40 .45   a quick look
# Needs set/chess_set.gltf beside this file: "Chess Set" by Riley Queen, CC0, https://polyhaven.com/a/chess_set
import json, os, numpy as np
D = os.path.dirname(os.path.abspath(__file__)).replace(chr(92), '/') + '/'; [os.makedirs(D + k, exist_ok=True) for k in ('out', 'men')]
import bpy, bmesh, math, random, sys
from mathutils import Vector, Matrix
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; C = bpy.context.collection; random.seed(7)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(max(0, min(1, (x - a) / (b - a))))
def mat(name, col, rough=.5, metal=0, emit=None, power=0, bump=None, coat=0, spec=.5):
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links; b = N['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .15; b.inputs['Specular IOR Level'].default_value = spec
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = power
    if bump: # leather: fine grain and soft creases
        t = N.new('ShaderNodeTexCoord'); v = N.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value = bump; n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 9; n.inputs['Detail'].default_value = 5; n.inputs['Distortion'].default_value = 1.6
        b1 = N.new('ShaderNodeBump'); b1.inputs['Strength'].default_value = .16; b1.inputs['Distance'].default_value = .0016; b2 = N.new('ShaderNodeBump'); b2.inputs['Strength'].default_value = .5; b2.inputs['Distance'].default_value = .008
        L.new(t.outputs['Object'], v.inputs['Vector']); L.new(t.outputs['Object'], n.inputs['Vector']); L.new(v.outputs['Distance'], b1.inputs['Height']); L.new(n.outputs['Fac'], b2.inputs['Height']); L.new(b2.outputs['Normal'], b1.inputs['Normal']); L.new(b1.outputs['Normal'], b.inputs['Normal'])
        r = N.new('ShaderNodeMapRange'); r.inputs['To Min'].default_value = rough - .09; r.inputs['To Max'].default_value = rough + .12; L.new(n.outputs['Fac'], r.inputs['Value']); L.new(r.outputs['Result'], b.inputs['Roughness'])
    return m
def obj(name, verts, faces, mats, idx=None, smooth=True, sub=0, parent=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); [me.materials.append(m) for m in mats]
    if idx: me.polygons.foreach_set('material_index', idx)
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons)); me.update(); o = bpy.data.objects.new(name, me); C.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    if sub: s = o.modifiers.new('s', 'SUBSURF'); s.levels = s.render_levels = sub
    if parent: o.parent = parent
    return o
def tube(name, pts, r, m, parent=None, closed=False, res=3):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = res; sp = c.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts): p.co = (*q, 1)
    sp.use_cyclic_u = closed; c.materials.append(m); o = bpy.data.objects.new(name, c); C.objects.link(o); o.parent = parent; return o
def prim(kind, m, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), parent=None, bevel=0, **k):
    getattr(bpy.ops.mesh, 'primitive_%s_add' % kind)(**k); o = bpy.context.object; o.location = loc; o.scale = scale; o.rotation_euler = rot; o.data.materials.append(m); o.parent = parent
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    if kind == 'cube': o.data.transform(Matrix.Diagonal((*scale, 1))); o.scale = (1, 1, 1)
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'
    if kind in ('cylinder', 'cube'): e = o.modifiers.new('e', 'EDGE_SPLIT'); e.split_angle = math.radians(40)
    return o

def gpu(s, samples, w, h):
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    print('GPU', [(d.name, d.type, d.use) for d in p.devices]); s.render.engine = 'CYCLES'; s.cycles.device = 'GPU'; s.cycles.samples = samples; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPTIX'; s.cycles.use_adaptive_sampling = True; s.render.resolution_x = w; s.render.resolution_y = h; s.render.resolution_percentage = 100; s.render.threads_mode = 'FIXED'; s.render.threads = 4
from bpy_extras.object_utils import world_to_camera_view as proj
MODE = A[0]; SAM = int(A[1]) if len(A) > 1 else 48; SC = float(A[2]) if len(A) > 2 else .4; W, H = 3000, 1500
# ---------- a cushion: a sheet with a front and a back, shaped by functions ----------
def cushion(name, half, front, back, U, V, mats, pick, parent, sub=1):
    vs, fs, ix = [], [], []; W = U + 1
    for side in (0, 1):
        for j in range(V + 1):
            for i in range(W): u = i / U * 2 - 1; v = j / V; vs.append((half(u, v), (front if not side else back)(u, v), v))
    n = W * (V + 1)
    for j in range(V):
        for i in range(U): a = j * W + i; fs.append((a, a + 1, a + W + 1, a + W)); ix.append(pick((i + .5) / U * 2 - 1, (j + .5) / V, 0)); b = a + n; fs.append((b, b + W, b + W + 1, b + 1)); ix.append(pick((i + .5) / U * 2 - 1, (j + .5) / V, 1))
    rim = [i for i in range(W)] + [j * W + U for j in range(1, V + 1)] + [V * W + i for i in range(U - 1, -1, -1)] + [j * W for j in range(V - 1, 0, -1)]
    for a, b in zip(rim, rim[1:] + rim[:1]): fs.append((a, a + n, b + n, b)); ix.append(pick(1, .5, 1))
    return obj(name, vs, fs, mats, ix, True, sub, parent)

leather = mat('leather', (.013, .013, .014), .42, bump=300, coat=.06); steel = mat('steel', (.5, .51, .53), .26, 1); dark = mat('dark', (.014, .014, .015), .42); rubber = mat('rubber', (.01, .01, .01), .6); seam = mat('seam', (.006, .006, .006), .6)
def chair(name, y, turn): # a plain office chair: three pillows up the back, padded arms, five wheels
    R = bpy.data.objects.new(name, None); C.objects.link(R); T = bpy.data.objects.new(name + '-t', None); C.objects.link(T); T.parent = R
    wide = lambda v: .262 * (1 - .10 * sm(.72, 1, v)) * (1 - .10 * (max(0, v - .93) / .07) ** 2) * (1 - .06 * (max(0, .06 - v) / .06) ** 2)
    def puff(v): q = [0, .30, .56, .78, 1]; i = next(k for k in range(4) if v <= q[k + 1]); t = (v - q[i]) / (q[i + 1] - q[i]); return max(0, math.sin(t * math.pi)) ** .42
    front = lambda u, v: -.035 - .036 * puff(v) * (1 - .75 * abs(u) ** 5) - .03 * math.exp(-((v - .2) / .14) ** 2) - .026 * sm(.45, 1, abs(u)) * (1 - sm(.9, 1, abs(u))) - .018 * sm(.8, .95, v) * (1 - sm(.97, 1, v))
    back = lambda u, v: .052 * (1 - abs(u) ** 5) * (1 - .35 * sm(.9, 1, v)) + .006 * puff(v)
    b = cushion(name + '-b', lambda u, v: u * wide(v), front, back, 40, 80, [leather, leather], lambda u, v, s: 0, T, 1); b.scale = (1, 1, .74); b.location = (0, .225, .50); b.rotation_euler = (math.radians(-9), 0, 0)
    L = [(s * wide(v) * 1.0, .006, v * .74) for s in (-1, 1) for v in ([i / 50 for i in range(51)] if s < 0 else [i / 50 for i in range(50, -1, -1)])]; tube(name + '-w', L, .006, leather, b).scale = (1, 1, 1 / .74)
    seat = cushion(name + '-s', lambda u, v: u * .262 * (1 - .07 * sm(.86, 1, v)), lambda u, v: .058 + .016 * (1 - u * u) + .012 * puff(min(1, v)) - .05 * sm(.84, 1, v) ** 2 - .03 * sm(.9, 1, abs(u)) ** 2, lambda u, v: -.05 * (1 - .5 * abs(u) ** 5), 36, 44, [leather, leather], lambda u, v, s: 0, T)
    seat.data.transform(Matrix(((1, 0, 0, 0), (0, 0, -.52, .26), (0, 1, 0, 0), (0, 0, 0, 1)))); seat.data.flip_normals(); seat.location = (0, -.03, .455); seat.rotation_euler = (math.radians(-3), 0, 0)
    for s in (-1, 1): # arms: one bent bar with a pad on it
        P = [(s * .25, .10, .40), (s * .305, .10, .41), (s * .315, .11, .47), (s * .318, .13, .58), (s * .318, .11, .635), (s * .318, .03, .652), (s * .318, -.10, .648), (s * .318, -.165, .62), (s * .316, -.17, .55), (s * .312, -.13, .45), (s * .30, -.10, .41), (s * .25, -.10, .40)]
        c = tube(name + '-a', P, .0135, dark, T); sp = c.data.splines[0]; sp.type = 'NURBS'; sp.order_u = 4; sp.use_endpoint_u = True; c.data.resolution_u = 8
        a = prim('cube', leather, (s * .318, -.02, .668), (.066, .27, .036), parent=T, size=1); q = a.modifiers.new('b', 'BEVEL'); q.width = .0165; q.segments = 6; a.modifiers.move(1, 0); a.modifiers.remove(a.modifiers['e'])
    prim('cube', dark, (0, .0, .375), (.24, .30, .035), parent=T, size=1, bevel=.012); prim('cylinder', steel, (0, 0, .29), parent=R, radius=.025, depth=.2); prim('cylinder', dark, (0, 0, .2), parent=R, radius=.034, depth=.16)
    for i in range(5):
        t = math.radians(72 * i + 12); d = Vector((math.cos(t), math.sin(t), 0)); n = Vector((-d.y, d.x, 0)); vs = []
        for f, w, z0, z1 in ((.02, .034, .10, .155), (.16, .027, .088, .134), (.315, .02, .07, .097)): c = d * f; vs += [c + n * w + Vector((0, 0, z0)), c - n * w + Vector((0, 0, z0)), c - n * w * .6 + Vector((0, 0, z1)), c + n * w * .6 + Vector((0, 0, z1))]
        fs = [(0, 1, 2, 3), (8, 11, 10, 9)] + [(a + k, a + (k + 1) % 4, a + 4 + (k + 1) % 4, a + 4 + k) for a in (0, 4) for k in range(4)]; o = obj(name + '-l', vs, fs, [dark], None, True, 0, R); q = o.modifiers.new('b', 'BEVEL'); q.width = .007; q.segments = 3
        for s in (-1, 1): prim('cylinder', rubber, d * .305 + n * s * .016 + Vector((0, 0, .03)), (1, 1, 1), (math.pi / 2, 0, t), R, radius=.03, depth=.019, bevel=.005)
    R.location = (0, y, 0); R.rotation_euler = (0, 0, math.pi + turn if y < 0 else turn)
# ---------- wood, carpet, wall ----------
def wood(name, a, b, rough, scale=1, axis='X'):
    m = mat(name, a, rough, coat=.12); N = m.node_tree.nodes; L = m.node_tree.links; t = N.new('ShaderNodeTexCoord'); g = N.new('ShaderNodeMapping'); g.inputs['Scale'].default_value = (1.1 * scale, 15 * scale, 15 * scale) if axis == 'X' else (15 * scale, 1.1 * scale, 15 * scale); n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 2.2; n.inputs['Detail'].default_value = 9; n.inputs['Roughness'].default_value = .62; n.inputs['Distortion'].default_value = .7; r = N.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .32; r.color_ramp.elements[1].position = .7; r.color_ramp.elements[0].color = (*b, 1); r.color_ramp.elements[1].color = (*a, 1)
    L.new(t.outputs['Object'], g.inputs['Vector']); L.new(g.outputs['Vector'], n.inputs['Vector']); L.new(n.outputs['Fac'], r.inputs['Fac']); L.new(r.outputs['Color'], N['Principled BSDF'].inputs['Base Color']); u = N.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .05; u.inputs['Distance'].default_value = .002; L.new(n.outputs['Fac'], u.inputs['Height']); L.new(u.outputs['Normal'], N['Principled BSDF'].inputs['Normal']); return m
table = wood('table', (.20, .105, .052), (.105, .05, .024), .36); TZ = .735
prim('cube', table, (0, 0, TZ - .018), (1.45, .86, .036), size=1, bevel=.004)
for s in (-1, 1): prim('cube', table, (s * .60, 0, (TZ - .036) / 2), (.036, .66, TZ - .036), size=1, bevel=.003)
prim('cube', table, (0, 0, .50), (1.17, .024, .36), size=1, bevel=.003)
carpet = mat('carpet', (.052, .058, .072), .95, spec=.15); N = carpet.node_tree.nodes; n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 420; n.inputs['Detail'].default_value = 3; u = N.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .7; u.inputs['Distance'].default_value = .004; t = N.new('ShaderNodeTexCoord'); carpet.node_tree.links.new(t.outputs['Object'], n.inputs['Vector']); carpet.node_tree.links.new(n.outputs['Fac'], u.inputs['Height']); carpet.node_tree.links.new(u.outputs['Normal'], N['Principled BSDF'].inputs['Normal'])
prim('plane', carpet, size=24)
cloth = mat('cloth', (.085, .115, .16), .9, spec=.15); gap = .006
for i in range(-17, 8): prim('cube', cloth, (i * 1.2 + .3, 2.75, 1.6), (1.2 - gap, .05, 3.2), size=1, bevel=.006)
prim('cube', dark, (0, 2.70, .05), (24, .03, .10), size=1)
chair('near', -.93, math.radians(-9)); chair('far', .86, math.radians(5))
# ---------- board, pieces, clock, cards, paper, water ----------
SQ = .0555; BT = TZ + .016; light = wood('sq1', (.62, .44, .25), (.50, .33, .17), .38, 2.2, 'Y'); walnut = wood('sq2', (.20, .10, .05), (.13, .06, .03), .38, 2.2, 'Y'); rim = wood('rim', (.15, .075, .038), (.09, .042, .02), .36, 1.6)
bd = [prim('cube', rim, (0, 0, TZ + .0075), (SQ * 8 + .05, SQ * 8 + .05, .015), size=1, bevel=.003)]
for k, m in ((0, walnut), (1, light)): v = [((i + a - 4) * SQ, (j + b - 4) * SQ, BT) for i in range(8) for j in range(8) if (i + j) % 2 == k for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))]; bd.append(obj('sq%d' % k, v, [(q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 3) for q in range(32)], [m], None, False))
box = mat('boxwood', (.60, .40, .20), .30, coat=.35); ebony = mat('ebony', (.016, .012, .010), .28, coat=.4); MEN = {}
before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=D + 'set/chess_set.gltf'); new = [o for o in bpy.data.objects if o not in before]
for o in new:
    k = {'piece_pawn_white_01': 'P', 'piece_rook_white_01': 'R', 'piece_knight_white_01': 'N', 'piece_bishop_white_01': 'B', 'piece_queen_white': 'Q', 'piece_king_white': 'K'}.get(o.name)
    if k: MEN[k] = o.data
for o in new: bpy.data.objects.remove(o)
def man(k, c, x, y, turn): me = MEN[k].copy(); me.materials.clear(); me.materials.append(box if c == 'w' else ebony); o = bpy.data.objects.new('man', me); C.objects.link(o); o.scale = (.95, .95, .95); o.location = (x, y, BT); o.rotation_euler = (0, 0, turn); return o
spot = lambda f, r: ((f - 3.5) * SQ, (r - 3.5) * SQ) # as seen from the near chair: file to the right, rank away
body = mat('clock', (.03, .034, .042), .38); lcd = mat('lcd', (.30, .33, .28), .25); knob = mat('knob', (.12, .13, .14), .35)
CL = bpy.data.objects.new('clock', None); C.objects.link(CL); CL.location = (-.44, .0, TZ); CL.rotation_euler = (0, 0, math.radians(68))
v = [(-.098, -.045, 0), (.098, -.045, 0), (.098, .045, 0), (-.098, .045, 0), (-.098, -.018, .066), (.098, -.018, .066), (.098, .038, .066), (-.098, .038, .066)]; o = obj('cb', v, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], [body], None, False, 0, CL); q = o.modifiers.new('b', 'BEVEL'); q.width = .006; q.segments = 3
up = Vector((0, .027, .066)).normalized(); out = Vector((0, -.066, .027)).normalized(); mid = Vector((0, -.0315, .033)); LCD = [[mid + Vector((sx * .047 + a * .039, 0, 0)) + up * b * .019 + out * .0012 for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))] for sx in (-1, 1)]
for q in LCD: obj('lcd', [tuple(p) for p in q], [(3, 2, 1, 0)], [lcd], None, False, 0, CL)
k = prim('cube', knob, (0, .012, .073), (.15, .022, .009), (0, math.radians(3), 0), CL, size=1, bevel=.003)
card = mat('card', (.72, .71, .68), .6); CARD = []
for y in (-.235, .235):
    K = bpy.data.objects.new('card', None); C.objects.link(K); K.location = (.60, y, TZ); K.rotation_euler = (0, 0, math.radians(52)); w, h_, d = .115, .062, .030; fr = [(-w, -d, 0), (w, -d, 0), (w, 0, h_), (-w, 0, h_)]; obj('cf', fr, [(0, 1, 2, 3)], [card], None, False, 0, K); obj('cb', [(-w, d, 0), (w, d, 0), (w, 0, h_), (-w, 0, h_)], [(1, 0, 3, 2)], [card], None, False, 0, K); CARD.append((K, [Vector(fr[i]) for i in (3, 2, 1, 0)]))
paper = mat('paper', (.66, .66, .64), .7); pen = mat('pen', (.02, .03, .07), .3)
for y, s in ((-.30, 1), (.30, -1)): prim('cube', paper, (.335 * s + (.02 if s < 0 else 0) if s > 0 else -.36, y, TZ + .0008), (.13, .185, .0012), (0, 0, math.radians(6 * s)), size=1); prim('cylinder', pen, ((.425 if s > 0 else -.455), y, TZ + .0045), (1, 1, 1), (math.pi / 2, 0, math.radians(14 * s)), radius=.0042, depth=.135)
glass = mat('glass', (1, 1, 1), .02); glass.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value = 1; glass.node_tree.nodes['Principled BSDF'].inputs['IOR'].default_value = 1.33
prim('cylinder', glass, (.56, -.02, TZ + .045), radius=.030, depth=.09, vertices=48, bevel=.002); prim('cylinder', glass, (-.60, -.28, TZ + .045), radius=.030, depth=.09, vertices=48, bevel=.002)
# ---------- light: two soft panels in the ceiling, the rest of the room falls away ----------
def soft(x, y, z, e, sx, sy, at=None, col=(1, .96, .9)): L = bpy.data.lights.new('l', 'AREA'); L.energy = e; L.shape = 'RECTANGLE'; L.size = sx; L.size_y = sy; L.color = col; o = bpy.data.objects.new('l', L); C.objects.link(o); o.location = (x, y, z); o.visible_camera = False; o.rotation_euler = (Vector(at or (x, y, 0)) - o.location).to_track_quat('-Z', 'Y').to_euler(); L.spread = math.radians(130); return o
soft(-.1, .15, 2.9, 62, 1.5, .7); soft(1.9, -1.2, 2.9, 26, 1.2, .6, (0, -.5, .6), (.86, .93, 1)); soft(-2.4, 1.4, 2.9, 30, 1.2, .6, (-1.6, 2.2, .8), (.92, .96, 1)); soft(1.0, 2.2, 3.1, 20, 2.4, .3, (1.0, 2.9, 1.2), (.9, .95, 1))
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.5, .6, .75, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .035
# ---------- the camera stands behind your shoulder; the table is right of the middle, the flat board goes left ----------
c = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', c); C.objects.link(cam); S.camera = cam; cam.location = (1.08, -2.42, 2.06); cam.rotation_euler = (Vector((.0, .02, .72)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); c.sensor_fit = 'HORIZONTAL'; c.lens = 36 * 2150 / W; SX = 2150; c.shift_x = -(SX - W / 2) / W; c.shift_y = -.0
gpu(S, SAM, int(W * SC), int(H * SC)); S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.view_settings.exposure = .55; S.cycles.max_bounces = 8; S.render.use_persistent_data = True
bpy.context.view_layer.update(); px = lambda v: (lambda q: [round(q.x * W, 1), round((1 - q.y) * H, 1)])(proj(S, cam, Vector(v)))
START = 'RNBQKBNR'
if MODE in ('look', 'final'):
    if MODE == 'look': [man(k, 'w', *spot(i, 0), math.pi) for i, k in enumerate(START)]; [man('P', 'w', *spot(i, 1), 0) for i in range(8)]; [man(k, 'b', *spot(i, 7), 0) for i, k in enumerate(START)]; [man('P', 'b', *spot(i, 6), 0) for i in range(8)]
    S.render.image_settings.file_format = 'PNG'; S.render.filepath = D + 'out/room-%s.png' % MODE; bpy.ops.render.render(write_still=True)

if MODE == 'final': # where things are in the picture, for the page
    CL.matrix_world; q4 = lambda o, P: [n for p in P for n in px(o.matrix_world @ Vector(p))]
    json.dump({'size': [W, H], 'see': [2070, 820], 'clock': [q4(CL, q) for q in LCD], 'cards': [q4(K, P) for K, P in CARD], 'spots': [px((*spot(f, r), BT)) for r in range(8) for f in range(8)]}, open(D + 'out/room.json', 'w'))
if MODE == 'men': # every piece on every square, cut out with its shadow
    import time; t0 = time.time()
    for o in list(C.objects):
        if o.type in ('MESH', 'CURVE'):
            if o.name.startswith(('near', 'far')): o.is_holdout = True
            elif o in bd or o.data.materials[0] == table: o.is_shadow_catcher = True
            else: o.visible_camera = False
    S.render.film_transparent = True; S.render.use_border = S.render.use_crop_to_border = True; cn = [px((x, y, z)) for x in (-SQ * 4.3, SQ * 4.3) for y in (-SQ * 4.3, SQ * 4.3) for z in (BT, BT + .1)]; x0, x1, y0, y1 = (int(min(p[0] for p in cn)) - 14, int(max(p[0] for p in cn)) + 14, int(min(p[1] for p in cn)) - 8, int(max(p[1] for p in cn)) + 14)
    R_ = S.render; R_.border_min_x, R_.border_max_x, R_.border_min_y, R_.border_max_y = x0 / W, x1 / W, 1 - y1 / H, 1 - y0 / H; R_.image_settings.file_format = 'PNG'; R_.image_settings.color_mode = 'RGBA'; print('BOX', x0, y0, x1, y1)
    KIND = [(c_ + k, k, c_, 0 if k != 'N' else a) for c_ in 'wb' for k in 'PRBQKN' for a in ((0,) if k != 'N' else (math.pi, 0))]; SP = {}; part = []
    for name, k, c_, a in KIND:
        key = name + ('' if k != 'N' else '1' if a else '0'); SP[key] = [None] * 64 # N1 looks away from the camera, N0 towards it
        for fa in (0, 1):
            for ra in range(4):
                L = [(f, r_, man(k, c_, *spot(f, r_), a)) for f in range(fa, 8, 2) for r_ in range(ra, 8, 4)]; R_.filepath = D + 'men/m.png'; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(R_.filepath); im.colorspace_settings.name = 'Non-Color'; im.alpha_mode = 'CHANNEL_PACKED'; w_, h_ = im.size; g = np.empty(w_ * h_ * 4, 'f4'); im.pixels.foreach_get(g); g = g.reshape(h_, w_, 4)[::-1].copy(); bpy.data.images.remove(im); g[..., 3] = np.clip((g[..., 3] - .03) / .97, 0, 1)
                for f, r_, o in L:
                    P = [px(o.matrix_world @ Vector(b)) for b in o.bound_box]; a0, a1, b0, b1 = (max(0, int(min(p[0] for p in P)) - x0 - 7), min(w_, int(max(p[0] for p in P)) - x0 + 10), max(0, int(min(p[1] for p in P)) - y0 - 3), min(h_, int(max(p[1] for p in P)) - y0 + 8)); q = g[b0:b1, a0:a1]; ys, xs = np.where(q[..., 3] > .01); q = q[ys.min():ys.max() + 1, xs.min():xs.max() + 1]; part.append((key, r_ * 8 + f, q, a0 + int(xs.min()) + x0, b0 + int(ys.min()) + y0)); bpy.data.objects.remove(o)
        print('MEN', key, round(time.time() - t0, 1), flush=True)
    AW = 2048; part.sort(key=lambda p: -p[2].shape[0]); x = y = row = 0; at = []
    for p in part:
        h_, w_ = p[2].shape[:2]
        if x + w_ + 1 > AW: x = 0; y += row + 1; row = 0
        at.append((x, y)); x += w_ + 1; row = max(row, h_)
    AH = y + row; A_ = np.zeros((AH, AW, 4), 'f4')
    for p, (x, y) in zip(part, at): h_, w_ = p[2].shape[:2]; A_[y:y + h_, x:x + w_] = p[2]; SP[p[0]][p[1]] = [x, y, w_, h_, p[3], p[4]]
    o = bpy.data.images.new('atlas', AW, AH, alpha=True); o.colorspace_settings.name = 'Non-Color'; o.alpha_mode = 'CHANNEL_PACKED'; o.pixels.foreach_set(A_[::-1].ravel()); o.filepath_raw = D + 'out/men.webp'; o.file_format = 'WEBP'; o.save(quality=86); json.dump({k: [n for q in v for n in q] for k, v in SP.items()}, open(D + 'out/men.json', 'w'), separators=(',', ':')); print('ATLAS', AW, AH, len(part), os.path.getsize(D + 'out/men.webp'), round(time.time() - t0, 1))
