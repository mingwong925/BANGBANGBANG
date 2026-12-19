"""Run with Blender --background --factory-startup --python build_town.py."""
import math
from pathlib import Path

import bpy

out = Path(__file__).parent / "assets" / "models" / "dusty-mile"
bpy.ops.wm.read_factory_settings(use_empty=True)
materials = {}


def finish(color, bevel=0):
    obj = bpy.context.object
    if color not in materials:
        mat = bpy.data.materials.new(color)
        mat.use_nodes = True
        mat.diffuse_color = [(int(color[i:i+2], 16) / 255)**2.2 for i in (0, 2, 4)] + [1]
        shader = next(node for node in mat.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
        shader.inputs["Base Color"].default_value = mat.diffuse_color
        materials[color] = mat
    obj.data.materials.append(materials[color])
    if bevel:
        mod = obj.modifiers.new("Rounded", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    return obj


def block(x, y, z, w, d, h, color, bevel=.04):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    bpy.context.object.dimensions = (w, d, h)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(color, bevel)


def post(x, y, z, r, h, color):
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r, depth=h, location=(x, y, z))
    return finish(color, .035)


dark, oak, sand, glass = "34160d", "91451f", "edac58", "102530"
block(0, 12, -.15, 120, 100, .3, "e6a35a")
for side, labels in [(-1, ["HOTEL", "BANK", "STABLES", "POST"]), (1, ["SALOON", "SHERIFF", "STORE", "INN"])]:
    for i, label in enumerate(labels):
        x, y = side * (7 + i * .25), 6 + 7 * i
        h = 6.1 + (i + side) % 3 * .65
        wall = ["9e4822", "b77638", "72322a", "476a65"][i if side > 0 else 3-i]
        block(x, y, h/2, 6, 6, h, wall)
        for j in range(1, 15):
            block(x, y-3, j*.39, 6, .05, .026, oak, 0)
        for z in (3.4, h):
            block(x, y-.35, z, 6.6, 6.9, .23, dark)
            block(x, y-3.82, z+.1, 6.65, .12, .15, oak)
        for dx in (-2.7, 0, 2.7):
            block(x+dx, y-3.65, 1.7, .2, .2, 3.4, dark)
        for dx in (-1.65, 1.65):
            for z in (1.65, 4.45):
                block(x+dx, y-3.08, z, 1.54, .13, 1.68, sand)
                block(x+dx, y-3.17, z, 1.32, .1, 1.49, glass)
                block(x+dx, y-3.25, z, .08, .06, 1.5, oak)
                block(x+dx, y-3.25, z, 1.4, .06, .08, oak)
        block(x, y-3.3, h-.55, 5.9, .25, 1.45, dark)
        block(x, y-3.45, h-.55, 5.65, .1, 1.21, sand)
        bpy.ops.object.text_add(location=(x, y-3.52, h-.55), rotation=(math.pi/2, 0, 0))
        font = bpy.context.object.data
        font.body, font.align_x, font.align_y = label, "CENTER", "CENTER"
        font.size, font.extrude = 1.1, .04
        bpy.ops.object.convert(target="MESH")
        finish(dark)
        for j in range(3):
            px, py = x-side*3.5, y+j
            post(px, py, .6, .46, 1.2, oak)
            for z in (.2, 1):
                post(px, py, z, .48, .1, glass)

for x, y in ((-3, 4), (3.1, 6), (-2.9, 16), (3.4, 24)):
    for dx, h in ((0, 3.1), (.48, 2.2), (-.45, 1.7)):
        post(x+dx, y, (h+abs(dx)*2)/2, .18, h-abs(dx)*2, "407831")
        block(x+dx/2, y, 1.12, .55, .31, .34, "407831", .14)
for dx in (-1, 1):
    for dy in (-1, 1):
        block(1.6+dx, 19+dy, 3, .24, .24, 6, dark)
    block(1.6, 18, 3, .17, .18, 5.5, oak).rotation_euler.y = dx*.36
post(1.6, 19, 7, 1.54, 2.8, oak)
for z in (5.7, 6.2, 8.1):
    post(1.6, 19, z, 1.6, .15, dark)
bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=1.9, depth=1.25, location=(1.6, 19, 9))
finish("763328")
for i in range(-9, 10):
    x = i * 3.7
    block(x, 35, 1, 5, 6, 7+4*math.sin(i*3.6), "ac5634", .7)
for x, z in ((-11, 10), (10, 12), (-2, 9)):
    for j in (-1, 0, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, location=(x+2*j, 29, z))
        finish("fffafa").scale = (2.7, 1, 1.6-abs(j)*.65)

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out.with_suffix(".blend")))
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.convert(target="MESH")
bpy.ops.object.join()
bpy.ops.export_scene.gltf(filepath=str(out.with_suffix(".glb")), export_format="GLB")
