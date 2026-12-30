package main

import (
	"math"
)

const (
	FFTSize  = 8192
	MinMIDI  = 36 // C2 (65.41 Hz)
	NumBins  = 60 // C2..B6 (5 full octaves)
	NumPC    = 12
	CQTQ     = 20.0 // Q factor: crisp semitone separation across 5 octaves
	MinWin   = 512  // Minimum window at top octave (~11 ms @ 48kHz)
)

type sparseTerm struct {
	bin int
	re  float64
	im  float64
}

type fftPlan struct {
	n      int
	bitRev []int
	cos    []float64
	sin    []float64
}

func newFFTPlan(n int) *fftPlan {
	bits := 0
	for (1 << bits) < n {
		bits++
	}
	bitRev := make([]int, n)
	for i := 0; i < n; i++ {
		x := i
		r := 0
		for b := 0; b < bits; b++ {
			r = (r << 1) | (x & 1)
			x >>= 1
		}
		bitRev[i] = r
	}
	half := n >> 1
	cos := make([]float64, half)
	sin := make([]float64, half)
	for i := 0; i < half; i++ {
		ang := -2.0 * math.Pi * float64(i) / float64(n)
		cos[i] = math.Cos(ang)
		sin[i] = math.Sin(ang)
	}
	return &fftPlan{n: n, bitRev: bitRev, cos: cos, sin: sin}
}

func (p *fftPlan) forward(re, im []float64) {
	n := p.n
	for i := 0; i < n; i++ {
		j := p.bitRev[i]
		if j > i {
			re[i], re[j] = re[j], re[i]
			im[i], im[j] = im[j], im[i]
		}
	}
	for size := 2; size <= n; size <<= 1 {
		half := size >> 1
		step := n / size
		for i := 0; i < n; i += size {
			for j, tw := 0, 0; j < half; j, tw = j+1, tw+step {
				wr := p.cos[tw]
				wi := p.sin[tw]
				k := i + j
				l := k + half
				tr := wr*re[l] - wi*im[l]
				ti := wr*im[l] + wi*re[l]
				re[l] = re[k] - tr
				im[l] = im[k] - ti
				re[k] += tr
				im[k] += ti
			}
		}
	}
}

// Engine holds precomputed right-aligned sparse Constant-Q kernels and scratch buffers.
type Engine struct {
	sampleRate float64
	a4         float64
	plan       *fftPlan
	kernels    [NumBins][]sparseTerm
	freqs      [NumBins]float64

	// Scratch buffers (zero per-frame allocations)
	re            []float64
	im            []float64
	rawCQT        [NumBins]float64
	cleanCQT      [NumBins]float64
	smoothCQT     [NumBins]float64
	histCQT       [6][NumBins]float64 // short rolling history for Song-mode sustained-note persistence
	histIdx       int
	histFilled    int
	rawChroma     [NumPC]float64
	smoothChroma  [NumPC]float64
	bassEnergy    [NumPC]float64

	// Temporal chord hysteresis & real-time BPM tracker
	lastChord     string
	pendingChord  string
	pendingFrames int
	tempo         TempoTracker
}

// NewEngine precomputes the 60-note sparse spectral-domain Constant-Q filterbank.
// Each note's Hann window is right-aligned to the newest samples in the 8192-sample frame:
// low bass notes use the full 8192-sample window for semitone resolution, while treble notes
// use short windows (~15–35 ms) for crisp, low-latency response.
func NewEngine(sampleRate, a4 float64) *Engine {
	if sampleRate < 8000 {
		sampleRate = 48000
	}
	if a4 < 400 || a4 > 480 {
		a4 = 440
	}
	e := &Engine{
		sampleRate: sampleRate,
		a4:         a4,
		plan:       newFFTPlan(FFTSize),
		re:         make([]float64, FFTSize),
		im:         make([]float64, FFTSize),
	}

	tmpRe := make([]float64, FFTSize)
	tmpIm := make([]float64, FFTSize)

	for k := 0; k < NumBins; k++ {
		midi := MinMIDI + k
		freq := a4 * math.Pow(2.0, float64(midi-69)/12.0)
		e.freqs[k] = freq

		nk := int(math.Round(CQTQ * sampleRate / freq))
		if nk > FFTSize {
			nk = FFTSize
		}
		if nk < MinWin {
			nk = MinWin
		}
		start := FFTSize - nk

		for i := 0; i < FFTSize; i++ {
			tmpRe[i] = 0
			tmpIm[i] = 0
		}

		// Right-aligned Hann-windowed complex exponential g_k[n] = (1/N_k) * w[n-start] * exp(+j*2*pi*f*n/fs).
		// By Parseval: sum_n x[n] * conj(g_k[n]) = (1/N) * sum_m X[m] * conj(G_k[m]).
		// Normalize by sum(w) (~0.5*nk) so a unit-amplitude sine wave yields magnitude ~1.0 at all octaves.
		var wSum float64
		for i := 0; i < nk; i++ {
			w := 0.5 * (1.0 - math.Cos(2.0*math.Pi*float64(i)/float64(nk-1)))
			wSum += w
		}
		invWSum := 2.0 / wSum // factor 2 accounts for positive-frequency half of real cosine
		omega := 2.0 * math.Pi * freq / sampleRate
		for i := 0; i < nk; i++ {
			n := start + i
			w := 0.5 * (1.0 - math.Cos(2.0*math.Pi*float64(i)/float64(nk-1))) * invWSum
			ang := omega * float64(n)
			tmpRe[n] = w * math.Cos(ang)
			tmpIm[n] = w * math.Sin(ang)
		}

		e.plan.forward(tmpRe, tmpIm)

		// Find peak spectral magnitude and keep sparse bins above threshold (0.005 of peak)
		var peak float64
		for m := 0; m < FFTSize; m++ {
			mag := math.Hypot(tmpRe[m], tmpIm[m])
			if mag > peak {
				peak = mag
			}
		}
		thresh := peak * 0.005
		invN := 1.0 / float64(FFTSize)
		terms := make([]sparseTerm, 0, 24)
		for m := 0; m < FFTSize; m++ {
			mag := math.Hypot(tmpRe[m], tmpIm[m])
			if mag >= thresh {
				// Store conj(G_k[m]) / N
				terms = append(terms, sparseTerm{
					bin: m,
					re:  tmpRe[m] * invN,
					im:  -tmpIm[m] * invN,
				})
			}
		}
		e.kernels[k] = terms
	}

	return e
}

// Reset clears temporal smoothing buffers (e.g. when stopping mic or changing calibration).
func (e *Engine) Reset() {
	for i := range e.smoothCQT {
		e.smoothCQT[i] = 0
	}
	for i := range e.smoothChroma {
		e.smoothChroma[i] = 0
	}
	for r := range e.histCQT {
		for k := range e.histCQT[r] {
			e.histCQT[r][k] = 0
		}
	}
	e.histIdx = 0
	e.histFilled = 0
	e.lastChord = ""
	e.pendingChord = ""
	e.pendingFrames = 0
	e.tempo.Reset()
}

// computeCQT transforms the time-domain frame (length <= FFTSize, right-aligned if shorter)
// into 60 semitone magnitudes and returns the frame RMS.
func (e *Engine) computeCQT(samples []float32) float64 {
	n := len(samples)
	if n == 0 {
		return 0
	}
	if n > FFTSize {
		samples = samples[n-FFTSize:]
		n = FFTSize
	}
	offset := FFTSize - n

	// Compute RMS over the most recent 2048 samples for crisp silence/attack detection
	rmsStart := n - 2048
	if rmsStart < 0 {
		rmsStart = 0
	}
	var sumSq float64
	for i := rmsStart; i < n; i++ {
		v := float64(samples[i])
		sumSq += v * v
	}
	rms := math.Sqrt(sumSq / float64(n-rmsStart))

	for i := 0; i < offset; i++ {
		e.re[i] = 0
		e.im[i] = 0
	}
	for i := 0; i < n; i++ {
		e.re[offset+i] = float64(samples[i])
		e.im[offset+i] = 0
	}

	e.plan.forward(e.re, e.im)

	// Sparse matrix-vector multiply for all 60 Constant-Q bins
	for k := 0; k < NumBins; k++ {
		var accRe, accIm float64
		for _, t := range e.kernels[k] {
			xr := e.re[t.bin]
			xi := e.im[t.bin]
			// (xr + j*xi) * (t.re + j*t.im)
			accRe += xr*t.re - xi*t.im
			accIm += xr*t.im + xi*t.re
		}
		e.rawCQT[k] = math.Hypot(accRe, accIm)
	}
	return rms
}
