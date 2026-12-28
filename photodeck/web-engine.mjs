// Pure ES-module client-side photo engine for Full-Web mode.
// Auto-upgrades to Rust WASM (`./pkg/photodeck_wasm.js`) when compiled & present,
// hosts pluggable THMB ABI v1 .wasm thumbnailers (e.g. thumb-stl.wasm, thumb-image.wasm),
// and falls back seamlessly to a built-in Canvas 2D pixel pipeline + sidecar parser.

import { WasmThumbRegistry } from './wasm-plugins.mjs';

let wasmMod = null;
let wasmInitTried = false;

export const thumbPlugins = new WasmThumbRegistry();
let pluginInitPromise = null;

export async function initThumbPlugins(savedOverrides = {}, customPlugins = []) {
  if (!pluginInitPromise) {
    pluginInitPromise = (async () => {
      await thumbPlugins.loadDefaults(savedOverrides);
      for (const item of customPlugins || []) {
        if (!item?.bytes || !item?.config) continue;
        try {
          const ov = savedOverrides?.[item.config.id] || {};
          await thumbPlugins.loadFromBytes(item.bytes, {
            ...item.config,
            custom: true,
            enabled: ov.enabled !== undefined ? Boolean(ov.enabled) : item.config.enabled !== false,
            options: { ...(item.config.options || {}), ...(ov.options || {}) },
          });
        } catch (err) {
          console.warn('[PhotoDeck] Could not restore custom WASM plugin:', err?.message || err);
        }
      }
      broadcastPluginsToWorkers();
      return thumbPlugins.list();
    })();
  }
  return pluginInitPromise;
}

export async function applyPluginSnapshotInWorker(snapshot) {
  const seen = new Set();
  for (const entry of snapshot || []) {
    if (!entry?.config?.id) continue;
    const id = entry.config.id;
    seen.add(id);
    const existing = thumbPlugins.plugins.get(id);
    if (existing) {
      thumbPlugins.setEnabled(id, entry.config.enabled !== false);
      thumbPlugins.updateOptions(id, entry.config.options || {});
    } else if (entry.bytes) {
      await thumbPlugins.loadFromBytes(entry.bytes, entry.config);
    } else {
      thumbPlugins.registerLazy(entry.config);
    }
  }
  for (const id of Array.from(thumbPlugins.plugins.keys())) {
    if (!seen.has(id)) thumbPlugins.remove(id);
  }
}

export function broadcastPluginsToWorkers() {
  if (!workerPool || !workerPool.broadcast) return;
  const snapshot = thumbPlugins.exportForWorkers();
  workerPool.broadcast({ type: 'sync-plugins', snapshot });
}

export async function initWasmIfAvailable() {
  if (wasmInitTried) return Boolean(wasmMod);
  wasmInitTried = true;
  try {
    const url = new URL('./pkg/photodeck_wasm.js', import.meta.url).href;
    const probe = await fetch(url, { method: 'HEAD' });
    if (!probe.ok) return false;
    const mod = await import(url);
    await mod.default();
    wasmMod = mod;
    return true;
  } catch {
    return false;
  }
}

export function isWasmActive() {
  return Boolean(wasmMod);
}

// --- Sidecar (.photodeck.ini) Parser & Serializer (lossless) ---

export function decodeCrop64(hex) {
  const cleaned = hex.trim().replace(/^0x/i, '');
  if (!/^[0-9a-f]{1,16}$/i.test(cleaned)) return null;
  const packed = BigInt('0x' + cleaned);
  const left = Number((packed >> 48n) & 0xffffn) / 65535;
  const top = Number((packed >> 32n) & 0xffffn) / 65535;
  const right = Number((packed >> 16n) & 0xffffn) / 65535;
  const bottom = Number(packed & 0xffffn) / 65535;
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

export function encodeCrop64(left, top, right, bottom) {
  const u16 = (v) => BigInt(Math.round(Math.max(0, Math.min(1, v)) * 65535));
  const packed = (u16(left) << 48n) | (u16(top) << 32n) | (u16(right) << 16n) | u16(bottom);
  return packed.toString(16).padStart(16, '0');
}

export function parseSidecar(iniText) {
  if (wasmMod) {
    try {
      return JSON.parse(wasmMod.parse_sidecar_json(iniText));
    } catch { /* fallback below */ }
  }
  const map = {};
  let section = null;
  for (const rawLine of (iniText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      section = line.slice(1, -1);
      if (!/^(folder|contacts|encoding)$/i.test(section)) {
        map[section] ??= { starred: false, caption: '', ops: [] };
      } else {
        section = null;
      }
      continue;
    }
    if (!section) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const k = line.slice(0, eq).trim().toLowerCase();
    const v = line.slice(eq + 1).trim();
    const entry = map[section];
    if (k === 'star') entry.starred = /^(yes|1|true)$/i.test(v);
    else if (k === 'caption') entry.caption = v;
    else if (k === 'rotate') {
      const m = v.match(/rotate\((\d+)\)/i) || v.match(/^(\d+)$/);
      const turns = m ? Number(m[1]) % 4 : 0;
      if (turns) entry.ops.unshift({ type: 'rotate', turns });
    } else if (k === 'filters') {
      entry.ops.push(...parseFilters(v));
    }
  }
  return map;
}

export function updateSidecar(existingIni, filename, { starred, caption, ops }) {
  if (wasmMod) {
    try {
      return wasmMod.update_sidecar_entry(existingIni || '', filename, Boolean(starred), caption || '', JSON.stringify(ops || []));
    } catch { /* fallback below */ }
  }
  // Lossless section-preserving update
  const sections = [];
  let cur = null;
  for (const rawLine of (existingIni || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      const name = line.slice(1, -1);
      cur = sections.find((s) => s.name === name);
      if (!cur) {
        cur = { name, pairs: [] };
        sections.push(cur);
      }
    } else if (cur && line.includes('=')) {
      const eq = line.indexOf('=');
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      const ex = cur.pairs.find((p) => p[0].toLowerCase() === k.toLowerCase());
      if (ex) ex[1] = v;
      else cur.pairs.push([k, v]);
    }
  }

  let target = sections.find((s) => s.name.toLowerCase() === filename.toLowerCase());
  if (!target) {
    target = { name: filename, pairs: [] };
    sections.push(target);
  }
  const setOrDel = (key, val) => {
    const i = target.pairs.findIndex((p) => p[0].toLowerCase() === key);
    if (val) {
      if (i >= 0) target.pairs[i][1] = val;
      else target.pairs.push([key, val]);
    } else if (i >= 0) {
      target.pairs.splice(i, 1);
    }
  };

  setOrDel('star', starred ? 'yes' : null);
  setOrDel('caption', caption ? caption.replace(/[\r\n]/g, ' ') : null);
  const turns = (ops || []).reduce((acc, o) => acc + (o.type === 'rotate' ? o.turns : 0), 0) % 4;
  setOrDel('rotate', turns ? `rotate(${turns})` : null);
  const flt = serializeFilters(ops || []);
  setOrDel('filters', flt || null);

  let out = '';
  for (const s of sections) {
    if (!s.pairs.length) continue;
    out += `[${s.name}]\n`;
    for (const [k, v] of s.pairs) out += `${k}=${v}\n`;
  }
  return out;
}

function parseFilters(raw) {
  const ops = [];
  for (const tok of raw.split(';')) {
    const t = tok.trim();
    if (!t || !t.includes('=')) continue;
    const eq = t.indexOf('=');
    const name = t.slice(0, eq).trim();
    const args = t.slice(eq + 1).split(',').map((s) => s.trim());
    const f = (i, d) => {
      const n = Number(args[i]);
      return Number.isFinite(n) ? n : d;
    };
    if (name === 'crop64' && args[1]) {
      const c = decodeCrop64(args[1]);
      if (c) ops.push({ type: 'crop', ...c });
    } else if (name === 'tilt') {
      const deg = Math.max(-10, Math.min(10, f(1, 0) * 10));
      if (Math.abs(deg) > 0.01) ops.push({ type: 'straighten', angle_deg: deg });
    } else if (name === 'enhance') ops.push({ type: 'feeling_lucky' });
    else if (name === 'autolight' || name === 'autocontrast') ops.push({ type: 'auto_contrast' });
    else if (name === 'autocolor') ops.push({ type: 'auto_color' });
    else if (name === 'finetune2' || name === 'finetune') {
      ops.push({ type: 'tuning', fill_light: f(1, 0), highlights: f(2, 0), shadows: f(3, 0), color_temp: f(4, 0) });
    } else if (name === 'bw') ops.push({ type: 'bw' });
    else if (name === 'sepia') ops.push({ type: 'sepia' });
    else if (name === 'warm') ops.push({ type: 'warmify' });
    else if (name === 'sat') ops.push({ type: 'saturation', amount: f(1, 0) });
    else if (name === 'unsharp2' || name === 'unsharp') ops.push({ type: 'sharpen', amount: f(1, 0.6) });
    else if (name.toLowerCase() === 'vignette') ops.push({ type: 'vignette', strength: f(1, 0.5), radius: f(2, 0.65) });
    else if (name.toLowerCase() === 'invert') ops.push({ type: 'invert' });
    else if (name === 'clarity') {
      const amt = Math.max(0, Math.min(1, f(1, 0.4)));
      if (amt > 0.01) ops.push({ type: 'clarity', amount: amt });
    } else if (name === 'filteredbw') {
      ops.push({ type: 'filtered_bw', hue_deg: ((f(1, 0) % 360) + 360) % 360 });
    } else if (name === 'gradtint') {
      const strength = Math.max(0, Math.min(1, f(2, 0.5)));
      if (strength > 0.01) {
        ops.push({
          type: 'graduated_tint',
          hue_deg: ((f(1, 210) % 360) + 360) % 360,
          strength,
          horizon: Math.max(0.1, Math.min(0.95, f(3, 0.55))),
        });
      }
    } else if (name === 'focalbw') {
      ops.push({
        type: 'focal_bw',
        center_x: Math.max(0, Math.min(1, f(1, 0.5))),
        center_y: Math.max(0, Math.min(1, f(2, 0.5))),
        radius: Math.max(0.05, Math.min(0.95, f(3, 0.3))),
        softness: Math.max(0.02, Math.min(0.8, f(4, 0.25))),
      });
    } else if (name === 'softfocus') {
      const amount = Math.max(0, Math.min(1, f(4, 0.6)));
      if (amount > 0.01) {
        ops.push({
          type: 'soft_focus',
          center_x: Math.max(0, Math.min(1, f(1, 0.5))),
          center_y: Math.max(0, Math.min(1, f(2, 0.5))),
          radius: Math.max(0.05, Math.min(0.95, f(3, 0.28))),
          amount,
        });
      }
    } else if (name === 'text') {
      let decoded = '';
      try { decoded = decodeURIComponent(args[5] || ''); } catch { decoded = args[5] || ''; }
      if (decoded.trim()) {
        ops.push({
          type: 'text_overlay',
          x: Math.max(0, Math.min(1, f(1, 0.5))),
          y: Math.max(0, Math.min(1, f(2, 0.88))),
          size: Math.max(0.015, Math.min(0.2, f(3, 0.05))),
          color: args[4] || '#FFFFFF',
          text: decoded,
        });
      }
    } else if (name === 'retouch' && args[1]) {
      const strokes = [];
      for (const seg of args[1].split('|')) {
        const nums = seg.split(':').map(Number);
        if (nums.length === 5 && nums.every(Number.isFinite)) {
          strokes.push({ dst_x: nums[0], dst_y: nums[1], src_x: nums[2], src_y: nums[3], radius: nums[4] });
        }
      }
      if (strokes.length) ops.push({ type: 'retouch', strokes });
    } else if (name === 'redeye' && args[1]) {
      const spots = [];
      for (const seg of args[1].split('|')) {
        const nums = seg.split(':').map(Number);
        if (nums.length === 3 && nums.every(Number.isFinite)) {
          spots.push({ x: nums[0], y: nums[1], radius: nums[2] });
        }
      }
      if (spots.length) ops.push({ type: 'red_eye', spots });
    } else if (name === 'vtrim') {
      const start = Math.max(0, f(1, 0));
      const end = f(2, -1);
      ops.push({ type: 'video_trim', start_sec: start, end_sec: end > start ? end : null });
    }
  }
  return ops;
}

export function serializeFilters(ops) {
  const parts = [];
  for (const op of ops || []) {
    switch (op.type) {
      case 'crop': parts.push(`crop64=1,${encodeCrop64(op.left, op.top, op.right, op.bottom)}`); break;
      case 'straighten': parts.push(`tilt=1,${(op.angle_deg / 10).toFixed(6)},0`); break;
      case 'feeling_lucky': parts.push('enhance=1'); break;
      case 'auto_contrast': parts.push('autolight=1'); break;
      case 'auto_color': parts.push('autocolor=1'); break;
      case 'tuning': parts.push(`finetune2=1,${op.fill_light.toFixed(6)},${op.highlights.toFixed(6)},${op.shadows.toFixed(6)},${op.color_temp.toFixed(6)},0`); break;
      case 'bw': parts.push('bw=1'); break;
      case 'sepia': parts.push('sepia=1'); break;
      case 'warmify': parts.push('warm=1'); break;
      case 'saturation': parts.push(`sat=1,${op.amount.toFixed(6)}`); break;
      case 'sharpen': parts.push(`unsharp2=1,${op.amount.toFixed(6)}`); break;
      case 'vignette': parts.push(`vignette=1,${op.strength.toFixed(6)},${op.radius.toFixed(6)}`); break;
      case 'invert': parts.push('invert=1'); break;
      case 'clarity': parts.push(`clarity=1,${op.amount.toFixed(4)}`); break;
      case 'filtered_bw': parts.push(`filteredbw=1,${op.hue_deg.toFixed(2)}`); break;
      case 'graduated_tint': parts.push(`gradtint=1,${op.hue_deg.toFixed(2)},${op.strength.toFixed(4)},${op.horizon.toFixed(4)}`); break;
      case 'focal_bw': parts.push(`focalbw=1,${op.center_x.toFixed(4)},${op.center_y.toFixed(4)},${op.radius.toFixed(4)},${op.softness.toFixed(4)}`); break;
      case 'soft_focus': parts.push(`softfocus=1,${op.center_x.toFixed(4)},${op.center_y.toFixed(4)},${op.radius.toFixed(4)},${op.amount.toFixed(4)}`); break;
      case 'text_overlay': {
        const col = /^#[0-9a-fA-F]{6}$/.test(op.color || '') ? op.color : '#FFFFFF';
        const enc = encodeURIComponent(op.text || '').replace(/%20/g, ' ');
        parts.push(`text=1,${op.x.toFixed(4)},${op.y.toFixed(4)},${op.size.toFixed(4)},${col},${enc}`);
        break;
      }
      case 'retouch':
        if (op.strokes?.length) {
          parts.push('retouch=1,' + op.strokes.map((s) => `${s.dst_x.toFixed(4)}:${s.dst_y.toFixed(4)}:${s.src_x.toFixed(4)}:${s.src_y.toFixed(4)}:${s.radius.toFixed(4)}`).join('|'));
        }
        break;
      case 'red_eye':
        if (op.spots?.length) {
          parts.push('redeye=1,' + op.spots.map((s) => `${s.x.toFixed(4)}:${s.y.toFixed(4)}:${s.radius.toFixed(4)}`).join('|'));
        }
        break;
      case 'video_trim': parts.push(`vtrim=1,${op.start_sec.toFixed(3)},${(op.end_sec ?? -1).toFixed(3)}`); break;
    }
  }
  return parts.length ? parts.join(';') + ';' : '';
}

// --- Off-Main-Thread Web Worker Pool (auto-fallback to main thread) ---

let workerPool = null;
let workerPoolDisabled = false;

function getWorkerPool() {
  if (workerPoolDisabled) return null;
  if (typeof window === 'undefined' || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  if (workerPool) return workerPool;

  const size = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 1));
  const workers = [];
  const queue = [];
  let nextId = 1;

  try {
    const workerUrl = new URL('./render-worker.mjs', import.meta.url);
    for (let i = 0; i < size; i++) {
      const w = new Worker(workerUrl, { type: 'module' });
      const slot = { worker: w, busy: false, pending: null };
      w.onmessage = (ev) => {
        const msg = ev.data;
        const p = slot.pending;
        slot.busy = false;
        slot.pending = null;
        if (p) {
          if (msg?.ok) p.resolve(msg.result);
          else p.reject(new Error(msg?.error || 'worker render failed'));
        }
        pump();
      };
      w.onerror = () => {
        const p = slot.pending;
        slot.busy = false;
        slot.pending = null;
        // Disable pool cleanly if module workers are blocked by CSP/browser
        workerPoolDisabled = true;
        workerPool = null;
        for (const s of workers) {
          try { s.worker.terminate(); } catch { /* ignore */ }
        }
        if (p) p.reject(new Error('WORKER_UNAVAILABLE'));
        while (queue.length) queue.shift().reject(new Error('WORKER_UNAVAILABLE'));
      };
      workers.push(slot);
    }
  } catch {
    workerPoolDisabled = true;
    return null;
  }

  // Immediately push any already-loaded WASM plugins into freshly spawned workers
  const initialSnapshot = thumbPlugins.exportForWorkers();
  if (initialSnapshot.length > 0) {
    for (const slot of workers) {
      try { slot.worker.postMessage({ type: 'sync-plugins', snapshot: initialSnapshot }); } catch { /* ignore */ }
    }
  }

  function pump() {
    for (const slot of workers) {
      if (slot.busy || queue.length === 0) continue;
      const job = queue.shift();
      slot.busy = true;
      slot.pending = job;
      slot.worker.postMessage(job.payload);
    }
  }

  workerPool = {
    run(payload) {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        queue.push({ payload: { ...payload, id }, resolve, reject });
        pump();
      });
    },
    broadcast(message) {
      for (const slot of workers) {
        try { slot.worker.postMessage(message); } catch { /* ignore */ }
      }
    },
  };
  return workerPool;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

async function canvasToBlob(canvas, format, quality) {
  if (typeof canvas.convertToBlob === 'function') {
    return await canvas.convertToBlob({ type: format, quality });
  }
  return await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), format, quality)
  );
}

// --- Client-Side Image Pipeline (WASM when available, Canvas 2D fallback otherwise) ---

export async function renderPhotoBlob(file, ops, maxDim = 1600, quality = 0.88, format = 'image/jpeg') {
  const pool = getWorkerPool();
  if (pool) {
    try {
      return await pool.run({ type: 'render', file, ops: ops || [], maxDim, quality, format });
    } catch (err) {
      if (err?.message !== 'WORKER_UNAVAILABLE') throw err;
    }
  }
  return renderPhotoBlobDirect(file, ops, maxDim, quality, format);
}

export async function renderPhotoBlobDirect(file, ops, maxDim = 1600, quality = 0.88, format = 'image/jpeg') {
  // 1. Check pluggable THMB v1 WASM thumbnailers (lazily fetched on demand, ~75 KB each)
  const plugin = thumbPlugins.resolveForFilename(file?.name || '');
  if (plugin) {
    const dim = maxDim > 0 ? maxDim : 1024;
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const rendered = await plugin.renderRGBA(rawBytes, {
      width: dim,
      height: dim,
      fit: 'contain',
      filename: file?.name || '',
    });
    let canvas = makeCanvas(rendered.width, rendered.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.putImageData(new ImageData(rendered.rgba, rendered.width, rendered.height), 0, 0);
    for (const op of ops || []) {
      canvas = applyCanvasOp(canvas, op);
    }
    return await canvasToBlob(canvas, format, quality);
  }

  // 2. PhotoDeck Rust SIMD photo engine (when ./pkg/photodeck_wasm.js is present)
  if (wasmMod && format === 'image/jpeg') {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const q = Math.round(quality * 100);
      const out = maxDim <= 420
        ? wasmMod.render_thumb_jpeg(bytes, JSON.stringify(ops || []), maxDim, q)
        : (() => {
            const p = new wasmMod.WasmPhoto(bytes, maxDim);
            try { return p.render_jpeg(JSON.stringify(ops || []), maxDim, q); }
            finally { p.free(); }
          })();
      return new Blob([out], { type: 'image/jpeg' });
    } catch { /* fallback to Canvas 2D */ }
  }

  const hasCrop = (ops || []).some((o) => o.type === 'crop');
  let bitmap;
  if (maxDim > 0 && maxDim <= 600 && !hasCrop) {
    try {
      bitmap = await createImageBitmap(file, { resizeWidth: maxDim, resizeQuality: 'medium' });
    } catch {
      bitmap = await createImageBitmap(file);
    }
  } else {
    bitmap = await createImageBitmap(file);
  }
  try {
    let w = bitmap.width;
    let h = bitmap.height;
    const preLimit = maxDim > 0 ? maxDim : Math.max(w, h);
    if (Math.max(w, h) > preLimit) {
      const s = preLimit / Math.max(w, h);
      w = Math.max(1, Math.round(w * s));
      h = Math.max(1, Math.round(h * s));
    }

    let canvas = makeCanvas(w, h);
    let ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, w, h);

    for (const op of ops || []) {
      canvas = applyCanvasOp(canvas, op);
    }

    return await canvasToBlob(canvas, format, quality);
  } finally {
    bitmap.close();
  }
}

export async function computeHistogramFromBlob(blob) {
  const pool = getWorkerPool();
  if (pool) {
    try {
      return await pool.run({ type: 'histogram', blob });
    } catch (err) {
      if (err?.message !== 'WORKER_UNAVAILABLE') throw err;
    }
  }
  return computeHistogramDirect(blob);
}

export async function computeHistogramDirect(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const r = new Array(256).fill(0);
    const g = new Array(256).fill(0);
    const b = new Array(256).fill(0);
    const luma = new Array(256).fill(0);
    for (let i = 0; i < d.length; i += 4) {
      const pr = d[i], pg = d[i + 1], pb = d[i + 2];
      r[pr]++; g[pg]++; b[pb]++;
      luma[Math.min(255, (pr * 54 + pg * 183 + pb * 19) >> 8)]++;
    }
    return { r, g, b, luma };
  } finally {
    bitmap.close();
  }
}

function applyCanvasOp(src, op) {
  const w = src.width, h = src.height;
  if (op.type === 'rotate') {
    const turns = ((op.turns % 4) + 4) % 4;
    if (!turns) return src;
    const dst = makeCanvas(turns % 2 === 1 ? h : w, turns % 2 === 1 ? w : h);
    const ctx = dst.getContext('2d');
    ctx.translate(dst.width / 2, dst.height / 2);
    ctx.rotate((turns * Math.PI) / 2);
    ctx.drawImage(src, -w / 2, -h / 2);
    return dst;
  }
  if (op.type === 'crop') {
    const x0 = Math.round(Math.max(0, Math.min(1, op.left)) * w);
    const y0 = Math.round(Math.max(0, Math.min(1, op.top)) * h);
    const cw = Math.max(1, Math.round(Math.max(0, Math.min(1, op.right)) * w) - x0);
    const ch = Math.max(1, Math.round(Math.max(0, Math.min(1, op.bottom)) * h) - y0);
    const dst = makeCanvas(cw, ch);
    dst.getContext('2d').drawImage(src, x0, y0, cw, ch, 0, 0, cw, ch);
    return dst;
  }
  if (op.type === 'straighten' && Math.abs(op.angle_deg) > 0.05) {
    const rad = (op.angle_deg * Math.PI) / 180;
    const c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
    const scale = Math.min(w / (w * c + h * s), h / (h * c + w * s));
    const ow = Math.max(1, Math.floor(w * scale));
    const oh = Math.max(1, Math.floor(h * scale));
    const dst = makeCanvas(ow, oh);
    const ctx = dst.getContext('2d');
    ctx.translate(ow / 2, oh / 2);
    ctx.rotate(-rad);
    ctx.drawImage(src, -w / 2, -h / 2);
    return dst;
  }

  if (op.type === 'text_overlay' && op.text?.trim()) {
    const ctx = src.getContext('2d');
    const px = Math.max(12, Math.round(h * Math.max(0.015, Math.min(0.2, op.size || 0.05))));
    ctx.save();
    ctx.font = `700 ${px}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tx = Math.max(0, Math.min(1, op.x ?? 0.5)) * w;
    const ty = Math.max(0, Math.min(1, op.y ?? 0.88)) * h;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(op.text.trim(), tx + Math.max(1, px * 0.06), ty + Math.max(1, px * 0.06));
    ctx.fillStyle = op.color || '#FFFFFF';
    ctx.fillText(op.text.trim(), tx, ty);
    ctx.restore();
    return src;
  }

  const ctx = src.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  if (op.type === 'bw') {
    for (let i = 0; i < d.length; i += 4) {
      const y = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) | 0;
      d[i] = d[i + 1] = d[i + 2] = y;
    }
  } else if (op.type === 'sepia') {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = Math.min(255, 0.393 * r + 0.769 * g + 0.189 * b);
      d[i + 1] = Math.min(255, 0.349 * r + 0.686 * g + 0.168 * b);
      d[i + 2] = Math.min(255, 0.272 * r + 0.534 * g + 0.131 * b);
    }
  } else if (op.type === 'invert') {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2];
    }
  } else if (op.type === 'saturation') {
    const f = 1 + op.amount;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      d[i] = clamp255(l + (r - l) * f);
      d[i + 1] = clamp255(l + (g - l) * f);
      d[i + 2] = clamp255(l + (b - l) * f);
    }
  } else if (op.type === 'tuning' || op.type === 'warmify') {
    const fill = op.type === 'warmify' ? 0.05 : op.fill_light;
    const hi = op.type === 'warmify' ? 0 : op.highlights;
    const sh = op.type === 'warmify' ? 0.05 : op.shadows;
    const temp = op.type === 'warmify' ? 0.28 : op.color_temp;
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      let x = i / 255;
      if (fill > 0.001) {
        const lifted = Math.pow(x, 1 / (1 + fill * 1.4));
        x = x + (lifted - x) * (0.35 + 0.65 * Math.pow(1 - x, 1.2));
      }
      if (hi > 0.001) x += hi * 0.45 * x * x * (1 - x * 0.4);
      if (sh > 0.001) x -= sh * 0.45 * (1 - x) * (1 - x) * Math.sqrt(x);
      lut[i] = Math.max(0, Math.min(1, x));
    }
    const rm = (1 + temp * 0.22) * 255, gm = (1 + temp * 0.03) * 255, bm = (1 - temp * 0.22) * 255;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = clamp255(lut[d[i]] * rm);
      d[i + 1] = clamp255(lut[d[i + 1]] * gm);
      d[i + 2] = clamp255(lut[d[i + 2]] * bm);
    }
  } else if (op.type === 'auto_contrast' || op.type === 'auto_color' || op.type === 'feeling_lucky') {
    autoStretchPixels(d, op.type);
  } else if (op.type === 'vignette') {
    const cx = w / 2, cy = h / 2, maxR = Math.hypot(cx, cy) || 1;
    const inner = (op.radius ?? 0.65) * 0.55;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dist = Math.hypot(x - cx, y - cy) / maxR;
        const t = Math.max(0, Math.min(1, (dist - inner) / Math.max(0.01, 1 - inner)));
        const mul = 1 - t * t * (3 - 2 * t) * op.strength * 0.85;
        const idx = (y * w + x) * 4;
        d[idx] *= mul; d[idx + 1] *= mul; d[idx + 2] *= mul;
      }
    }
  } else if (op.type === 'sharpen' && op.amount > 0.05) {
    // Fast 3x3 unsharp kernel on canvas
    const copy = new Uint8ClampedArray(d);
    const amt = op.amount * 0.45;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const blur = (copy[i - 4 + c] + copy[i + 4 + c] + copy[i - w * 4 + c] + copy[i + w * 4 + c]) * 0.25;
          d[i + c] = clamp255(copy[i + c] + (copy[i + c] - blur) * amt);
        }
      }
    }
  } else if (op.type === 'clarity' && op.amount > 0.01) {
    const rad = Math.max(3, Math.min(20, Math.round(Math.min(w, h) / 60)));
    const blur = boxBlurRgba(d, w, h, rad);
    const boost = op.amount * 1.15;
    for (let i = 0; i < d.length; i += 4) {
      const ol = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      const bl = 0.2126 * blur[i] + 0.7152 * blur[i + 1] + 0.0722 * blur[i + 2];
      const n = ol / 255;
      const delta = (ol - bl) * boost * (0.35 + 0.65 * (4 * n * (1 - n)));
      d[i] = clamp255(d[i] + delta);
      d[i + 1] = clamp255(d[i + 1] + delta);
      d[i + 2] = clamp255(d[i + 2] + delta);
    }
  } else if (op.type === 'filtered_bw') {
    const [fr, fg, fb] = hueToRgb(op.hue_deg || 0);
    const wr = 0.2126 + fr * 0.9, wg = 0.7152 + fg * 0.9, wb = 0.0722 + fb * 0.9;
    const sum = wr + wg + wb;
    for (let i = 0; i < d.length; i += 4) {
      const y = clamp255((wr * d[i] + wg * d[i + 1] + wb * d[i + 2]) / sum);
      d[i] = d[i + 1] = d[i + 2] = y;
    }
  } else if (op.type === 'graduated_tint' && op.strength > 0.01) {
    const [tr, tg, tb] = hueToRgb(op.hue_deg || 210);
    const tint = [tr * 255, tg * 255, tb * 255];
    const fadeEnd = Math.min(1, (op.horizon ?? 0.55) + 0.18);
    for (let y = 0; y < h; y++) {
      const ny = y / h;
      if (ny >= fadeEnd) break;
      const u = Math.max(0, Math.min(1, 1 - ny / fadeEnd));
      const t = u * u * (3 - 2 * u) * op.strength * 0.72;
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const s = d[idx + c];
          const tinted = s * (0.45 + 0.55 * (tint[c] / 255)) * 0.65 + tint[c] * 0.35;
          d[idx + c] = clamp255(s * (1 - t) + tinted * t);
        }
      }
    }
  } else if (op.type === 'focal_bw') {
    const cx = (op.center_x ?? 0.5) * w, cy = (op.center_y ?? 0.5) * h;
    const maxD = Math.hypot(w, h) * 0.5 || 1;
    const inner = op.radius ?? 0.3, outer = Math.min(1.5, inner + (op.softness ?? 0.25));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dist = Math.hypot(x - cx, y - cy) / maxD;
        if (dist <= inner) continue;
        const u = Math.max(0, Math.min(1, (dist - inner) / Math.max(0.01, outer - inner)));
        const t = u * u * (3 - 2 * u);
        const idx = (y * w + x) * 4;
        const luma = 0.2126 * d[idx] + 0.7152 * d[idx + 1] + 0.0722 * d[idx + 2];
        for (let c = 0; c < 3; c++) d[idx + c] = clamp255(d[idx + c] * (1 - t) + luma * t);
      }
    }
  } else if (op.type === 'soft_focus' && op.amount > 0.01) {
    const rad = Math.max(2, Math.min(18, Math.round(Math.min(w, h) * 0.012 * (0.4 + op.amount))));
    const blur = boxBlurRgba(d, w, h, rad);
    const cx = (op.center_x ?? 0.5) * w, cy = (op.center_y ?? 0.5) * h;
    const maxD = Math.hypot(w, h) * 0.5 || 1;
    const inner = op.radius ?? 0.28, outer = Math.min(1.4, inner + 0.35);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dist = Math.hypot(x - cx, y - cy) / maxD;
        if (dist <= inner) continue;
        const u = Math.max(0, Math.min(1, (dist - inner) / Math.max(0.01, outer - inner)));
        const t = u * u * (3 - 2 * u) * op.amount;
        const idx = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) d[idx + c] = clamp255(d[idx + c] * (1 - t) + blur[idx + c] * t);
      }
    }
  } else if (op.type === 'retouch' && op.strokes?.length) {
    const minD = Math.min(w, h);
    for (const st of op.strokes) {
      const snap = new Uint8ClampedArray(d);
      const rPx = Math.max(2, st.radius * minD);
      const rI = Math.ceil(rPx);
      const dxC = st.dst_x * w, dyC = st.dst_y * h, sxC = st.src_x * w, syC = st.src_y * h;
      const y0 = Math.max(0, Math.floor(dyC - rI)), y1 = Math.min(h - 1, Math.ceil(dyC + rI));
      const x0 = Math.max(0, Math.floor(dxC - rI)), x1 = Math.min(w - 1, Math.ceil(dxC + rI));
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const ox = px - dxC, oy = py - dyC;
          const dist = Math.hypot(ox, oy) / rPx;
          if (dist >= 1) continue;
          const a = 0.5 * (1 + Math.cos(dist * Math.PI));
          const spx = Math.max(0, Math.min(w - 1, Math.round(sxC + ox)));
          const spy = Math.max(0, Math.min(h - 1, Math.round(syC + oy)));
          const di = (py * w + px) * 4, si = (spy * w + spx) * 4;
          for (let c = 0; c < 3; c++) d[di + c] = clamp255(d[di + c] * (1 - a) + snap[si + c] * a);
        }
      }
    }
  } else if (op.type === 'red_eye' && op.spots?.length) {
    const minD = Math.min(w, h);
    for (const sp of op.spots) {
      const rPx = Math.max(2, sp.radius * minD);
      const rI = Math.ceil(rPx);
      const cx = sp.x * w, cy = sp.y * h;
      const y0 = Math.max(0, Math.floor(cy - rI)), y1 = Math.min(h - 1, Math.ceil(cy + rI));
      const x0 = Math.max(0, Math.floor(cx - rI)), x1 = Math.min(w - 1, Math.ceil(cx + rI));
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const dist = Math.hypot(px - cx, py - cy) / rPx;
          if (dist >= 1) continue;
          const i = (py * w + px) * 4;
          const r = d[i], g = d[i + 1], b = d[i + 2];
          if (g > 180 && b > 180) continue;
          const gb = (g + b) * 0.5;
          const ratio = r / (gb + 8);
          if (ratio > 1.35 && r > 55) {
            const intensity = Math.min(1, (ratio - 1.35) * 1.4) * (1 - dist * dist);
            const dark = 1 - 0.45 * intensity;
            d[i] = clamp255((r * (1 - intensity) + Math.min(r, gb * 0.85) * intensity) * dark);
            d[i + 1] = clamp255(g * dark);
            d[i + 2] = clamp255(b * dark);
          }
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return src;
}

function hueToRgb(deg) {
  const h = (((deg % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  if (h < 1) return [1, x, 0];
  if (h < 2) return [x, 1, 0];
  if (h < 3) return [0, 1, x];
  if (h < 4) return [0, x, 1];
  if (h < 5) return [x, 0, 1];
  return [1, 0, x];
}

function boxBlurRgba(src, w, h, r) {
  const tmp = new Uint8ClampedArray(src.length);
  const dst = new Uint8ClampedArray(src.length);
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    let sr = 0, sg = 0, sb = 0;
    for (let dx = -r; dx <= r; dx++) {
      const i = row + Math.max(0, Math.min(w - 1, dx)) * 4;
      sr += src[i]; sg += src[i + 1]; sb += src[i + 2];
    }
    for (let x = 0; x < w; x++) {
      const o = row + x * 4;
      tmp[o] = sr / win; tmp[o + 1] = sg / win; tmp[o + 2] = sb / win; tmp[o + 3] = src[o + 3];
      const ir = row + Math.max(0, Math.min(w - 1, x - r)) * 4;
      const ia = row + Math.max(0, Math.min(w - 1, x + r + 1)) * 4;
      sr += src[ia] - src[ir]; sg += src[ia + 1] - src[ir + 1]; sb += src[ia + 2] - src[ir + 2];
    }
  }
  for (let x = 0; x < w; x++) {
    let sr = 0, sg = 0, sb = 0;
    for (let dy = -r; dy <= r; dy++) {
      const i = (Math.max(0, Math.min(h - 1, dy)) * w + x) * 4;
      sr += tmp[i]; sg += tmp[i + 1]; sb += tmp[i + 2];
    }
    for (let y = 0; y < h; y++) {
      const o = (y * w + x) * 4;
      dst[o] = sr / win; dst[o + 1] = sg / win; dst[o + 2] = sb / win; dst[o + 3] = tmp[o + 3];
      const ir = (Math.max(0, Math.min(h - 1, y - r)) * w + x) * 4;
      const ia = (Math.max(0, Math.min(h - 1, y + r + 1)) * w + x) * 4;
      sr += tmp[ia] - tmp[ir]; sg += tmp[ia + 1] - tmp[ir + 1]; sb += tmp[ia + 2] - tmp[ir + 2];
    }
  }
  return dst;
}

function autoStretchPixels(d, mode) {
  const total = d.length / 4;
  if (!total) return;
  const hists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let i = 0; i < d.length; i += 4) {
    hists[0][d[i]]++; hists[1][d[i + 1]]++; hists[2][d[i + 2]]++;
  }
  const bounds = (hist) => {
    let acc = 0, lo = 0, hi = 255, gotLo = false;
    const loT = total * 0.005, hiT = total * 0.995;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (!gotLo && acc >= loT) { lo = i; gotLo = true; }
      if (acc >= hiT) { hi = i; break; }
    }
    return [lo, hi];
  };
  const blend = mode === 'auto_contrast' ? 1.0 : 0.7;
  const luts = [0, 1, 2].map((c) => {
    const [lo, hi] = bounds(hists[c]);
    const sc = hi > lo + 4 ? 255 / (hi - lo) : 1;
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      lut[i] = clamp255(i * (1 - blend) + Math.max(0, Math.min(255, (i - lo) * sc)) * blend);
    }
    return lut;
  });
  for (let i = 0; i < d.length; i += 4) {
    d[i] = luts[0][d[i]]; d[i + 1] = luts[1][d[i + 1]]; d[i + 2] = luts[2][d[i + 2]];
  }
}

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}
