// Phonon TTS Web Worker: loads the best compiled fusor-ai WASM runtime, streams the
// BLAKE3-verified model bundle (caching parts in OPFS), and synthesizes mono Float32 PCM.

import { engine, load, post, serve, yieldTask } from './dist/host/worker.js';

let sampleRate = 24000;
let stoppedJob = null;

serve({
  load: ({ modelUrl, threads, build }) =>
    load({
      modelUrl,
      threads,
      build,
      glueName: 'phonon_runtime',
      cacheName: 'phonon-parts',
      distUrl: new URL('./dist/', import.meta.url),
      onRuntime: (started) => {
        sampleRate = started.glue.sample_rate();
        post({ type: 'runtime', build: started.build.name, threads: started.threads, sampleRate });
      },
      onReady: (progress) =>
        post({ type: 'ready', voices: JSON.parse(engine.glue.voices()), sampleRate, ...progress }),
    }),
  speak,
  stop: ({ job }) => {
    stoppedJob = job;
  },
});

async function speak({ job, request }) {
  const { rt } = engine;
  const chunks = [];
  let totalSamples = 0;

  rt.start(request);
  for (;;) {
    if (stoppedJob === job) {
      rt.cancel();
      post({ type: 'done', job, stopped: true });
      return;
    }
    const progress = JSON.parse(rt.step());
    const samples = rt.take_audio();
    if (samples.length) {
      chunks.push(samples);
      totalSamples += samples.length;
    }
    if (progress.done) break;
    await yieldTask();
  }

  const pcm = concat(chunks, totalSamples);
  post({ type: 'done', job, stopped: false, pcm, rate: sampleRate }, [pcm.buffer]);
}

function concat(chunks, length) {
  const out = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
