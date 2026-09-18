package main

import (
	"image"
	"image/color"
	"syscall/js"

	"github.com/makiuchi-d/gozxing"
	"github.com/makiuchi-d/gozxing/aztec"
	"github.com/makiuchi-d/gozxing/datamatrix"
	"github.com/makiuchi-d/gozxing/oned"
	"github.com/makiuchi-d/gozxing/qrcode"
)

var readers []gozxing.Reader

func init() {
	readers = []gozxing.Reader{
		qrcode.NewQRCodeReader(),
		datamatrix.NewDataMatrixReader(),
		aztec.NewAztecReader(),
		oned.NewCode128Reader(),
		oned.NewCode39Reader(),
		oned.NewCode93Reader(),
		oned.NewEAN13Reader(),
		oned.NewEAN8Reader(),
		oned.NewITFReader(),
		oned.NewUPCAReader(),
		oned.NewUPCEReader(),
		oned.NewCodaBarReader(),
	}
}

func decodeBarcode(this js.Value, args []js.Value) interface{} {
	if len(args) < 3 {
		return js.ValueOf(nil)
	}

	rgba := args[0] // Uint8ClampedArray (RGBA pixel data)
	width := args[1].Int()
	height := args[2].Int()

	length := rgba.Length()
	pixels := make([]byte, length)
	js.CopyBytesToGo(pixels, rgba)

	img := &image.RGBA{
		Pix:    pixels,
		Stride: width * 4,
		Rect:   image.Rect(0, 0, width, height),
	}

	grayImg := image.NewGray(img.Rect)
	var minGray, maxGray uint8 = 255, 0

	// First pass: convert to gray and find min/max
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			r, g, b, _ := img.At(x, y).RGBA()
			gray := color.GrayModel.Convert(color.RGBA{
				R: uint8(r >> 8),
				G: uint8(g >> 8),
				B: uint8(b >> 8),
				A: 255,
			}).(color.Gray)
			gVal := gray.Y
			grayImg.SetGray(x, y, gray)
			
			if gVal < minGray {
				minGray = gVal
			}
			if gVal > maxGray {
				maxGray = gVal
			}
		}
	}

	// Second pass: contrast stretching (normalization) to maximize black/white difference
	if maxGray > minGray {
		diff := float32(maxGray - minGray)
		for y := 0; y < height; y++ {
			for x := 0; x < width; x++ {
				gVal := grayImg.GrayAt(x, y).Y
				// Normalize to 0-255
				normalized := uint8((float32(gVal-minGray) / diff) * 255.0)
				grayImg.SetGray(x, y, color.Gray{Y: normalized})
			}
		}
	}

	bmp, err := gozxing.NewBinaryBitmapFromImage(grayImg)
	if err != nil {
		return js.ValueOf(nil)
	}

	var results []*gozxing.Result
	hints := map[gozxing.DecodeHintType]interface{}{
		gozxing.DecodeHintType_TRY_HARDER: true,
	}
	for _, reader := range readers {
		result, err := reader.Decode(bmp, hints)
		if err == nil && result != nil {
			results = append(results, result)
		}
	}

	if len(results) == 0 {
		return js.ValueOf(nil)
	}

	arr := js.Global().Get("Array").New(len(results))
	for i, result := range results {
		obj := js.Global().Get("Object").New()
		obj.Set("rawValue", result.GetText())
		obj.Set("format", result.GetBarcodeFormat().String())

		points := result.GetResultPoints()
		jsPointsArr := js.Global().Get("Array").New(len(points))
		for j, p := range points {
			pt := js.Global().Get("Object").New()
			pt.Set("x", p.GetX())
			pt.Set("y", p.GetY())
			jsPointsArr.SetIndex(j, pt)
		}
		obj.Set("cornerPoints", jsPointsArr)
		arr.SetIndex(i, obj)
	}

	return arr
}

func main() {
	js.Global().Set("gozxingDecode", js.FuncOf(decodeBarcode))
	select {}
}
