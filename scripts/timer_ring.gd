extends Control

var progress := 1.0
var active := false

func set_progress(value: float, is_active: bool) -> void:
	progress = clampf(value, 0.0, 1.0)
	active = is_active
	queue_redraw()

func _draw() -> void:
	var center := size * 0.5
	var radius := minf(size.x, size.y) * 0.44
	var stroke := maxf(5.0, minf(14.0, size.x * 0.07))
	draw_arc(center, radius, 0.0, TAU, 48, Color(0.16, 0.12, 0.09, 0.95), stroke, true)
	if active:
		var color := Color(0.96, 0.69, 0.27) if progress > 0.25 else Color(0.92, 0.28, 0.2)
		draw_arc(center, radius, -PI * 0.5, -PI * 0.5 + TAU * progress, 48, color, stroke, true)
