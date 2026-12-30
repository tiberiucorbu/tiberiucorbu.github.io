package main

import (
	"math"
)

const (
	onsetRateHz = 50.0  // Fixed 50 Hz onset envelope (20 ms/step), independent of monitor refresh rate
	onsetStepMs = 20.0
	onsetBufLen = 400   // 8.0 seconds rolling history
	minBPM      = 58.0
	maxBPM      = 185.0
)

// TempoTracker estimates musical BPM in real time from positive CQT spectral flux.
type TempoTracker struct {
	prevLogCQT [NumBins]float64
	hasPrev    bool

	// Fixed-rate 50 Hz circular onset envelope
	ring       [onsetBufLen]float64
	head       int
	filled     int
	accumMs    float64
	accumFlux  float64
	lastNowMs  float64
	lastOnsetMs float64

	// Output state
	bpm        float64
	conf       float64
	beatPulse  float64
	recentBPMs []float64
	ticksSinceEval int
}

func (t *TempoTracker) Reset() {
	for i := range t.prevLogCQT {
		t.prevLogCQT[i] = 0
	}
	for i := range t.ring {
		t.ring[i] = 0
	}
	t.hasPrev = false
	t.head = 0
	t.filled = 0
	t.accumMs = 0
	t.accumFlux = 0
	t.lastNowMs = 0
	t.lastOnsetMs = 0
	t.bpm = 0
	t.conf = 0
	t.beatPulse = 0
	t.recentBPMs = t.recentBPMs[:0]
	t.ticksSinceEval = 0
}

// Update ingests the latest raw CQT magnitudes & wall-clock timestamp (ms),
// returning (bpm, confidence, beatPulse).
func (t *TempoTracker) Update(rawCQT *[NumBins]float64, hasSignal bool, nowMs float64) (float64, float64, float64) {
	if t.lastNowMs == 0 || nowMs <= t.lastNowMs || nowMs-t.lastNowMs > 1000 {
		t.lastNowMs = nowMs
		// Initialize previous log CQT snapshot cleanly
		for k := 0; k < NumBins; k++ {
			t.prevLogCQT[k] = math.Log1p(12.0 * rawCQT[k])
		}
		t.hasPrev = true
		return t.bpm, t.conf, t.beatPulse
	}

	dt := nowMs - t.lastNowMs
	t.lastNowMs = nowMs

	// Compute half-wave rectified positive spectral flux across the 60 CQT bins
	var flux float64
	if hasSignal {
		for k := 0; k < NumBins; k++ {
			cur := math.Log1p(12.0 * rawCQT[k])
			diff := cur - t.prevLogCQT[k]
			if diff > 0 {
				flux += diff
			}
			t.prevLogCQT[k] = cur
		}
	} else {
		for k := 0; k < NumBins; k++ {
			t.prevLogCQT[k] *= 0.8
		}
	}

	// Smoothly decay visual beat pulse
	t.beatPulse *= math.Exp(-dt / 120.0)

	// Resample variable-rate RAF frames into fixed 50 Hz (20 ms) onset ring buffer
	t.accumMs += dt
	if flux > t.accumFlux {
		t.accumFlux = flux
	}

	advanced := 0
	for t.accumMs >= onsetStepMs {
		t.accumMs -= onsetStepMs
		val := 0.0
		if advanced == 0 {
			val = t.accumFlux
			t.accumFlux = 0
		}
		t.ring[t.head] = val
		t.head = (t.head + 1) % onsetBufLen
		if t.filled < onsetBufLen {
			t.filled++
		}
		advanced++
		t.ticksSinceEval++

		// Detect sharp strum/beat onset for instant visual beat pulse
		if val > 0.65 {
			avg := t.localMean(20)
			if val > avg*1.65+0.45 && (nowMs-t.lastOnsetMs) > 180 {
				t.beatPulse = 1.0
				t.lastOnsetMs = nowMs
			}
		}
	}

	// Clear stale tempo confidence after 6 seconds of silence
	if t.lastOnsetMs > 0 && nowMs-t.lastOnsetMs > 6000 {
		t.conf *= 0.92
		if t.conf < 0.05 {
			t.conf = 0
		}
	}

	// Re-evaluate comb autocorrelation every 10 onset ticks (~200 ms -> ~5 Hz, very cheap!)
	if t.filled >= 110 && t.ticksSinceEval >= 10 {
		t.ticksSinceEval = 0
		t.evaluateTempo()
	}

	return t.bpm, t.conf, t.beatPulse
}

func (t *TempoTracker) localMean(count int) float64 {
	if count > t.filled {
		count = t.filled
	}
	if count <= 0 {
		return 0
	}
	var sum float64
	for i := 1; i <= count; i++ {
		idx := (t.head - i + onsetBufLen) % onsetBufLen
		sum += t.ring[idx]
	}
	return sum / float64(count)
}

func (t *TempoTracker) evaluateTempo() {
	n := t.filled
	// Copy chronological onset envelope and apply adaptive local-mean subtraction (novelty curve)
	var env [onsetBufLen]float64
	var nov [onsetBufLen]float64
	start := (t.head - n + onsetBufLen) % onsetBufLen
	for i := 0; i < n; i++ {
		env[i] = t.ring[(start+i)%onsetBufLen]
	}

	// Subtract local 0.4s moving average & half-wave rectify -> crisp onset spikes
	const winHalf = 10
	var energySum float64
	for i := 0; i < n; i++ {
		lo := i - winHalf
		if lo < 0 {
			lo = 0
		}
		hi := i + winHalf
		if hi >= n {
			hi = n - 1
		}
		var m float64
		for j := lo; j <= hi; j++ {
			m += env[j]
		}
		m /= float64(hi - lo + 1)
		v := env[i] - m*0.85
		if v < 0 {
			v = 0
		}
		nov[i] = v
		energySum += v * v
	}

	if energySum < 1.5 {
		return
	}

	minLag := int(math.Floor(onsetRateHz * 60.0 / maxBPM)) // ~16
	maxLag := int(math.Ceil(onsetRateHz * 60.0 / minBPM))  // ~52
	if maxLag >= n/2 {
		maxLag = n/2 - 1
	}
	if maxLag <= minLag {
		return
	}

	// Compute normalized autocorrelation r[lag] for lags up to 2*maxLag (for comb reinforcement)
	maxCombLag := maxLag * 2
	if maxCombLag >= n-1 {
		maxCombLag = n - 1
	}
	var ac [onsetBufLen]float64
	for lag := 1; lag <= maxCombLag; lag++ {
		var sum float64
		cnt := n - lag
		for i := 0; i < cnt; i++ {
			sum += nov[i] * nov[i+lag]
		}
		ac[lag] = sum / energySum
	}

	// Comb-reinforced + perceptually weighted score (log-Gaussian prior centered around 112 BPM)
	var scores [onsetBufLen]float64
	bestLag := -1
	bestScore := -1.0
	var sumScores float64
	scoreCount := 0

	for lag := minLag; lag <= maxLag; lag++ {
		s := ac[lag]
		if lag*2 <= maxCombLag {
			s += 0.55 * ac[lag*2]
		}
		if lag*3 <= maxCombLag {
			s += 0.25 * ac[lag*3]
		}
		candBPM := onsetRateHz * 60.0 / float64(lag)
		// Gentle perceptual tempo prior (sigma = 0.65 octaves around 112 BPM)
		octDist := math.Log2(candBPM / 112.0)
		prior := math.Exp(-0.5 * (octDist * octDist) / (0.65 * 0.65))
		weighted := s * (0.45 + 0.55*prior)

		scores[lag] = weighted
		sumScores += weighted
		scoreCount++
		if weighted > bestScore {
			bestScore = weighted
			bestLag = lag
		}
	}

	if bestLag <= 0 || bestScore <= 0.04 || scoreCount == 0 {
		return
	}

	meanScore := sumScores / float64(scoreCount)
	peakRatio := bestScore / (meanScore + 1e-6)
	if peakRatio < 1.55 {
		return
	}

	// Parabolic interpolation on the raw autocorrelation around bestLag for sub-BPM precision
	refinedLag := float64(bestLag)
	if bestLag > minLag && bestLag < maxLag {
		y0 := ac[bestLag-1]
		y1 := ac[bestLag]
		y2 := ac[bestLag+1]
		denom := 2.0 * (2.0*y1 - y2 - y0)
		if math.Abs(denom) > 1e-12 {
			delta := (y2 - y0) / denom
			if math.Abs(delta) < 1.0 {
				refinedLag = float64(bestLag) + delta
			}
		}
	}

	rawBPM := onsetRateHz * 60.0 / refinedLag
	if rawBPM < minBPM || rawBPM > maxBPM {
		return
	}

	// Median + smooth tracking over recent tempo estimates
	t.recentBPMs = append(t.recentBPMs, rawBPM)
	if len(t.recentBPMs) > 7 {
		t.recentBPMs = t.recentBPMs[1:]
	}
	sorted := make([]float64, len(t.recentBPMs))
	copy(sorted, t.recentBPMs)
	for i := 1; i < len(sorted); i++ {
		for j := i; j > 0 && sorted[j] < sorted[j-1]; j-- {
			sorted[j], sorted[j-1] = sorted[j-1], sorted[j]
		}
	}
	med := sorted[len(sorted)/2]

	if t.bpm == 0 || math.Abs(med-t.bpm)/t.bpm > 0.14 {
		t.bpm = med
	} else {
		t.bpm = t.bpm*0.72 + med*0.28
	}

	conf := (peakRatio - 1.4) / 3.0
	if conf < 0 {
		conf = 0
	}
	if conf > 1 {
		conf = 1
	}
	t.conf = conf
}
