extends Control

func _draw() -> void:
	var viewport_size := size
	var window := Rect2()
	if viewport_size.x / maxf(viewport_size.y, 1.0) < 0.8:
		window = Rect2(viewport_size.x * 0.035, viewport_size.y * 0.245, viewport_size.x * 0.93, viewport_size.y * 0.34)
	else:
		window = Rect2(viewport_size.x * 0.14, viewport_size.y * 0.24, viewport_size.x * 0.72, viewport_size.y * 0.43)
	var shade := Color(0.035, 0.025, 0.02, 0.52)
	draw_rect(Rect2(0, 0, viewport_size.x, window.position.y), shade)
	draw_rect(Rect2(0, window.end.y, viewport_size.x, viewport_size.y - window.end.y), shade)
	draw_rect(Rect2(0, window.position.y, window.position.x, window.size.y), shade)
	draw_rect(Rect2(window.end.x, window.position.y, viewport_size.x - window.end.x, window.size.y), shade)
