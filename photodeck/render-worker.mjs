// Off-main-thread Web Worker for PhotoDeck Full-Web image decoding,
// pluggable THMB v1 WASM thumbnailers, filter pipeline, and histograms.

import {
  applyPluginSnapshotInWorker,
  computeHistogramDirect,
  initWasmIfAvailable,
  renderPhotoBlobDirect,
} from './web-engine.mjs';

const wasmReadyPromise = initWasmIfAvailable().catch(() => false);

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (!msg) return;

  // Broadcast plugin sync (no response id required, or optional ack id)
  if (msg.type === 'sync-plugins') {
    try {
      await applyPluginSnapshotInWorker(msg.snapshot || []);
      if (msg.id) self.postMessage({ id: msg.id, ok: true, result: true });
    } catch (err) {
      if (msg.id) self.postMessage({ id: msg.id, ok: false, error: err?.message || String(err) });
    }
    return;
  }

  if (!msg.id) return;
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
