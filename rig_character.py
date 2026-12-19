import math
import os
import sys
import tempfile
import zipfile
from array import array

import bpy
from mathutils import Vector


ROOT = os.path.dirname(os.path.abspath(__file__))
SOURCE_FBX = os.path.join(ROOT, "FBX", "角色.fbx")
SOURCE_TEXTURES = os.path.join(ROOT, "FBX", "角色.zip")
OUTPUT_DIR = os.path.join(ROOT, "assets", "models")
OUTPUT_BLEND = os.path.join(OUTPUT_DIR, "white-chibi-rigged.blend")
OUTPUT_GLB = os.path.join(OUTPUT_DIR, "white-chibi-rigged.glb")
OUTPUT_FBX = os.path.join(OUTPUT_DIR, "white-chibi-rigged.fbx")
OUTPUT_PREVIEW = os.path.join(OUTPUT_DIR, "white-chibi-rigged-preview.png")
WEB = "--web" in sys.argv
if WEB:
    OUTPUT_BLEND = os.path.join(OUTPUT_DIR, "dealer.blend")
    OUTPUT_GLB = os.path.join(OUTPUT_DIR, "dealer.glb")
    OUTPUT_FBX = os.path.join(OUTPUT_DIR, "dealer.fbx")

os.makedirs(OUTPUT_DIR, exist_ok=True)


def extract_textures(directory):
    with zipfile.ZipFile(SOURCE_TEXTURES) as archive:
        for name in (
            "texture_pbr_20250901.png",
            "texture_pbr_20250901_metallic.png",
            "texture_pbr_20250901_roughness.png",
            "texture_pbr_20250901_normal.png",
        ):
            archive.extract(name, directory)
            yield name, os.path.join(directory, name)


def connect_material_textures(texture_directory):
    material = next(
        (slot.material for slot in mesh.material_slots if slot.material is not None),
        None,
    )
    if material is None:
        material = bpy.data.materials.new("Chibi character PBR")
        mesh.data.materials.append(material)
    material.use_nodes = True
    shader = next(
        (node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"),
        None,
    )
    if shader is None:
        raise RuntimeError("The character material has no Principled BSDF shader.")
    output = next(
        (node for node in material.node_tree.nodes if node.type == "OUTPUT_MATERIAL"),
        None,
    )
    if output is None:
        raise RuntimeError("The character material has no material output node.")
    for node in list(material.node_tree.nodes):
        if node.type not in {"BSDF_PRINCIPLED", "OUTPUT_MATERIAL"}:
            material.node_tree.nodes.remove(node)
    material.node_tree.links.clear()

    textures = dict(extract_textures(texture_directory))
    images = {
        role: bpy.data.images.load(textures[filename], check_existing=True)
        for role, filename in (
            ("base_color", "texture_pbr_20250901.png"),
            ("metallic", "texture_pbr_20250901_metallic.png"),
            ("roughness", "texture_pbr_20250901_roughness.png"),
            ("normal", "texture_pbr_20250901_normal.png"),
        )
    }
    base_color = images["base_color"]
    width, height = (1024,1024) if WEB else base_color.size
    for image in images.values():
        if tuple(image.size) != (width, height):
            image.scale(width, height)
        image.pack()

    channel_count = width * height * 4
    metallic_pixels = array("f", [0.0]) * channel_count
    roughness_pixels = array("f", [0.0]) * channel_count
    images["metallic"].pixels.foreach_get(metallic_pixels)
    images["roughness"].pixels.foreach_get(roughness_pixels)
    packed_pixels = array("f", [0.0]) * channel_count
    for index in range(0, channel_count, 4):
        packed_pixels[index + 1] = roughness_pixels[index]
        packed_pixels[index + 2] = metallic_pixels[index]
        packed_pixels[index + 3] = 1.0
    metallic_roughness = bpy.data.images.new(
        "Character Metallic Roughness",
        width=width,
        height=height,
        alpha=False,
    )
    metallic_roughness.pixels.foreach_set(packed_pixels)
    metallic_roughness.colorspace_settings.name = "Non-Color"
    metallic_roughness.pack()

    material.node_tree.links.new(shader.outputs["BSDF"], output.inputs["Surface"])
    separate = material.node_tree.nodes.new("ShaderNodeSeparateColor")
    separate.mode = "RGB"
    metallic_roughness_node = material.node_tree.nodes.new("ShaderNodeTexImage")
    metallic_roughness_node.name = "Character Metallic Roughness"
    metallic_roughness_node.image = metallic_roughness
    material.node_tree.links.new(
        metallic_roughness_node.outputs["Color"],
        separate.inputs["Color"],
    )
    material.node_tree.links.new(separate.outputs["Blue"], shader.inputs["Metallic"])
    material.node_tree.links.new(separate.outputs["Green"], shader.inputs["Roughness"])

    for role, socket in (("base_color", "Base Color"), ("normal", "Normal")):
        image = images[role]
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.name = f"Character {role}"
        node.image = image
        image.colorspace_settings.name = "Non-Color" if role == "normal" else "sRGB"
        if role == "base_color":
            material.node_tree.links.new(node.outputs["Color"], shader.inputs[socket])
        else:
            normal_map = material.node_tree.nodes.new("ShaderNodeNormalMap")
            material.node_tree.links.new(node.outputs["Color"], normal_map.inputs["Color"])
            material.node_tree.links.new(normal_map.outputs["Normal"], shader.inputs[socket])


def create_rig():
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    armature = bpy.context.object
    armature.name = "Chibi_Rig"
    armature.data.name = "Chibi_Skeleton"
    armature.show_in_front = True
    edit_bones = armature.data.edit_bones
    edit_bones.remove(edit_bones[0])

    definitions = {
        "root": ((0, 0, 0.02), (0, 0, 0.27), None),
        "hips": ((0, 0, 0.27), (0, 0, 0.39), "root"),
        "spine": ((0, 0, 0.39), (0, 0, 0.57), "hips"),
        "chest": ((0, 0, 0.57), (0, 0, 0.69), "spine"),
        "neck": ((0, 0, 0.69), (0, 0, 0.79), "chest"),
        "head": ((0, 0, 0.79), (0, 0, 1.08), "neck"),
    }

    for side, sign in (("L", 1), ("R", -1)):
        definitions.update({
            f"upper_arm.{side}": ((sign * 0.16, 0, 0.66), (sign * 0.33, 0, 0.66), "chest"),
            f"forearm.{side}": ((sign * 0.33, 0, 0.66), (sign * 0.44, 0, 0.66), f"upper_arm.{side}"),
            f"hand.{side}": ((sign * 0.44, 0, 0.66), (sign * 0.48, 0, 0.66), f"forearm.{side}"),
            f"thigh.{side}": ((sign * 0.11, 0, 0.34), (sign * 0.12, 0, 0.19), "hips"),
            f"shin.{side}": ((sign * 0.12, 0, 0.19), (sign * 0.12, 0, 0.055), f"thigh.{side}"),
            f"foot.{side}": ((sign * 0.12, 0, 0.055), (sign * 0.12, -0.15, 0.04), f"shin.{side}"),
        })

    if WEB:
        definitions.update({
            "hips": ((0,0,.27),(0,0,.325),"root"),
            "spine": ((0,0,.325),(0,0,.425),"hips"),
            "chest": ((0,0,.425),(0,0,.51),"spine"),
            "neck": ((0,0,.51),(0,0,.56),"chest"),
            "head": ((0,0,.56),(0,0,1.08),"neck"),
        })
        for side, s in (("L",1),("R",-1)):
            definitions.update({
                f"upper_arm.{side}": ((s*.116,0,.48),(s*.32,0,.48),"chest"),
                f"forearm.{side}": ((s*.32,0,.48),(s*.505,0,.48),f"upper_arm.{side}"),
                f"hand.{side}": ((s*.505,0,.48),(s*.585,0,.48),f"forearm.{side}"),
                f"thigh.{side}": ((s*.09,0,.24),(s*.09,0,.14),"hips"),
                f"shin.{side}": ((s*.09,0,.14),(s*.09,0,.055),f"thigh.{side}"),
                f"foot.{side}": ((s*.09,0,.055),(s*.09,-.1,.04),f"shin.{side}"),
            })

    for name, (head, tail, parent_name) in definitions.items():
        bone = edit_bones.new(name)
        bone.head = head
        bone.tail = tail
        bone.use_deform = name != "root"
        if parent_name:
            bone.parent = edit_bones[parent_name]
            bone.use_connect = (Vector(head) - Vector(bone.parent.tail)).length < 1e-5

    bpy.ops.object.mode_set(mode="OBJECT")
    return armature, definitions


def distance_to_segment(point, start, end):
    segment = end - start
    length_squared = segment.length_squared
    if length_squared == 0:
        return (point - start).length
    factor = max(0.0, min(1.0, (point - start).dot(segment) / length_squared))
    return (point - (start + factor * segment)).length


def add_proximity_weights(armature, definitions):
    deform_bones = [
        (name, Vector(head), Vector(tail))
        for name, (head, tail, _) in definitions.items()
        if name != "root"
    ]
    groups = {name: mesh.vertex_groups.new(name=name) for name, _, _ in deform_bones}
    for vertex in mesh.data.vertices:
        point = vertex.co
        nearest = sorted(
            (
                distance_to_segment(point, head, tail),
                name,
            )
            for name, head, tail in deform_bones
        )[:3]
        weights = [1.0 / max(distance * distance, 1e-6) for distance, _ in nearest]
        total = sum(weights)
        for (_, name), weight in zip(nearest, weights):
            groups[name].add([vertex.index], weight / total, "REPLACE")

    mesh.parent = armature
    modifier = mesh.modifiers.new("Chibi_Rig", "ARMATURE")
    modifier.object = armature
    modifier.use_deform_preserve_volume = True


def bind_mesh(armature, definitions):
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    armature.select_set(True)
    bpy.context.view_layer.objects.active = armature
    try:
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    except RuntimeError as error:
        print(f"Automatic weight binding unavailable; using proximity weights: {error}")
        for group in list(mesh.vertex_groups):
            mesh.vertex_groups.remove(group)
        for modifier in list(mesh.modifiers):
            if modifier.type == "ARMATURE":
                mesh.modifiers.remove(modifier)
        add_proximity_weights(armature, definitions)

    weighted_vertices = sum(
        1 for vertex in mesh.data.vertices if vertex.groups
    )
    if weighted_vertices != len(mesh.data.vertices):
        for group in list(mesh.vertex_groups):
            mesh.vertex_groups.remove(group)
        for modifier in list(mesh.modifiers):
            if modifier.type == "ARMATURE":
                mesh.modifiers.remove(modifier)
        add_proximity_weights(armature, definitions)

    armature.show_in_front = True
    mesh["rigged_with"] = armature.name


def bind_dealer(armature, definitions):
    import bmesh

    # Long triangles spanning a joint cannot follow the elbow's curvature.
    surface = bmesh.new()
    surface.from_mesh(mesh.data)
    for _ in range(3):
        edges = [edge for edge in surface.edges if edge.calc_length() > .032
                 and all(abs(v.co.x) > .1 and .36 < v.co.z < .59 for v in edge.verts)]
        if not edges:
            break
        bmesh.ops.subdivide_edges(surface, edges=edges, cuts=1, use_grid_fill=True)
    surface.to_mesh(mesh.data)
    surface.free()
    mesh.data.update()
    groups = {name: mesh.vertex_groups.new(name=name) for name in definitions}

    def ramp(value, lo, hi):
        t = min(1, max(0, (value-lo)/(hi-lo)))
        return t*t*(3-2*t)

    # Blend across connected shoulder vertices, not through the nearby face.
    neighbors = [[] for _ in mesh.data.vertices]
    for edge in mesh.data.edges:
        i, j = edge.vertices
        neighbors[i].append(j)
        neighbors[j].append(i)
    sleeves = []
    seam = []
    for vertex in mesh.data.vertices:
        x, y, z = vertex.co
        a = abs(x)
        sleeve = ramp(a,.115,.205)*ramp(z,.385,.432)*(1-ramp(z,.54,.575))
        if a>.26 and .375<z<.58:
            sleeve = 1
        elif .075<a<.26 and .36<z<.605 and neighbors[vertex.index]:
            seam.append(vertex.index)
        sleeves.append(sleeve)
    for _ in range(24):
        smoothed = sleeves.copy()
        for i in seam:
            smoothed[i] = sum(sleeves[j] for j in neighbors[i])/len(neighbors[i])
        sleeves = smoothed

    for vertex in mesh.data.vertices:
        x, y, z = vertex.co
        a = abs(x)
        side = "L" if x>0 else "R"
        arm = sleeves[vertex.index]
        # Lengthen the neutral sleeves once, not the hands or animated bones.
        vertex.co.x += math.copysign(.095*ramp(a,.22,.39)*arm,x)
        elbow = ramp(abs(vertex.co.x),.252,.376)
        wrist = ramp(abs(vertex.co.x),.436,.525)
        head = ramp(z,.508,.564)
        chest = ramp(z,.35,.455)
        spine = ramp(z,.269,.355)
        leg = (1-ramp(z,.17,.29))*ramp(a,.005,.063)
        knee = 1-ramp(z,.09,.18)
        foot = 1-ramp(z,.04,.09)
        weights = {
            f"upper_arm.{side}": arm*(1-elbow),
            f"forearm.{side}": arm*(elbow-wrist),
            f"hand.{side}": arm*wrist,
            "head": (1-arm)*head,
            "chest": (1-arm)*(chest-head),
            "spine": (1-arm)*(spine-chest),
            "hips": (1-spine)*(1-leg),
            f"thigh.{side}": leg*(1-knee),
            f"shin.{side}": leg*(knee-foot),
            f"foot.{side}": leg*foot,
        }
        for name, value in weights.items():
            if value > 0:
                groups[name].add([vertex.index], value, "REPLACE")
    mesh.parent = armature
    mesh.modifiers.new("Dealer skin", "ARMATURE").object = armature


def create_collision_nodes(armature):
    collection = bpy.data.collections.new("COLLIDERS - engine metadata")
    bpy.context.scene.collection.children.link(collection)
    shapes = [
        ("COLLIDER_HEAD", "SPHERE", (0, 0, 0.94), 0.205, 0.0, "head"),
        ("COLLIDER_BODY", "CAPSULE", (0, 0, 0.52), 0.145, 0.31, "spine"),
        ("COLLIDER_ARM_L", "CAPSULE", (0.32, 0, 0.66), 0.065, 0.32, "upper_arm.L"),
        ("COLLIDER_ARM_R", "CAPSULE", (-0.32, 0, 0.66), 0.065, 0.32, "upper_arm.R"),
        ("COLLIDER_LEG_L", "CAPSULE", (0.12, 0, 0.21), 0.07, 0.31, "thigh.L"),
        ("COLLIDER_LEG_R", "CAPSULE", (-0.12, 0, 0.21), 0.07, 0.31, "thigh.R"),
    ]
    for name, shape, location, radius, height, bone_name in shapes:
        collider = bpy.data.objects.new(name, None)
        collection.objects.link(collider)
        collider.empty_display_type = "PLAIN_AXES"
        collider.empty_display_size = radius
        collider.location = location
        collider.hide_render = True
        collider["collision_shape"] = shape
        collider["radius"] = radius
        collider["axis"] = "Z"
        if height:
            collider["height"] = height
        if bone_name:
            collider["bone"] = bone_name
            bpy.context.view_layer.update()
            world_matrix = collider.matrix_world.copy()
            collider.parent = armature
            collider.parent_type = "BONE"
            collider.parent_bone = bone_name
            collider.matrix_world = world_matrix


def setup_preview():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 720
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "Standard"

    bpy.ops.object.camera_add(location=(0, -4.5, 0.58))
    camera = bpy.context.object
    camera.name = "PreviewCamera"
    camera.rotation_euler = (math.radians(90), 0, 0)
    camera.data.lens = 45
    camera.data.sensor_fit = "VERTICAL"
    scene.camera = camera

    light_data = bpy.data.lights.new("Preview key", "AREA")
    light = bpy.data.objects.new("Preview key", light_data)
    scene.collection.objects.link(light)
    light.location = (-3, -3, 3.5)
    light_data.energy = 500
    light_data.size = 3
    scene.render.filepath = OUTPUT_PREVIEW


def export_assets(armature):
    bpy.ops.file.pack_all()
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    armature.select_set(True)
    for obj in bpy.context.scene.objects:
        if obj.name.startswith("COLLIDER_"):
            obj.select_set(True)
    bpy.context.view_layer.objects.active = armature

    bpy.ops.export_scene.gltf(
        filepath=OUTPUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_cameras=False,
        export_lights=False,
        export_extras=True,
    )
    bpy.ops.export_scene.fbx(
        filepath=OUTPUT_FBX,
        use_selection=True,
        object_types={"ARMATURE", "MESH", "EMPTY"},
        add_leaf_bones=False,
        bake_anim=False,
        path_mode="COPY",
        embed_textures=True,
    )


if not os.path.isfile(SOURCE_FBX):
    raise FileNotFoundError(f"Character FBX not found: {SOURCE_FBX}")
if not os.path.isfile(SOURCE_TEXTURES):
    raise FileNotFoundError(f"Character texture archive not found: {SOURCE_TEXTURES}")

with tempfile.TemporaryDirectory(prefix="chibi-textures-") as texture_directory:
    bpy.ops.import_scene.fbx(filepath=SOURCE_FBX)
    mesh_candidates = [
        obj for obj in bpy.context.scene.objects
        if obj.type == "MESH" and len(obj.data.vertices) > 1000
    ]
    if len(mesh_candidates) != 1:
        raise RuntimeError(f"Expected one character mesh, found {len(mesh_candidates)}")
    mesh = mesh_candidates[0]

    for obj in list(bpy.context.scene.objects):
        if obj != mesh:
            bpy.data.objects.remove(obj, do_unlink=True)

    mesh.name = "White_Chibi_Character"
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for polygon in mesh.data.polygons:
        polygon.use_smooth = True

    connect_material_textures(texture_directory)
    rig, bone_definitions = create_rig()
    if WEB:
        bind_dealer(rig,bone_definitions)
        bpy.context.preferences.filepaths.save_version = 0
    else:
        bind_mesh(rig, bone_definitions)
        create_collision_nodes(rig)
        setup_preview()

    bpy.context.scene["collision_info"] = "COLLIDER_* empty nodes carry shape, radius, height and bone metadata."
    bpy.context.scene["rig_info"] = "Humanoid chibi rig in a neutral T-pose."
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=OUTPUT_BLEND)
    if not WEB:
        bpy.ops.render.render(write_still=True)
    export_assets(rig)

print(f"Saved rigged Blender project: {OUTPUT_BLEND}")
print(f"Saved rigged GLB: {OUTPUT_GLB}")
print(f"Saved rigged FBX: {OUTPUT_FBX}")
