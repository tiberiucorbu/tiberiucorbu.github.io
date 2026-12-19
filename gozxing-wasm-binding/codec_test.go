package main

import "testing"

// render draws a matrix the way a printer or a canvas would: each module scale x scale pixels, a quiet zone around it,
// and 1D bars stretched to barHeight pixels. Returns RGBA pixels.
func render(m *Matrix, scale, quiet, barHeight int) ([]byte, int, int) {
	rows := m.H
	rowPx := scale
	if m.H == 1 {
		rowPx = barHeight
	}
	w := (m.W + 2*quiet) * scale
	h := rows*rowPx + 2*quiet*scale
	pix := make([]byte, w*h*4)
	for i := 0; i < len(pix); i += 4 {
		pix[i], pix[i+1], pix[i+2], pix[i+3] = 255, 255, 255, 255
	}
	for y := 0; y < rows; y++ {
		for x := 0; x < m.W; x++ {
			if m.Bits[y*m.W+x] == 0 {
				continue
			}
			for py := 0; py < rowPx; py++ {
				for px := 0; px < scale; px++ {
					o := (((quiet*scale + y*rowPx + py) * w) + quiet*scale + x*scale + px) * 4
					pix[o], pix[o+1], pix[o+2] = 0, 0, 0
				}
			}
		}
	}
	return pix, w, h
}

// Every format we can write must read back as what we wrote.
func TestRoundTrip(t *testing.T) {
	cases := []struct{ id, in, want string }{
		{"QR_CODE", "https://example.com/a?b=c", "https://example.com/a?b=c"},
		{"DATA_MATRIX", "Hello DataMatrix 123", "Hello DataMatrix 123"},
		{"CODE_128", "Hello-123 xyz", "Hello-123 xyz"},
		{"CODE_39", "HELLO-123", "HELLO-123"},
		{"CODE_93", "HELLO-123", "HELLO-123"},
		{"CODABAR", "A123456A", "123456"}, // the reader drops the start/stop letters
		{"CODABAR", "12345", "12345"},     // the writer adds default start/stop letters
		{"EAN_13", "5901234123457", "5901234123457"},
		{"EAN_13", "590123412345", "5901234123457"}, // 12 digits: the check digit is added
		{"EAN_8", "96385074", "96385074"},
		{"UPC_A", "036000291452", "036000291452"},
		{"UPC_E", "01234565", "01234565"},
		{"ITF", "12345670", "12345670"},
	}
	for _, c := range cases {
		m, err := encode(c.id, c.in)
		if err != nil {
			t.Errorf("%s %q: encode: %v", c.id, c.in, err)
			continue
		}
		pix, w, h := render(m, 4, 10, 80)
		var found bool
		for _, hit := range decodeRGBA(pix, w, h) {
			if hit.Format == c.id && hit.Text == c.want {
				found = true
			}
		}
		if !found {
			t.Errorf("%s %q: did not read back as %q (hits: %v)", c.id, c.in, c.want, decodeRGBA(pix, w, h))
		}
	}
}

func TestBadInputIsAnErrorNotAPanic(t *testing.T) {
	for _, c := range []struct{ id, in string }{
		{"EAN_13", "12345"},         // wrong length
		{"EAN_13", "5901234123458"}, // wrong check digit
		{"EAN_8", "abcdefg"},
		{"UPC_A", "12"},
		{"ITF", "123"}, // odd number of digits
		{"CODE_39", "hello ü"},
		{"CODE_128", ""},
		{"PDF_417", "no writer"},
		{"AZTEC", "no writer in this gozxing"},
	} {
		if _, err := encode(c.id, c.in); err == nil {
			t.Errorf("%s %q: expected an error", c.id, c.in)
		}
	}
}

func TestFormatTable(t *testing.T) {
	var readN, writeN int
	for _, f := range formats() {
		if f.Read {
			readN++
		}
		if f.Write {
			writeN++
		}
		if f.Write && !f.Read {
			t.Errorf("%s can be written but not read back", f.ID)
		}
	}
	if readN != 13 || writeN != 11 {
		t.Errorf("expected 13 readable and 11 writable formats, got %d and %d", readN, writeN)
	}
}

func TestEncodedMatrixIsTight(t *testing.T) {
	m, _ := encode("QR_CODE", "x")
	if m.W != m.H || m.W < 21 {
		t.Errorf("QR matrix should be square and at least 21 modules, got %dx%d", m.W, m.H)
	}
	if m.Bits[0] != 1 || m.Bits[m.W-1] != 1 || m.Bits[(m.H-1)*m.W] != 1 {
		t.Error("the finder patterns should touch three corners: the quiet zone must be cropped away")
	}
	b, _ := encode("EAN_13", "5901234123457")
	if b.H != 1 || b.Bits[0] != 1 || b.Bits[b.W-1] != 1 {
		t.Errorf("1D matrix should be one row that starts and ends with a bar, got %dx%d", b.W, b.H)
	}
}

// A big picture of a QR code made of big squares (what the studio draws) must be found, by scaling down if need be.
func TestLargeModulesAreFoundByMultiscale(t *testing.T) {
	m, err := encode("QR_CODE", "https://example.com/hello")
	if err != nil {
		t.Fatal(err)
	}
	pix, w, h := render(m, 23, 4, 0)
	var found bool
	for _, hit := range decodeMulti(pix, w, h) {
		if hit.Format == "QR_CODE" && hit.Text == "https://example.com/hello" {
			found = true
		}
	}
	if !found {
		t.Errorf("a %dx%d QR code with 23 px modules was not found even with multiscale", w, h)
	}
}
