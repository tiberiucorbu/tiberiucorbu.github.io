package main

import (
	"math"
	"sort"
)

var NoteNames = [12]string{"C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"}

type chordTemplate struct {
	suffix    string
	intervals []int
	weights   []float64
	parsimony float64 // small preference for simpler triads unless extensions are truly present
}

var chordTemplates = []chordTemplate{
	{suffix: "", intervals: []int{0, 4, 7}, weights: []float64{1.0, 0.92, 0.88}, parsimony: 0.035},
	{suffix: "m", intervals: []int{0, 3, 7}, weights: []float64{1.0, 0.92, 0.88}, parsimony: 0.035},
	{suffix: "5", intervals: []int{0, 7}, weights: []float64{1.0, 0.92}, parsimony: -0.02},
	{suffix: "7", intervals: []int{0, 4, 7, 10}, weights: []float64{1.0, 0.88, 0.82, 0.82}, parsimony: 0.005},
	{suffix: "maj7", intervals: []int{0, 4, 7, 11}, weights: []float64{1.0, 0.88, 0.82, 0.84}, parsimony: 0.005},
	{suffix: "m7", intervals: []int{0, 3, 7, 10}, weights: []float64{1.0, 0.88, 0.82, 0.82}, parsimony: 0.005},
	{suffix: "sus4", intervals: []int{0, 5, 7}, weights: []float64{1.0, 0.90, 0.86}, parsimony: 0.0},
	{suffix: "sus2", intervals: []int{0, 2, 7}, weights: []float64{1.0, 0.90, 0.86}, parsimony: 0.0},
	{suffix: "dim", intervals: []int{0, 3, 6}, weights: []float64{1.0, 0.92, 0.92}, parsimony: 0.0},
	{suffix: "aug", intervals: []int{0, 4, 8}, weights: []float64{1.0, 0.92, 0.92}, parsimony: -0.01},
	{suffix: "dim7", intervals: []int{0, 3, 6, 9}, weights: []float64{1.0, 0.86, 0.86, 0.84}, parsimony: -0.015},
}

// Candidate represents one ranked chord match.
type Candidate struct {
	Name    string
	Root    int
	Quality string
	Bass    int
	Score   float64
}

// AnalysisResult is the per-frame polyphonic output returned to JS.
type AnalysisResult struct {
	RMS         float64
	HasSignal   bool
	CQT         [NumBins]float32 // normalized 0..1 harmonic-cleaned semitone spectrum (C2..B6)
	Chroma      [NumPC]float32   // normalized 0..1 12-pitch-class profile (C..B)
	ActiveNotes []int            // MIDI notes currently sounding strongly
	ChordName   string           // e.g. "Am", "G7", "C/E", or single note "E"
	Root        int              // 0..11 or -1
	Quality     string           // "", "m", "7", "maj7", "m7", "sus4", "sus2", "5", "dim", "aug", "note"
	BassNote    int              // 0..11 or -1
	Confidence  float64          // 0..1
	Candidates  []Candidate      // top 4 chord matches
	BPM         float64          // Detected tempo in beats per minute (0 if not yet locked)
	BPMConf     float64          // Tempo confidence 0..1
	BeatPulse   float64          // Instantaneous onset/beat flash 0..1
}

// AnalysisMode controls responsiveness vs vocal/drum smoothing.
const (
	ModeLive = 0 // Real close-to-live responsiveness for solo guitar / piano
	ModeSong = 1 // Vocal & drum resistant smoothing for full songs / backing tracks
)

// Analyze processes one 8192-sample PCM frame and returns the CQT spectrum,
// harmonic-suppressed chromagram, active MIDI notes, classified chord, and tempo/BPM.
// Optional args: nowMs (wall clock ms for BPM), mode (ModeLive=0 or ModeSong=1).
func (e *Engine) Analyze(samples []float32, noiseGate float64, extra ...float64) AnalysisResult {
	if noiseGate <= 0 {
		noiseGate = 0.008
	}
	rms := e.computeCQT(samples)
	ts := 0.0
	mode := ModeLive
	if len(extra) >= 1 {
		ts = extra[0]
	}
	if len(extra) >= 2 && extra[1] >= 0.5 {
		mode = ModeSong
	}

	var res AnalysisResult
	res.RMS = rms
	res.Root = -1
	res.BassNote = -1

	if rms < noiseGate {
		if ts > 0 {
			res.BPM, res.BPMConf, res.BeatPulse = e.tempo.Update(&e.rawCQT, false, ts)
		}
		decay := 0.65
		if mode == ModeSong {
			decay = 0.80
		}
		// Smoothly decay visual spectrum & chroma during silence (never freezes)
		for k := 0; k < NumBins; k++ {
			e.smoothCQT[k] *= decay
			if e.smoothCQT[k] < 1e-4 {
				e.smoothCQT[k] = 0
			}
			res.CQT[k] = float32(e.smoothCQT[k])
		}
		for pc := 0; pc < NumPC; pc++ {
			e.smoothChroma[pc] *= decay
			if e.smoothChroma[pc] < 1e-4 {
				e.smoothChroma[pc] = 0
			}
			res.Chroma[pc] = float32(e.smoothChroma[pc])
		}
		e.pendingChord = ""
		e.pendingFrames = 0
		return res
	}

	res.HasSignal = true
	if ts > 0 {
		res.BPM, res.BPMConf, res.BeatPulse = e.tempo.Update(&e.rawCQT, true, ts)
	}

	// Record rolling CQT history for Song-mode sustained-note persistence (HPSS-lite)
	for k := 0; k < NumBins; k++ {
		e.histCQT[e.histIdx][k] = e.rawCQT[k]
	}
	e.histIdx = (e.histIdx + 1) % len(e.histCQT)
	if e.histFilled < len(e.histCQT) {
		e.histFilled++
	}

	// 1. Build base CQT (instantaneous in Live mode; persistence-filtered in Song mode to reject
	// brief drum hits and fast vocal consonants/slides) and attenuate expected overtones.
	var maxRaw float64
	for k := 0; k < NumBins; k++ {
		val := e.rawCQT[k]
		if mode == ModeSong && e.histFilled >= 3 {
			// Median across the last ~100ms suppresses transient vocal syllables & snare/hi-hat spikes
			var buf [6]float64
			for r := 0; r < e.histFilled; r++ {
				buf[r] = e.histCQT[r][k]
			}
			for i := 1; i < e.histFilled; i++ {
				for j := i; j > 0 && buf[j] < buf[j-1]; j-- {
					buf[j], buf[j-1] = buf[j-1], buf[j]
				}
			}
			med := buf[e.histFilled/2]
			val = 0.75*med + 0.25*val
		}
		e.cleanCQT[k] = val
		if val > maxRaw {
			maxRaw = val
		}
	}
	if maxRaw < 1e-6 {
		return res
	}

	type harmonic struct {
		semi int
		att  float64
	}
	overtones := []harmonic{
		{12, 0.58},
		{19, 0.42},
		{24, 0.30},
		{28, 0.24},
		{31, 0.18},
	}

	// Process from lowest pitch upward; only attenuate overtones of local spectral peaks
	for k := 0; k < NumBins; k++ {
		v := e.cleanCQT[k]
		if v < maxRaw*0.08 {
			continue
		}
		// Check local peak so skirt bins don't double-subtract
		if k > 0 && e.cleanCQT[k-1] > v {
			continue
		}
		if k+1 < NumBins && e.cleanCQT[k+1] > v {
			continue
		}
		for _, h := range overtones {
			tk := k + h.semi
			if tk >= NumBins {
				break
			}
			sub := v * h.att
			e.cleanCQT[tk] -= sub
			if e.cleanCQT[tk] < 0 {
				e.cleanCQT[tk] = 0
			}
			// Also softly trim ±1 semitone spectral leakage of the harmonic
			if tk-1 >= 0 {
				e.cleanCQT[tk-1] -= sub * 0.25
				if e.cleanCQT[tk-1] < 0 {
					e.cleanCQT[tk-1] = 0
				}
			}
			if tk+1 < NumBins {
				e.cleanCQT[tk+1] -= sub * 0.25
				if e.cleanCQT[tk+1] < 0 {
					e.cleanCQT[tk+1] = 0
				}
			}
		}
	}

	// 2. Log-compress cleaned CQT for balanced chord dynamics & normalize 0..1
	var maxClean float64
	for k := 0; k < NumBins; k++ {
		if e.cleanCQT[k] > maxClean {
			maxClean = e.cleanCQT[k]
		}
	}
	if maxClean < 1e-6 {
		maxClean = 1e-6
	}

	const logGamma = 12.0
	invLogNorm := 1.0 / math.Log1p(logGamma)
	attackAlpha := 0.86 // ModeLive: real close-to-live attack
	decayAlpha := 0.42
	if mode == ModeSong {
		attackAlpha = 0.48
		decayAlpha = 0.20
	}
	for k := 0; k < NumBins; k++ {
		norm := math.Log1p(logGamma*(e.cleanCQT[k]/maxClean)) * invLogNorm
		if norm > e.smoothCQT[k] {
			e.smoothCQT[k] = e.smoothCQT[k]*(1.0-attackAlpha) + norm*attackAlpha
		} else {
			e.smoothCQT[k] = e.smoothCQT[k]*(1.0-decayAlpha) + norm*decayAlpha
		}
		res.CQT[k] = float32(e.smoothCQT[k])
	}

	// 3. Fold local spectral peaks into 12-bin Pitch Class Profile (Chromagram)
	// Using strict local peaks prevents Hann-window main-lobe skirts on low bass strings (e.g. E2 -> F2)
	// from leaking false adjacent semitones into the chromagram.
	for pc := 0; pc < NumPC; pc++ {
		e.rawChroma[pc] = 0
		e.bassEnergy[pc] = 0
	}
	bassPC := -1
	var bassStrength float64

	for k := 0; k < NumBins; k++ {
		midi := MinMIDI + k
		pc := midi % 12
		// Check peak on rawCQT so harmonic attenuation notches can never create fake ±1 semitone side-peaks
		rawCur := e.rawCQT[k]
		isPeak := (k == 0 || rawCur >= e.rawCQT[k-1]) &&
			(k == NumBins-1 || rawCur >= e.rawCQT[k+1])
		cur := e.cleanCQT[k]
		if !isPeak || cur < maxClean*0.08 {
			continue
		}

		// Octave weighting:
		// - ModeLive: full body C2..B5, gentle taper at C6+
		// - ModeSong: emphasize bass & rhythm chord body (C2..G4), strongly attenuate lead-vocal register (A4..B6)
		octW := 1.0
		if mode == ModeSong {
			switch {
			case midi < 60: // C2..B3 (bass + low guitar/piano body)
				octW = 1.25
			case midi <= 67: // C4..G4 (core chord voicings)
				octW = 0.95
			case midi <= 76: // Ab4..E5 (lead vocal sweet spot -> attenuate so melodies don't pull chords)
				octW = 0.32
			default: // F5..B6 (high vocals / sibilance / cymbals)
				octW = 0.14
			}
		} else if midi >= 84 {
			octW = 0.55
		}
		v := math.Log1p(logGamma*(cur/maxClean)) * invLogNorm * octW
		if v > e.rawChroma[pc] {
			// Max-plus-sum hybrid avoids a note doubled in 3 octaves crushing a single 3rd/7th
			e.rawChroma[pc] = v + 0.22*e.rawChroma[pc]
		} else {
			e.rawChroma[pc] += 0.22 * v
		}

		// True musical bass note: the LOWEST strong sounding peak in the bass/baritone register (C2..B3)
		if bassPC == -1 && midi < 60 && cur >= maxClean*0.24 {
			bassPC = pc
			bassStrength = cur / maxClean
		}
	}

	var maxChroma float64
	for pc := 0; pc < NumPC; pc++ {
		if e.rawChroma[pc] > maxChroma {
			maxChroma = e.rawChroma[pc]
		}
	}
	chromaAlpha := 0.72 // ModeLive: snappy real-time response (~1-2 frames)
	if mode == ModeSong {
		chromaAlpha = 0.14 // ModeSong: ~0.4-0.5s harmonic integration averages out vocal passing tones
	}
	if maxChroma > 1e-6 {
		for pc := 0; pc < NumPC; pc++ {
			nVal := e.rawChroma[pc] / maxChroma
			e.smoothChroma[pc] = e.smoothChroma[pc]*(1.0-chromaAlpha) + nVal*chromaAlpha
		}
	}

	// Re-normalize smoothed chroma for display & matching
	var maxSmoothC float64
	for pc := 0; pc < NumPC; pc++ {
		if e.smoothChroma[pc] > maxSmoothC {
			maxSmoothC = e.smoothChroma[pc]
		}
	}
	var chromaVec [NumPC]float64
	var chromaNormSq float64
	if maxSmoothC > 1e-6 {
		for pc := 0; pc < NumPC; pc++ {
			v := e.smoothChroma[pc] / maxSmoothC
			// Gate tiny noise floor (< 0.16) so background rumble doesn't pollute chord matching
			if v < 0.16 {
				v *= 0.2
			}
			chromaVec[pc] = v
			chromaNormSq += v * v
			res.Chroma[pc] = float32(e.smoothChroma[pc] / maxSmoothC)
		}
	}
	chromaNorm := math.Sqrt(chromaNormSq)

	// 4. Identify currently active MIDI notes (local peaks in smoothed CQT)
	active := make([]int, 0, 8)
	for k := 0; k < NumBins; k++ {
		v := e.smoothCQT[k]
		if v < 0.38 {
			continue
		}
		if k > 0 && e.smoothCQT[k-1] > v {
			continue
		}
		if k+1 < NumBins && e.smoothCQT[k+1] > v {
			continue
		}
		active = append(active, MinMIDI+k)
	}
	res.ActiveNotes = active

	// 5. Bass pitch class
	res.BassNote = bassPC
	bassMax := bassStrength

	// Count distinct strong pitch classes (> 0.36)
	strongPCs := 0
	topPC := -1
	var topPCVal float64
	for pc := 0; pc < NumPC; pc++ {
		if chromaVec[pc] > 0.36 {
			strongPCs++
		}
		if chromaVec[pc] > topPCVal {
			topPCVal = chromaVec[pc]
			topPC = pc
		}
	}

	if chromaNorm < 1e-6 {
		return res
	}

	// Single-note detection: if only 1 pitch class is clearly present, report single note cleanly
	if strongPCs <= 1 && topPC >= 0 {
		res.Root = topPC
		res.Quality = "note"
		res.ChordName = NoteNames[topPC] + " (note)"
		res.Confidence = math.Min(1.0, topPCVal)
		res.Candidates = []Candidate{{
			Name:    res.ChordName,
			Root:    topPC,
			Quality: "note",
			Bass:    bassPC,
			Score:   res.Confidence,
		}}
		return res
	}

	// 6. Score all 12 roots × chord templates via cosine similarity + out-of-chord penalty + bass bonus
	cands := make([]Candidate, 0, len(chordTemplates)*12)
	for root := 0; root < NumPC; root++ {
		for _, tmpl := range chordTemplates {
			var inChord [NumPC]bool
			var dot, tplNormSq float64
			missingPenalty := 0.0

			for idx, iv := range tmpl.intervals {
				pc := (root + iv) % 12
				inChord[pc] = true
				w := tmpl.weights[idx]
				dot += chromaVec[pc] * w
				tplNormSq += w * w
				if chromaVec[pc] < 0.24 {
					// Penalize templates missing a defining chord tone (e.g. missing 3rd or 7th)
					missingPenalty += 0.14 * w
				}
			}

			// Penalize loud notes that are NOT in the chord template
			var outsideEnergy float64
			for pc := 0; pc < NumPC; pc++ {
				if !inChord[pc] && chromaVec[pc] > 0.30 {
					outsideEnergy += chromaVec[pc] * chromaVec[pc]
				}
			}

			cosSim := dot / (chromaNorm * math.Sqrt(tplNormSq))
			score := cosSim - missingPenalty - 0.18*outsideEnergy + tmpl.parsimony

			// Bass note awareness:
			// - Strong boost if the lowest sounding note IS the chord's root
			// - Mild boost if the lowest note is a valid chord tone (slash inversion, e.g. G/B)
			slashBass := -1
			if bassPC >= 0 {
				if bassPC == root {
					score += 0.085
				} else if inChord[bassPC] {
					score += 0.025
					slashBass = bassPC
				} else {
					score -= 0.04
				}
			}

			name := NoteNames[root] + tmpl.suffix
			if slashBass >= 0 && tmpl.suffix != "5" && len(tmpl.intervals) >= 3 && bassMax > 0.55 {
				name += "/" + NoteNames[slashBass]
			}

			cands = append(cands, Candidate{
				Name:    name,
				Root:    root,
				Quality: tmpl.suffix,
				Bass:    bassPC,
				Score:   score,
			})
		}
	}

	sort.Slice(cands, func(i, j int) bool {
		return cands[i].Score > cands[j].Score
	})

	if len(cands) > 4 {
		cands = cands[:4]
	}
	res.Candidates = cands

	if len(cands) > 0 && cands[0].Score > 0.48 {
		best := cands[0]
		conf := best.Score
		if len(cands) > 1 {
			// Margin over runner-up increases confidence clarity
			margin := math.Max(0, best.Score-cands[1].Score)
			conf = math.Min(1.0, math.Max(0.0, best.Score*0.85+margin*1.5))
		}
		res.ChordName = best.Name
		res.Root = best.Root
		res.Quality = best.Quality
		res.Confidence = conf
	}

	return res
}
