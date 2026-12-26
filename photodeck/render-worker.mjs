// Off-main-thread Web Worker for PhotoDeck Full-Web image decoding,
// filter pipeline (WASM SIMD or OffscreenCanvas 2D), thumbnailing, and histograms.

import {
  computeHistogramDirect,
  initWasmIfAvailable,
  renderPhotoBlobDirect,
} from './web-engine.mjs';

const wasmReadyPromise = initWasmIfAvailable().catch(() => false);

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (!msg || !msg.id) return;
  try {
    await wasmReadyPromise;
    if (msg.type === 'render') {
      const blob = await renderPhotoBlobDirect(msg.file, msg.ops, msg.maxDim, msg.quality, msg.format);
      self.postMessage({ id: msg.id, ok: true, result: blob });
    } else if (msg.type === 'histogram') {
      const hist = await computeHistogramDirect(msg.blob);
      self.postMessage({ id: msg.id, ok: true, result: hist });
    } else {
      self.postMessage({ id: msg.id, ok: false, error: `unknown task: ${msg.type}` });
    }
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: err?.message || String(err) });
  }
};
