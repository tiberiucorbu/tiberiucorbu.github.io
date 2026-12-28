// Standalone browser-only transport layer for PhotoDeck:
// WebLocalBackend — 100% browser-only mode (FSA read/write folder + drag-drop + file picker + WASM/Canvas engine).

import {
  broadcastPluginsToWorkers,
  computeHistogramFromBlob,
  initThumbPlugins,
  initWasmIfAvailable,
  isWasmActive,
  parseSidecar,
  renderPhotoBlob,
  serializeFilters,
  thumbPlugins,
  updateSidecar,
} from './web-engine.mjs';
import { WebCacheManager, makeThumbCacheKey } from './web-cache.mjs';

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'jpe', 'png', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'avif']);
const VIDEO_EXTS = new Set(['mp4', 'm4v', 'mov', 'webm', 'ogv']);
const MODEL3D_EXTS = new Set(['stl', 'scad']);

function classifyExt(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (IMAGE_EXTS.has(ext)) return 'photo';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (MODEL3D_EXTS.has(ext)) return 'model3d';
  if (thumbPlugins.getActiveExtensions().has(ext)) return 'plugin';
  return null;
}

function model3dPlaceholderSvg(ext) {
  const label = (ext || '3D').toUpperCase();
  const accent = label === 'SCAD' ? '#FFB84D' : '#00C9A7';
  return 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><rect width="320" height="240" fill="#141a23"/><polygon points="160,44 226,82 226,154 160,192 94,154 94,82" fill="none" stroke="${accent}" stroke-width="5" stroke-linejoin="round"/><polyline points="94,82 160,120 226,82" fill="none" stroke="${accent}" stroke-width="4" stroke-linejoin="round"/><line x1="160" y1="120" x2="160" y2="192" stroke="${accent}" stroke-width="4"/><text x="160" y="220" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="14" font-weight="700" letter-spacing="1.5">${label} 3D</text></svg>`
  );
}

function shortHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const UNREADABLE_SVG_URL =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><rect width="320" height="240" fill="#181c24"/><path d="M136 86 L184 134 M184 86 L136 134" stroke="#7d899d" stroke-width="6" stroke-linecap="round"/><text x="160" y="176" text-anchor="middle" fill="#8b949e" font-family="system-ui,sans-serif" font-size="14" font-weight="600">Cannot read</text></svg>'
  );

export class WebLocalBackend {
  constructor() {
    this.mode = 'web';
    this.listeners = new Map();
    this.folders = new Map(); // folderId -> { id, name, path, dirHandle, sidecarText, photoIds }
    this.photos = new Map();  // photoId -> { summary, file, ops, thumbUrl, previewUrl, origUrl }
    this.lastElapsedMs = 0;
    this.wasmReady = false;
    this.scanning = false;
    this.currentFolder = '';
    this.entriesScanned = 0;
    this._scanAbort = false;
    this._bgPaused = false;
    this._bgResumeResolvers = [];
    this._thumbQueue = [];
    this._thumbInflight = new Map();
    this._thumbActive = 0;
    this._thumbConcurrency = 3;
    this._attempted = new Set();
    this._failed = new Map(); // photoId -> { photo_id, filename, path, error }
    this._lastFlagged = false;
    this._lastFailedCount = 0;
    this.cache = new WebCacheManager();
    this._pluginOverrides = {};
    this._pluginsReadyPromise = this.cache.init().then(async (info) => {
      this.emit('Cache.changed', info);
      const saved = await this.cache.getPluginConfigState();
      this._pluginOverrides = saved.overrides || {};
      await initThumbPlugins(this._pluginOverrides, saved.customPlugins || []);
      this.emit('Plugins.changed', this.listPlugins());
      return info;
    });
    initWasmIfAvailable().then((ok) => {
      this.wasmReady = ok;
      this.emit('engine', ok ? 'WASM SIMD' : 'Canvas 2D');
    });
  }

  listPlugins() {
    return thumbPlugins.list();
  }

  getAcceptedExtensions() {
    const exts = [...IMAGE_EXTS, ...VIDEO_EXTS, ...MODEL3D_EXTS, ...thumbPlugins.getActiveExtensions()];
    return Array.from(new Set(exts)).map((e) => '.' + e);
  }

  async _persistPluginStateAndInvalidate() {
    const overrides = {};
    const customItems = [];
    for (const p of thumbPlugins.plugins.values()) {
      overrides[p.id] = {
        enabled: p.enabled,
        priority: p.priority,
        options: { ...p.options },
      };
      if (p.custom && p._bytes) {
        customItems.push({
          config: {
            id: p.id,
            name: p.name,
            version: p.version,
            description: p.description,
            custom: true,
            enabled: p.enabled,
            priority: p.priority,
            extensions: [...p.extensions],
            options: { ...p.options },
          },
          bytes: p._bytes,
        });
      }
    }
    this._pluginOverrides = overrides;
    await this.cache.savePluginOverrides(overrides);
    await this.cache.saveCustomPlugins(customItems);
    broadcastPluginsToWorkers();

    // Invalidate in-memory rendered URLs for plugin-backed items so new options take effect immediately
    for (const rec of this.photos.values()) {
      if (rec.summary.kind === 'plugin' || thumbPlugins.hasEnabledPluginFor(rec.summary.filename)) {
        if (rec.thumbUrl) { URL.revokeObjectURL(rec.thumbUrl); rec.thumbUrl = null; }
        if (rec.previewUrl) { URL.revokeObjectURL(rec.previewUrl); rec.previewUrl = null; }
      }
    }
    this.emit('Plugins.changed', this.listPlugins());
  }

  async setPluginEnabled(id, enabled) {
    await this._pluginsReadyPromise;
    thumbPlugins.setEnabled(id, enabled);
    await this._persistPluginStateAndInvalidate();
    return this.listPlugins();
  }

  async updatePluginOptions(id, patch) {
    await this._pluginsReadyPromise;
    thumbPlugins.updateOptions(id, patch);
    await this._persistPluginStateAndInvalidate();
    return this.listPlugins();
  }

  async installCustomPlugin(file) {
    await this._pluginsReadyPromise;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const id = `custom:${file.name.replace(/\.wasm$/i, '')}`;
    const plugin = await thumbPlugins.loadFromBytes(bytes, {
      id,
      custom: true,
      enabled: true,
      priority: 120,
    });
    await this._persistPluginStateAndInvalidate();
    return plugin.toSummary();
  }

  async removeCustomPlugin(id) {
    await this._pluginsReadyPromise;
    thumbPlugins.remove(id);
    await this._persistPluginStateAndInvalidate();
    return this.listPlugins();
  }

  _thumbCacheKeyFor(rec) {
    const base = makeThumbCacheKey(rec.summary);
    const plugin = thumbPlugins.resolveForFilename(rec.summary.filename);
    if (!plugin) return base;
    const sig = shortHash(`${plugin.id}:${plugin.version}:${JSON.stringify(plugin.options)}`);
    return `${base}_p${sig}`;
  }

  _recordOk(id) {
    this._attempted.add(id);
    this._failed.delete(id);
  }

  _recordFailure(id, filename, path, error) {
    this._attempted.add(id);
    this._failed.set(id, { photo_id: id, filename, path, error: String(error || 'unreadable') });
    const rep = this._healthReport();
    const crossed = rep.possible_bug && !this._lastFlagged;
    const jumped = rep.possible_bug && rep.failed_count >= this._lastFailedCount + 5;
    if (crossed || jumped) {
      this._lastFlagged = rep.possible_bug;
      this._lastFailedCount = rep.failed_count;
      this.emit('Library.health', rep);
    }
  }

  _healthReport() {
    const attempted = this._attempted.size;
    const failed_count = this._failed.size;
    const ratio = attempted > 0 ? failed_count / attempted : 0;
    const possible_bug = (failed_count >= 5 && ratio >= 0.25) || failed_count >= 15;
    return {
      attempted,
      failed_count,
      possible_bug,
      summary: possible_bug
        ? `${failed_count} of ${attempted} files could not be read — this may indicate a decoder bug, unsupported format, or unreadable storage.`
        : null,
      samples: Array.from(this._failed.values()).slice(0, 20),
    };
  }

  get label() {
    return this.wasmReady || isWasmActive() ? 'Browser WASM' : 'Browser Local';
  }

  cancelScan() {
    this._scanAbort = true;
    this.setBackgroundPaused(false);
  }

  /** Pause/resume background FSA scanning & thumbnail decoding (e.g. while viewing in 1-up editor). */
  setBackgroundPaused(paused) {
    const next = Boolean(paused);
    if (this._bgPaused === next) return;
    this._bgPaused = next;
    if (!next) {
      const resolvers = this._bgResumeResolvers;
      this._bgResumeResolvers = [];
      for (const r of resolvers) r();
      this._drainThumbQueue();
    }
    if (this.scanning) this.emit('Library.progress', this._status());
  }

  async _waitIfPaused() {
    while (this._bgPaused && !this._scanAbort) {
      await new Promise((resolve) => this._bgResumeResolvers.push(resolve));
    }
  }

  reportMediaError(photo, reason) {
    if (!photo) return;
    this._recordFailure(photo.id, photo.filename, photo.path, reason || 'cannot decode image');
  }

  updatePhotoDimensions(photoId, width, height) {
    const rec = this.photos.get(photoId);
    if (!rec || !width || !height) return;
    rec.summary.width = width;
    rec.summary.height = height;
  }

  destroy() {
    this._scanAbort = true;
    this.setBackgroundPaused(false);
    this._thumbQueue = [];
    this._thumbInflight.clear();
    for (const rec of this.photos.values()) {
      if (rec.thumbUrl) URL.revokeObjectURL(rec.thumbUrl);
      if (rec.previewUrl) URL.revokeObjectURL(rec.previewUrl);
      if (rec.origUrl) URL.revokeObjectURL(rec.origUrl);
    }
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
  }

  emit(event, payload) {
    for (const fn of this.listeners.get(event) || []) fn(payload);
  }

  getCacheInfo() {
    return this.cache.getInfo();
  }

  async pickCacheFolder() {
    if (!window.showDirectoryPicker) {
      throw new Error('Cache folder picker (FSA) requires Chromium.');
    }
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    await this.cache.setCacheFolder(handle);
    const info = this.cache.getInfo();
    this.emit('Cache.changed', info);
    return info;
  }

  async resumeCacheFolder() {
    const ok = await this.cache.resumeCacheFolder();
    const info = this.cache.getInfo();
    this.emit('Cache.changed', info);
    return { ok, info };
  }

  async detachCacheFolder() {
    await this.cache.detachCacheFolder();
    const info = this.cache.getInfo();
    this.emit('Cache.changed', info);
    return info;
  }

  async clearThumbCache() {
    await this.cache.clearThumbs();
    const info = this.cache.getInfo();
    this.emit('Cache.changed', info);
    return info;
  }

  async reopenSavedFolder(savedId) {
    const handle = await this.cache.getSavedFolderHandle(savedId);
    if (!handle) throw new Error('Saved folder handle no longer available');
    return this.openFsaDirectory(handle);
  }

  async removeSavedFolder(savedId) {
    await this.cache.removeSavedFolder(savedId);
    const info = this.cache.getInfo();
    this.emit('Cache.changed', info);
    return info;
  }

  /**
   * Open a local folder via File System Access API (Chromium, read/write sidecars).
   * Accepts an optional saved FileSystemDirectoryHandle from IndexedDB for 1-click reopen.
   * Streams entries directly in small progressive batches (breadth-first, one folder at a time),
   * yielding between batches so massive folders show live progress immediately.
   */
  async openFsaDirectory(existingHandle = null) {
    let rootHandle = existingHandle;
    if (rootHandle) {
      let perm = await rootHandle.queryPermission?.({ mode: 'readwrite' });
      if (perm !== 'granted') {
        perm = await rootHandle.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied');
      }
      if (perm !== 'granted') {
        perm = await rootHandle.requestPermission?.({ mode: 'read' }).catch(() => 'denied');
      }
      if (perm !== 'granted') {
        throw new Error(`Permission denied for "${rootHandle.name}"`);
      }
    } else {
      if (!window.showDirectoryPicker) {
        throw new Error('Folder picker (FSA) is only supported on Chromium. Use "Pick Photos" or Drag & Drop instead.');
      }
      rootHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
    }

    // Ensure WASM thumbnailer plugins & their extension routes are loaded before scanning
    await this._pluginsReadyPromise;

    // Persist handle in IndexedDB so the user can reopen in 1 click next visit
    await this.cache.saveLibraryFolder(rootHandle);
    this.emit('Cache.changed', this.cache.getInfo());

    // Cancel any previous in-flight scan before starting a new one
    if (this.scanning) {
      this.cancelScan();
      await new Promise((r) => setTimeout(r, 0));
    }

    const t0 = performance.now();
    this.scanning = true;
    this._scanAbort = false;
    this.entriesScanned = 0;
    this.currentFolder = rootHandle.name;
    this.emit('Library.progress', this._status());

    const FILE_BATCH = 24;
    const queue = [{ handle: rootHandle, relPath: rootHandle.name }];

    try {
      while (queue.length > 0 && !this._scanAbort) {
        await this._waitIfPaused();
        if (this._scanAbort) break;
        const { handle: dirHandle, relPath } = queue.shift();
        this.currentFolder = relPath;
        this.emit('Library.progress', this._status());
        try {
          await this._scanSingleFolder(dirHandle, relPath, queue, FILE_BATCH, t0);
        } catch {
          /* skip unreadable subfolder without breaking the full scan */
        }
      }
      return {
        cancelled: this._scanAbort,
        photos: this.photos.size,
        folders: this.folders.size,
      };
    } finally {
      this.scanning = false;
      this.currentFolder = '';
      this.lastElapsedMs = Math.round(performance.now() - t0);
      this.emit('Library.changed', this._status());
      // Boost thumbnail workers back up now that scanning finished
      this._drainThumbQueue();
    }
  }

  async _scanSingleFolder(dirHandle, relPath, subdirQueue, batchSize, t0) {
    const folderId = shortHash(relPath);
    let sidecarText = '';
    try {
      const sh = await dirHandle.getFileHandle('.photodeck.ini');
      sidecarText = await (await sh.getFile()).text();
    } catch { /* no sidecar yet */ }
    const sidecarMap = parseSidecar(sidecarText);

    const existingFolder = this.folders.get(folderId);
    const folderRec = existingFolder || {
      id: folderId,
      name: dirHandle.name,
      path: relPath,
      dirHandle,
      sidecarText,
      photoIds: [],
      latest_mtime: 0,
    };
    folderRec.dirHandle = dirHandle;
    folderRec.sidecarText = sidecarText;
    const seenIds = new Set(folderRec.photoIds);

    const subdirs = [];
    let pendingBatch = [];
    let lastHeartbeat = performance.now();

    const flushBatch = async () => {
      if (pendingBatch.length === 0) return;
      const slice = pendingBatch;
      pendingBatch = [];
      await this._waitIfPaused();
      if (this._scanAbort) return;

      const settled = await Promise.allSettled(
        slice.map(async ([name, handle, kind]) => {
          const file = await handle.getFile();
          return { name, handle, kind, file };
        })
      );

      let addedInBatch = 0;
      for (let j = 0; j < settled.length; j++) {
        const res = settled[j];
        const [name, handle, kind] = slice[j];
        const fullPath = `${relPath}/${name}`;
        const id = shortHash(fullPath);

        if (res.status === 'rejected') {
          this._recordFailure(id, name, fullPath, res.reason?.message || 'cannot read file');
          continue;
        }
        const { file } = res.value;
        const mtime = Math.floor((file.lastModified || Date.now()) / 1000);
        folderRec.latest_mtime = Math.max(folderRec.latest_mtime, mtime);
        const meta = sidecarMap[name] || { starred: false, caption: '', ops: [] };
        const editHash = meta.ops.length
          ? shortHash(serializeFilters(meta.ops) + JSON.stringify(meta.ops))
          : 'orig';

        if (!seenIds.has(id)) {
          seenIds.add(id);
          folderRec.photoIds.push(id);
        }
        const prev = this.photos.get(id);
        if (prev?.thumbUrl) URL.revokeObjectURL(prev.thumbUrl);
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        if (prev?.origUrl) URL.revokeObjectURL(prev.origUrl);

        this.photos.set(id, {
          file,
          fileHandle: handle,
          ops: meta.ops,
          thumbUrl: null,
          previewUrl: null,
          origUrl: null,
          summary: {
            id,
            folder_id: folderId,
            filename: name,
            path: fullPath,
            kind,
            size_bytes: file.size,
            mtime,
            width: null,
            height: null,
            starred: meta.starred,
            caption: meta.caption,
            has_edits: meta.ops.length > 0,
            has_backup: false,
            edit_hash: editHash,
            date_taken: null,
          },
        });
        addedInBatch++;
      }

      if (folderRec.photoIds.length > 0) {
        this.folders.set(folderId, folderRec);
      }
      if (addedInBatch > 0) {
        this.lastElapsedMs = Math.round(performance.now() - t0);
        lastHeartbeat = performance.now();
        this.emit('Library.progress', this._status());
        // Yield so the browser paints the new batch & handles clicks immediately
        await new Promise((r) => setTimeout(r, 0));
      }
    };

    for await (const [name, handle] of dirHandle.entries()) {
      await this._waitIfPaused();
      if (this._scanAbort) return;
      this.entriesScanned++;
      if (name.startsWith('.')) continue;
      if (handle.kind === 'directory') {
        if (!/^(node_modules|\.git|target|originals)$/i.test(name)) {
          subdirs.push([name, handle]);
        }
      } else if (handle.kind === 'file') {
        const kind = classifyExt(name);
        if (kind) {
          pendingBatch.push([name, handle, kind]);
          if (pendingBatch.length >= batchSize) {
            await flushBatch();
            if (this._scanAbort) return;
          }
        }
      }
      // Keep progress visibly ticking even when scanning thousands of non-media entries
      const now = performance.now();
      if (now - lastHeartbeat >= 120) {
        lastHeartbeat = now;
        this.lastElapsedMs = Math.round(now - t0);
        this.emit('Library.progress', this._status());
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await flushBatch();

    // Queue subfolders in predictable alphabetical order (breadth-first)
    subdirs.sort((a, b) => a[0].localeCompare(b[0]));
    for (const [subName, subHandle] of subdirs) {
      subdirQueue.push({ handle: subHandle, relPath: `${relPath}/${subName}` });
    }
  }

  /** Add dropped or picked File objects in progressive batches (works on every browser & mobile). */
  async addFiles(fileList, groupName = 'Dropped Photos') {
    await this._pluginsReadyPromise;
    const t0 = performance.now();
    const files = Array.from(fileList);
    const folderId = shortHash(groupName);
    const existing = this.folders.get(folderId) || {
      id: folderId,
      name: groupName,
      path: groupName,
      dirHandle: null,
      sidecarText: '',
      photoIds: [],
      latest_mtime: 0,
    };
    const seenIds = new Set(existing.photoIds);
    const BATCH = 32;
    const progressive = files.length > BATCH;
    if (progressive) {
      this.scanning = true;
      this._scanAbort = false;
      this.currentFolder = groupName;
    }

    try {
      for (let i = 0; i < files.length; i += BATCH) {
        if (progressive && this._scanAbort) break;
        const slice = files.slice(i, i + BATCH);
        let added = 0;
        for (const file of slice) {
          const kind = classifyExt(file.name);
          if (!kind) continue;
          const rel = file.webkitRelativePath || `${groupName}/${file.name}`;
          const id = shortHash(`${rel}:${file.size}:${file.lastModified}`);
          const mtime = Math.floor((file.lastModified || Date.now()) / 1000);
          existing.latest_mtime = Math.max(existing.latest_mtime, mtime);
          if (!seenIds.has(id)) {
            seenIds.add(id);
            existing.photoIds.push(id);
          }
          this.photos.set(id, {
            file,
            fileHandle: null,
            ops: [],
            thumbUrl: null,
            previewUrl: null,
            origUrl: null,
            summary: {
              id,
              folder_id: folderId,
              filename: file.name,
              path: rel,
              kind,
              size_bytes: file.size,
              mtime,
              width: null,
              height: null,
              starred: false,
              caption: '',
              has_edits: false,
              has_backup: false,
              edit_hash: 'orig',
              date_taken: null,
            },
          });
          added++;
        }
        if (existing.photoIds.length > 0) this.folders.set(folderId, existing);
        if (progressive && added > 0) {
          this.lastElapsedMs = Math.round(performance.now() - t0);
          this.emit('Library.progress', this._status());
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    } finally {
      this.scanning = false;
      this.currentFolder = '';
      this.lastElapsedMs = Math.round(performance.now() - t0);
      this.emit('Library.changed', this._status());
    }
  }

  _status() {
    return {
      scanning: this.scanning,
      paused: this._bgPaused,
      current_folder: this.currentFolder,
      entries_scanned: this.entriesScanned,
      roots: Array.from(this.folders.values()).map((f) => f.path),
      folders_found: this.folders.size,
      photos_found: this.photos.size,
      elapsed_ms: this.lastElapsedMs,
    };
  }

  async _persistSidecar(rec) {
    const folder = this.folders.get(rec.summary.folder_id);
    if (!folder?.dirHandle) return; // read-only / dropped files stay in memory
    try {
      folder.sidecarText = updateSidecar(folder.sidecarText, rec.summary.filename, {
        starred: rec.summary.starred,
        caption: rec.summary.caption,
        ops: rec.ops,
      });
      const fh = await folder.dirHandle.getFileHandle('.photodeck.ini', { create: true });
      const w = await fh.createWritable();
      await w.write(folder.sidecarText);
      await w.close();
    } catch { /* permission declined or read-only */ }
  }

  async call(method, params = {}) {
    switch (method) {
      case 'Library.getStatus':
      case 'Library.scan':
        return this._status();

      case 'Library.getHealth':
        return this._healthReport();

      case 'Library.listFolders':
        return Array.from(this.folders.values())
          .map((f) => ({ id: f.id, name: f.name, path: f.path, photo_count: f.photoIds.length, latest_mtime: f.latest_mtime }))
          .sort((a, b) => b.latest_mtime - a.latest_mtime);

      case 'Library.listPhotos': {
        const q = (params.query || '').trim().toLowerCase();
        return Array.from(this.photos.values())
          .map((r) => r.summary)
          .filter((p) => {
            if (params.folder_id && p.folder_id !== params.folder_id) return false;
            if (params.starred_only && !p.starred) return false;
            if (params.edited_only && !p.has_edits) return false;
            if (params.videos_only && p.kind !== 'video') return false;
            if (params.raw_only && p.kind !== 'raw') return false;
            if (params.models_only && p.kind !== 'model3d') return false;
            if (q && !(p.filename.toLowerCase().includes(q) || p.caption.toLowerCase().includes(q) || p.path.toLowerCase().includes(q))) return false;
            return true;
          })
          .sort((a, b) => b.mtime - a.mtime);
      }

      case 'Library.findDuplicates': {
        const bySize = new Map();
        for (const r of this.photos.values()) {
          const arr = bySize.get(r.summary.size_bytes) || [];
          arr.push(r);
          bySize.set(r.summary.size_bytes, arr);
        }
        const byHash = new Map();
        for (const grp of bySize.values()) {
          if (grp.length < 2) continue;
          for (const r of grp) {
            try {
              const buf = await r.file.arrayBuffer();
              const digest = await crypto.subtle.digest('SHA-256', buf);
              const hex = Array.from(new Uint8Array(digest)).slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
              const arr = byHash.get(hex) || [];
              arr.push(r.summary);
              byHash.set(hex, arr);
            } catch (err) {
              this._recordFailure(r.summary.id, r.summary.filename, r.summary.path, err?.message || 'cannot read file');
            }
          }
        }
        return Array.from(byHash.entries())
          .filter(([, arr]) => arr.length > 1)
          .map(([hash, photos]) => ({ hash, size_bytes: photos[0].size_bytes, photos }));
      }

      case 'Metadata.getDetails': {
        const rec = this.photos.get(params.photo_id);
        if (!rec) throw new Error('photo not found');
        // Never block image opening with a full-res createImageBitmap decode;
        // dimensions are populated for free from the viewer <img> onload event.
        return { summary: { ...rec.summary }, edits: { ops: structuredClone(rec.ops) }, exif: {} };
      }

      case 'Metadata.setStar': {
        const rec = this.photos.get(params.photo_id);
        if (!rec) throw new Error('photo not found');
        rec.summary.starred = Boolean(params.starred);
        await this._persistSidecar(rec);
        this.emit('Photo.updated', { ...rec.summary });
        return { ...rec.summary };
      }

      case 'Metadata.setCaption': {
        const rec = this.photos.get(params.photo_id);
        if (!rec) throw new Error('photo not found');
        rec.summary.caption = params.caption || '';
        await this._persistSidecar(rec);
        this.emit('Photo.updated', { ...rec.summary });
        return { ...rec.summary };
      }

      case 'Edit.setStack': {
        const rec = this.photos.get(params.photo_id);
        if (!rec) throw new Error('photo not found');
        rec.ops = structuredClone(params.ops || []);
        rec.summary.has_edits = rec.ops.length > 0;
        rec.summary.edit_hash = rec.ops.length ? shortHash(serializeFilters(rec.ops) + JSON.stringify(rec.ops)) : 'orig';
        if (rec.thumbUrl) { URL.revokeObjectURL(rec.thumbUrl); rec.thumbUrl = null; }
        if (rec.previewUrl) { URL.revokeObjectURL(rec.previewUrl); rec.previewUrl = null; }
        await this._persistSidecar(rec);
        this.emit('Photo.updated', { ...rec.summary });
        return { ...rec.summary };
      }

      case 'Edit.revert':
        return this.call('Edit.setStack', { photo_id: params.photo_id, ops: [] });

      case 'Edit.batchApply': {
        const out = [];
        for (const pid of params.photo_ids || []) {
          const rec = this.photos.get(pid);
          if (!rec) continue;
          const nextOps = params.replace ? structuredClone(params.ops) : [...rec.ops, ...params.ops];
          out.push(await this.call('Edit.setStack', { photo_id: pid, ops: nextOps }));
        }
        return out;
      }

      case 'Export.toFolder': {
        // In browser Full-Web mode, download the rendered photo(s) directly (per-file isolated)
        const fmtMime = params.format === 'png' ? 'image/png' : params.format === 'webp' ? 'image/webp' : 'image/jpeg';
        const ext = params.format === 'png' ? 'png' : params.format === 'webp' ? 'webp' : 'jpg';
        const files = [];
        const errors = [];
        for (const pid of params.photo_ids || []) {
          const rec = this.photos.get(pid);
          if (!rec) continue;
          try {
            const isPassthrough = rec.summary.kind === 'video' || rec.summary.kind === 'model3d';
            const blob = isPassthrough
              ? rec.file
              : await renderPhotoBlob(rec.file, rec.ops, params.max_dim || 0, (params.quality || 92) / 100, fmtMime);
            const a = document.createElement('a');
            const url = URL.createObjectURL(blob);
            const stem = rec.summary.filename.replace(/\.[^.]+$/, '');
            const outName = isPassthrough ? rec.summary.filename : `${stem}_edited.${ext}`;
            a.href = url;
            a.download = outName;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            files.push(outName);
          } catch (err) {
            const msg = `${rec.summary.filename}: ${err?.message || 'cannot read'}`;
            errors.push(msg);
            this._recordFailure(rec.summary.id, rec.summary.filename, rec.summary.path, err?.message || 'export failed');
          }
        }
        return { exported: files.length, failed: errors.length, dest_dir: 'Browser Downloads', files, errors };
      }

      default:
        throw new Error(`${method} requires photodeck-headless server mode`);
    }
  }

  async getThumbUrl(photo) {
    const rec = this.photos.get(photo.id);
    if (!rec) return UNREADABLE_SVG_URL;
    if (rec.thumbUrl) return rec.thumbUrl;
    if (rec.summary.kind === 'video') {
      rec.thumbUrl = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><rect width="320" height="240" fill="#181c24"/><polygon points="130,85 130,155 200,120" fill="#00C9A7"/></svg>');
      this._recordOk(photo.id);
      return rec.thumbUrl;
    }
    if (rec.summary.kind === 'model3d' && !thumbPlugins.hasEnabledPluginFor(rec.summary.filename)) {
      const ext = (rec.summary.filename.split('.').pop() || '3D').toLowerCase();
      rec.thumbUrl = model3dPlaceholderSvg(ext);
      this._recordOk(photo.id);
      return rec.thumbUrl;
    }

    const inflightKey = `${photo.id}:${rec.summary.edit_hash}`;
    const existing = this._thumbInflight.get(inflightKey);
    if (existing) {
      // Promote already-queued item to top of LIFO stack when scrolled back into view
      const qIdx = this._thumbQueue.findIndex((j) => j.inflightKey === inflightKey);
      if (qIdx >= 0 && qIdx < this._thumbQueue.length - 1) {
        const [item] = this._thumbQueue.splice(qIdx, 1);
        this._thumbQueue.push(item);
      }
      return existing;
    }

    const promise = new Promise((resolve) => {
      this._thumbQueue.push({ photo, rec, inflightKey, resolve });
      this._drainThumbQueue();
    });
    this._thumbInflight.set(inflightKey, promise);
    return promise;
  }

  _drainThumbQueue() {
    if (this._bgPaused) return;
    const limit = this.scanning ? 1 : this._thumbConcurrency;
    while (!this._bgPaused && this._thumbActive < limit && this._thumbQueue.length > 0) {
      // LIFO prioritizes the tiles most recently scrolled into view
      const job = this._thumbQueue.pop();
      if (!job) break;
      this._thumbActive++;
      (async () => {
        try {
          if (job.rec.thumbUrl) {
            job.resolve(job.rec.thumbUrl);
            return;
          }
          const cacheKey = this._thumbCacheKeyFor(job.rec);
          const cachedBlob = await this.cache.getThumbBlob(cacheKey);
          if (cachedBlob) {
            job.rec.thumbUrl = URL.createObjectURL(cachedBlob);
            this._recordOk(job.photo.id);
            job.resolve(job.rec.thumbUrl);
            return;
          }
          const isPlugin = job.rec.summary.kind === 'plugin' || thumbPlugins.hasEnabledPluginFor(job.rec.summary.filename);
          const fmt = isPlugin ? 'image/png' : 'image/jpeg';
          const blob = await renderPhotoBlob(job.rec.file, job.rec.ops, 360, 0.85, fmt);
          job.rec.thumbUrl = URL.createObjectURL(blob);
          this._recordOk(job.photo.id);
          job.resolve(job.rec.thumbUrl);
          // Persist thumbnail asynchronously without blocking paint
          this.cache.putThumbBlob(cacheKey, blob).catch(() => {});
        } catch (err) {
          this._recordFailure(job.photo.id, job.rec.summary.filename, job.rec.summary.path, err?.message || 'cannot decode image');
          job.rec.thumbUrl = UNREADABLE_SVG_URL;
          job.resolve(job.rec.thumbUrl);
        } finally {
          this._thumbInflight.delete(job.inflightKey);
          this._thumbActive--;
          if (!this._bgPaused && this._thumbQueue.length > 0) {
            setTimeout(() => this._drainThumbQueue(), 0);
          }
        }
      })();
    }
  }

  async getPreviewUrl(photo, original = false) {
    const rec = this.photos.get(photo.id);
    if (!rec) throw new Error('photo not found');
    try {
      if (rec.summary.kind === 'plugin') {
        if (original) {
          if (!rec.origUrl) {
            const blob = await renderPhotoBlob(rec.file, [], 1024, 0.92, 'image/png');
            rec.origUrl = URL.createObjectURL(blob);
          }
          this._recordOk(photo.id);
          return rec.origUrl;
        }
        if (!rec.previewUrl) {
          const blob = await renderPhotoBlob(rec.file, rec.ops, 1024, 0.92, 'image/png');
          rec.previewUrl = URL.createObjectURL(blob);
        }
        this._recordOk(photo.id);
        return rec.previewUrl;
      }
      if (original || !rec.ops.length) {
        // Return Blob URL immediately (0ms); let <img> decode natively and report @error if corrupt
        if (!rec.origUrl) rec.origUrl = URL.createObjectURL(rec.file);
        this._recordOk(photo.id);
        return rec.origUrl;
      }
      if (!rec.previewUrl) {
        const blob = await renderPhotoBlob(rec.file, rec.ops, 1600, 0.9);
        rec.previewUrl = URL.createObjectURL(blob);
      }
      this._recordOk(photo.id);
      return rec.previewUrl;
    } catch (err) {
      this._recordFailure(photo.id, rec.summary.filename, rec.summary.path, err?.message || 'cannot decode image');
      throw new Error(`Cannot read file (${err?.message || 'corrupted or unsupported format'})`);
    }
  }

  getFile(photo) {
    return this.photos.get(photo?.id)?.file || null;
  }

  getMediaUrl(photo) {
    const rec = this.photos.get(photo.id);
    if (!rec) return '';
    if (!rec.origUrl) rec.origUrl = URL.createObjectURL(rec.file);
    return rec.origUrl;
  }

  async getHistogram(photo) {
    const rec = this.photos.get(photo.id);
    if (!rec || rec.summary.kind === 'video' || rec.summary.kind === 'model3d') return null;
    try {
      const needsRender = rec.summary.kind === 'plugin' || rec.ops.length > 0;
      const blob = needsRender ? await renderPhotoBlob(rec.file, rec.ops, 360, 0.85, 'image/png') : rec.file;
      return await computeHistogramFromBlob(blob);
    } catch {
      return null;
    }
  }
}

/** Standalone client-side local backend. */
export async function createDefaultBackend() {
  return new WebLocalBackend();
}
