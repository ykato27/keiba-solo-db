"""Blender の中で動く。骨から体の表面へ熱が伝わる量で、重みを決める。"""
import sys
import bpy
import numpy as np
src, out = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
d = np.load(src); col = bpy.context.scene.collection
m = bpy.data.meshes.new("m"); m.from_pydata((d["p"] * 10).tolist(), [], d["f"].tolist()); o = bpy.data.objects.new("m", m); col.objects.link(o)
arm = bpy.data.armatures.new("a"); r = bpy.data.objects.new("a", arm); col.objects.link(r)
bpy.context.view_layer.objects.active = r; bpy.ops.object.mode_set(mode="EDIT")
made = []
for i, (a, b, q) in enumerate(zip(d["a"], d["b"], d["parent"])):
    e = arm.edit_bones.new(f"b{i}"); e.head, e.tail = a * 10, b * 10; made.append(e)
    if q >= 0: e.parent = made[q]
    if i in (8, 9, 10, 11): e.use_deform = False  # 尾の骨は毛だけを動かす
bpy.ops.object.mode_set(mode="OBJECT")
o.select_set(True); r.select_set(True); bpy.context.view_layer.objects.active = r
bpy.ops.object.parent_set(type="ARMATURE_AUTO")
w = np.zeros((len(m.vertices), len(d["a"])), np.float32); g = {x.index: int(x.name[1:]) for x in o.vertex_groups}
for v in m.vertices:
    for x in v.groups: w[v.index, g[x.group]] = x.weight
s = w.sum(1); print("重みのない点", int((s < 1e-4).sum()))
np.save(out, w / np.maximum(s, 1e-6)[:, None])
