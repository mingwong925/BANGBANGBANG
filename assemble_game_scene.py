import base64
import bmesh
import math
import os

import bpy
from mathutils import Matrix


ROOT = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(ROOT, "assets")
MODEL_ASSETS = os.path.join(ASSETS, "models")

TABLE_PATH = os.path.join(MODEL_ASSETS, "WesternPokerTable.glb")
TABLE_TEXTURE_PATH = os.path.join(MODEL_ASSETS, "western-table-basecolor.png")
CHAIR_PATH = os.path.join(MODEL_ASSETS, "WesternSaloonChair.glb")
CHARACTER_PATH = os.path.join(MODEL_ASSETS, "white-chibi-rigged.glb")
REVOLVER_PATH = os.path.join(MODEL_ASSETS, "cute-revolver.glb")
TOWN_PATH = os.path.join(MODEL_ASSETS, "western-town-background.glb")

BASE_SCENE_PATH = os.path.join(ASSETS, "western-saloon-base.blend")
SCENE_PATH = os.path.join(ASSETS, "western-saloon.blend")
GLB_PATH = os.path.join(ASSETS, "western-saloon.glb")
PREVIEW_PATH = os.path.join(ASSETS, "western-saloon-preview.png")
BUNDLE_PATH = os.path.join(ASSETS, "western-saloon-data.js")

TABLE_CENTER = (0, 1.9, 0)
TABLE_SCALE = (10, 10, 3.2)
TABLE_SURFACE_Z = 0.39 * TABLE_SCALE[2]
PLAYER_XS = (-2.2, 2.2)
PLAYER_Y = -1.3
CHAIR_SCALE = 4
CHARACTER_SCALE = 2.5


def remove_replaced_groups():
    replaced_groups = {"environment", "table", "chair", "character", "revolver", "player-hands"}
    for obj in list(bpy.context.scene.objects):
        if obj.get("asset_group") in replaced_groups:
            bpy.data.objects.remove(obj, do_unlink=True)

    for obj in bpy.context.scene.objects:
        if obj.get("asset_group") == "hat":
            owner = obj.get("asset_owner", "")
            offset_x = -0.2 if "left" in owner else 0.2
            obj.location.x += offset_x
            obj.location.y += 1.55
            obj.scale *= 1.15


def import_model(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [obj for obj in bpy.context.scene.objects if obj not in before]
    helpers = [
        obj
        for obj in imported
        if obj.type == "MESH"
        and (obj.name == "Ico 球體" or (path == CHARACTER_PATH and obj.name == "Cube"))
    ]
    for obj in helpers:
        bpy.data.objects.remove(obj, do_unlink=True)
    return [obj for obj in imported if obj not in helpers]


def make_root(name, objects, location=(0, 0, 0), rotation=(0, 0, 0), scale=(1, 1, 1)):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    root.empty_display_type = "PLAIN_AXES"
    imported_objects = set(objects)
    for obj in objects:
        if obj.parent not in imported_objects:
            obj.parent = root
            obj.matrix_parent_inverse = Matrix.Identity(4)
    root.location = location
    root.rotation_euler = rotation
    root.scale = scale
    return root


def stamp_assets(objects, group, owner):
    for obj in objects:
        obj["asset_group"] = group
        obj["asset_owner"] = owner


def import_chair(owner, x):
    objects = import_model(CHAIR_PATH)
    stamp_assets(objects, "chair", owner)
    rotation = math.radians(151)
    return make_root(
        f"UpdatedChair_{owner}",
        objects,
        location=(x, PLAYER_Y, 0),
        rotation=(0, 0, rotation),
        scale=(CHAIR_SCALE, CHAIR_SCALE, CHAIR_SCALE),
    )


def pose_character(armature, seated=True):
    for side, direction in (("L", -1), ("R", 1)):
        upper_arm = armature.pose.bones.get(f"upper_arm.{side}")
        forearm = armature.pose.bones.get(f"forearm.{side}")
        hand = armature.pose.bones.get(f"hand.{side}")
        if upper_arm:
            upper_arm.rotation_mode = "XYZ"
            upper_arm.rotation_euler = (-0.55, 0, direction * 0.95)
        if forearm:
            forearm.rotation_mode = "XYZ"
            forearm.rotation_euler = (-0.55, 0, 0)
        if hand:
            hand.rotation_mode = "XYZ"
            hand.rotation_euler = (0.25, 0, 0)

        if seated:
            thigh = armature.pose.bones.get(f"thigh.{side}")
            shin = armature.pose.bones.get(f"shin.{side}")
            if thigh:
                thigh.rotation_mode = "XYZ"
                thigh.rotation_euler[0] = -math.pi / 2
            if shin:
                shin.rotation_mode = "XYZ"
                shin.rotation_euler[0] = math.pi / 2


def import_character(owner, x):
    objects = import_model(CHARACTER_PATH)
    stamp_assets(objects, "character", owner)
    armature = next((obj for obj in objects if obj.type == "ARMATURE"), None)
    if armature:
        pose_character(armature)
    make_root(
        f"UpdatedCharacter_{owner}",
        objects,
        location=(x, PLAYER_Y, 0.2),
        rotation=(0, 0, math.pi),
        scale=(CHARACTER_SCALE, CHARACTER_SCALE, CHARACTER_SCALE),
    )


def keep_character_arms(mesh):
    hand_group_indices = {
        group.index for group in mesh.vertex_groups if group.name.startswith("hand.")
    }
    if not hand_group_indices:
        raise RuntimeError("The character mesh has no arm or hand vertex groups.")

    edit_mesh = bmesh.new()
    edit_mesh.from_mesh(mesh.data)
    armature_layer = edit_mesh.verts.layers.deform.verify()
    keep_vertices = set()
    visited = set()
    for vertex in edit_mesh.verts:
        if vertex in visited:
            continue
        component = []
        stack = [vertex]
        visited.add(vertex)
        while stack:
            current = stack.pop()
            component.append(current)
            for edge in current.link_edges:
                neighbor = edge.other_vert(current)
                if neighbor not in visited:
                    visited.add(neighbor)
                    stack.append(neighbor)

        hand_weight = sum(
            current[armature_layer].get(group_index, 0)
            for current in component
            for group_index in hand_group_indices
        )
        total_weight = sum(sum(current[armature_layer].values()) for current in component)
        center_x = sum(current.co.x for current in component) / len(component)
        dimensions = [
            max(current.co[axis] for current in component) - min(current.co[axis] for current in component)
            for axis in range(3)
        ]
        if hand_weight / max(total_weight, 0.001) >= 0.3 and abs(center_x) >= 0.35 and max(dimensions) <= 0.2:
            keep_vertices.update(component)

    faces_to_remove = [
        face for face in edit_mesh.faces
        if not all(vertex in keep_vertices for vertex in face.verts)
    ]
    if not faces_to_remove:
        edit_mesh.free()
        raise RuntimeError("Could not isolate the character's arms for the first-person view.")

    bmesh.ops.delete(edit_mesh, geom=faces_to_remove, context="FACES")
    loose_edges = [edge for edge in edit_mesh.edges if not edge.link_faces]
    if loose_edges:
        bmesh.ops.delete(edit_mesh, geom=loose_edges, context="EDGES")
    loose_vertices = [vertex for vertex in edit_mesh.verts if not vertex.link_edges]
    if loose_vertices:
        bmesh.ops.delete(edit_mesh, geom=loose_vertices, context="VERTS")
    edit_mesh.to_mesh(mesh.data)
    edit_mesh.free()
    mesh.data.update()
    if not mesh.data.polygons:
        raise RuntimeError("Could not isolate the character's arms for the first-person view.")


def import_player_arms():
    objects = import_model(CHARACTER_PATH)
    mesh = next((obj for obj in objects if obj.type == "MESH" and len(obj.data.vertices) > 1000), None)
    armature = next((obj for obj in objects if obj.type == "ARMATURE"), None)
    if not mesh or not armature:
        raise RuntimeError("The rigged character asset is missing its skinned mesh or armature.")
    keep_character_arms(mesh)
    mesh.name = "PlayerCharacterArms"
    pose_character(armature, seated=False)
    stamp_assets(objects, "player-hands", "player")
    make_root(
        "PlayerPOVArms",
        objects,
        location=(0, 5.0, 0.3),
        scale=(3.2, 3.2, 3.2),
    )


def apply_table_texture(objects):
    if not os.path.isfile(TABLE_TEXTURE_PATH):
        raise FileNotFoundError(f"Table base-color texture not found: {TABLE_TEXTURE_PATH}")
    image = bpy.data.images.load(TABLE_TEXTURE_PATH, check_existing=True)
    image.colorspace_settings.name = "sRGB"
    image.pack()

    for obj in objects:
        if obj.type != "MESH":
            continue
        for material in obj.data.materials:
            if not material or not material.use_nodes:
                continue
            shader = next((node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
            if not shader:
                continue
            base_color = shader.inputs.get("Base Color")
            texture = next(
                (
                    link.from_node
                    for link in material.node_tree.links
                    if link.to_node == shader and link.to_socket == base_color and link.from_node.type == "TEX_IMAGE"
                ),
                None,
            )
            if not texture:
                texture = material.node_tree.nodes.new("ShaderNodeTexImage")
                material.node_tree.links.new(texture.outputs["Color"], base_color)
            texture.image = image


def lay_npc_cards_on_table():
    for obj in bpy.context.scene.objects:
        if obj.get("asset_group") != "cards" or not obj.name.startswith("Cowboy card"):
            continue
        owner = obj.get("asset_owner", "")
        side = -1 if "-2.0" in owner else 1
        index = int(owner.rsplit(" ", 1)[-1])
        angle = (index - 1) * math.radians(11)
        offset = 0.05 if " star" in obj.name else 0.04 if " badge" in obj.name else 0.03 if "blue back" in obj.name else 0
        obj.location = (side * 2.2 + (index - 1) * 0.2, PLAYER_Y + 0.9, TABLE_SURFACE_Z + 0.03 + offset)
        if " badge" in obj.name or " star" in obj.name:
            obj.rotation_euler = (0, 0, angle)
        else:
            obj.rotation_euler = (math.pi / 2, 0, angle)


def optimize_textures():
    for image in bpy.data.images:
        width, height = image.size
        largest = max(width, height)
        if largest > 1024:
            ratio = 1024 / largest
            image.scale(max(1, round(width * ratio)), max(1, round(height * ratio)))
        if image.source == "FILE" and not image.packed_file:
            image.pack()


def export_bundle():
    with open(GLB_PATH, "rb") as model_file:
        encoded_model = base64.b64encode(model_file.read()).decode("ascii")
    with open(BUNDLE_PATH, "w", encoding="ascii", newline="\n") as bundle:
        bundle.write("window.WESTERN_SALOON_GLB_BASE64 =\n")
        chunks = [encoded_model[index:index + 65536] for index in range(0, len(encoded_model), 65536)]
        for index, chunk in enumerate(chunks):
            suffix = " +\n" if index < len(chunks) - 1 else ";\n"
            bundle.write(f'"{chunk}"{suffix}')


def main():
    if not os.path.isfile(BASE_SCENE_PATH):
        raise FileNotFoundError(f"Base game scene not found: {BASE_SCENE_PATH}")
    bpy.ops.wm.open_mainfile(filepath=BASE_SCENE_PATH)
    remove_replaced_groups()

    table_objects = import_model(TABLE_PATH)
    stamp_assets(table_objects, "table", "roulette_table")
    apply_table_texture(table_objects)
    make_root("UpdatedRouletteTable", table_objects, TABLE_CENTER, scale=TABLE_SCALE)

    for owner, x in zip(("character_left", "character_right"), PLAYER_XS):
        import_chair(owner.replace("character", "chair"), x)
        import_character(owner, x)
    lay_npc_cards_on_table()
    import_player_arms()

    town_objects = import_model(TOWN_PATH)
    stamp_assets(town_objects, "environment", "western_town")

    revolver_objects = import_model(REVOLVER_PATH)
    stamp_assets(revolver_objects, "revolver", "revolver")
    for obj in revolver_objects:
        if obj.name.startswith("BULLET_"):
            obj.hide_render = True
    make_root(
        "UpdatedRevolver",
        revolver_objects,
        location=(0.45, 4.1, TABLE_SURFACE_Z + 0.25),
        rotation=tuple(Matrix(((0, 1, 0), (0, 0, 1), (1, 0, 0))).to_euler()),
        scale=(0.45, 0.45, 0.45),
    )

    scene = bpy.context.scene
    scene.camera = bpy.data.objects.get("GameCamera")
    if not scene.camera:
        raise RuntimeError("The existing game scene does not contain GameCamera.")
    scene.camera.data.clip_end = max(scene.camera.data.clip_end, 250)
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.filepath = PREVIEW_PATH
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    optimize_textures()
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        export_cameras=True,
        export_lights=False,
        export_image_format="JPEG",
        export_image_quality=82,
    )
    export_bundle()
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=SCENE_PATH, compress=True)
    bpy.ops.render.render(write_still=True)
    print(f"Updated game scene: {GLB_PATH}")
    print(f"Embedded model bundle: {BUNDLE_PATH}")


if __name__ == "__main__":
    main()
