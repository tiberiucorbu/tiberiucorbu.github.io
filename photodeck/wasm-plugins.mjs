// Lazy-loading THMB ABI v1 WASM thumbnailer host for PhotoDeck.
//
// Design (Option A — Rust-first Core + Lazy Web WASM):
// - Zero WASM bytes downloaded on page load: only reads tiny `plugins/plugins.json`.
// - When a folder or dropped file matches a plugin extension (e.g. `.stl`), the worker
//   lazily fetches and compiles the tiny (~75 KB) zero-import Rust SIMD `.wasm` module
//   on demand and keeps the warm instance pooled for subsequent files.
// - Pure Rust `wasm32-unknown-unknown` plugins have zero imports (`Imports: []`),
//   requiring no wasm-bindgen or WASI runtime; an optional minimal WASI fallback is kept
//   only if a custom user-dropped WASI `.wasm` plugin requests it.

export const THMB_ABI_VERSION = 1;
const THMB_MAGIC = 0x424d4854; // "THMB" little-endian
const HEADER_SIZE = 16;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function unpackPtrLen(packed) {
  const big = typeof packed === 'bigint' ? packed : BigInt(packed);
  return {
    ptr: Number((big >> 32n) & 0xffffffffn),
    len: Number(big & 0xffffffffn),
  };
}

export function normalizeExt(ext) {
  return String(ext || '').trim().toLowerCase().replace(/^\./, '');
}

// Optional minimal WASI shim — only attached if a custom .wasm module imports wasi_snapshot_preview1.
function createMinimalWasiShim(getMemory) {
  const dv = () => new DataView(getMemory().buffer);
  const u8 = () => new Uint8Array(getMemory().buffer);
  return {
    args_sizes_get(a, b) { dv().setUint32(a, 0, true); dv().setUint32(b, 0, true); return 0; },
    args_get() { return 0; },
    environ_sizes_get(a, b) { dv().setUint32(a, 0, true); dv().setUint32(b, 0, true); return 0; },
    environ_get() { return 0; },
    clock_time_get(_id, _prec, out) { dv().setBigUint64(out, BigInt(Date.now()) * 1000000n, true); return 0; },
    random_get(ptr, len) {
      const target = u8().subarray(ptr, ptr + len);
      for (let off = 0; off < target.length; off += 65536) {
        globalThis.crypto.getRandomValues(target.subarray(off, Math.min(target.length, off + 65536)));
      }
      return 0;
    },
    sched_yield() { return 0; },
    poll_oneoff(_i, _o, _n, out) { dv().setUint32(out, 0, true); return 0; },
    fd_write(_fd, iovs, len, out) {
      const v = dv();
      let total = 0;
      for (let i = 0; i < len; i++) total += v.getUint32(iovs + i * 8 + 4, true);
      v.setUint32(out, total, true);
      return 0;
    },
    fd_read(_fd, _i, _l, out) { dv().setUint32(out, 0, true); return 0; },
    fd_close() { return 0; },
    fd_fdstat_get(fd, p) { if (fd > 2) return 8; dv().setUint8(p, 2); return 0; },
    fd_fdstat_set_flags() { return 0; },
    fd_prestat_get() { return 8; },
    fd_prestat_dir_name() { return 8; },
    fd_seek() { return 52; },
    proc_exit(code) { throw new Error(`WASM plugin exited (${code})`); },
  };
}

// ---------------------------------------------------------------------------
// Lazy Plugin Entry (metadata immediately available; .wasm fetched on first use)
// ---------------------------------------------------------------------------

export class LazyWasmPlugin {
  constructor(descriptor = {}, preloadedBytes = null) {
    this.id = descriptor.id || descriptor.name || 'plugin';
    this.name = descriptor.name || this.id;
    this.version = descriptor.version || '0.0.0';
    this.description = descriptor.description || '';
    this.url = descriptor.url || null;
    this.custom = Boolean(descriptor.custom);
    this.enabled = descriptor.enabled !== false;
    this.priority = typeof descriptor.priority === 'number' ? descriptor.priority : 100;
    this.options = { ...(descriptor.options || {}) };
    this.extensions = Array.from(new Set((descriptor.extensions || []).map(normalizeExt).filter(Boolean)));

    this._bytes = preloadedBytes ? (preloadedBytes instanceof Uint8Array ? preloadedBytes : new Uint8Array(preloadedBytes)) : null;
    this._instance = null;
    this._exports = null;
    this._loadingPromise = null;
  }

  get loaded() {
    return Boolean(this._instance);
  }

  async ensureLoaded() {
    if (this._instance) return this;
    if (this._loadingPromise) return this._loadingPromise;

    this._loadingPromise = (async () => {
      if (!this._bytes) {
        if (!this.url) throw new Error(`Plugin ${this.id} has no URL or bytes`);
        const res = await fetch(this.url);
        if (!res.ok) throw new Error(`Failed to fetch ${this.url} (${res.status})`);
        this._bytes = new Uint8Array(await res.arrayBuffer());
      }

      const mod = await WebAssembly.compile(this._bytes);
      const needsWasi = WebAssembly.Module.imports(mod).some((imp) => imp.module === 'wasi_snapshot_preview1');
      let memRef = null;
      const imports = needsWasi ? { wasi_snapshot_preview1: createMinimalWasiShim(() => memRef) } : {};
      const instance = await WebAssembly.instantiate(mod, imports);
      const exp = instance.exports;
      memRef = exp.memory;

      if (!memRef || !exp.thumb_alloc || !exp.thumb_free || !exp.thumb_info || !exp.thumb_render) {
        throw new Error('WASM binary does not export THMB ABI v1 (thumb_alloc/free/info/render + memory)');
      }
      if (typeof exp._initialize === 'function') {
        exp._initialize();
      }

      // Read authoritative manifest from compiled module
      const manifest = this._readManifest(exp);
      if (manifest.abi !== THMB_ABI_VERSION) {
        throw new Error(`Unsupported plugin ABI v${manifest.abi} (expected v${THMB_ABI_VERSION})`);
      }
      this.name = manifest.name || this.name;
      this.version = manifest.version || this.version;
      this.description = manifest.description || this.description;
      if (!this.extensions.length && Array.isArray(manifest.extensions)) {
        this.extensions = Array.from(new Set(manifest.extensions.map(normalizeExt).filter(Boolean)));
      }

      this._instance = instance;
      this._exports = exp;
      return this;
    })().catch((err) => {
      this._loadingPromise = null;
      throw err;
    });

    return this._loadingPromise;
  }

  _readManifest(exp) {
    const { ptr, len } = unpackPtrLen(exp.thumb_info());
    if (!ptr || !len) throw new Error('thumb_info() returned empty manifest');
    try {
      return JSON.parse(textDecoder.decode(new Uint8Array(exp.memory.buffer, ptr, len)));
    } finally {
      exp.thumb_free(ptr);
    }
  }

  _writeBytes(bytes) {
    const size = Math.max(1, bytes.byteLength);
    const ptr = this._exports.thumb_alloc(size) >>> 0;
    if (!ptr) throw new Error(`thumb_alloc(${size}) returned null`);
    if (bytes.byteLength > 0) {
      new Uint8Array(this._exports.memory.buffer, ptr, bytes.byteLength).set(bytes);
    }
    return ptr;
  }

  /**
   * Lazily loads the .wasm module on first use, then renders raw input bytes -> RGBA8.
   */
  async renderRGBA(inputBytes, { width = 360, height = 360, fit = 'contain', filename = '', options = null } = {}) {
    await this.ensureLoaded();
    const exp = this._exports;
    const reqObj = {
      width,
      height,
      fit,
      filename,
      options: options ? { ...this.options, ...options } : this.options,
    };
    const reqBytes = textEncoder.encode(JSON.stringify(reqObj));
    const inBuf = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);

    const inPtr = this._writeBytes(inBuf);
    let reqPtr = 0;
    let outPtr = 0;
    try {
      reqPtr = this._writeBytes(reqBytes);
      const res = unpackPtrLen(exp.thumb_render(inPtr, inBuf.byteLength, reqPtr, reqBytes.byteLength));
      outPtr = res.ptr;
      if (!outPtr || res.len < HEADER_SIZE) {
        throw new Error(`plugin ${this.name} returned invalid response (${res.len}B)`);
      }

      const mem = exp.memory.buffer;
      const view = new DataView(mem, outPtr, HEADER_SIZE);
      const magic = view.getUint32(0, true);
      const status = view.getUint32(4, true);
      const outW = view.getUint32(8, true);
      const outH = view.getUint32(12, true);

      if (magic !== THMB_MAGIC) {
        throw new Error(`plugin ${this.name} bad magic 0x${magic.toString(16)}`);
      }
      if (status !== 0) {
        const msg = textDecoder.decode(new Uint8Array(mem, outPtr + HEADER_SIZE, res.len - HEADER_SIZE));
        throw new Error(msg || `plugin error status ${status}`);
      }

      const pixelBytes = outW * outH * 4;
      if (!outW || !outH || res.len < HEADER_SIZE + pixelBytes) {
        throw new Error(`plugin ${this.name} truncated RGBA payload`);
      }

      const rgba = new Uint8ClampedArray(pixelBytes);
      rgba.set(new Uint8Array(mem, outPtr + HEADER_SIZE, pixelBytes));
      return { width: outW, height: outH, rgba };
    } finally {
      if (outPtr) exp.thumb_free(outPtr);
      if (reqPtr) exp.thumb_free(reqPtr);
      if (inPtr) exp.thumb_free(inPtr);
    }
  }

  toSummary() {
    return {
      id: this.id,
      name: this.name,
      version: this.version,
      description: this.description,
      extensions: [...this.extensions],
      priority: this.priority,
      enabled: this.enabled,
      custom: this.custom,
      loaded: this.loaded,
      url: this.url,
      options: { ...this.options },
    };
  }
}

// ---------------------------------------------------------------------------
// Lazy Plugin Registry (Main Thread + Render Workers)
// ---------------------------------------------------------------------------

export class WasmThumbRegistry {
  constructor() {
    this.plugins = new Map(); // id -> LazyWasmPlugin
    this.byExt = new Map();   // ext -> LazyWasmPlugin[]
    this._loadedDefaults = false;
  }

  _rebuildRoutes() {
    this.byExt.clear();
    for (const p of this.plugins.values()) {
      if (!p.enabled) continue;
      for (const ext of p.extensions) {
        const list = this.byExt.get(ext) || [];
        list.push(p);
        this.byExt.set(ext, list);
      }
    }
    for (const list of this.byExt.values()) {
      list.sort((a, b) => b.priority - a.priority);
    }
  }

  /**
   * Register a lazy URL-backed plugin WITHOUT fetching its .wasm bytes yet.
   */
  registerLazy(descriptor) {
    const p = new LazyWasmPlugin(descriptor, null);
    this.plugins.set(p.id, p);
    this._rebuildRoutes();
    return p;
  }

  /**
   * Register and validate a .wasm plugin immediately from raw bytes (e.g. user-uploaded custom plugin).
   */
  async loadFromBytes(wasmBytes, descriptor = {}) {
    const p = new LazyWasmPlugin(descriptor, wasmBytes);
    await p.ensureLoaded();
    this.plugins.set(p.id, p);
    this._rebuildRoutes();
    return p;
  }

  /**
   * Read tiny `./plugins/plugins.json` and register built-in plugins lazily (0 KB WASM fetched at startup).
   */
  async loadDefaults(savedOverrides = {}) {
    if (this._loadedDefaults) return this.list();
    this._loadedDefaults = true;
    try {
      const cfgUrl = new URL('./plugins/plugins.json', import.meta.url).href;
      const res = await fetch(cfgUrl);
      if (!res.ok) return [];
      const spec = await res.json();
      const entries = Array.isArray(spec?.plugins) ? spec.plugins : [];

      for (const entry of entries) {
        const id = entry.id || entry.path;
        const ov = savedOverrides?.[id] || {};
        this.registerLazy({
          ...entry,
          id,
          url: new URL(entry.path, cfgUrl).href,
          enabled: ov.enabled !== undefined ? Boolean(ov.enabled) : entry.enabled !== false,
          priority: typeof ov.priority === 'number' ? ov.priority : entry.priority,
          options: { ...(entry.options || {}), ...(ov.options || {}) },
        });
      }
    } catch (err) {
      console.warn('[WasmThumbRegistry] No plugins/plugins.json manifest:', err?.message || err);
    }
    return this.list();
  }

  setEnabled(id, enabled) {
    const p = this.plugins.get(id);
    if (!p) return false;
    p.enabled = Boolean(enabled);
    this._rebuildRoutes();
    return true;
  }

  updateOptions(id, optionsPatch) {
    const p = this.plugins.get(id);
    if (!p) return false;
    p.options = { ...p.options, ...(optionsPatch || {}) };
    return true;
  }

  remove(id) {
    const ok = this.plugins.delete(id);
    this._rebuildRoutes();
    return ok;
  }

  resolveForFilename(filename) {
    const ext = normalizeExt((String(filename || '').split('.').pop()) || '');
    if (!ext) return null;
    const list = this.byExt.get(ext);
    return list && list.length ? list[0] : null;
  }

  hasEnabledPluginFor(filename) {
    return Boolean(this.resolveForFilename(filename));
  }

  getActiveExtensions() {
    return new Set(this.byExt.keys());
  }

  list() {
    return Array.from(this.plugins.values())
      .map((p) => p.toSummary())
      .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
  }

  /**
   * Lightweight descriptor snapshot for syncing to Web Workers.
   * URL-backed built-in plugins send ONLY metadata (bytes stay null until lazily fetched on demand!).
   * Custom user-uploaded plugins include their bytes so workers can instantiate them offline.
   */
  exportForWorkers() {
    const out = [];
    for (const p of this.plugins.values()) {
      out.push({
        config: {
          id: p.id,
          name: p.name,
          version: p.version,
          description: p.description,
          url: p.url,
          custom: p.custom,
          enabled: p.enabled,
          priority: p.priority,
          extensions: [...p.extensions],
          options: { ...p.options },
        },
        bytes: p.custom ? p._bytes : null,
      });
    }
    return out;
  }
}
