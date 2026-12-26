"""作った形を、いくつかの向きから見る（確認用）。Blenderで描く。 blender -b -P look.py -- in.npz out.png [向き…]"""
import sys, math, bpy, numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
d = np.load(a[0]); col = bpy.context.scene.collection
colors = {"body": (.23, .1, .045), "hair": (.03, .02, .015), "white": (.8, .8, .78), "dark": (.03, .03, .035), "silk": (.7, .06, .05), "skin": (.6, .35, .24), "leather": (.05, .025, .015)}
for k in [k[2:] for k in d.files if k.startswith("p_")]:
    m = bpy.data.meshes.new(k); m.from_pydata(d["p_" + k].tolist(), [], d["f_" + k].tolist()); m.shade_smooth()
    o = bpy.data.objects.new(k, m); col.objects.link(o)
    mat = bpy.data.materials.new(k); mat.use_nodes = True; b = mat.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*colors.get(k.split("_")[0], (.5, .5, .5)), 1); b.inputs["Roughness"].default_value = .45; m.materials.append(mat)
s = bpy.context.scene; s.render.engine = "BLENDER_EEVEE"; s.view_settings.view_transform = "AgX"
w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.75, .82, .9, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .7
for r, e in (((.9, .2, .6), 3.5), ((1.1, -.3, -2.4), 1.2)):
    l = bpy.data.objects.new("l", bpy.data.lights.new("l", "SUN")); l.data.energy = e; l.data.angle = .1; l.rotation_euler = r; col.objects.link(l)
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); col.objects.link(cam); s.camera = cam; cam.data.type = "ORTHO"
VIEW = {"side": ((.25, -6, 1.1), (.25, 0, 1.1), 2.95), "front": ((7, 0, 1.25), (0, 0, 1.15), 2.4), "back": ((-7, 0, 1.4), (0, 0, 1.1), 2.4), "quarter": ((4.5, -4.5, 2.2), (.2, 0, 1.12), 2.75), "rear": ((-4.5, -4.5, 2.2), (.1, 0, 1.12), 2.75), "head": ((3.2, -3.2, 2.1), (1.25, 0, 1.75), .95), "headside": ((1.25, -5, 1.75), (1.25, 0, 1.75), .95), "top": ((.2, -.01, 8), (.2, 0, 1), 2.95), "rider": ((3.5, -4, 2.7), (.2, 0, 1.75), 1.5)}
for v in a[2:] or ["side", "quarter", "front", "head"]:
    p, t, z = VIEW[v]; cam.location = p; cam.rotation_euler = (Vector(t) - Vector(p)).to_track_quat("-Z", "Y").to_euler(); cam.data.ortho_scale = z
    s.render.resolution_x, s.render.resolution_y = (1000, 800); s.render.filepath = f"{a[1]}_{v}.png"; bpy.ops.render.render(write_still=True)
