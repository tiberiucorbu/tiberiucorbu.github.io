package main

import (
	"fmt"
	"image"
	"image/color"

	"github.com/makiuchi-d/gozxing"
	"github.com/makiuchi-d/gozxing/aztec"
	"github.com/makiuchi-d/gozxing/datamatrix"
	"github.com/makiuchi-d/gozxing/oned"
	"github.com/makiuchi-d/gozxing/oned/rss"
	"github.com/makiuchi-d/gozxing/qrcode"
)

// Everything in this file is plain Go (no syscall/js), so it can be tested natively.
// main.go is only the JavaScript glue.

// Format describes one symbology the binding knows. IDs are gozxing's BarcodeFormat names.
type Format struct {
	ID    string
	Read  bool
	Write bool
}

type writerSpec struct {
	format gozxing.BarcodeFormat
	writer gozxing.Writer
}

// readers: everything gozxing v0.1.1 can read. (It has no PDF417, MaxiCode, Micro QR or GS1 DataBar Expanded.)
func newReaders() []gozxing.Reader {
	return []gozxing.Reader{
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
		rss.NewRSS14Reader(), // GS1 DataBar-14
	}
}

// writers: everything gozxing v0.1.1 can write. (It has an Aztec reader but no Aztec writer, and nothing for PDF417.)
func newWriters() map[string]writerSpec {
	return map[string]writerSpec{
		gozxing.BarcodeFormat_QR_CODE.String():     {gozxing.BarcodeFormat_QR_CODE, qrcode.NewQRCodeWriter()},
		gozxing.BarcodeFormat_DATA_MATRIX.String(): {gozxing.BarcodeFormat_DATA_MATRIX, datamatrix.NewDataMatrixWriter()},
		gozxing.BarcodeFormat_CODE_128.String():    {gozxing.BarcodeFormat_CODE_128, oned.NewCode128Writer()},
		gozxing.BarcodeFormat_CODE_39.String():     {gozxing.BarcodeFormat_CODE_39, oned.NewCode39Writer()},
		gozxing.BarcodeFormat_CODE_93.String():     {gozxing.BarcodeFormat_CODE_93, oned.NewCode93Writer()},
		gozxing.BarcodeFormat_CODABAR.String():     {gozxing.BarcodeFormat_CODABAR, oned.NewCodaBarWriter()},
		gozxing.BarcodeFormat_EAN_13.String():      {gozxing.BarcodeFormat_EAN_13, oned.NewEAN13Writer()},
		gozxing.BarcodeFormat_EAN_8.String():       {gozxing.BarcodeFormat_EAN_8, oned.NewEAN8Writer()},
		gozxing.BarcodeFormat_UPC_A.String():       {gozxing.BarcodeFormat_UPC_A, oned.NewUPCAWriter()},
		gozxing.BarcodeFormat_UPC_E.String():       {gozxing.BarcodeFormat_UPC_E, oned.NewUPCEWriter()},
		gozxing.BarcodeFormat_ITF.String():         {gozxing.BarcodeFormat_ITF, oned.NewITFWriter()},
	}
}

var (
	readers = newReaders()
	writers = newWriters()
)

// formatOrder is the order the formats are listed in (2D first, then 1D).
var formatOrder = []gozxing.BarcodeFormat{
	gozxing.BarcodeFormat_QR_CODE, gozxing.BarcodeFormat_DATA_MATRIX, gozxing.BarcodeFormat_AZTEC,
	gozxing.BarcodeFormat_CODE_128, gozxing.BarcodeFormat_CODE_39, gozxing.BarcodeFormat_CODE_93, gozxing.BarcodeFormat_CODABAR,
	gozxing.BarcodeFormat_EAN_13, gozxing.BarcodeFormat_EAN_8, gozxing.BarcodeFormat_UPC_A, gozxing.BarcodeFormat_UPC_E,
	gozxing.BarcodeFormat_ITF, gozxing.BarcodeFormat_RSS_14,
}

// readable is the set of formats the readers above can produce.
var readable = map[string]bool{
	"QR_CODE": true, "DATA_MATRIX": true, "AZTEC": true, "CODE_128": true, "CODE_39": true, "CODE_93": true, "CODABAR": true,
	"EAN_13": true, "EAN_8": true, "UPC_A": true, "UPC_E": true, "ITF": true, "RSS_14": true,
}

func formats() []Format {
	out := make([]Format, 0, len(formatOrder))
	for _, f := range formatOrder {
		id := f.String()
		_, w := writers[id]
		out = append(out, Format{ID: id, Read: readable[id], Write: w})
	}
	return out
}

// Matrix is a grid of modules: Bits[y*W+x] is 1 for a dark module. Quiet zones are NOT included: the caller adds
// whatever margin it wants.
type Matrix struct {
	W, H int
	Bits []byte
}

// encode renders text in the given format as a module matrix cropped to its dark modules. For 1D codes the matrix
// is one module high (the caller stretches the bars to any height).
func encode(id, text string) (m *Matrix, err error) {
	defer func() {
		if r := recover(); r != nil {
			m, err = nil, fmt.Errorf("cannot encode: %v", r)
		}
	}()
	spec, ok := writers[id]
	if !ok {
		return nil, fmt.Errorf("no writer for %s", id)
	}
	if text == "" {
		return nil, fmt.Errorf("nothing to encode")
	}
	bm, err := spec.writer.Encode(text, spec.format, 1, 1, nil)
	if err != nil {
		return nil, err
	}
	w, h := bm.GetWidth(), bm.GetHeight()
	x0, y0, x1, y1 := w, h, -1, -1
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if bm.Get(x, y) {
				if x < x0 {
					x0 = x
				}
				if x > x1 {
					x1 = x
				}
				if y < y0 {
					y0 = y
				}
				if y > y1 {
					y1 = y
				}
			}
		}
	}
	if x1 < 0 {
		return nil, fmt.Errorf("the code came out empty")
	}
	cw, ch := x1-x0+1, y1-y0+1
	// 1D writers return many identical rows: keep one.
	if id != "QR_CODE" && id != "DATA_MATRIX" {
		ch = 1
	}
	out := &Matrix{W: cw, H: ch, Bits: make([]byte, cw*ch)}
	for y := 0; y < ch; y++ {
		for x := 0; x < cw; x++ {
			if bm.Get(x0+x, y0+y) {
				out.Bits[y*cw+x] = 1
			}
		}
	}
	return out, nil
}

// Hit is one decoded symbol.
type Hit struct {
	Text   string
	Format string
	Points [][2]float64
}

// decodeRGBA looks for any readable code in an RGBA image. It stretches the contrast first, which helps with washed-out
// camera frames, then tries every reader.
func decodeRGBA(pix []byte, width, height int) []Hit {
	img := &image.RGBA{Pix: pix, Stride: width * 4, Rect: image.Rect(0, 0, width, height)}
	gray := image.NewGray(img.Rect)
	var lo, hi uint8 = 255, 0
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			r, g, b, _ := img.At(x, y).RGBA()
			v := color.GrayModel.Convert(color.RGBA{R: uint8(r >> 8), G: uint8(g >> 8), B: uint8(b >> 8), A: 255}).(color.Gray)
			gray.SetGray(x, y, v)
			if v.Y < lo {
				lo = v.Y
			}
			if v.Y > hi {
				hi = v.Y
			}
		}
	}
	if hi > lo {
		d := float32(hi - lo)
		for y := 0; y < height; y++ {
			for x := 0; x < width; x++ {
				v := gray.GrayAt(x, y).Y
				gray.SetGray(x, y, color.Gray{Y: uint8((float32(v-lo) / d) * 255.0)})
			}
		}
	}
	bmp, err := gozxing.NewBinaryBitmapFromImage(gray)
	if err != nil {
		return nil
	}
	hints := map[gozxing.DecodeHintType]interface{}{gozxing.DecodeHintType_TRY_HARDER: true}
	var hits []Hit
	for _, r := range readers {
		res, err := r.Decode(bmp, hints)
		if err != nil || res == nil {
			continue
		}
		h := Hit{Text: res.GetText(), Format: res.GetBarcodeFormat().String()}
		for _, p := range res.GetResultPoints() {
			h.Points = append(h.Points, [2]float64{p.GetX(), p.GetY()})
		}
		hits = append(hits, h)
	}
	return hits
}

// scaleRGBA shrinks an RGBA image by area averaging.
func scaleRGBA(pix []byte, w, h, nw, nh int) []byte {
	out := make([]byte, nw*nh*4)
	for y := 0; y < nh; y++ {
		y0, y1 := y*h/nh, (y+1)*h/nh
		if y1 <= y0 {
			y1 = y0 + 1
		}
		for x := 0; x < nw; x++ {
			x0, x1 := x*w/nw, (x+1)*w/nw
			if x1 <= x0 {
				x1 = x0 + 1
			}
			var r, g, b, a, n int
			for sy := y0; sy < y1; sy++ {
				for sx := x0; sx < x1; sx++ {
					i := (sy*w + sx) * 4
					r += int(pix[i])
					g += int(pix[i+1])
					b += int(pix[i+2])
					a += int(pix[i+3])
					n++
				}
			}
			o := (y*nw + x) * 4
			out[o], out[o+1], out[o+2], out[o+3] = byte(r/n), byte(g/n), byte(b/n), byte(a/n)
		}
	}
	return out
}

// decodeMulti tries the image as it is, then scaled down. The readers cope badly with very large modules (a 1000 px
// QR code drawn with 23 px squares fails, the same picture at 600 px reads), and that is what generated codes and
// screenshots look like. Cameras do not need this, so live video uses decodeRGBA alone.
func decodeMulti(pix []byte, w, h int) []Hit {
	if hits := decodeRGBA(pix, w, h); len(hits) > 0 {
		return hits
	}
	maxSide := w
	if h > maxSide {
		maxSide = h
	}
	for _, target := range []int{640, 400} {
		if maxSide <= target {
			continue
		}
		f := float64(target) / float64(maxSide)
		nw, nh := int(float64(w)*f), int(float64(h)*f)
		if nw < 1 || nh < 1 {
			continue
		}
		if hits := decodeRGBA(scaleRGBA(pix, w, h, nw, nh), nw, nh); len(hits) > 0 {
			for i := range hits {
				for j := range hits[i].Points {
					hits[i].Points[j][0] /= f
					hits[i].Points[j][1] /= f
				}
			}
			return hits
		}
	}
	return nil
}
