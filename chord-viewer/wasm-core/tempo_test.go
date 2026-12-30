package main

import (
	"math"
	"testing"
)

func TestTempoDetectionGuitarStrums(t *testing.T) {
	const sr = 48000.0
	chords := [][]int{
		{43, 47, 50, 55, 59, 67}, // G
		{50, 57, 62, 66},         // D
		{40, 47, 52, 55, 59, 64}, // Em
		{48, 52, 55, 60, 64},     // C
	}

	for _, targetBPM := range []float64{76, 96, 120, 142} {
		eng := NewEngine(sr, 440)
		// Pre-synthesize 4 chord loops so test runs fast
		baseChords := make([][]float32, len(chords))
		for i, c := range chords {
			baseChords[i] = synthGuitarChord(sr, c)
		}

		beatPeriodMs := 60000.0 / targetBPM
		const frameDtMs = 1000.0 / 60.0 // 60 fps simulation
		buf := make([]float32, FFTSize)

		var lastRes AnalysisResult
		// Simulate 7 seconds of rhythmic quarter-note guitar strumming
		for step := 0; step < 420; step++ {
			nowMs := 1000.0 + float64(step)*frameDtMs
			beatIdx := int(math.Floor((nowMs - 1000.0) / beatPeriodMs))
			phaseMs := math.Mod(nowMs-1000.0, beatPeriodMs)

			// Realistic guitar strum envelope: sharp attack + exponential decay
			env := math.Exp(-phaseMs / (beatPeriodMs * 0.42))
			if phaseMs < 18 {
				env *= phaseMs / 18.0
			}
			// Switch chord every 4 beats (1 bar)
			src := baseChords[(beatIdx/4)%len(baseChords)]
			for i := 0; i < FFTSize; i++ {
				buf[i] = float32(float64(src[i]) * env)
			}
			lastRes = eng.Analyze(buf, 0.008, nowMs)
		}

		diff := math.Abs(lastRes.BPM - targetBPM)
		if diff > 2.5 {
			t.Errorf("target %.1f BPM: got %.2f BPM (conf=%.2f, diff=%.2f)", targetBPM, lastRes.BPM, lastRes.BPMConf, diff)
		} else {
			t.Logf("PASS target %.1f BPM -> got %.2f BPM (conf=%.2f)", targetBPM, lastRes.BPM, lastRes.BPMConf)
		}
	}
}

func TestSongModeVocalResistance(t *testing.T) {
	const sr = 48000.0
	eng := NewEngine(sr, 440)
	// Backing C major chord (C3, E3, G3, C4)
	backing := synthGuitarChord(sr, []int{48, 52, 55, 60})
	// Loud dissonant passing vocal melody notes in upper register (F#4=66, Bb4=70, D5=74)
	vocalNotes := [][]float32{
		synthGuitarChord(sr, []int{66}),
		synthGuitarChord(sr, []int{70}),
		synthGuitarChord(sr, []int{74}),
	}

	buf := make([]float32, FFTSize)
	// Prime 10 frames of backing chord, then sing fast passing notes across it for 18 frames
	var lastRes AnalysisResult
	for step := 0; step < 28; step++ {
		nowMs := 1000.0 + float64(step)*16.67
		for i := 0; i < FFTSize; i++ {
			v := backing[i]
			if step >= 10 {
				// Fast vocal melody switching every 3 frames
				v += vocalNotes[(step/3)%len(vocalNotes)][i] * 0.85
			}
			buf[i] = v
		}
		lastRes = eng.Analyze(buf, 0.008, nowMs, ModeSong)
	}
	if lastRes.ChordName != "C" {
		t.Fatalf("Song mode spun off by vocal passing notes: got %q (conf=%.2f, top=%+v), want \"C\"",
			lastRes.ChordName, lastRes.Confidence, lastRes.Candidates)
	}
	t.Logf("PASS Song mode held %q (conf=%.2f) under loud dissonant vocal passing notes", lastRes.ChordName, lastRes.Confidence)
}
