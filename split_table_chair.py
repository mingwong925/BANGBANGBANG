import os
import subprocess
import math
from array import array

import bpy
import bmesh
from mathutils import Vector


ROOT = os.path.dirname(os.path.abspath(__file__))
SOURCE_FBX = os.path.join(ROOT, "FBX", "table_chair.fbx")
TEXTURE_DIR = os.path.join(ROOT, "FBX", "table_chair")
OUTPUT_DIR = os.path.join(ROOT, "assets", "models")
COMBINED_BLEND = os.path.join(OUTPUT_DIR, "western-furniture.blend")
COMBINED_GLB = os.path.join(OUTPUT_DIR, "western-furniture.glb")
COMBINED_PREVIEW = os.path.join(OUTPUT_DIR, "western-furniture-preview.png")
EXPORTER = os.path.join(ROOT, "export_furniture_asset.py")

os.makedirs(OUTPUT_DIR, exist_ok=True)


def build_material(mesh):
    material = next(
        (slot.material for slot in mesh.material_slots if slot.material is not None),
        None,
    )
    if material is None:
        material = bpy.data.materials.new("Western furniture PBR")
        mesh.data.materials.append(material)
    material.use_nodes = True
    shader = next(
        (node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"),
        None,
    )
    output = next(
        (node for node in material.node_tree.nodes if node.type == "OUTPUT_MATERIAL"),
        None,
    )
    if shader is None or output is None:
        raise RuntimeError("The furniture material is missing its Principled shader output.")

    nodes = material.node_tree.nodes
    for node in list(nodes):
        if node.type not in {"BSDF_PRINCIPLED", "OUTPUT_MATERIAL"}:
            nodes.remove(node)
    material.node_tree.links.clear()
    material.node_tree.links.new(shader.outputs["BSDF"], output.inputs["Surface"])

    names = {
        "base_color": "texture_pbr_20250901.png",
        "metallic": "texture_pbr_20250901_metallic.png",
        "roughness": "texture_pbr_20250901_roughness.png",
        "normal": "texture_pbr_20250901_normal.png",
    }
    images = {
        key: bpy.data.images.load(os.path.join(TEXTURE_DIR, filename), check_existing=True)
        for key, filename in names.items()
    }
    base = images["base_color"]
    width, height = base.size
    for image in images.values():
        if tuple(image.size) != (width, height):
            image.scale(width, height)
    base.pack()
    images["normal"].colorspace_settings.name = "Non-Color"
    images["normal"].pack()
    images["metallic"].colorspace_settings.name = "Non-Color"
    images["roughness"].colorspace_settings.name = "Non-Color"

    map_width = min(width, 2048)
    map_height = min(height, 2048)
    images["metallic"].scale(map_width, map_height)
    images["roughness"].scale(map_width, map_height)
    count = map_width * map_height * 4
    metallic_pixels = array("f", [0.0]) * count
    roughness_pixels = array("f", [0.0]) * count
    images["metallic"].pixels.foreach_get(metallic_pixels)
    images["roughness"].pixels.foreach_get(roughness_pixels)
    packed_pixels = array("f", [0.0]) * count
    for index in range(0, count, 4):
        packed_pixels[index + 1] = roughness_pixels[index]
        packed_pixels[index + 2] = metallic_pixels[index]
        packed_pixels[index + 3] = 1.0
    metallic_roughness = bpy.data.images.new(
        "Furniture Metallic Roughness",
        width=map_width,
        height=map_height,
        alpha=False,
    )
    metallic_roughness.pixels.foreach_set(packed_pixels)
    metallic_roughness.colorspace_settings.name = "Non-Color"
    metallic_roughness.pack()
    bpy.data.images.remove(images["metallic"])
    bpy.data.images.remove(images["roughness"])

    mr_node = nodes.new("ShaderNodeTexImage")
    mr_node.name = "Furniture Metallic Roughness"
    mr_node.image = metallic_roughness
    separate = nodes.new("ShaderNodeSeparateColor")
    separate.mode = "RGB"
    material.node_tree.links.new(mr_node.outputs["Color"], separate.inputs["Color"])
    material.node_tree.links.new(separate.outputs["Blue"], shader.inputs["Metallic"])
    material.node_tree.links.new(separate.outputs["Green"], shader.inputs["Roughness"])

    base_node = nodes.new("ShaderNodeTexImage")
    base_node.name = "Furniture Base Color"
    base_node.image = base
    material.node_tree.links.new(base_node.outputs["Color"], shader.inputs["Base Color"])

    normal_node = nodes.new("ShaderNodeTexImage")
    normal_node.name = "Furniture Normal"
    normal_node.image = images["normal"]
    normal_map = nodes.new("ShaderNodeNormalMap")
    material.node_tree.links.new(normal_node.outputs["Color"], normal_map.inputs["Color"])
    material.node_tree.links.new(normal_map.outputs["Normal"], shader.inputs["Normal"])


def center_at_base(obj):
    coordinates = [vertex.co for vertex in obj.data.vertices]
    center = Vector((
        (min(vertex.x for vertex in coordinates) + max(vertex.x for vertex in coordinates)) / 2,
        (min(vertex.y for vertex in coordinates) + max(vertex.y for vertex in coordinates)) / 2,
        min(vertex.z for vertex in coordinates),
    ))
    for vertex in obj.data.vertices:
        vertex.co -= center
    obj.location = center
    obj["asset_type"] = "table" if obj.name == "WesternPokerTable" else "chair"


def prepare_preview(objects):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    scene.world.color = (0.18, 0.18, 0.18)
    bpy.ops.object.camera_add(location=(1.25, -1.75, 1.18))
    camera = bpy.context.object
    camera.name = "Furniture Preview Camera"
    target = Vector((0, 0, 0.25))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 50
    scene.camera = camera
    light_data = bpy.data.lights.new("Furniture Preview Key", "AREA")
    light = bpy.data.objects.new("Furniture Preview Key", light_data)
    scene.collection.objects.link(light)
    light.location = (-3, -4, 5)
    light_data.energy = 1100
    light_data.size = 4
    scene.render.filepath = COMBINED_PREVIEW

    for obj in objects:
        for polygon in obj.data.polygons:
            polygon.use_smooth = True


if not os.path.isfile(SOURCE_FBX):
    raise FileNotFoundError(f"Furniture FBX not found: {SOURCE_FBX}")
if not os.path.isdir(TEXTURE_DIR):
    raise FileNotFoundError(f"Furniture texture directory not found: {TEXTURE_DIR}")

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.fbx(filepath=SOURCE_FBX)

meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
if not meshes:
    raise RuntimeError("The furniture FBX contains no mesh objects.")
source = max(meshes, key=lambda obj: len(obj.data.vertices))
for obj in list(bpy.context.scene.objects):
    if obj != source:
        bpy.data.objects.remove(obj, do_unlink=True)

bpy.ops.object.select_all(action="DESELECT")
source.select_set(True)
bpy.context.view_layer.objects.active = source
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.separate(type="LOOSE")
bpy.ops.object.mode_set(mode="OBJECT")

parts = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
if len(parts) != 2:
    raise RuntimeError(f"Expected two disconnected table/chair meshes, found {len(parts)}")
parts.sort(key=lambda obj: len(obj.data.vertices), reverse=True)
table, chair = parts
table.name = "WesternPokerTable"
table.data.name = "WesternPokerTableMesh"
chair.name = "WesternSaloonChair"
chair.data.name = "WesternSaloonChairMesh"
center_at_base(table)
center_at_base(chair)
combined_camera = Vector((1.25, -1.75, 1.18))
chair_to_camera = Vector((
    combined_camera.x - chair.location.x,
    combined_camera.y - chair.location.y,
    0,
))
chair.rotation_euler.z = math.atan2(chair_to_camera.y, chair_to_camera.x) - math.pi
chair["front_faces_camera"] = True
build_material(table)

for polygon in table.data.polygons:
    polygon.use_smooth = True
for polygon in chair.data.polygons:
    polygon.use_smooth = True

prepare_preview(parts)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=COMBINED_BLEND)
bpy.ops.render.render(write_still=True)

bpy.ops.object.select_all(action="DESELECT")
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = table
bpy.ops.export_scene.gltf(
    filepath=COMBINED_GLB,
    export_format="GLB",
    use_selection=True,
    export_cameras=False,
    export_lights=False,
    export_extras=True,
)

for name in ("WesternPokerTable", "WesternSaloonChair"):
    output_base = os.path.join(OUTPUT_DIR, name)
    command = [
        bpy.app.binary_path,
        "--background",
        COMBINED_BLEND,
        "--python",
        EXPORTER,
        "--",
        name,
        output_base,
    ]
    result = subprocess.run(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stdout)
    print(result.stdout.strip().splitlines()[-1])

print(f"Saved separate table and chair assets in {OUTPUT_DIR}")
