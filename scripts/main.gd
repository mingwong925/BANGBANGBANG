extends Node3D

const SCENE_PATH := "res://assets/western-saloon.glb"
const GUN_PATH := "res://assets/models/western-gun.glb"
const CARD_INFO := {
	"skip": {"name": "SKIP", "description": "跳過自己的開槍回合", "mark": "Ⅱ"},
	"peek": {"name": "透視", "description": "查看目前子彈所在格", "mark": "◎"},
	"aim": {"name": "對人開槍", "description": "選擇一名對手承受這一槍", "mark": "✦"},
	"draw": {"name": "DRAW", "description": "跳過自己；下家連開兩槍", "mark": "⇢"},
	"rapid": {"name": "連射", "description": "本回合多開一槍", "mark": "»"},
	"reverse": {"name": "REVERSE", "description": "反轉玩家行動順序", "mark": "↻"},
	"reroll": {"name": "REROLL", "description": "重置輪盤並重新放置子彈", "mark": "⟳"},
	"steal": {"name": "偷牌", "description": "隨機拿走對手一張手牌", "mark": "♠"}
}
const CARD_COUNTS := {
	"skip": 4, "peek": 5, "aim": 4, "draw": 3,
	"rapid": 4, "reverse": 6, "reroll": 3, "steal": 4
}
const CARD_ORDER := ["skip", "peek", "aim", "draw", "rapid", "reverse", "reroll", "steal"]
const TURN_SECONDS := 30.0
const NPC_WAIT_MIN := 1.8
const NPC_WAIT_MAX := 2.8

var players: Array[Dictionary] = []
var deck: Array[String] = []
var forced_shots: Dictionary = {}
var current_index := 0
var chamber := 0
var bullet := 0
var direction := 1
var shots_this_turn := 1
var cards_played := 0
var turns := 0
var round_number := 1
var phase := "idle"
var pending_action := ""
var pending_card := ""
var peek_visible := false
var timer_remaining := 0.0
var event_log: Array[String] = []
var game_token := 0
var wallet := 1250
var settings_open := false

var world_scene: Node3D
var game_camera: Camera3D
var original_camera_transform := Transform3D.IDENTITY
var npc_nodes: Array[Node3D] = []
var original_npc_transforms: Array[Transform3D] = []
var gun_root: Node3D
var original_gun_position := Vector3.ZERO
var pov_arms_root: Node3D
var player_body: Node3D
var chamber_nodes: Dictionary = {}
var bullet_markers: Dictionary = {}

var hud: Control
var top_bar: PanelContainer
var bottom_bar: PanelContainer
var round_badge: PanelContainer
var wallet_badge: PanelContainer
var settings_button: Button
var npc_buttons: Array[Button] = []
var player_badge: PanelContainer
var timer_ring: Control
var timer_text: Label
var shoot_button: Button
var cards_row: HBoxContainer
var card_buttons: Array[Button] = []
var hint_label: Label
var toast_label: Label
var target_dimmer: Control
var target_prompt: Label
var modal: PanelContainer
var modal_title: Label
var modal_mark: Label
var modal_card_name: Label
var modal_card_preview: PanelContainer
var modal_description: Label
var modal_cancel: Button
var modal_use: Button
var target_cancel_button: Button
var result_panel: PanelContainer
var _scene_generation_mode := false
var _desktop_layout_initialized := false

func _ready() -> void:
	if _scene_generation_mode:
		return
	_load_world()
	if not player_body:
		_create_player_body()
	if has_node("HUDLayer"):
		_bind_ui()
		_desktop_layout_initialized = true
	else:
		_build_ui()
	get_viewport().size_changed.connect(_layout_ui)
	new_game()

func _process(delta: float) -> void:
	if phase in ["human", "discard", "target"]:
		timer_remaining = maxf(0.0, timer_remaining - delta)
		timer_ring.set_progress(timer_remaining / TURN_SECONDS, true)
		timer_text.text = "%02d" % ceili(timer_remaining)
		if timer_remaining <= 0.0:
			_handle_timeout()
	else:
		timer_ring.set_progress(0.0, false)
		timer_text.text = "--"

func _load_world() -> void:
	world_scene = get_node_or_null("WesternSaloon") as Node3D
	if not world_scene:
		if not FileAccess.file_exists(SCENE_PATH):
			push_error("Missing 3D scene: " + SCENE_PATH)
			return
		world_scene = _load_gltf_scene(SCENE_PATH)
		if not world_scene:
			return
		world_scene.name = "WesternSaloon"
		add_child(world_scene)
	if not get_node_or_null("WorldEnvironment"):
		var sky_material := ProceduralSkyMaterial.new()
		sky_material.sky_top_color = Color(0.35, 0.61, 0.78)
		sky_material.sky_horizon_color = Color(0.86, 0.69, 0.48)
		sky_material.ground_bottom_color = Color(0.24, 0.15, 0.09)
		sky_material.ground_horizon_color = Color(0.66, 0.46, 0.28)
		var sky := Sky.new()
		sky.sky_material = sky_material
		var environment := Environment.new()
		environment.background_mode = Environment.BG_SKY
		environment.sky = sky
		environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		environment.ambient_light_color = Color(0.78, 0.7, 0.58)
		environment.ambient_light_energy = 0.9
		var world_environment := WorldEnvironment.new()
		world_environment.name = "WorldEnvironment"
		world_environment.environment = environment
		add_child(world_environment)
	if not get_node_or_null("KeyLight"):
		var key_light := DirectionalLight3D.new()
		key_light.name = "KeyLight"
		key_light.rotation_degrees = Vector3(-42.0, -28.0, 0.0)
		key_light.light_color = Color(1.0, 0.84, 0.66)
		key_light.light_energy = 2.0
		add_child(key_light)
	pov_arms_root = world_scene.find_child("PlayerPOVArms", true, false) as Node3D
	if pov_arms_root:
		pov_arms_root.show()
	for i in range(6):
		var chamber_node := world_scene.find_child("CHAMBER_%d" % i, true, false) as MeshInstance3D
		if chamber_node:
			var source_material := chamber_node.get_active_material(0) as StandardMaterial3D
			if source_material:
				chamber_node.set_surface_override_material(0, source_material.duplicate())
			chamber_nodes[i] = chamber_node
		var bullet_marker := world_scene.find_child("BULLET_%d" % i, true, false) as Node3D
		if bullet_marker:
			bullet_marker.visible = false
			bullet_markers[i] = bullet_marker
	for mesh in world_scene.find_children("*", "MeshInstance3D", true, false):
		if mesh.name.begins_with("Player hand card"):
			mesh.hide()
	game_camera = world_scene.find_child("GameCamera", true, false) as Camera3D
	if game_camera:
		game_camera.make_current()
		original_camera_transform = game_camera.transform
	else:
		push_error("The saloon scene does not contain GameCamera.")
	var old_gun := world_scene.find_child("UpdatedRevolver", true, false) as Node3D
	if old_gun:
		old_gun.hide()
	if FileAccess.file_exists(GUN_PATH):
		gun_root = _load_gltf_scene(GUN_PATH)
		if gun_root:
			world_scene.add_child(gun_root)
			gun_root.position = Vector3(0.45, 1.43, -4.1)
			gun_root.rotation.y = 0.35
			gun_root.scale = Vector3.ONE * 0.75
			original_gun_position = gun_root.position
	for node_name in ["UpdatedCharacter_character_left", "UpdatedCharacter_character_right"]:
		var character := world_scene.find_child(node_name, true, false) as Node3D
		if character:
			npc_nodes.append(character)
			original_npc_transforms.append(character.transform)
	_create_player_body()

func _load_gltf_scene(path: String) -> Node3D:
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	var error := document.append_from_file(path, state)
	if error != OK:
		push_error("Could not load GLB %s (error %d)." % [path, error])
		return null
	var scene_root := document.generate_scene(state) as Node3D
	if not scene_root:
		push_error("GLB did not contain a 3D scene: " + path)
	return scene_root

func _create_player_body() -> void:
	player_body = Node3D.new()
	player_body.name = "PlayerBody"
	add_child(player_body)
	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = Color(0.94, 0.91, 0.92)
	body_mat.roughness = 0.55
	var torso := MeshInstance3D.new()
	var torso_mesh := CapsuleMesh.new()
	torso_mesh.radius = 0.3
	torso_mesh.height = 1.1
	torso.mesh = torso_mesh
	torso.material_override = body_mat
	torso.position.y = 0.62
	player_body.add_child(torso)
	var head := MeshInstance3D.new()
	var head_mesh := SphereMesh.new()
	head_mesh.radius = 0.37
	head_mesh.height = 0.72
	head.mesh = head_mesh
	head.material_override = body_mat
	head.position.y = 1.42
	player_body.add_child(head)
	var hat_mat := StandardMaterial3D.new()
	hat_mat.albedo_color = Color(0.29, 0.16, 0.11)
	var hat := MeshInstance3D.new()
	var hat_mesh := CylinderMesh.new()
	hat_mesh.top_radius = 0.48
	hat_mesh.bottom_radius = 0.48
	hat_mesh.height = 0.08
	hat.mesh = hat_mesh
	hat.material_override = hat_mat
	hat.position.y = 1.82
	player_body.add_child(hat)
	if player_body:
		if player_body:
			player_body.visible = false

func _build_ui() -> void:
	var canvas := CanvasLayer.new()
	canvas.name = "HUDLayer"
	canvas.layer = 10
	add_child(canvas)
	hud = Control.new()
	hud.name = "HUD"
	hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	canvas.add_child(hud)

	target_dimmer = Control.new()
	target_dimmer.name = "TargetDimmer"
	target_dimmer.set_script(load("res://scripts/target_dimmer.gd"))
	target_dimmer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	target_dimmer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	target_dimmer.visible = false
	hud.add_child(target_dimmer)

	top_bar = _make_panel(hud, Color(0.09, 0.075, 0.06, 0.88), Color(0.52, 0.34, 0.18, 0.8), 18)
	top_bar.name = "TopBar"
	top_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	round_badge = _make_panel(hud, Color(0.16, 0.12, 0.09, 0.96), Color(0.9, 0.63, 0.27), 14)
	round_badge.name = "RoundBadge"
	var round_label := _make_label("ROUND 01 / 05", 20, Color(1.0, 0.86, 0.58))
	round_label.name = "RoundLabel"
	round_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	round_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	round_badge.add_child(round_label)

	wallet_badge = _make_panel(hud, Color(0.16, 0.12, 0.09, 0.96), Color(0.72, 0.5, 0.24), 14)
	wallet_badge.name = "WalletBadge"
	var wallet_label := _make_label("◉  1,250", 20, Color(1.0, 0.82, 0.38))
	wallet_label.name = "WalletLabel"
	wallet_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	wallet_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	wallet_badge.add_child(wallet_label)

	settings_button = _make_button("⚙", hud, 24)
	settings_button.name = "SettingsButton"
	settings_button.pressed.connect(_show_settings)

	for i in range(2):
		var button := _make_button("", hud, 16)
		button.name = "TargetNPC%d" % i
		button.pressed.connect(_on_npc_pressed.bind(i))
		npc_buttons.append(button)

	bottom_bar = _make_panel(hud, Color(0.075, 0.065, 0.055, 0.9), Color(0.46, 0.3, 0.17, 0.9), 20)
	bottom_bar.name = "BottomBar"
	bottom_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	player_badge = _make_panel(hud, Color(0.1, 0.085, 0.07, 0.95), Color(0.63, 0.42, 0.22), 14)
	player_badge.name = "PlayerBadge"
	var player_name := _make_label("你 · 1,200", 17, Color(1.0, 0.9, 0.72))
	player_name.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	player_name.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	player_name.name = "PlayerLabel"
	player_badge.add_child(player_name)
	timer_ring = Control.new()
	timer_ring.name = "TimerRing"
	timer_ring.set_script(load("res://scripts/timer_ring.gd"))
	timer_ring.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.add_child(timer_ring)
	timer_text = _make_label("--", 17, Color(1.0, 0.9, 0.72))
	timer_text.name = "TimerText"
	timer_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	timer_text.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	timer_text.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	timer_ring.add_child(timer_text)

	shoot_button = _make_button("SHOOT", hud, 23)
	shoot_button.name = "ShootButton"
	shoot_button.pressed.connect(_shoot_pressed)
	var shoot_style := StyleBoxFlat.new()
	shoot_style.bg_color = Color(0.48, 0.12, 0.09, 0.98)
	shoot_style.border_color = Color(0.96, 0.61, 0.29)
	shoot_style.set_border_width_all(2)
	shoot_style.set_corner_radius_all(16)
	shoot_style.shadow_color = Color(0.0, 0.0, 0.0, 0.32)
	shoot_style.shadow_size = 6
	shoot_button.add_theme_stylebox_override("normal", shoot_style)
	var shoot_hover := shoot_style.duplicate() as StyleBoxFlat
	shoot_hover.bg_color = Color(0.62, 0.18, 0.12, 1.0)
	shoot_button.add_theme_stylebox_override("hover", shoot_hover)
	shoot_button.add_theme_stylebox_override("pressed", shoot_hover)

	cards_row = HBoxContainer.new()
	cards_row.name = "CardsRow"
	cards_row.alignment = BoxContainer.ALIGNMENT_CENTER
	cards_row.add_theme_constant_override("separation", 8)
	hud.add_child(cards_row)
	hint_label = _make_label("", 16, Color(1.0, 0.94, 0.83))
	hint_label.name = "HintLabel"
	hint_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	hud.add_child(hint_label)
	toast_label = _make_label("", 18, Color(1.0, 0.83, 0.49))
	toast_label.name = "ToastLabel"
	toast_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	toast_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	hud.add_child(toast_label)

	target_prompt = _make_label("選擇目標", 22, Color(1.0, 0.83, 0.49))
	target_prompt.name = "TargetPrompt"
	target_prompt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	target_prompt.visible = false
	hud.add_child(target_prompt)
	target_cancel_button = _make_button("取消選擇", hud, 17)
	target_cancel_button.name = "TargetCancelButton"
	target_cancel_button.pressed.connect(_cancel_target)
	target_cancel_button.visible = false

	_build_card_modal()
	result_panel = _make_panel(hud, Color(0.09, 0.075, 0.06, 0.98), Color(0.95, 0.68, 0.31), 22)
	result_panel.name = "ResultPanel"
	result_panel.visible = false
	var result_box := VBoxContainer.new()
	result_box.name = "ResultBox"
	result_box.alignment = BoxContainer.ALIGNMENT_CENTER
	result_box.add_theme_constant_override("separation", 16)
	result_panel.add_child(result_box)
	var result_label := _make_label("本局結束", 28, Color(1.0, 0.84, 0.46))
	result_label.name = "ResultLabel"
	result_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	result_box.add_child(result_label)
	var again := _make_button("再玩一局", result_box, 20)
	again.name = "AgainButton"
	again.pressed.connect(new_game)
	_layout_ui()

func _build_card_modal() -> void:
	var backdrop := ColorRect.new()
	backdrop.name = "ModalBackdrop"
	backdrop.color = Color(0.025, 0.02, 0.015, 0.7)
	backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	backdrop.visible = false
	hud.add_child(backdrop)
	modal = _make_panel(hud, Color(0.1, 0.08, 0.065, 0.98), Color(0.95, 0.68, 0.31), 22)
	modal.name = "CardModal"
	modal.visible = false
	var content := VBoxContainer.new()
	content.name = "ModalContent"
	content.alignment = BoxContainer.ALIGNMENT_CENTER
	content.add_theme_constant_override("separation", 14)
	modal.add_child(content)
	modal_title = _make_label("卡牌詳情", 21, Color(1.0, 0.84, 0.46))
	modal_title.name = "ModalTitle"
	modal_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	content.add_child(modal_title)
	modal_card_preview = _make_panel(content, Color(0.91, 0.84, 0.69, 1.0), Color(0.8, 0.56, 0.25), 14)
	modal_card_preview.name = "ModalCardPreview"
	var preview_content := VBoxContainer.new()
	preview_content.name = "PreviewContent"
	preview_content.alignment = BoxContainer.ALIGNMENT_CENTER
	modal_card_preview.add_child(preview_content)
	modal_mark = _make_label("✦", 34, Color(0.43, 0.22, 0.12))
	modal_mark.name = "ModalMark"
	modal_mark.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	preview_content.add_child(modal_mark)
	modal_card_name = _make_label("", 16, Color(0.22, 0.16, 0.1))
	modal_card_name.name = "ModalCardName"
	modal_card_name.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	preview_content.add_child(modal_card_name)
	modal_description = _make_label("", 19, Color(0.93, 0.87, 0.74))
	modal_description.name = "ModalDescription"
	modal_description.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	modal_description.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	content.add_child(modal_description)
	var actions := HBoxContainer.new()
	actions.name = "ModalActions"
	actions.alignment = BoxContainer.ALIGNMENT_CENTER
	actions.add_theme_constant_override("separation", 12)
	content.add_child(actions)
	modal_cancel = _make_button("取消", actions, 18)
	modal_cancel.name = "ModalCancel"
	modal_cancel.pressed.connect(_close_card_modal)
	modal_use = _make_button("使用卡牌", actions, 18)
	modal_use.name = "ModalUse"
	modal_use.pressed.connect(_confirm_card)
	backdrop.gui_input.connect(_on_modal_backdrop_input)

func _bind_ui() -> void:
	hud = get_node("HUDLayer/HUD")
	target_dimmer = hud.get_node("TargetDimmer")
	top_bar = hud.get_node("TopBar")
	round_badge = hud.get_node("RoundBadge")
	wallet_badge = hud.get_node("WalletBadge")
	settings_button = hud.get_node("SettingsButton")
	npc_buttons = [
		hud.get_node("TargetNPC0"),
		hud.get_node("TargetNPC1")
	]
	bottom_bar = hud.get_node("BottomBar")
	player_badge = hud.get_node("PlayerBadge")
	timer_ring = hud.get_node("TimerRing")
	timer_text = timer_ring.get_node("TimerText")
	shoot_button = hud.get_node("ShootButton")
	cards_row = hud.get_node("CardsRow")
	hint_label = hud.get_node("HintLabel")
	toast_label = hud.get_node("ToastLabel")
	target_prompt = hud.get_node("TargetPrompt")
	target_cancel_button = hud.get_node("TargetCancelButton")
	modal = hud.get_node("CardModal")
	modal_title = modal.get_node("ModalContent/ModalTitle")
	modal_mark = modal.get_node("ModalContent/ModalCardPreview/PreviewContent/ModalMark")
	modal_card_name = modal.get_node("ModalContent/ModalCardPreview/PreviewContent/ModalCardName")
	modal_card_preview = modal.get_node("ModalContent/ModalCardPreview")
	modal_description = modal.get_node("ModalContent/ModalDescription")
	modal_cancel = modal.get_node("ModalContent/ModalActions/ModalCancel")
	modal_use = modal.get_node("ModalContent/ModalActions/ModalUse")
	result_panel = hud.get_node("ResultPanel")
	_connect_ui_signals()

func _connect_ui_signals() -> void:
	if not settings_button.pressed.is_connected(_show_settings):
		settings_button.pressed.connect(_show_settings)
	if not shoot_button.pressed.is_connected(_shoot_pressed):
		shoot_button.pressed.connect(_shoot_pressed)
	for i in range(npc_buttons.size()):
		var callback := _on_npc_pressed.bind(i)
		if not npc_buttons[i].pressed.is_connected(callback):
			npc_buttons[i].pressed.connect(callback)
	if not target_cancel_button.pressed.is_connected(_cancel_target):
		target_cancel_button.pressed.connect(_cancel_target)
	if not modal_cancel.pressed.is_connected(_close_card_modal):
		modal_cancel.pressed.connect(_close_card_modal)
	if not modal_use.pressed.is_connected(_confirm_card):
		modal_use.pressed.connect(_confirm_card)
	var backdrop := hud.get_node("ModalBackdrop")
	if not backdrop.gui_input.is_connected(_on_modal_backdrop_input):
		backdrop.gui_input.connect(_on_modal_backdrop_input)
	var again_button := result_panel.get_node("ResultBox/AgainButton") as Button
	if not again_button.pressed.is_connected(new_game):
		again_button.pressed.connect(new_game)

func _make_panel(parent: Control, background: Color = Color(0.12, 0.095, 0.07, 0.94), accent: Color = Color(0.74, 0.48, 0.23), radius: int = 18) -> PanelContainer:
	var panel := PanelContainer.new()
	var style := StyleBoxFlat.new()
	style.bg_color = background
	style.border_color = accent
	style.set_border_width_all(1)
	style.set_corner_radius_all(radius)
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 6
	style.content_margin_bottom = 6
	style.shadow_color = Color(0.0, 0.0, 0.0, 0.25)
	style.shadow_size = 5
	panel.add_theme_stylebox_override("panel", style)
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(panel)
	return panel

func _make_label(text: String, font_size: int, color: Color) -> Label:
	var label := Label.new()
	label.text = text
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_color_override("font_color", color)
	label.add_theme_color_override("font_shadow_color", Color(0.08, 0.05, 0.04, 0.9))
	label.add_theme_constant_override("shadow_offset_x", 1)
	label.add_theme_constant_override("shadow_offset_y", 2)
	return label

func _make_button(text: String, parent: Control, font_size: int) -> Button:
	var button := Button.new()
	button.text = text
	button.focus_mode = Control.FOCUS_NONE
	button.add_theme_font_size_override("font_size", font_size)
	button.add_theme_color_override("font_color", Color(1.0, 0.92, 0.77))
	button.add_theme_color_override("font_hover_color", Color.WHITE)
	var normal := StyleBoxFlat.new()
	normal.bg_color = Color(0.14, 0.105, 0.075, 0.96)
	normal.border_color = Color(0.72, 0.48, 0.23)
	normal.set_border_width_all(1)
	normal.set_corner_radius_all(14)
	normal.content_margin_left = 10
	normal.content_margin_right = 10
	normal.content_margin_top = 7
	normal.content_margin_bottom = 7
	var hover := normal.duplicate() as StyleBoxFlat
	hover.bg_color = Color(0.3, 0.2, 0.12, 0.98)
	hover.border_color = Color(1.0, 0.77, 0.34)
	var disabled := normal.duplicate() as StyleBoxFlat
	disabled.bg_color = Color(0.1, 0.085, 0.07, 0.82)
	disabled.border_color = Color(0.35, 0.29, 0.2, 0.8)
	button.add_theme_stylebox_override("normal", normal)
	button.add_theme_stylebox_override("hover", hover)
	button.add_theme_stylebox_override("pressed", hover)
	button.add_theme_stylebox_override("disabled", disabled)
	parent.add_child(button)
	return button

func _layout_ui() -> void:
	if not is_instance_valid(hud) or not is_instance_valid(round_badge):
		return
	var window_size := get_window().size
	var mobile := window_size.x / maxf(window_size.y, 1.0) < 0.8
	var aspect_mode := Window.CONTENT_SCALE_ASPECT_EXPAND if mobile else Window.CONTENT_SCALE_ASPECT_KEEP
	if get_window().content_scale_aspect != aspect_mode:
		get_window().content_scale_aspect = aspect_mode
	var view_size := get_viewport().get_visible_rect().size
	if view_size.x < 1.0 or view_size.y < 1.0:
		return
	if game_camera:
		game_camera.keep_aspect = Camera3D.KEEP_WIDTH if mobile else Camera3D.KEEP_HEIGHT
	if not mobile and _desktop_layout_initialized:
		return
	var window_width := maxf(get_window().size.x, 1.0)
	var ui_scale := clampf(view_size.x / window_width, 1.0, 4.0) if mobile else 1.0
	var margin := (12.0 if mobile else 20.0) * ui_scale
	var round_label := round_badge.get_child(0) as Label
	var wallet_label := wallet_badge.get_node("WalletLabel") as Label
	top_bar.position = Vector2(margin, margin * 0.7)
	top_bar.size = Vector2(view_size.x - margin * 2.0, (58.0 if mobile else 66.0) * ui_scale)
	round_badge.position = Vector2(margin + 8.0 * ui_scale, margin + 6.0 * ui_scale)
	round_badge.size = Vector2((96.0 if mobile else 190.0) * ui_scale, (44.0 if mobile else 50.0) * ui_scale)
	round_label.text = "R%d / 5" % round_number if mobile else "ROUND %02d / 05" % round_number
	round_label.add_theme_font_size_override("font_size", roundi((16.0 if mobile else 19.0) * ui_scale))
	var wallet_width := (118.0 if mobile else 192.0) * ui_scale
	var settings_width := (40.0 if mobile else 48.0) * ui_scale
	wallet_badge.position = Vector2(view_size.x - margin - settings_width - 8.0 * ui_scale - wallet_width, margin + 6.0 * ui_scale)
	wallet_badge.size = Vector2(wallet_width, (44.0 if mobile else 50.0) * ui_scale)
	wallet_label.add_theme_font_size_override("font_size", roundi((15.0 if mobile else 19.0) * ui_scale))
	settings_button.position = Vector2(view_size.x - margin - settings_width, margin + 6.0 * ui_scale)
	settings_button.size = Vector2(settings_width, (44.0 if mobile else 50.0) * ui_scale)
	settings_button.add_theme_font_size_override("font_size", roundi((22.0 if mobile else 24.0) * ui_scale))
	var name_y := maxf(view_size.y * 0.18, (58.0 if mobile else 66.0) * ui_scale + margin + 20.0 * ui_scale)
	for i in range(npc_buttons.size()):
		if mobile:
			var npc_width := (view_size.x - margin * 3.0 - 8.0 * ui_scale) * 0.5
			npc_buttons[i].position = Vector2(margin + i * (npc_width + 8.0 * ui_scale), name_y)
			npc_buttons[i].size = Vector2(npc_width, 58.0 * ui_scale)
			npc_buttons[i].add_theme_font_size_override("font_size", roundi(14.0 * ui_scale))
		else:
			npc_buttons[i].position = Vector2(view_size.x * (0.12 if i == 0 else 0.62), name_y)
			npc_buttons[i].size = Vector2(minf(240.0, view_size.x * 0.25), 64.0)
			npc_buttons[i].add_theme_font_size_override("font_size", 16)

	bottom_bar.position = Vector2(margin, view_size.y - (224.0 if mobile else 164.0) * ui_scale)
	bottom_bar.size = Vector2(view_size.x - margin * 2.0, (212.0 if mobile else 146.0) * ui_scale)
	timer_ring.position = Vector2(margin + 8.0 * ui_scale, view_size.y - (206.0 if mobile else 124.0) * ui_scale)
	timer_ring.size = Vector2((58.0 if mobile else 72.0) * ui_scale, (58.0 if mobile else 72.0) * ui_scale)
	timer_text.add_theme_font_size_override("font_size", roundi(17.0 * ui_scale))
	player_badge.position = Vector2(margin + (76.0 if mobile else 90.0) * ui_scale, view_size.y - (202.0 if mobile else 94.0) * ui_scale)
	player_badge.size = Vector2(minf(124.0 * ui_scale, view_size.x * 0.36) if mobile else 190.0, (48.0 if mobile else 56.0) * ui_scale)
	var player_label := player_badge.get_node("PlayerLabel") as Label
	player_label.add_theme_font_size_override("font_size", roundi((14.0 if mobile else 16.0) * ui_scale))
	shoot_button.position = Vector2(view_size.x - margin - (120.0 if mobile else 190.0) * ui_scale, view_size.y - (202.0 if mobile else 98.0) * ui_scale)
	shoot_button.size = Vector2((120.0 if mobile else 178.0) * ui_scale, (50.0 if mobile else 62.0) * ui_scale)
	shoot_button.add_theme_font_size_override("font_size", roundi((18.0 if mobile else 22.0) * ui_scale))

	var card_height := (92.0 if mobile else 108.0) * ui_scale
	var card_count := maxi(1, players[0].hand.size()) if players.size() > 0 else 3
	var card_spacing := (6.0 if mobile else 8.0) * ui_scale * maxf(0, card_count - 1)
	var card_area_width := view_size.x - (32.0 * ui_scale if mobile else 420.0)
	var card_width := minf((112.0 if mobile else 120.0) * ui_scale, maxf(58.0 * ui_scale, (card_area_width - card_spacing) / card_count))
	var cards_width := card_width * card_count + card_spacing
	cards_row.position = Vector2((view_size.x - cards_width) * 0.5, view_size.y - (card_height + (30.0 if mobile else 26.0) * ui_scale))
	cards_row.size = Vector2(cards_width, card_height)
	cards_row.add_theme_constant_override("separation", int(card_spacing / maxf(card_count - 1, 1)))
	for child in cards_row.get_children():
		child.custom_minimum_size = Vector2(card_width, card_height)
		child.size = Vector2(card_width, card_height)
		if child is Button:
			child.add_theme_font_size_override("font_size", roundi(17.0 * ui_scale))
	hint_label.position = Vector2(view_size.x * 0.25, view_size.y - (158.0 if mobile else 153.0) * ui_scale)
	hint_label.size = Vector2(view_size.x * 0.5, 24.0 * ui_scale)
	hint_label.add_theme_font_size_override("font_size", roundi((13.0 if mobile else 16.0) * ui_scale))
	toast_label.position = Vector2(view_size.x * 0.2, view_size.y * (0.1 if mobile else 0.12))
	toast_label.size = Vector2(view_size.x * 0.6, 40.0 * ui_scale)
	toast_label.add_theme_font_size_override("font_size", roundi((16.0 if mobile else 18.0) * ui_scale))
	target_prompt.position = Vector2(view_size.x * 0.1, view_size.y * (0.49 if mobile else 0.57))
	target_prompt.size = Vector2(view_size.x * 0.8, 42.0 * ui_scale)
	target_prompt.add_theme_font_size_override("font_size", roundi((18.0 if mobile else 22.0) * ui_scale))
	target_cancel_button.position = Vector2((view_size.x - 150.0 * ui_scale) * 0.5, view_size.y - (278.0 if mobile else 224.0) * ui_scale)
	target_cancel_button.size = Vector2(150.0 * ui_scale, 46.0 * ui_scale)
	target_cancel_button.add_theme_font_size_override("font_size", roundi((16.0 if mobile else 17.0) * ui_scale))
	var center_size := Vector2(minf(440.0 * ui_scale, view_size.x - 32.0 * ui_scale), minf(330.0 * ui_scale, view_size.y - 40.0 * ui_scale))
	modal.position = (view_size - center_size) * 0.5
	modal.size = center_size
	modal_title.add_theme_font_size_override("font_size", roundi(21.0 * ui_scale))
	modal_mark.add_theme_font_size_override("font_size", roundi(34.0 * ui_scale))
	modal_card_name.add_theme_font_size_override("font_size", roundi(16.0 * ui_scale))
	modal_description.add_theme_font_size_override("font_size", roundi(19.0 * ui_scale))
	modal_cancel.add_theme_font_size_override("font_size", roundi(18.0 * ui_scale))
	modal_use.add_theme_font_size_override("font_size", roundi(18.0 * ui_scale))
	var backdrop := hud.get_node("ModalBackdrop") as Control
	backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var result_size := Vector2(minf(360.0 * ui_scale, view_size.x - 32.0 * ui_scale), 170.0 * ui_scale)
	result_panel.position = (view_size - result_size) * 0.5
	result_panel.size = result_size
	var result_label := result_panel.find_child("ResultLabel", true, false) as Label
	result_label.add_theme_font_size_override("font_size", roundi(28.0 * ui_scale))
	var again_button := result_panel.find_child("再玩一局", true, false) as Button
	if again_button:
		again_button.add_theme_font_size_override("font_size", roundi(20.0 * ui_scale))
	if not mobile:
		_desktop_layout_initialized = true

func new_game() -> void:
	game_token += 1
	for i in range(npc_nodes.size()):
		npc_nodes[i].transform = original_npc_transforms[i]
	if gun_root:
		gun_root.position = original_gun_position
	player_body.visible = false
	if game_camera:
		game_camera.make_current()
		game_camera.transform = original_camera_transform
	if pov_arms_root:
		pov_arms_root.show()
	wallet = 1250
	players = [
		{"id": 0, "name": "你", "human": true, "alive": true, "hand": [], "coins": 1200},
		{"id": 1, "name": "西部牛仔A", "human": false, "alive": true, "hand": [], "coins": 980},
		{"id": 2, "name": "神槍手B", "human": false, "alive": true, "hand": [], "coins": 760}
	]
	deck.clear()
	for card in CARD_COUNTS:
		for _copy in range(CARD_COUNTS[card]):
			deck.append(card)
	deck.shuffle()
	for player in players:
		player.hand = [_draw_card(), _draw_card()]
	current_index = 0
	chamber = 0
	bullet = randi_range(0, 5)
	direction = 1
	shots_this_turn = 1
	cards_played = 0
	turns = 0
	round_number = 1
	phase = "idle"
	pending_action = ""
	pending_card = ""
	peek_visible = false
	timer_remaining = 0.0
	event_log.clear()
	forced_shots.clear()
	_close_card_modal()
	_hide_target_mode()
	result_panel.visible = false
	_add_log("新一局開始，每位玩家已獲得兩張手牌。")
	_begin_turn(0)

func _draw_card() -> String:
	if deck.is_empty():
		return ""
	return deck.pop_back()

func _begin_turn(index: int) -> void:
	if _alive_players().size() <= 1:
		_end_game()
		return
	current_index = index
	cards_played = 0
	pending_action = ""
	turns += 1
	round_number = mini(5, int((turns - 1) / 3) + 1)
	shots_this_turn = int(forced_shots.get(index, 1))
	forced_shots.erase(index)
	var player: Dictionary = players[current_index]
	var drawn := _draw_card()
	if drawn != "":
		player.hand.append(drawn)
		_add_log("%s 抽了一張牌。" % player.name)
	if player.hand.size() > 3:
		if player.human:
			phase = "discard"
			timer_remaining = TURN_SECONDS
			_add_log("手牌超過三張，請選一張棄掉。")
			_update_ui()
			return
		_discard_npc_card(player)
	_begin_action_phase()

func _begin_action_phase() -> void:
	var player: Dictionary = players[current_index]
	if player.human:
		phase = "human"
		timer_remaining = TURN_SECONDS
		_update_ui()
		return
	phase = "npc"
	timer_remaining = 0.0
	_update_ui()
	var token := game_token
	await get_tree().create_timer(randf_range(NPC_WAIT_MIN, NPC_WAIT_MAX)).timeout
	if token == game_token and phase == "npc":
		await _run_npc_turn()

func _discard_npc_card(player: Dictionary) -> void:
	var priorities := {"skip": 7, "draw": 6, "reroll": 5, "aim": 5, "steal": 4, "peek": 3, "reverse": 2, "rapid": 1}
	var lowest := 0
	for i in range(1, player.hand.size()):
		if priorities.get(player.hand[i], 0) < priorities.get(player.hand[lowest], 0):
			lowest = i
	var discarded: String = player.hand.pop_at(lowest)
	_add_log("%s 棄掉 %s。" % [player.name, CARD_INFO[discarded].name])

func _finish_turn() -> void:
	if phase == "ended":
		return
	peek_visible = false
	pending_action = ""
	pending_card = ""
	_hide_target_mode()
	if _alive_players().size() <= 1:
		_end_game()
		return
	_begin_turn(_next_alive_index(current_index))

func _next_alive_index(from_index: int) -> int:
	for step in range(1, players.size() + 1):
		var index := posmod(from_index + direction * step, players.size())
		if players[index].alive:
			return index
	return from_index

func _alive_players() -> Array[Dictionary]:
	var alive: Array[Dictionary] = []
	for player in players:
		if player.alive:
			alive.append(player)
	return alive

func _remove_card(player: Dictionary, card: String) -> bool:
	var index: int = player.hand.find(card)
	if index < 0:
		return false
	player.hand.remove_at(index)
	cards_played += 1
	return true

func _on_card_pressed(card: String) -> void:
	if current_index != 0 or phase not in ["human", "discard"]:
		return
	if phase == "human" and (cards_played >= 3 or not players[0].hand.has(card)):
		return
	if phase == "discard" and not players[0].hand.has(card):
		return
	pending_card = card
	var info: Dictionary = CARD_INFO[card]
	modal_title.text = "卡牌詳情"
	modal_mark.text = info.mark
	modal_card_name.text = info.name
	modal_card_preview.visible = true
	modal_description.text = info.description
	modal_use.text = "棄掉" if phase == "discard" else "使用"
	modal_use.disabled = phase == "human" and not _can_play(card, players[0])
	hud.get_node("ModalBackdrop").visible = true
	modal.visible = true

func _close_card_modal() -> void:
	if not is_instance_valid(modal):
		return
	settings_open = false
	modal.visible = false
	hud.get_node("ModalBackdrop").visible = false
	pending_card = ""

func _confirm_card() -> void:
	if settings_open:
		settings_open = false
		new_game()
		return
	if pending_card == "":
		return
	var card := pending_card
	var player: Dictionary = players[0]
	if phase == "discard":
		player.hand.erase(card)
		_add_log("你棄掉了 %s。" % CARD_INFO[card].name)
		_close_card_modal()
		_begin_action_phase()
		return
	_close_card_modal()
	_play_card(card)

func _play_card(card: String) -> void:
	var player: Dictionary = players[0]
	if phase != "human" or cards_played >= 3 or not _remove_card(player, card):
		return
	_add_log("你使用了 %s。" % CARD_INFO[card].name)
	match card:
		"skip":
			_add_log("你跳過了自己的開槍回合。")
			_finish_turn()
		"peek":
			peek_visible = true
			_add_log("透視結果：子彈在第 %d 格。" % (bullet + 1))
			_show_toast("子彈在第 %d 格" % (bullet + 1))
			_update_ui()
		"aim", "steal":
			pending_action = card
			pending_card = card
			phase = "target"
			timer_remaining = TURN_SECONDS
			_show_target_mode()
			_update_ui()
		"draw":
			var next_index := _next_alive_index(current_index)
			forced_shots[next_index] = 2
			_add_log("%s 的下一回合必須連開兩槍；你跳過本回合。" % players[next_index].name)
			_finish_turn()
		"rapid":
			shots_this_turn = mini(3, shots_this_turn + 1)
			_add_log("本回合需要開 %d 槍。" % shots_this_turn)
		"reverse":
			direction *= -1
			_add_log("接下來的玩家順序已反轉。")
		"reroll":
			bullet = randi_range(0, 5)
			chamber = 0
			peek_visible = false
			_add_log("輪盤指針與子彈位置已完全重置。")
	_update_ui()

func _can_play(card: String, player: Dictionary) -> bool:
	if phase != "human" or cards_played >= 3:
		return false
	if card == "aim":
		return _valid_targets(false).size() > 0
	if card == "steal":
		return _valid_targets(true).size() > 0
	return true

func _valid_targets(require_cards: bool) -> Array[int]:
	var ids: Array[int] = []
	for player in players:
		if player.alive and player.id != current_index and (not require_cards or not player.hand.is_empty()):
			ids.append(player.id)
	return ids

func _show_target_mode() -> void:
	target_dimmer.visible = true
	target_dimmer.queue_redraw()
	target_prompt.text = "選擇開槍目標" if pending_action == "aim" else "選擇偷牌對象"
	target_prompt.visible = true
	target_cancel_button.visible = true
	_update_npc_buttons()

func _hide_target_mode() -> void:
	if not is_instance_valid(target_dimmer):
		return
	target_dimmer.visible = false
	target_prompt.visible = false
	target_cancel_button.visible = false

func _cancel_target() -> void:
	if pending_action != "" and pending_card != "":
		players[0].hand.append(pending_card)
		cards_played = maxi(0, cards_played - 1)
	pending_action = ""
	pending_card = ""
	phase = "human"
	timer_remaining = TURN_SECONDS
	_hide_target_mode()
	_update_ui()

func _on_npc_pressed(npc_index: int) -> void:
	var target_id := npc_index + 1
	if phase == "target":
		_choose_target(target_id)

func _choose_target(target_id: int) -> void:
	if phase != "target" or not players[target_id].alive:
		return
	var actor: Dictionary = players[current_index]
	var target: Dictionary = players[target_id]
	var action := pending_action
	pending_action = ""
	pending_card = ""
	_hide_target_mode()
	if action == "aim":
		phase = "human"
		await _shoot_sequence(actor, target, 1)
		_finish_turn()
	elif action == "steal":
		if target.hand.is_empty():
			_add_log("%s 已沒有可偷的手牌。" % target.name)
		else:
			var stolen: String = target.hand.pop_at(randi_range(0, target.hand.size() - 1))
			actor.hand.append(stolen)
			_add_log("你從 %s 隨機拿走了 %s。" % [target.name, CARD_INFO[stolen].name])
		phase = "human"
		timer_remaining = TURN_SECONDS
		_update_ui()

func _shoot_pressed() -> void:
	if current_index != 0 or phase != "human":
		return
	phase = "shooting"
	await _shoot_sequence(players[0], players[0], shots_this_turn)
	_finish_turn()

func _shoot_sequence(actor: Dictionary, target: Dictionary, shot_count: int) -> void:
	for _shot in range(shot_count):
		if not actor.alive or not target.alive or phase == "ended":
			break
		peek_visible = false
		_play_recoil()
		await get_tree().create_timer(0.32).timeout
		var chamber_number := chamber + 1
		if chamber == bullet:
			target.alive = false
			_add_log("%s 對 %s 開槍：第 %d 格有子彈，%s 被淘汰。" % [actor.name, target.name, chamber_number, target.name])
			_animate_death(target.id)
			_update_ui()
			if _alive_players().size() <= 1:
				_end_game()
				return
			bullet = randi_range(0, 5)
			chamber = 0
			_add_log("子彈已重置到新的隨機位置。")
		else:
			_add_log("%s 對 %s 開槍：第 %d 格是空的。" % [actor.name, target.name, chamber_number])
			chamber = (chamber + 1) % 6
		_update_ui()
		if not actor.alive or not target.alive:
			break

func _play_recoil() -> void:
	if not gun_root:
		return
	var tween := create_tween()
	tween.tween_property(gun_root, "position:z", original_gun_position.z + 0.12, 0.06)
	tween.tween_property(gun_root, "position:z", original_gun_position.z, 0.16)

func _animate_death(player_id: int) -> void:
	if player_id == 0:
		if pov_arms_root:
			pov_arms_root.hide()
		if player_body:
			player_body.visible = true
			player_body.global_position = Vector3(0, 1.28, 4.7)
			player_body.rotation = Vector3.ZERO
			var tween := create_tween().set_parallel(true)
			tween.tween_property(player_body, "rotation:x", PI * 0.5, 0.9).set_trans(Tween.TRANS_BACK)
			tween.tween_property(player_body, "position:y", 1.28, 0.9)
		if game_camera:
			var camera_tween := create_tween()
			camera_tween.tween_property(game_camera, "global_position", Vector3(0, 5.4, 10.0), 1.0).set_trans(Tween.TRANS_CUBIC)
			camera_tween.tween_callback(func(): game_camera.look_at(player_body.global_position + Vector3(0, 0.8, 0), Vector3.UP))
	else:
		var node_index := player_id - 1
		if node_index < npc_nodes.size():
			var dead_node := npc_nodes[node_index]
			var tween := create_tween().set_parallel(true)
			tween.tween_property(dead_node, "rotation:x", dead_node.rotation.x + 1.2, 0.8).set_trans(Tween.TRANS_BACK)
			tween.tween_property(dead_node, "position:y", 1.25, 0.8)

func _handle_timeout() -> void:
	if phase == "discard":
		if players[0].hand.size() > 0:
			var discarded: String = players[0].hand.pop_front()
			_add_log("你超時，棄掉了 %s。" % CARD_INFO[discarded].name)
		_begin_action_phase()
	elif phase == "target":
		_add_log("選擇目標超時，改為對自己開槍。")
		pending_action = ""
		pending_card = ""
		_hide_target_mode()
		phase = "shooting"
		await _shoot_sequence(players[0], players[0], shots_this_turn)
		_finish_turn()
	elif phase == "human":
		_add_log("你超時，自動開槍。")
		phase = "shooting"
		await _shoot_sequence(players[0], players[0], shots_this_turn)
		_finish_turn()

func _run_npc_turn() -> void:
	var player: Dictionary = players[current_index]
	if player.human or not player.alive or phase != "npc":
		return
	var at_risk := chamber == bullet
	if at_risk and player.hand.has("skip"):
		_npc_use_card(player, "skip")
		_add_log("%s 知道當前格有子彈，選擇跳過開槍。" % player.name)
		_finish_turn()
		return
	if at_risk and player.hand.has("draw"):
		_npc_use_card(player, "draw")
		forced_shots[_next_alive_index(current_index)] = 2
		_finish_turn()
		return
	if at_risk and player.hand.has("aim"):
		_npc_use_card(player, "aim")
		var target_id := _npc_target(player.id, false)
		await _shoot_sequence(player, players[target_id], 1)
		_finish_turn()
		return
	if at_risk and player.hand.has("reroll"):
		_npc_use_card(player, "reroll")
		bullet = randi_range(0, 5)
		chamber = 0
		_add_log("%s 重置了輪盤。" % player.name)
		if chamber == bullet:
			if player.hand.has("skip"):
				_npc_use_card(player, "skip")
				_add_log("%s 重置後仍遇到子彈，選擇跳過。" % player.name)
				_finish_turn()
				return
			if player.hand.has("aim"):
				_npc_use_card(player, "aim")
				var reroll_target := _npc_target(player.id, false)
				await _shoot_sequence(player, players[reroll_target], 1)
				_finish_turn()
				return
	if player.hand.has("steal") and _valid_targets(true).size() > 0 and cards_played < 3:
		_npc_use_card(player, "steal")
		var target_id := _npc_target(player.id, true)
		var target: Dictionary = players[target_id]
		if not target.hand.is_empty():
			var stolen: String = target.hand.pop_at(randi_range(0, target.hand.size() - 1))
			player.hand.append(stolen)
			_add_log("%s 從 %s 偷走一張手牌。" % [player.name, target.name])
	var shots := shots_this_turn
	_add_log("%s 選擇對自己開槍。" % player.name)
	await _shoot_sequence(player, player, shots)
	_finish_turn()

func _npc_use_card(player: Dictionary, card: String) -> void:
	_remove_card(player, card)
	_add_log("%s 使用了 %s。" % [player.name, CARD_INFO[card].name])

func _npc_target(actor_id: int, require_cards: bool) -> int:
	for player in players:
		if player.alive and player.id != actor_id and (not require_cards or not player.hand.is_empty()):
			return player.id
	return actor_id

func _end_game() -> void:
	if phase == "ended":
		return
	phase = "ended"
	timer_remaining = 0.0
	_hide_target_mode()
	_close_card_modal()
	var alive := _alive_players()
	var winner_name: String = str(alive[0].name) if alive.size() > 0 else "無人"
	if alive.size() > 0 and alive[0].human:
		wallet += 250
		players[0].coins += 250
	_add_log("%s 獲勝！本局結束。" % winner_name)
	var result_label := result_panel.find_child("ResultLabel", true, false) as Label
	result_label.text = "%s 獲勝！" % winner_name
	result_panel.visible = true
	_update_ui()

func _alive_count(player_id: int) -> int:
	var count := 0
	for player in players:
		if player.alive:
			count += 1
	return count

func _add_log(message: String) -> void:
	event_log.push_front(message)
	if event_log.size() > 12:
		event_log.pop_back()
	toast_label.text = message

func _show_toast(message: String) -> void:
	toast_label.text = message

func _show_settings() -> void:
	settings_open = true
	pending_card = ""
	modal_title.text = "遊戲設定"
	modal_card_preview.visible = false
	modal_description.text = "30 秒回合倒數\n點選手牌查看詳情\n按 SHOOT 開槍"
	modal_use.text = "重新開始"
	modal_use.disabled = false
	hud.get_node("ModalBackdrop").visible = true
	modal.visible = true

func _on_modal_backdrop_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed:
		settings_open = false
		_close_card_modal()

func _update_npc_buttons() -> void:
	for i in range(npc_buttons.size()):
		var player_index := i + 1
		if player_index >= players.size():
			continue
		var player: Dictionary = players[player_index]
		var selectable: bool = phase == "target" and player.alive and (pending_action != "steal" or not player.hand.is_empty())
		npc_buttons[i].disabled = phase == "target" and not selectable
		npc_buttons[i].modulate = Color(1.0, 0.82, 0.49) if selectable else Color.WHITE if player.alive else Color(0.48, 0.43, 0.37, 0.7)
		var status := "點選作為目標" if selectable else "已淘汰" if not player.alive else "手牌 %d" % player.hand.size()
		npc_buttons[i].text = "%s\n◉ %s   ·   %s" % [player.name, _format_coins(player.coins), status]

func _update_ui() -> void:
	if not is_instance_valid(hud) or players.size() < 3:
		return
	var round_label := round_badge.get_child(0) as Label
	round_label.text = "ROUND %02d / 05" % round_number
	var wallet_label := wallet_badge.get_node("WalletLabel") as Label
	wallet_label.text = "◉  %s" % _format_coins(wallet)
	var active_name: String = str(players[current_index].name) if current_index < players.size() else ""
	shoot_button.disabled = phase != "human" or current_index != 0
	shoot_button.text = "連開 %d 槍" % shots_this_turn if shots_this_turn > 1 else "SHOOT"
	shoot_button.visible = phase != "ended"
	cards_row.visible = phase != "ended"
	var badge_label := player_badge.get_node("PlayerLabel") as Label
	badge_label.text = "你  ·  %s" % _format_coins(players[0].coins)
	if phase == "human":
		hint_label.text = "你的回合   ·   手牌 %d/3   ·   已用 %d 張" % [players[0].hand.size(), cards_played]
	elif phase == "discard":
		hint_label.text = "手牌超過上限，選一張棄掉"
	elif phase == "target":
		hint_label.text = "選擇一名對手"
	elif phase == "npc":
		hint_label.text = "%s 思考中…" % active_name
	elif phase == "ended":
		hint_label.text = "本局已結束"
	else:
		hint_label.text = ""
	_update_npc_buttons()
	_update_chambers()
	_render_cards()
	_layout_ui()

func _update_chambers() -> void:
	var reveal := peek_visible or phase == "ended"
	for i in range(6):
		var chamber_node := chamber_nodes.get(i) as MeshInstance3D
		if chamber_node:
			var material := chamber_node.get_surface_override_material(0) as StandardMaterial3D
			if material:
				var loaded := reveal and i == bullet
				var current := i == chamber
				material.albedo_color = Color(0.62, 0.19, 0.14) if loaded else Color(0.76, 0.57, 0.27) if current else Color(0.19, 0.23, 0.26)
				material.emission_enabled = current or loaded
				material.emission = Color(0.34, 0.13, 0.04) if current else Color(0.35, 0.08, 0.05) if loaded else Color.BLACK
		var marker := bullet_markers.get(i) as Node3D
		if marker:
			marker.visible = reveal and i == bullet

func _render_cards() -> void:
	for child in cards_row.get_children():
		child.queue_free()
	card_buttons.clear()
	if players.is_empty():
		return
	for i in range(players[0].hand.size()):
		var card: String = players[0].hand[i]
		var info: Dictionary = CARD_INFO.get(card, {"name": card, "description": "", "mark": "★"})
		var button := _make_button("%s\n%s" % [info.mark, info.name], cards_row, 17)
		button.custom_minimum_size = Vector2(110, 108)
		button.tooltip_text = info.description
		button.pressed.connect(_on_card_pressed.bind(card))
		button.disabled = phase not in ["human", "discard"] or (phase == "human" and not _can_play(card, players[0]))
		button.add_theme_font_size_override("font_size", 17)
		button.add_theme_color_override("font_color", Color(0.22, 0.16, 0.1))
		button.add_theme_color_override("font_hover_color", Color(0.12, 0.09, 0.06))
		button.add_theme_color_override("font_disabled_color", Color(0.5, 0.44, 0.35))
		var style := StyleBoxFlat.new()
		style.bg_color = Color(0.91, 0.84, 0.69, 0.98)
		style.border_color = Color(0.62, 0.4, 0.2)
		style.set_border_width_all(2)
		style.set_corner_radius_all(14)
		style.shadow_color = Color(0.0, 0.0, 0.0, 0.28)
		style.shadow_size = 5
		button.add_theme_stylebox_override("normal", style)
		var hover := style.duplicate() as StyleBoxFlat
		hover.bg_color = Color(1.0, 0.93, 0.78, 1.0)
		hover.border_color = Color(0.95, 0.67, 0.29)
		button.add_theme_stylebox_override("hover", hover)
		button.add_theme_stylebox_override("pressed", hover)
		var disabled := style.duplicate() as StyleBoxFlat
		disabled.bg_color = Color(0.55, 0.5, 0.42, 0.88)
		button.add_theme_stylebox_override("disabled", disabled)
		card_buttons.append(button)

func _format_coins(value: int) -> String:
	var raw := str(value)
	var formatted := ""
	for i in range(raw.length()):
		formatted += raw[i]
		var remaining := raw.length() - i - 1
		if remaining > 0 and remaining % 3 == 0:
			formatted += ","
	return formatted
