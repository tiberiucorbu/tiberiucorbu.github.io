# tts — `<tc-tts>` text to speech

Reusable element in the `tc-pdf-adjust` mould: standalone page (`index.html`) and embeddable (`embedded` attribute).
In: `.text .lang .voiceClip .embedded .engine .format`. Out (bubbling, composed): `tts-save` {wav, ogg, bytes, format, mime, ext, rate, text, lang, engine, voice}, `tts-close`.
Hosts import it lazily (`import('../tts/tts.js')`, cached promise).
- `ogg.js`: lazy-loaded Ogg Vorbis encoder (`wasm-media-encoders`, MIT, libvorbis WASM) encoding 22,050 Hz mono Ogg Vorbis (~10× smaller than WAV). Default output format in `<tc-tts>` is `ogg` (switchable to `wav`).

- `engines/index.js` is the sample-producing engine registry (`phonon`, `piper`) used wherever an offline audio file is needed.
  Live browser `speechSynthesis` (no file export) lives in `/components/voice-selector/voice-selector.js`, which also integrates
  these offline engines for the kid games (`preschool-games/`, `vorschule/`, `buchstaben-spiel/`), sharing the same OPFS voice cache
  and `tc-tts-params` tuning settings.
- `params.js` & `dsp.js`: shared voice parameters (`speed`, `pitch`, `noiseScale`, `noiseW`, `sentenceSilence`) persisted in
  `localStorage`, plus Catmull-Rom cubic resampling (duration-compensated natively in Piper via `length_scale`) and WSOLA
  time-stretching for Phonon.
- `engines/phonon.js`: adapter for the offline wasm model (English only). Loads `/tts/phonon/runtime.js`, built and published by
  the sibling project `~/Sync/projects/tts-wasm` (`bash deploy-web.sh phonon`). Lists the 7 voices immediately and streams/caches
  the pinned ~46 MB q7 model bundle in browser OPFS on first download/synthesis (or uses a local `/tts/phonon/model/` if present).
- `engines/piper.js`: offline multilingual Piper ONNX voices (`de`, `en`, `fr`, `es`, `it`, `ro`, `pt`, `nl`). Uses
  `/tts/piper/piper_phonemize.{js,wasm,data}` (eSpeak-ng WASM; `.data` gitignored with jsDelivr fallback) + local
  `/node_modules/onnxruntime-web/` and downloads per-language `.onnx` voices (~21–64 MB) on demand from `rhasspy/piper-voices`,
  cached in browser OPFS.
- Additional engines follow the same contract in `engines/`.
- Model weights never go into git; runtimes download them on first use.
