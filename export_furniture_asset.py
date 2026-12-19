import os
import sys

import bpy
from mathutils import Vector


args = sys.argv[sys.argv.index("--") + 1:]
asset_name, output_base = args
asset = bpy.data.objects.get(asset_name)
if asset is None or asset.type != "MESH":
    raise RuntimeError(f"Furniture mesh not found: {asset_name}")

for obj in list(bpy.context.scene.objects):
    if obj != asset and obj.type == "MESH":
        bpy.data.objects.remove(obj, do_unlink=True)

asset.location = (0, 0, 0)
asset["asset_origin"] = "centered at bottom"
scene = bpy.context.scene
if scene.camera:
    dimensions = asset.dimensions
    largest_dimension = max(dimensions)
    target = Vector((0, 0, dimensions.z * 0.48))
    direction = Vector((0.487, -0.873, 0.437)).normalized()
    scene.camera.location = target + direction * largest_dimension * 2.4
    scene.camera.rotation_euler = (target - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera.data.lens = 50

scene.render.resolution_x = 900
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.render.filepath = output_base + "-preview.png"

bpy.ops.file.pack_all()
bpy.ops.object.select_all(action="DESELECT")
asset.select_set(True)
bpy.context.view_layer.objects.active = asset
bpy.ops.wm.save_as_mainfile(filepath=output_base + ".blend")
bpy.ops.render.render(write_still=True)

bpy.ops.export_scene.gltf(
    filepath=output_base + ".glb",
    export_format="GLB",
    use_selection=True,
    export_cameras=False,
    export_lights=False,
    export_extras=True,
)
bpy.ops.export_scene.fbx(
    filepath=output_base + ".fbx",
    use_selection=True,
    object_types={"MESH"},
    path_mode="COPY",
    embed_textures=True,
)
print(f"Exported independent {asset_name}: {output_base}")
