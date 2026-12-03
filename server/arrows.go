package main

import "math"

// routeArrows posiciona as setas ligadas a formas (start/end com id): sem isso o
// Excalidraw desenha a seta a partir do x/y informado, que o agente raramente acerta.
// A seta vai da borda de uma forma até a borda da outra, na linha entre os centros.
func routeArrows(elements []map[string]any) []map[string]any {
	shapes := map[string]map[string]any{}
	for _, el := range elements {
		if id, _ := el["id"].(string); id != "" {
			shapes[id] = el
		}
	}
	ref := func(v any) map[string]any {
		m, _ := v.(map[string]any)
		if m == nil {
			return nil
		}
		id, _ := m["id"].(string)
		sh := shapes[id]
		if sh == nil || num(sh["width"]) <= 0 || num(sh["height"]) <= 0 {
			return nil
		}
		return sh
	}
	for _, el := range elements {
		if el["type"] != "arrow" {
			continue
		}
		a, b := ref(el["start"]), ref(el["end"])
		if a == nil || b == nil {
			continue
		}
		ax, ay := center(a)
		bx, by := center(b)
		dx, dy := bx-ax, by-ay
		dist := math.Hypot(dx, dy)
		if dist < 1 {
			continue
		}
		ux, uy := dx/dist, dy/dist
		const gap = 6
		ta, tb := edge(a, ux, uy)+gap, edge(b, -ux, -uy)+gap
		if ta+tb >= dist {
			continue // formas encostadas ou sobrepostas: deixa como veio
		}
		sx, sy := ax+ux*ta, ay+uy*ta
		ex, ey := bx-ux*tb, by-uy*tb
		el["x"], el["y"] = sx, sy
		el["points"] = []any{[]any{0.0, 0.0}, []any{ex - sx, ey - sy}}
		el["width"], el["height"] = math.Abs(ex-sx), math.Abs(ey-sy)
	}
	return elements
}

func center(el map[string]any) (float64, float64) {
	return num(el["x"]) + num(el["width"])/2, num(el["y"]) + num(el["height"])/2
}

// edge é a distância do centro até a borda da forma na direção (ux, uy).
func edge(el map[string]any, ux, uy float64) float64 {
	hw, hh := num(el["width"])/2, num(el["height"])/2
	ax, ay := math.Abs(ux), math.Abs(uy)
	switch el["type"] {
	case "ellipse":
		return 1 / math.Sqrt((ax/hw)*(ax/hw)+(ay/hh)*(ay/hh))
	case "diamond":
		return 1 / (ax/hw + ay/hh)
	default:
		tx, ty := math.Inf(1), math.Inf(1)
		if ax > 0 {
			tx = hw / ax
		}
		if ay > 0 {
			ty = hh / ay
		}
		return math.Min(tx, ty)
	}
}
