import {toPenWav} from './audio.js';

const SpeechRec = () => (typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition || null) : null);

/** True when the browser provides the Web Speech API (Chrome / Chromium). */
export function speechRecognitionSupported() {
    return !!SpeechRec();
}

/**
 * Microphone recording with optional Chrome Speech-to-Text in parallel.
 *
 *   const rec = await startRecording({ transcribe: true, lang: 'de-DE', onTranscript: (t) => ... });
 *   const wav = await rec.stop();                  // backwards-compatible: mono 22.05 kHz WAV
 *   // or:
 *   const { wav, transcript } = await rec.stopWithTranscript();
 *
 * Speech recognition errors are swallowed so audio recording never fails if STT is offline or silent.
 */
export async function startRecording({transcribe = false, lang = '', onTranscript} = {}) {
    const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: true}});
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((resolve) => {
        recorder.onstop = () => {
            stream.getTracks().forEach((t) => t.stop());
            resolve();
        };
    });

    let recognition = null;
    let sttEnded = Promise.resolve();
    const finals = [];
    let interim = '';
    const currentText = () => [...finals, interim].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

    const SR = transcribe ? SpeechRec() : null;
    if (SR) {
        try {
            recognition = new SR();
            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.maxAlternatives = 1;
            if (lang) recognition.lang = lang;

            let resolveEnd;
            sttEnded = new Promise((r) => { resolveEnd = r; });

            recognition.onresult = (event) => {
                interim = '';
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const res = event.results[i];
                    const t = (res[0]?.transcript || '').trim();
                    if (!t) continue;
                    if (res.isFinal) finals.push(t);
                    else interim = interim ? `${interim} ${t}` : t;
                }
                onTranscript?.(currentText());
            };
            recognition.onerror = () => {
                // Non-fatal: keep recording audio even if speech recognition fails or hears silence.
            };
            recognition.onend = () => resolveEnd();
            recognition.start();
        } catch {
            recognition = null;
            sttEnded = Promise.resolve();
        }
    }

    recorder.start();

    async function finish() {
        recorder.stop();
        if (recognition) {
            try { recognition.stop(); } catch { /* ignore */ }
        }
        const [wav] = await Promise.all([
            stopped.then(async () => toPenWav(await new Blob(chunks).arrayBuffer())),
            // Give Chrome STT a short grace window to flush the final word without stalling stop.
            Promise.race([sttEnded, new Promise((r) => setTimeout(r, 400))]),
        ]);
        return {wav, transcript: currentText()};
    }

    return {
        transcript: currentText,
        async stop() {
            const {wav} = await finish();
            return wav;
        },
        stopWithTranscript: finish,
    };
}
