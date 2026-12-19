//go:build js && wasm

package main

import "syscall/js"

// The JavaScript glue. All the logic is in codec.go.
//
//	gozxingDecode(rgba, width, height, multiscale?) -> [{rawValue, format, cornerPoints:[{x,y}]}] | null
//	gozxingEncode(format, text)        -> {width, height, bits: Uint8Array(width*height, 1 = dark)} | {error}
//	gozxingFormats()                   -> [{id, read, write}]

func decodeBarcode(this js.Value, args []js.Value) interface{} {
	if len(args) < 3 {
		return js.ValueOf(nil)
	}
	rgba, width, height := args[0], args[1].Int(), args[2].Int()
	pixels := make([]byte, rgba.Length())
	js.CopyBytesToGo(pixels, rgba)

	var hits []Hit
	if len(args) > 3 && args[3].Truthy() { // multiscale: for still images (generated codes, screenshots, scans)
		hits = decodeMulti(pixels, width, height)
	} else {
		hits = decodeRGBA(pixels, width, height)
	}
	if len(hits) == 0 {
		return js.ValueOf(nil)
	}
	arr := js.Global().Get("Array").New(len(hits))
	for i, h := range hits {
		obj := js.Global().Get("Object").New()
		obj.Set("rawValue", h.Text)
		obj.Set("format", h.Format)
		pts := js.Global().Get("Array").New(len(h.Points))
		for j, p := range h.Points {
			pt := js.Global().Get("Object").New()
			pt.Set("x", p[0])
			pt.Set("y", p[1])
			pts.SetIndex(j, pt)
		}
		obj.Set("cornerPoints", pts)
		arr.SetIndex(i, obj)
	}
	return arr
}

func encodeBarcode(this js.Value, args []js.Value) interface{} {
	out := js.Global().Get("Object").New()
	if len(args) < 2 {
		out.Set("error", "format and text are required")
		return out
	}
	m, err := encode(args[0].String(), args[1].String())
	if err != nil {
		out.Set("error", err.Error())
		return out
	}
	bits := js.Global().Get("Uint8Array").New(len(m.Bits))
	js.CopyBytesToJS(bits, m.Bits)
	out.Set("width", m.W)
	out.Set("height", m.H)
	out.Set("bits", bits)
	return out
}

func listFormats(this js.Value, args []js.Value) interface{} {
	fs := formats()
	arr := js.Global().Get("Array").New(len(fs))
	for i, f := range fs {
		o := js.Global().Get("Object").New()
		o.Set("id", f.ID)
		o.Set("read", f.Read)
		o.Set("write", f.Write)
		arr.SetIndex(i, o)
	}
	return arr
}

func main() {
	js.Global().Set("gozxingDecode", js.FuncOf(decodeBarcode))
	js.Global().Set("gozxingEncode", js.FuncOf(encodeBarcode))
	js.Global().Set("gozxingFormats", js.FuncOf(listFormats))
	select {}
}
