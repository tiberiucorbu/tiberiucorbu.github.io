// Persistent client-side cache & saved-folder manager for Full-Web PhotoDeck.
// Uses IndexedDB to persist:
//   1. Saved FSA library folder handles (1-click reopen across reloads)
//   2. Optional second FSA "Cache Folder" handle (stores thumbnails as real files on disk, no quota cap)
//   3. Built-in IndexedDB thumbnail cache (automatic fallback with LRU eviction)

const DB_NAME = 'photodeck-web-cache';
const DB_VERSION = 1;
const STORE_HANDLES = 'handles';
const STORE_THUMBS = 'thumbs';
const MAX_IDB_THUMBS = 2500;
const PRUNE_BATCH = 400;
const MAX_RECENT_FOLDERS = 8;

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_HANDLES)) {
          db.createObjectStore(STORE_HANDLES, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_THUMBS)) {
          const st = db.createObjectStore(STORE_THUMBS, { keyPath: 'key' });
          st.createIndex('by_used', 'lastUsed');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet(db, store, key) {
  if (!db) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbPut(db, store, value) {
  if (!db) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbDelete(db, store, key) {
  if (!db) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbCount(db, store) {
  if (!db) return Promise.resolve(0);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

function idbClear(db, store) {
  if (!db) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbPruneOldest(db, maxEntries, deleteCount) {
  if (!db) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_THUMBS, 'readwrite');
      const store = tx.objectStore(STORE_THUMBS);
      const countReq = store.count();
      countReq.onsuccess = () => {
        if ((countReq.result || 0) <= maxEntries) return;
        let removed = 0;
        const idx = store.index('by_used');
        const curReq = idx.openCursor();
        curReq.onsuccess = () => {
          const cursor = curReq.result;
          if (!cursor || removed >= deleteCount) return;
          cursor.delete();
          removed++;
          cursor.continue();
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function makeThumbCacheKey(photo) {
  const safeHash = String(photo.edit_hash || 'orig').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${photo.id}_${safeHash}_${photo.mtime || 0}_${photo.size_bytes || 0}`;
}

export class WebCacheManager {
  constructor() {
    this.db = null;
    this.ready = false;
    this.savedFolders = [];     // [{ id, name, handle, savedAt }]
    this.savedCacheRoot = null; // { name, handle, savedAt } | null
    this.cacheDirHandle = null; // active writable FSA cache directory handle
    this.cacheNeedsPermission = false;
    this.idbThumbCount = 0;
    this.sessionDiskHits = 0;
    this._thumbsRootHandle = null;
    this._bucketHandles = new Map();
    this._writesSincePrune = 0;
    this._initPromise = null;
  }

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      this.db = await openDb();
      if (this.db) {
        const recents = await idbGet(this.db, STORE_HANDLES, 'recentFolders');
        if (Array.isArray(recents?.items)) {
          this.savedFolders = recents.items.filter((x) => x?.handle && x?.name);
        }
        const cacheRec = await idbGet(this.db, STORE_HANDLES, 'cacheRoot');
        if (cacheRec?.handle) {
          this.savedCacheRoot = { name: cacheRec.name, handle: cacheRec.handle, savedAt: cacheRec.savedAt };
          try {
            const perm = await cacheRec.handle.queryPermission?.({ mode: 'readwrite' });
            if (perm === 'granted') {
              this.cacheDirHandle = cacheRec.handle;
              this.cacheNeedsPermission = false;
            } else {
              this.cacheNeedsPermission = true;
            }
          } catch {
            this.cacheNeedsPermission = true;
          }
        }
        this.idbThumbCount = await idbCount(this.db, STORE_THUMBS);
      }
      this.ready = true;
      return this.getInfo();
    })();
    return this._initPromise;
  }

  getInfo() {
    return {
      idbAvailable: Boolean(this.db),
      mode: this.cacheDirHandle ? 'fsa-folder' : this.db ? 'indexeddb' : 'memory',
      cacheFolderName: this.cacheDirHandle?.name || this.savedCacheRoot?.name || '',
      cacheNeedsPermission: this.cacheNeedsPermission,
      idbThumbCount: this.idbThumbCount,
      sessionDiskHits: this.sessionDiskHits,
      savedFolders: this.savedFolders.map((f) => ({ id: f.id, name: f.name, savedAt: f.savedAt })),
    };
  }

  async saveLibraryFolder(dirHandle) {
    await this.init();
    if (!this.db || !dirHandle) return;
    const filtered = [];
    for (const item of this.savedFolders) {
      let same = false;
      try {
        same = Boolean(await item.handle?.isSameEntry?.(dirHandle));
      } catch {
        same = item.name === dirHandle.name;
      }
      if (!same) filtered.push(item);
    }
    const id = `${dirHandle.name}_${Date.now().toString(36)}`;
    this.savedFolders = [
      { id, name: dirHandle.name, handle: dirHandle, savedAt: Date.now() },
      ...filtered,
    ].slice(0, MAX_RECENT_FOLDERS);
    await idbPut(this.db, STORE_HANDLES, { key: 'recentFolders', items: this.savedFolders });
  }

  async getSavedFolderHandle(id) {
    await this.init();
    return this.savedFolders.find((f) => f.id === id)?.handle || null;
  }

  async removeSavedFolder(id) {
    await this.init();
    this.savedFolders = this.savedFolders.filter((f) => f.id !== id);
    if (this.db) {
      await idbPut(this.db, STORE_HANDLES, { key: 'recentFolders', items: this.savedFolders });
    }
  }

  async setCacheFolder(dirHandle) {
    await this.init();
    if (!dirHandle) return;
    this.cacheDirHandle = dirHandle;
    this.cacheNeedsPermission = false;
    this._thumbsRootHandle = null;
    this._bucketHandles.clear();
    this.savedCacheRoot = { name: dirHandle.name, handle: dirHandle, savedAt: Date.now() };
    if (this.db) {
      await idbPut(this.db, STORE_HANDLES, {
        key: 'cacheRoot',
        name: dirHandle.name,
        handle: dirHandle,
        savedAt: this.savedCacheRoot.savedAt,
      });
    }
  }

  async resumeCacheFolder() {
    await this.init();
    if (!this.savedCacheRoot?.handle) return false;
    try {
      let perm = await this.savedCacheRoot.handle.queryPermission?.({ mode: 'readwrite' });
      if (perm !== 'granted') {
        perm = await this.savedCacheRoot.handle.requestPermission?.({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        this.cacheDirHandle = this.savedCacheRoot.handle;
        this.cacheNeedsPermission = false;
        this._thumbsRootHandle = null;
        this._bucketHandles.clear();
        return true;
      }
    } catch { /* user declined */ }
    return false;
  }

  async detachCacheFolder() {
    await this.init();
    this.cacheDirHandle = null;
    this.savedCacheRoot = null;
    this.cacheNeedsPermission = false;
    this._thumbsRootHandle = null;
    this._bucketHandles.clear();
    if (this.db) await idbDelete(this.db, STORE_HANDLES, 'cacheRoot');
  }

  async _getBucketDir(bucket, create) {
    if (!this.cacheDirHandle) return null;
    const cached = this._bucketHandles.get(bucket);
    if (cached) return cached;
    try {
      if (!this._thumbsRootHandle) {
        this._thumbsRootHandle = await this.cacheDirHandle.getDirectoryHandle('thumbs', { create });
      }
      const sub = await this._thumbsRootHandle.getDirectoryHandle(bucket, { create });
      this._bucketHandles.set(bucket, sub);
      return sub;
    } catch {
      return null;
    }
  }

  async getThumbBlob(cacheKey) {
    await this.init();
    // 1. Optional second FSA Cache Folder (zero quota limit, real disk files)
    if (this.cacheDirHandle) {
      const bucket = cacheKey.slice(0, 1).toLowerCase() || '0';
      const dir = await this._getBucketDir(bucket, false);
      if (dir) {
        try {
          const fh = await dir.getFileHandle(`${cacheKey}.jpg`);
          const file = await fh.getFile();
          if (file && file.size > 0) {
            this.sessionDiskHits++;
            return file;
          }
        } catch { /* cache miss */ }
      }
    }
    // 2. Built-in IndexedDB thumbnail cache
    if (this.db) {
      const rec = await idbGet(this.db, STORE_THUMBS, cacheKey);
      if (rec?.blob) {
        this.sessionDiskHits++;
        return rec.blob;
      }
    }
    return null;
  }

  async putThumbBlob(cacheKey, blob) {
    if (!blob) return;
    await this.init();
    // Prefer dedicated FSA Cache Folder when attached so we don't consume browser IDB quota
    if (this.cacheDirHandle) {
      const bucket = cacheKey.slice(0, 1).toLowerCase() || '0';
      const dir = await this._getBucketDir(bucket, true);
      if (dir) {
        try {
          const fh = await dir.getFileHandle(`${cacheKey}.jpg`, { create: true });
          const w = await fh.createWritable();
          await w.write(blob);
          await w.close();
          return;
        } catch { /* fall through to IndexedDB if folder became read-only */ }
      }
    }
    if (this.db) {
      const ok = await idbPut(this.db, STORE_THUMBS, {
        key: cacheKey,
        blob,
        lastUsed: Date.now(),
      });
      if (ok) {
        this.idbThumbCount++;
        this._writesSincePrune++;
        if (this._writesSincePrune >= 50) {
          this._writesSincePrune = 0;
          await idbPruneOldest(this.db, MAX_IDB_THUMBS, PRUNE_BATCH);
          this.idbThumbCount = await idbCount(this.db, STORE_THUMBS);
        }
      }
    }
  }

  async clearThumbs() {
    await this.init();
    if (this.db) {
      await idbClear(this.db, STORE_THUMBS);
      this.idbThumbCount = 0;
    }
    if (this.cacheDirHandle) {
      try {
        await this.cacheDirHandle.removeEntry('thumbs', { recursive: true });
        this._thumbsRootHandle = null;
        this._bucketHandles.clear();
      } catch { /* ignore if thumbs/ does not exist */ }
    }
    this.sessionDiskHits = 0;
  }

  async getPluginConfigState() {
    await this.init();
    if (!this.db) return { overrides: {}, customPlugins: [] };
    const ovRec = await idbGet(this.db, STORE_HANDLES, 'wasmPluginOverrides');
    const customRec = await idbGet(this.db, STORE_HANDLES, 'customWasmPlugins');
    return {
      overrides: (ovRec && typeof ovRec.overrides === 'object') ? ovRec.overrides : {},
      customPlugins: Array.isArray(customRec?.items) ? customRec.items : [],
    };
  }

  async savePluginOverrides(overrides) {
    await this.init();
    if (!this.db) return;
    await idbPut(this.db, STORE_HANDLES, { key: 'wasmPluginOverrides', overrides: overrides || {} });
  }

  async saveCustomPlugins(items) {
    await this.init();
    if (!this.db) return;
    await idbPut(this.db, STORE_HANDLES, { key: 'customWasmPlugins', items: items || [] });
  }
}
