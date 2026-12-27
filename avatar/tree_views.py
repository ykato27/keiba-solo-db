"""木の原本を、横から見た画像（色・向き・陰りの3種）に描き出す。scenery.py が Blender で動かす。

使い方: blender -b --factory-startup --python avatar/tree_views.py -- <原本.gltf> <出力フォルダ> <角度,角度,…>
"""

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

src, out, turns = sys.argv[sys.argv.index("--") + 1:]
out = Path(out)
out.mkdir(parents=True, exist_ok=True)
SIZE = 768

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene
points = [o.matrix_world @ v.co for o in scene.objects if o.type == "MESH" for v in o.data.vertices]
low, high = min(p.z for p in points), max(p.z for p in points)
foot = [p for p in points if p.z < low + (high - low) * .04]
cx, cy = (sum(p[i] for p in foot) / len(foot) for i in (0, 1))
reach = max(math.hypot(p.x - cx, p.y - cy) for p in points)
cell = max(high - low, reach * 2) * 1.03

scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for d in prefs.devices:
    d.use = True
scene.cycles.device = "GPU"
scene.cycles.samples = 96
scene.cycles.use_denoising = False
scene.cycles.transparent_max_bounces = 32
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = SIZE
scene.world = bpy.data.worlds.new("w")
scene.world.light_settings.distance = (high - low) * .22  # 葉のかたまりの中が暗くなる程度
layer = scene.view_layers[0]
layer.use_pass_diffuse_color = layer.use_pass_normal = layer.use_pass_ambient_occlusion = True
layer.pass_alpha_threshold = 0
image = scene.render.image_settings
if hasattr(image, "media_type"):
    image.media_type = "MULTI_LAYER_IMAGE"
image.file_format = "OPEN_EXR_MULTILAYER"
image.color_depth = "32"

camera = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
camera.data.type = "ORTHO"
camera.data.ortho_scale = cell
camera.data.clip_end = cell * 8
scene.collection.objects.link(camera)
scene.camera = camera
views = []
for turn in turns.split(","):
    a = math.radians(float(turn))
    look = Vector((-math.cos(a), -math.sin(a), 0))
    camera.location = Vector((cx, cy, low + cell / 2)) - look * cell * 3
    camera.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    m = camera.matrix_world.to_3x3()
    scene.render.filepath = str(out / f"{turn}.exr")
    bpy.ops.render.render(write_still=True)
    views.append({"file": f"{turn}.exr", "right": list(m.col[0]), "up": list(m.col[1]), "back": list(m.col[2])})
(out / "views.json").write_text(json.dumps({"cell": cell, "height": high - low, "views": views}))
print("VIEWS", src, "cell", round(cell, 2), "height", round(high - low, 2))
