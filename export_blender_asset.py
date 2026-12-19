import sys

import bpy
from mathutils import Vector


args = sys.argv[sys.argv.index("--") + 1 :]
group, owner, origin_x, origin_y, origin_z, output_path = args
origin = Vector((float(origin_x), float(origin_y), float(origin_z)))

asset_objects = [
    obj
    for obj in bpy.context.scene.objects
    if obj.get("asset_group") == group and (not owner or obj.get("asset_owner") == owner)
]
if not asset_objects:
    raise RuntimeError(f"No objects found for asset group: {group}/{owner}")

for obj in asset_objects:
    obj.location -= origin

asset_set = set(asset_objects)
for obj in list(bpy.data.objects):
    if obj not in asset_set:
        bpy.data.objects.remove(obj, do_unlink=True)

scene = bpy.context.scene
scene.camera = None

targets = {
    "character": (Vector((0, 0, 1.45)), Vector((0, 6, 3.2)), 42),
    "chair": (Vector((0, 0, 1.2)), Vector((4, 6, 3.6)), 38),
    "table": (Vector((0, 0, 0.9)), Vector((0, 12, 9)), 32),
    "revolver": (Vector((0, 0, 0)), Vector((4, 6, 3)), 38),
    "environment": (Vector((0, -5, 3)), Vector((0, 12, 9)), 26),
}
target, camera_position, lens = targets[group]

camera_data = bpy.data.cameras.new("AssetCamera")
camera = bpy.data.objects.new("AssetCamera", camera_data)
scene.collection.objects.link(camera)
camera.location = camera_position
camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
camera.data.lens = lens
scene.camera = camera

for name, location, energy, size in [
    ("Asset key light", (-5, 5, 9), 1500, 7),
    ("Asset fill light", (5, 3, 6), 700, 8),
]:
    light_data = bpy.data.lights.new(name, "AREA")
    light_data.energy = energy
    light_data.shape = "DISK"
    light_data.size = size
    light = bpy.data.objects.new(name, light_data)
    scene.collection.objects.link(light)
    light.location = location

scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x = 1024
scene.render.resolution_y = 1024
scene.render.resolution_percentage = 100

bpy.ops.object.select_all(action="DESELECT")
for obj in asset_objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = asset_objects[0]

for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            region = area.spaces.active.region_3d
            region.view_location = target
            region.view_distance = 7 if group in ("character", "chair", "revolver") else 13
            region.view_rotation = camera.rotation_euler.to_quaternion()
            region.view_perspective = "PERSP"

bpy.ops.wm.save_as_mainfile(filepath=output_path)
print(f"Saved independent {group} Blender asset: {output_path}")
