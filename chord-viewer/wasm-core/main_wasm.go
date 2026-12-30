//go:build js && wasm

package main

import (
	"encoding/binary"
	"math"
	"syscall/js"
)

var (
	engine     *Engine
	pcmBytes   = make([]byte, FFTSize*4)
	pcmFloat32 = make([]float32, FFTSize)
	cqtBytes   = make([]byte, NumBins*4)
	chrBytes   = make([]byte, NumPC*4)
)

func jsInit(_ js.Value, args []js.Value) any {
	sr := 48000.0
	a4 := 440.0
	if len(args) >= 1 && args[0].Type() == js.TypeNumber {
		sr = args[0].Float()
	}
	if len(args) >= 2 && args[1].Type() == js.TypeNumber {
		a4 = args[1].Float()
	}
	engine = NewEngine(sr, a4)
	return js.ValueOf(map[string]any{
		"fftSize": FFTSize,
		"minMidi": MinMIDI,
		"numBins": NumBins,
	})
}

func jsReset(_ js.Value, _ []js.Value) any {
	if engine != nil {
		engine.Reset()
	}
	return nil
}

// jsAnalyze(pcmUint8View, noiseGate, outCqtUint8View, outChromaUint8View, nowMs) -> metadata object
// Uses raw Uint8Array byte views over Float32Arrays for ultra-fast js.CopyBytesToGo / CopyBytesToJS.
func jsAnalyze(_ js.Value, args []js.Value) any {
	if engine == nil {
		engine = NewEngine(48000, 440)
	}
	if len(args) < 4 {
		return nil
	}

	pcmView := args[0]
	noiseGate := args[1].Float()
	outCqtView := args[2]
	outChromaView := args[3]
	nowMs := 0.0
	if len(args) >= 5 && args[4].Type() == js.TypeNumber {
		nowMs = args[4].Float()
	}
	mode := 0.0
	if len(args) >= 6 && args[5].Type() == js.TypeNumber {
		mode = args[5].Float()
	}

	nBytes := pcmView.Get("byteLength").Int()
	if nBytes > len(pcmBytes) {
		nBytes = len(pcmBytes)
	}
	nSamples := nBytes / 4
	js.CopyBytesToGo(pcmBytes[:nSamples*4], pcmView)
	for i := 0; i < nSamples; i++ {
		bits := binary.LittleEndian.Uint32(pcmBytes[i*4 : i*4+4])
		pcmFloat32[i] = math.Float32frombits(bits)
	}

	res := engine.Analyze(pcmFloat32[:nSamples], noiseGate, nowMs, mode)

	for i := 0; i < NumBins; i++ {
		binary.LittleEndian.PutUint32(cqtBytes[i*4:i*4+4], math.Float32bits(res.CQT[i]))
	}
	js.CopyBytesToJS(outCqtView, cqtBytes)

	for i := 0; i < NumPC; i++ {
		binary.LittleEndian.PutUint32(chrBytes[i*4:i*4+4], math.Float32bits(res.Chroma[i]))
	}
	js.CopyBytesToJS(outChromaView, chrBytes)

	activeJS := make([]any, len(res.ActiveNotes))
	for i, m := range res.ActiveNotes {
		activeJS[i] = m
	}

	candsJS := make([]any, len(res.Candidates))
	for i, c := range res.Candidates {
		candsJS[i] = map[string]any{
			"name":    c.Name,
			"root":    c.Root,
			"quality": c.Quality,
			"bass":    c.Bass,
			"score":   c.Score,
		}
	}

	return js.ValueOf(map[string]any{
		"rms":         res.RMS,
		"hasSignal":   res.HasSignal,
		"chordName":   res.ChordName,
		"root":        res.Root,
		"quality":     res.Quality,
		"bassNote":    res.BassNote,
		"confidence":  res.Confidence,
		"activeNotes": activeJS,
		"candidates":  candsJS,
		"bpm":         res.BPM,
		"bpmConf":     res.BPMConf,
		"beatPulse":   res.BeatPulse,
	})
}

func main() {
	api := js.Global().Get("Object").New()
	api.Set("init", js.FuncOf(jsInit))
	api.Set("reset", js.FuncOf(jsReset))
	api.Set("analyze", js.FuncOf(jsAnalyze))
	js.Global().Set("ChordCQT", api)

	// Signal readiness if a promise resolver was registered by the loader
	if cb := js.Global().Get("__chordCqtReady"); cb.Type() == js.TypeFunction {
		cb.Invoke(api)
	}

	select {}
}
