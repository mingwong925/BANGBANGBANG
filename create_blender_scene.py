import math
import os
import base64
import subprocess

import bpy
from mathutils import Euler, Vector


ROOT = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(ROOT, "assets")
ACTIVE_GROUP = "environment"
ACTIVE_OWNER = ""
os.makedirs(ASSETS, exist_ok=True)
GAME_CAMERA_LOCATION = (0, 10.5, 3.8)
GAME_CAMERA_TARGET = (0, -0.35, 1.9)
GAME_CAMERA_LENS = 24
TABLE_CENTER_Y = 1.9
CHARACTER_Y = -3.6
CHAIR_BACK_Y = CHARACTER_Y - 0.9
CHAIR_SEAT_Y = CHARACTER_Y - 0.23


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.materials, bpy.data.curves, bpy.data.meshes, bpy.data.cameras, bpy.data.lights):
        for datablock in datablocks:
            if datablock.users == 0:
                datablocks.remove(datablock)


def tag_asset(obj):
    if ACTIVE_GROUP:
        obj["asset_group"] = ACTIVE_GROUP
    if ACTIVE_OWNER:
        obj["asset_owner"] = ACTIVE_OWNER


def material(name, color, roughness=0.72, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = next((node for node in mat.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
    if shader is None:
        shader = mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
        output = next((node for node in mat.node_tree.nodes if node.type == "OUTPUT_MATERIAL"), None)
        if output is None:
            output = mat.node_tree.nodes.new("ShaderNodeOutputMaterial")
        mat.node_tree.links.new(shader.outputs["BSDF"], output.inputs["Surface"])
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return mat


def add_surface_texture(mat, color, pattern, size=256):
    image = bpy.data.images.new(f"{mat.name} surface", width=size, height=size, alpha=False)
    pixels = []
    for y in range(size):
        for x in range(size):
            noise_value = math.sin(x * 127.1 + y * 311.7) * 43758.5453
            noise = noise_value - math.floor(noise_value)
            if pattern == "wood":
                grain = math.sin(y * 0.17 + math.sin(x * 0.025 + y * 0.012) * 1.1)
                fine_grain = math.sin(y * 0.82 + math.sin(x * 0.055) * 1.7)
                variation = 0.96 + grain * 0.09 + fine_grain * 0.03 + (noise - 0.5) * 0.055
            elif pattern == "felt":
                weave = math.sin(x * 0.73) * math.sin(y * 0.73)
                variation = 0.96 + weave * 0.028 + (noise - 0.5) * 0.065
            elif pattern == "leather":
                pebble = math.sin(x * 0.23 + math.sin(y * 0.17)) * math.sin(y * 0.29)
                variation = 0.95 + pebble * 0.055 + (noise - 0.5) * 0.075
            else:
                variation = 0.98 + (noise - 0.5) * 0.045
            pixels.extend((
                min(max(color[0] * variation, 0), 1),
                min(max(color[1] * variation, 0), 1),
                min(max(color[2] * variation, 0), 1),
                1,
            ))
    image.pixels.foreach_set(pixels)
    image.pack()

    nodes = mat.node_tree.nodes
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    tex_coord = nodes.new("ShaderNodeTexCoord")
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    mat.node_tree.links.new(tex_coord.outputs["UV"], texture.inputs["Vector"])
    mat.node_tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])


def finish_object(obj, name, mat, bevel=0):
    obj.name = name
    tag_asset(obj)
    if mat:
        obj.data.materials.append(mat)
    if bevel:
        modifier = obj.modifiers.new("Soft edges", "BEVEL")
        modifier.width = bevel
        modifier.segments = 3
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    if obj.type == "MESH":
        for polygon in obj.data.polygons:
            polygon.use_smooth = polygon.area < 0.12
    return obj


def box(name, location, dimensions, mat, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish_object(obj, name, mat, bevel)


def sphere(name, location, scale, mat, segments=24):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=16, location=location)
    obj = bpy.context.object
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish_object(obj, name, mat)


def cylinder(name, location, radius, depth, mat, rotation=None, vertices=32, bevel=0):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=depth,
        location=location,
        rotation=rotation or (0, 0, 0),
    )
    return finish_object(bpy.context.object, name, mat, bevel)


def torus(name, location, major_radius, minor_radius, mat, rotation=None):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=48,
        minor_segments=12,
        major_radius=major_radius,
        minor_radius=minor_radius,
        location=location,
        rotation=rotation or (0, 0, 0),
    )
    return finish_object(bpy.context.object, name, mat)


def star_mesh(name, location, outer_radius, inner_radius, depth, mat):
    vertices = []
    for index in range(10):
        angle = math.pi / 2 + index * math.pi / 5
        radius = outer_radius if index % 2 == 0 else inner_radius
        vertices.append((math.cos(angle) * radius, math.sin(angle) * radius, 0))
    vertices.extend((x, y, depth) for x, y, _ in vertices[:])
    faces = [tuple(range(9, -1, -1)), tuple(range(10, 20))]
    for index in range(10):
        next_index = (index + 1) % 10
        faces.append((index, next_index, next_index + 10, index + 10))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    tag_asset(obj)
    return obj


def add_text(name, body, location, size, mat):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.size = size
    curve.extrude = 0.012
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler[0] = math.radians(90)
    obj.scale.x = -1
    obj.data.materials.append(mat)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.object
    tag_asset(obj)
    return obj


def add_building(name, x, y, width, height, wall_mat, sign_text=None):
    box(f"{name} facade", (x, y, height / 2), (width, 1.45, height), wall_mat, 0.08)
    box(f"{name} roof", (x, y - 0.04, height + 0.12), (width + 0.55, 1.8, 0.34), wood_dark, 0.08)

    for side in (-1, 1):
        window_x = x + side * width * 0.31
        box(f"{name} window frame", (window_x, y + 0.75, height * 0.59), (width * 0.22, 0.12, height * 0.22), wood_dark, 0.025)
        box(f"{name} window", (window_x, y + 0.82, height * 0.59), (width * 0.17, 0.05, height * 0.17), window_glass, 0.01)
        box(f"{name} window ledge", (window_x, y + 0.9, height * 0.46), (width * 0.25, 0.32, 0.1), wood_light, 0.025)

    if sign_text:
        sign_x = x - (1.6 if x > 0 else -1.6)
        sign_z = height * 0.81
        box(f"{name} sign board", (sign_x, y + 0.91, sign_z), (width * 0.78, 0.16, 0.68), wood_dark, 0.04)
        add_text(f"{name} sign letters", sign_text, (sign_x, y + 1.005, sign_z), 0.42, brass)


def add_card(name, x, y, rotation=0, size=1):
    global ACTIVE_GROUP, ACTIVE_OWNER
    previous_group, previous_owner = ACTIVE_GROUP, ACTIVE_OWNER
    ACTIVE_GROUP, ACTIVE_OWNER = "cards", name
    base = box(
        f"{name} card",
        (x, y, 1.28),
        (0.62 * size, 0.88 * size, 0.035),
        card_edge,
        0.035,
    )
    base.rotation_euler.z = rotation
    back = box(
        f"{name} back",
        (x, y, 1.301),
        (0.54 * size, 0.8 * size, 0.012),
        card_blue,
        0.025,
    )
    back.rotation_euler.z = rotation
    badge = cylinder(
        f"{name} badge",
        (x, y, 1.311),
        0.15 * size,
        0.012,
        brass,
        vertices=5,
    )
    badge.rotation_euler.z = rotation
    star_mesh(f"{name} star", (x, y, 1.32), 0.105 * size, 0.05 * size, 0.012, card_blue)
    ACTIVE_GROUP, ACTIVE_OWNER = previous_group, previous_owner


clear_scene()

wood_dark = material("Dark walnut", (0.19, 0.095, 0.052), 0.82)
wood = material("Warm oak", (0.42, 0.22, 0.11), 0.78)
wood_light = material("Sunlit oak", (0.61, 0.36, 0.18), 0.72)
wood_trim = material("Golden wood trim", (0.74, 0.48, 0.24), 0.62)
felt = material("Deep green table felt", (0.025, 0.19, 0.12), 0.98)
felt_trim = material("Felt gold piping", (0.67, 0.45, 0.17), 0.58, 0.25)
silver = material("Brushed revolver steel", (0.58, 0.59, 0.6), 0.25, 0.82)
silver_light = material("Steel highlights", (0.78, 0.78, 0.76), 0.22, 0.78)
gun_dark = material("Dark gunmetal", (0.055, 0.06, 0.065), 0.34, 0.68)
brass = material("Polished brass", (0.92, 0.68, 0.29), 0.3, 0.7)
grip = material("Revolver walnut grip", (0.25, 0.095, 0.05), 0.55)
white = material("Porcelain character", (0.91, 0.86, 0.77), 0.48)
eye_mat = material("Dark eyes", (0.035, 0.025, 0.025), 0.28)
hat_brown = material("Cowboy hat brown", (0.27, 0.13, 0.07), 0.78)
hat_cream = material("Cowboy hat cream", (0.66, 0.48, 0.27), 0.75)
hat_band = material("Dark leather hat band", (0.16, 0.07, 0.035), 0.72)
card_edge = material("Card cream edges", (0.91, 0.83, 0.68), 0.75)
card_blue = material("Card navy backs", (0.075, 0.14, 0.26), 0.72)
leather = material("Dark leather seat", (0.24, 0.085, 0.045), 0.62)
window_glass = material("Saloon window", (0.19, 0.28, 0.32), 0.25, 0.1)
desert = material("Desert ground", (0.61, 0.4, 0.22), 1)
building_red = material("Terracotta storefront", (0.52, 0.23, 0.12), 0.9)
building_gold = material("Sandstone storefront", (0.68, 0.43, 0.23), 0.9)
skyline = material("Distant adobe", (0.52, 0.35, 0.22), 0.9)
green = material("Cactus green", (0.11, 0.29, 0.13), 0.9)

for wood_material in (wood_dark, wood, wood_light, wood_trim, grip, hat_brown, hat_cream):
    add_surface_texture(wood_material, wood_material.diffuse_color[:3], "wood")
add_surface_texture(felt, felt.diffuse_color[:3], "felt")
add_surface_texture(leather, leather.diffuse_color[:3], "leather")
add_surface_texture(silver, silver.diffuse_color[:3], "metal")
add_surface_texture(silver_light, silver_light.diffuse_color[:3], "metal")

scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x = 768
scene.render.resolution_y = 1365
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX"
scene.world.color = (0.28, 0.49, 0.72)
scene.world.use_nodes = True
world_background = scene.world.node_tree.nodes.get("Background")
world_background.inputs["Color"].default_value = (0.28, 0.56, 0.91, 1)
world_background.inputs["Strength"].default_value = 0.8

key = bpy.data.lights.new("Warm saloon sunlight", "AREA")
key.energy = 1750
key.shape = "DISK"
key.size = 8
key_obj = bpy.data.objects.new("Warm saloon sunlight", key)
bpy.context.collection.objects.link(key_obj)
key_obj.location = (-5, 6, 12)
key_obj.rotation_euler = (math.radians(28), math.radians(-18), math.radians(-24))

fill = bpy.data.lights.new("Soft sky fill", "AREA")
fill.energy = 850
fill.size = 10
fill_obj = bpy.data.objects.new("Soft sky fill", fill)
bpy.context.collection.objects.link(fill_obj)
fill_obj.location = (5, 3, 8)

def add_reference_backdrop():
    reference_dir = os.path.join(ROOT, "REF")
    prefix = "獨立生成場景,不要人及桌面"
    references = [
        os.path.join(reference_dir, filename)
        for filename in os.listdir(reference_dir)
        if filename.startswith(prefix) and filename.lower().endswith(".png")
    ]
    if len(references) != 1:
        raise RuntimeError(f"Expected one Western street reference image, found {len(references)}")

    image = bpy.data.images.load(references[0], check_existing=False)
    target_width = 1280
    target_height = round(target_width * image.size[1] / image.size[0])
    image.scale(target_width, target_height)
    texture_dir = os.path.join(ASSETS, "textures")
    os.makedirs(texture_dir, exist_ok=True)
    image.filepath_raw = os.path.join(texture_dir, "western-town-backdrop.jpg")
    image.file_format = "JPEG"
    image.save()
    image.pack()

    backdrop_mat = bpy.data.materials.new("Western street reference backdrop")
    backdrop_mat.use_nodes = True
    nodes = backdrop_mat.node_tree.nodes
    nodes.clear()
    shader = nodes.new("ShaderNodeBsdfPrincipled")
    output = nodes.new("ShaderNodeOutputMaterial")
    tex_coord = nodes.new("ShaderNodeTexCoord")
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    backdrop_mat.node_tree.links.new(tex_coord.outputs["UV"], texture.inputs["Vector"])
    backdrop_mat.node_tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    emission_color = shader.inputs.get("Emission Color") or shader.inputs.get("Emission")
    if emission_color:
        backdrop_mat.node_tree.links.new(texture.outputs["Color"], emission_color)
        emission_strength = shader.inputs.get("Emission Strength")
        if emission_strength:
            emission_strength.default_value = 0.18
    shader.inputs["Roughness"].default_value = 1
    backdrop_mat.node_tree.links.new(shader.outputs["BSDF"], output.inputs["Surface"])

    camera_location = Vector(GAME_CAMERA_LOCATION)
    camera_target = Vector(GAME_CAMERA_TARGET)
    camera_rotation = (camera_target - camera_location).to_track_quat("-Z", "Y")
    camera_forward = camera_rotation @ Vector((0, 0, -1))
    distance = 35
    height = distance * 1.1
    width = height * scene.render.resolution_x / scene.render.resolution_y
    plane_location = camera_location + camera_forward * distance
    bpy.ops.mesh.primitive_plane_add(size=1, location=plane_location)
    plane = bpy.context.object
    plane.dimensions = (width, height, 0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    plane.rotation_euler = camera_rotation.to_euler()
    uv_layer = plane.data.uv_layers.active
    crop_width = (width / height) / (image.size[0] / image.size[1])
    crop_left = (1 - crop_width) / 2
    for uv in uv_layer.data:
        uv.uv.x = crop_left + uv.uv.x * crop_width
    finish_object(plane, "REF western town backdrop", backdrop_mat)


add_reference_backdrop()

# Round gaming table with green felt and layered wood edge.
ACTIVE_GROUP, ACTIVE_OWNER = "table", ""
cylinder("Table wood rim", (0, TABLE_CENTER_Y, 0.87), 4.9, 0.5, wood_dark, vertices=96, bevel=0.1)
cylinder("Table polished lip", (0, TABLE_CENTER_Y, 1.12), 4.86, 0.16, wood_light, vertices=96, bevel=0.055)
cylinder("Table felt", (0, TABLE_CENTER_Y, 1.22), 4.48, 0.07, felt, vertices=96)
torus("Outer brass table piping", (0, TABLE_CENTER_Y, 1.26), 4.58, 0.05, brass)
torus("Inner felt table line", (0, TABLE_CENTER_Y, 1.26), 4.12, 0.025, felt_trim)
cylinder("Table pedestal", (0, TABLE_CENTER_Y, 0.48), 0.42, 0.88, wood_dark, vertices=32, bevel=0.08)
cylinder("Pedestal brass collar", (0, TABLE_CENTER_Y, 0.79), 0.53, 0.17, brass, vertices=32, bevel=0.04)
cylinder("Pedestal foot hub", (0, TABLE_CENTER_Y, 0.22), 0.48, 0.22, wood, vertices=32, bevel=0.06)
for angle in (math.pi / 4, -math.pi / 4):
    foot = box("Cross table foot", (0, TABLE_CENTER_Y, 0.16), (2.55, 0.34, 0.25), wood_dark, 0.08)
    foot.rotation_euler.z = angle
for index in range(12):
    angle = index * math.tau / 12
    sphere(
        "Brass table stud",
        (math.cos(angle) * 4.7, TABLE_CENTER_Y + math.sin(angle) * 4.7, 1.18),
        (0.105, 0.105, 0.065),
        brass,
        16,
    )


def add_chair(x):
    global ACTIVE_GROUP, ACTIVE_OWNER
    previous_group, previous_owner = ACTIVE_GROUP, ACTIVE_OWNER
    ACTIVE_GROUP = "chair"
    ACTIVE_OWNER = "chair_left" if x < 0 else "chair_right"
    for side in (-1, 1):
        box("Chair back post", (x + side * 0.65, CHAIR_BACK_Y, 1.72), (0.17, 0.2, 1.62), wood_dark, 0.055)
    box("Chair top rail", (x, CHAIR_BACK_Y, 2.45), (1.45, 0.22, 0.23), wood_light, 0.07)
    box("Chair lower rail", (x, CHAIR_BACK_Y, 1.52), (1.3, 0.18, 0.2), wood_light, 0.05)
    for index in (-1, 0, 1):
        box("Chair back slat", (x + index * 0.34, CHAIR_BACK_Y, 1.98), (0.1, 0.12, 0.72), wood, 0.035)
    box("Cowboy chair seat", (x, CHAIR_SEAT_Y, 1.02), (1.6, 1.1, 0.18), wood, 0.07)
    cushion = sphere("Padded leather seat", (x, CHAIR_SEAT_Y, 1.16), (0.72, 0.48, 0.16), leather)
    cushion.rotation_euler.z = math.radians(-2)
    for side in (-1, 1):
        box("Chair leg", (x + side * 0.62, CHAIR_SEAT_Y, 0.52), (0.14, 0.14, 1), wood_dark, 0.035)
        box("Chair arm support", (x + side * 0.77, CHARACTER_Y, 1.39), (0.14, 0.14, 0.68), wood_dark, 0.035)
        box("Chair arm", (x + side * 0.77, CHARACTER_Y, 1.73), (0.18, 0.88, 0.16), wood_light, 0.045)
    box("Chair front stretcher", (x, CHARACTER_Y + 0.02, 0.55), (1.22, 0.13, 0.14), wood, 0.035)
    ACTIVE_GROUP, ACTIVE_OWNER = previous_group, previous_owner


def add_held_card(name, x, y, z, angle):
    global ACTIVE_GROUP, ACTIVE_OWNER
    previous_group, previous_owner = ACTIVE_GROUP, ACTIVE_OWNER
    ACTIVE_GROUP, ACTIVE_OWNER = "cards", name
    card = box(name, (x, y, z), (0.36, 0.045, 0.56), card_edge, 0.025)
    back = box(f"{name} blue back", (x, y + 0.03, z), (0.31, 0.012, 0.51), card_blue, 0.018)
    badge = cylinder(f"{name} badge", (x, y + 0.04, z), 0.1, 0.012, brass, rotation=(math.pi / 2, 0, 0), vertices=5)
    star = star_mesh(f"{name} star", (x, y + 0.05, z), 0.07, 0.034, 0.01, card_blue)
    star.rotation_euler.x = -math.pi / 2
    for obj in (card, back, badge, star):
        obj.rotation_euler.y = angle
    ACTIVE_GROUP, ACTIVE_OWNER = previous_group, previous_owner


def add_cowboy(x, hat_mat, facing_sign):
    global ACTIVE_GROUP, ACTIVE_OWNER
    add_chair(x)
    previous_group, previous_owner = ACTIVE_GROUP, ACTIVE_OWNER
    ACTIVE_GROUP = "character"
    ACTIVE_OWNER = "character_left" if x < 0 else "character_right"
    sphere("Cowboy torso", (x, CHARACTER_Y, 1.62), (0.55, 0.43, 0.55), white, 32)
    sphere("Cowboy head", (x, CHARACTER_Y, 2.55), (0.68, 0.59, 0.68), white, 32)
    for side in (-1, 1):
        sphere("Cowboy eye", (x + side * 0.21, CHARACTER_Y + 0.56, 2.56), (0.075, 0.065, 0.13), eye_mat, 20)
        sphere("Cowboy arm", (x + side * 0.56, CHARACTER_Y + 0.54, 1.62), (0.28, 0.28, 0.25), white)
        sphere("Cowboy hand", (x + side * 0.2, CHARACTER_Y + 0.78, 1.78), (0.19, 0.16, 0.17), white)
        sphere("Cowboy leg", (x + side * 0.22, CHARACTER_Y - 0.04, 0.78), (0.22, 0.24, 0.43), white)
        sphere("Cowboy foot", (x + side * 0.22, CHARACTER_Y + 0.27, 0.3), (0.25, 0.35, 0.16), white)

    ACTIVE_GROUP = "hat"
    sphere("Cowboy hat brim", (x, CHARACTER_Y, 3.19), (0.94, 0.72, 0.12), hat_mat, 32)
    for side in (-1, 1):
        brim_curl = sphere("Cowboy hat upturned brim", (x + side * 0.76, CHARACTER_Y, 3.24), (0.22, 0.3, 0.075), hat_mat, 24)
        brim_curl.rotation_euler.y = side * math.radians(16)
    sphere("Cowboy hat crown", (x, CHARACTER_Y, 3.47), (0.43, 0.38, 0.34), hat_mat, 32)
    band = torus("Cowboy hat band", (x, CHARACTER_Y, 3.34), 0.39, 0.045, hat_band)
    band.scale.y = 0.92
    if facing_sign < 0:
        sheriff_star = star_mesh("Hat sheriff star", (x + facing_sign * 0.23, CHARACTER_Y + 0.49, 3.43), 0.16, 0.075, 0.035, brass)
        sheriff_star.rotation_euler.x = -math.pi / 2
    if facing_sign > 0:
        feather = sphere("Cream hat feather", (x + 0.42, CHARACTER_Y + 0.02, 3.46), (0.09, 0.3, 0.045), hat_cream, 20)
        feather.rotation_euler.y = math.radians(-24)

    ACTIVE_GROUP, ACTIVE_OWNER = previous_group, previous_owner
    for index in range(3):
        add_held_card(
            f"Cowboy card {x} {index}",
            x + (index - 1) * 0.2,
            CHARACTER_Y + 0.82,
            1.83,
            (index - 1) * math.radians(11),
        )


add_cowboy(-2.0, hat_brown, -1)
add_cowboy(2.0, hat_cream, 1)

# Player's cards sit at the near edge of the table.
ACTIVE_GROUP = "player-hands"
for index, x in enumerate((-0.68, 0, 0.68)):
    add_card(f"Player hand card {index}", x, TABLE_CENTER_Y + 2.85, (index - 1) * 0.17, 1.06)

# Build the revolver in a side-on profile, then aim it toward the first-person camera.
gun_x, gun_y, gun_z = 0.0, 4.6, 2.2
gun_orientation = Euler((0, math.radians(-16), math.radians(88)), "XYZ").to_quaternion()
gun_origin = Vector((gun_x, gun_y, gun_z))
gun_scale = 1.35


def gun_position(local_location):
    return gun_origin + gun_orientation @ (Vector(local_location) * gun_scale)


def gun_rotation(local_rotation=(0, 0, 0)):
    return (gun_orientation @ Euler(local_rotation, "XYZ").to_quaternion()).to_euler()


def gun_box(name, location, dimensions, mat, bevel=0, rotation=(0, 0, 0)):
    obj = box(name, gun_position(location), tuple(value * gun_scale for value in dimensions), mat, bevel * gun_scale)
    obj.rotation_euler = gun_rotation(rotation)
    return obj


def gun_cylinder(name, location, radius, depth, mat, rotation=(0, 0, 0), vertices=32, bevel=0):
    obj = cylinder(
        name,
        gun_position(location),
        radius * gun_scale,
        depth * gun_scale,
        mat,
        vertices=vertices,
        bevel=bevel * gun_scale,
    )
    obj.rotation_euler = gun_rotation(rotation)
    return obj


def gun_sphere(name, location, scale, mat, rotation=(0, 0, 0)):
    obj = sphere(name, gun_position(location), tuple(value * gun_scale for value in scale), mat)
    obj.rotation_euler = gun_rotation(rotation)
    return obj


def gun_torus(name, location, major_radius, minor_radius, mat, rotation=(0, 0, 0)):
    obj = torus(name, gun_position(location), major_radius * gun_scale, minor_radius * gun_scale, mat)
    obj.rotation_euler = gun_rotation(rotation)
    return obj


def gun_star(name, location, outer_radius, inner_radius, depth, mat, rotation=(0, 0, 0)):
    obj = star_mesh(
        name,
        gun_position(location),
        outer_radius * gun_scale,
        inner_radius * gun_scale,
        depth * gun_scale,
        mat,
    )
    obj.rotation_euler = gun_rotation(rotation)
    return obj


ACTIVE_GROUP, ACTIVE_OWNER = "revolver", "revolver"
gun_cylinder("Revolver barrel", (0.78, 0, 0.38), 0.16, 1.38, silver, (0, math.pi / 2, 0), 48, 0.035)
gun_box("Barrel top rib", (0.77, 0, 0.55), (1.24, 0.13, 0.07), silver_light, 0.025)
gun_box("Front sight", (1.35, 0, 0.66), (0.12, 0.15, 0.12), silver_light, 0.025)
gun_cylinder("Muzzle collar", (1.49, 0, 0.38), 0.22, 0.16, silver_light, (0, math.pi / 2, 0), 48, 0.025)
gun_cylinder("Muzzle bore", (1.58, 0, 0.38), 0.145, 0.018, gun_dark, (0, math.pi / 2, 0), 48)
gun_torus("Muzzle steel rim", (1.59, 0, 0.38), 0.19, 0.035, silver_light, (0, math.pi / 2, 0))
gun_cylinder("Dark barrel interior", (1.585, 0, 0.38), 0.105, 0.02, gun_dark, (0, math.pi / 2, 0), 40)

gun_box("Revolver frame", (-0.08, 0, 0.2), (0.73, 0.43, 0.42), silver, 0.13)
gun_box("Revolver top strap", (0.16, 0, 0.49), (0.58, 0.42, 0.12), silver_light, 0.045)
gun_cylinder("GunCylinder", (-0.13, 0, 0.37), 0.34, 0.56, silver, (math.pi / 2, 0, 0), 48, 0.035)
gun_torus("Cylinder rim near", (-0.13, -0.29, 0.37), 0.29, 0.035, silver_light, (math.pi / 2, 0, 0))
gun_torus("Cylinder rim far", (-0.13, 0.29, 0.37), 0.29, 0.025, gun_dark, (math.pi / 2, 0, 0))
for index in range(6):
    angle = index * math.tau / 6
    chamber_x = -0.13 + math.cos(angle) * 0.22
    chamber_z = 0.37 + math.sin(angle) * 0.22
    gun_cylinder(
        f"CHAMBER_{index}",
        (chamber_x, -0.305, chamber_z),
        0.055,
        0.018,
        gun_dark,
        (math.pi / 2, 0, 0),
        20,
    )
    gun_cylinder(
        f"BULLET_{index}",
        (chamber_x, -0.319, chamber_z),
        0.025,
        0.012,
        brass,
        (math.pi / 2, 0, 0),
        16,
    )
    flute = gun_cylinder(
        f"Cylinder flute {index}",
        (chamber_x, 0, chamber_z),
        0.025,
        0.42,
        gun_dark,
        (math.pi / 2, 0, 0),
        12,
    )

gun_box("Grip core", (-0.42, 0, -0.28), (0.35, 0.4, 0.78), grip, 0.13, (0, -math.radians(17), 0))
gun_box("Grip side plate", (-0.42, -0.215, -0.28), (0.29, 0.025, 0.63), wood_light, 0.11, (0, -math.radians(17), 0))
gun_star("Grip sheriff star", (-0.42, -0.235, -0.27), 0.13, 0.062, 0.025, brass, (math.pi / 2, 0, 0))
for x_pos, z_pos in [(-0.54, -0.05), (-0.32, -0.51)]:
    gun_cylinder("Grip screw", (x_pos, -0.25, z_pos), 0.035, 0.025, gun_dark, (math.pi / 2, 0, 0), 16)

gun_torus("Revolver trigger guard", (-0.02, 0, -0.11), 0.22, 0.035, silver_light, (math.pi / 2, 0, 0))
gun_box("Trigger", (0.02, 0, -0.13), (0.055, 0.07, 0.19), gun_dark, 0.025, (0, -math.radians(10), 0))
gun_box("Hammer", (-0.5, 0, 0.53), (0.17, 0.22, 0.19), gun_dark, 0.05, (0, -math.radians(20), 0))
gun_sphere("Hammer spur", (-0.56, 0, 0.62), (0.14, 0.14, 0.07), silver_light)
gun_cylinder("Cylinder pin", (-0.12, 0, 0.02), 0.06, 0.72, gun_dark, (math.pi / 2, 0, 0), 20)

ACTIVE_GROUP, ACTIVE_OWNER = "player-hands", "pistol-grip"
gun_sphere("Player pistol sleeve", (-0.88, 0, -0.67), (0.48, 0.34, 0.37), white, (0, -math.radians(15), 0))
gun_torus("Player cuff gold trim", (-0.58, 0, -0.48), 0.27, 0.04, brass, (0, math.pi / 2, 0))
gun_sphere("Player pistol palm", (-0.38, 0.13, -0.38), (0.28, 0.24, 0.28), white)
for index in range(3):
    gun_sphere(
        f"Player pistol finger {index}",
        (-0.22 - index * 0.08, 0.23, -0.34 - index * 0.12),
        (0.14, 0.14, 0.1),
        white,
    )
gun_sphere("Player pistol thumb", (-0.17, -0.11, -0.28), (0.2, 0.14, 0.12), white, (0, math.radians(25), 0))

# First-person camera composition.
bpy.ops.object.camera_add(location=GAME_CAMERA_LOCATION)
camera = bpy.context.object
camera.name = "GameCamera"
camera.data.lens = GAME_CAMERA_LENS
camera.data.sensor_fit = "VERTICAL"
camera.data.clip_start = 0.1
camera.data.clip_end = 200
target = Vector(GAME_CAMERA_TARGET)
camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
scene.camera = camera
scene.render.filepath = os.path.join(ASSETS, "western-saloon-preview.png")

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, "western-saloon.blend"))
bpy.ops.render.render(write_still=True)

for obj in bpy.context.selected_objects:
    obj.select_set(False)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=os.path.join(ASSETS, "western-saloon.glb"),
    export_format="GLB",
    export_cameras=True,
)

MODEL_ASSETS = os.path.join(ASSETS, "models")
os.makedirs(MODEL_ASSETS, exist_ok=True)


def export_asset(filename, group, owner=None, origin=(0, 0, 0)):
    members = [
        obj
        for obj in bpy.context.scene.objects
        if obj.get("asset_group") == group and (owner is None or obj.get("asset_owner") == owner)
    ]
    if not members:
        raise RuntimeError(f"No objects found for asset group: {group}/{owner}")

    offset = Vector(origin)
    original_locations = {obj: obj.location.copy() for obj in members}
    try:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in members:
            obj.location -= offset
            obj.select_set(True)
        bpy.context.view_layer.objects.active = members[0]
        bpy.ops.export_scene.gltf(
            filepath=os.path.join(MODEL_ASSETS, filename),
            export_format="GLB",
            use_selection=True,
            export_cameras=False,
            export_lights=False,
        )
    finally:
        for obj, location in original_locations.items():
            obj.location = location
            obj.select_set(False)


export_asset("white-chibi-character.glb", "character", "character_left", (-2, CHARACTER_Y, 0))
export_asset("saloon-chair.glb", "chair", "chair_left", (-2, CHAIR_SEAT_Y, 0))
export_asset("round-poker-table.glb", "table", origin=(0, TABLE_CENTER_Y, 0))
export_asset("cute-revolver.glb", "revolver", "revolver", (gun_x, gun_y, gun_z))
export_asset("western-town-background.glb", "environment")

master_blend = os.path.join(ASSETS, "western-saloon.blend")
blend_exporter = os.path.join(ROOT, "export_blender_asset.py")
blend_jobs = [
    ("character", "character_left", (-2, CHARACTER_Y, 0), "white-chibi-character.blend"),
    ("chair", "chair_left", (-2, CHAIR_SEAT_Y, 0), "saloon-chair.blend"),
    ("table", "", (0, TABLE_CENTER_Y, 0), "round-poker-table.blend"),
    ("revolver", "revolver", (gun_x, gun_y, gun_z), "cute-revolver.blend"),
    ("environment", "", (0, 0, 0), "western-town-background.blend"),
]
for group, owner, origin, filename in blend_jobs:
    output_path = os.path.join(MODEL_ASSETS, filename)
    command = [
        bpy.app.binary_path,
        "--background",
        master_blend,
        "--python",
        blend_exporter,
        "--",
        group,
        owner,
        str(origin[0]),
        str(origin[1]),
        str(origin[2]),
        output_path,
    ]
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if result.returncode != 0:
        raise RuntimeError(result.stdout)
    print(result.stdout.strip().splitlines()[-1])

glb_path = os.path.join(ASSETS, "western-saloon.glb")
bundle_path = os.path.join(ASSETS, "western-saloon-data.js")
with open(glb_path, "rb") as model_file:
    encoded_model = base64.b64encode(model_file.read()).decode("ascii")
with open(bundle_path, "w", encoding="ascii", newline="\n") as bundle:
    bundle.write("window.WESTERN_SALOON_GLB_BASE64 =\n")
    chunks = [encoded_model[index:index + 65536] for index in range(0, len(encoded_model), 65536)]
    for index, chunk in enumerate(chunks):
        suffix = " +\n" if index < len(chunks) - 1 else ";\n"
        bundle.write(f'"{chunk}"{suffix}')

print(f"Created Blender scene and GLB in {ASSETS}")
