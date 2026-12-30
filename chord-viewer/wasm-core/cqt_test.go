package main

import (
	"math"
	"testing"
)

func synthGuitarChord(sr float64, midis []int) []float32 {
	buf := make([]float32, FFTSize)
	// Realistic plucked guitar harmonic profile (strong 2nd & 3rd harmonics!)
	harmonics := []float64{1.0, 0.72, 0.45, 0.25, 0.14}
	scale := 0.35 / float64(len(midis))

	for sIdx, midi := range midis {
		f0 := 440.0 * math.Pow(2.0, float64(midi-69)/12.0)
		// Slight phase offset per string
		phase0 := float64(sIdx) * 0.73
		for i := 0; i < FFTSize; i++ {
			t := float64(i) / sr
			var v float64
			for hIdx, amp := range harmonics {
				hFreq := f0 * float64(hIdx+1)
				if hFreq >= sr*0.45 {
					break
				}
				v += amp * math.Sin(2.0*math.Pi*hFreq*t+phase0*float64(hIdx+1))
			}
			buf[i] += float32(v * scale)
		}
	}
	return buf
}

func TestGuitarChordRecognition(t *testing.T) {
	const sr = 48000.0
	eng := NewEngine(sr, 440.0)

	cases := []struct {
		label string
		midis []int
		want  string
	}{
		// Open guitar voicings (realistic 6-string / 5-string / 4-string voicings!)
		{"Open E major", []int{40, 47, 52, 56, 59, 64}, "E"},
		{"Open Em", []int{40, 47, 52, 55, 59, 64}, "Em"},
		{"Open A major", []int{45, 52, 57, 61, 64}, "A"},
		{"Open Am", []int{45, 52, 57, 60, 64}, "Am"},
		{"Open D major", []int{50, 57, 62, 66}, "D"},
		{"Open Dm", []int{50, 57, 62, 65}, "Dm"},
		{"Open G major", []int{43, 47, 50, 55, 59, 67}, "G"},
		{"Open C major", []int{48, 52, 55, 60, 64}, "C"},
		{"Barre F major", []int{41, 48, 53, 57, 60, 65}, "F"},
		{"Open G7", []int{43, 47, 50, 55, 59, 65}, "G7"},
		{"Open Cmaj7", []int{48, 52, 55, 59, 64}, "Cmaj7"},
		{"Open Am7", []int{45, 52, 55, 60, 64}, "Am7"},
		{"Open Dm7", []int{50, 57, 60, 65}, "Dm7"},
		{"Open Dsus4", []int{50, 57, 62, 67}, "Dsus4"},
		{"Open Asus2", []int{45, 52, 57, 59, 64}, "Asus2"},
		{"E5 power chord", []int{40, 47, 52}, "E5"},
		{"G/B slash chord", []int{47, 50, 55, 59, 67}, "G/B"},
		{"C diminished", []int{48, 51, 54, 60}, "Cdim"},
		{"C augmented", []int{48, 52, 56, 60}, "Caug"},
		{"Single low E2 string", []int{40}, "E (note)"},
	}

	for _, tc := range cases {
		eng.Reset()
		pcm := synthGuitarChord(sr, tc.midis)
		// Run 3 frames to let temporal smoothing settle (simulating ~50ms of strum)
		var res AnalysisResult
		for f := 0; f < 3; f++ {
			res = eng.Analyze(pcm, 0.008)
		}
		if res.ChordName != tc.want {
			t.Errorf("%s: got %q (conf=%.3f, bass=%d, top=%+v), want %q (chroma=%v)",
				tc.label, res.ChordName, res.Confidence, res.BassNote, res.Candidates, tc.want, res.Chroma)
		}
	}
}

func TestSilenceDecay(t *testing.T) {
	eng := NewEngine(48000, 440)
	pcm := synthGuitarChord(48000, []int{48, 52, 55, 60, 64})
	res1 := eng.Analyze(pcm, 0.008)
	if !res1.HasSignal {
		t.Fatal("expected signal on C major strum")
	}

	silent := make([]float32, FFTSize)
	res2 := eng.Analyze(silent, 0.008)
	if res2.HasSignal {
		t.Fatal("expected HasSignal=false on silence")
	}
	if res2.ChordName != "" {
		t.Fatalf("expected empty chord on silence, got %q", res2.ChordName)
	}
}

func BenchmarkEngineAnalyze(b *testing.B) {
	eng := NewEngine(48000, 440)
	pcm := synthGuitarChord(48000, []int{43, 47, 50, 55, 59, 67})
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = eng.Analyze(pcm, 0.008)
	}
}
