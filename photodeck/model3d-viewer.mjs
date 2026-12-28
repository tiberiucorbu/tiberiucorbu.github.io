/**
 * Lazy-loaded interactive 3D STL & OpenSCAD viewer for PhotoDeck (<pd-model3d-viewer>).
 * Loaded on demand only when viewing a .stl or .scad asset (0 KB cost for normal photo browsing).
 */

import { LitElement, html, css } from 'lit';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader';

let scadWorker = null;
const pendingScad = new Map();

function renderScadInWorker(code, filename) {
  if (!scadWorker) {
    scadWorker = new Worker('/website-commons/js/scad-worker.js', { type: 'module' });
    scadWorker.onmessage = (e) => {
      const { id, stlData, error } = e.data || {};
      const cb = pendingScad.get(id);
      if (!cb) return;
      pendingScad.delete(id);
      if (error) cb.reject(new Error(error));
      else cb.resolve(stlData instanceof Uint8Array ? stlData : new Uint8Array(stlData));
    };
    scadWorker.onerror = (err) => {
      for (const cb of pendingScad.values()) cb.reject(new Error(err.message || 'OpenSCAD worker crashed'));
      pendingScad.clear();
      scadWorker.terminate();
      scadWorker = null;
    };
  }
  const id = Math.random().toString(36).slice(2, 10);
  return new Promise((resolve, reject) => {
    pendingScad.set(id, { resolve, reject });
    scadWorker.postMessage({ id, code, src: filename });
  });
}

/**
 * Parse top-level OpenSCAD customizer parameters:
 *   name = value; // optional description [min:max:step] or [opt1, opt2]
 */
export function parseScadParameters(code) {
  const params = [];
  const lines = String(code || '').split('\n');
  const paramRegex = /^([a-zA-Z0-9_$]+)\s*=\s*([^;]+);(?:\s*\/\/\s*(.*))?$/;

  for (let rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('/*')) continue;
    const match = line.match(paramRegex);
    if (!match) continue;

    const name = match[1];
    const valueRaw = match[2].trim();
    const metadata = (match[3] || '').trim();

    // Skip complex expressions / arrays / function calls
    if (/[()\[\]{}]/.test(valueRaw)) continue;

    let value = valueRaw;
    let type = 'string';
    if (valueRaw === 'true' || valueRaw === 'false') {
      value = valueRaw === 'true';
      type = 'boolean';
    } else if (/^-?\d+(\.\d+)?$/.test(valueRaw)) {
      value = parseFloat(valueRaw);
      type = 'number';
    } else if (/^".*"$/.test(valueRaw)) {
      value = valueRaw.slice(1, -1);
      type = 'quoted';
    } else {
      continue;
    }

    const param = { name, value, type, original: valueRaw, metadata };
    const rangeMatch = metadata.match(/\[([^\]]+)\]/);
    if (rangeMatch) {
      const inner = rangeMatch[1];
      if (inner.includes(':')) {
        const parts = inner.split(':').map((s) => parseFloat(s.trim()));
        if (parts.length >= 2 && parts.every((n) => !Number.isNaN(n))) {
          param.min = parts[0];
          param.max = parts.length === 3 ? parts[2] : parts[1];
          if (parts.length === 3) param.step = parts[1];
        }
      } else if (inner.includes(',')) {
        param.options = inner.split(',').map((s) => s.trim());
        param.type = 'select';
      }
    }
    params.push(param);
  }
  return params;
}

export function updateScadParameters(code, paramValues, parameters = []) {
  const typeByName = new Map(parameters.map((p) => [p.name, p.type]));
  let updated = String(code || '');
  for (const [name, val] of Object.entries(paramValues || {})) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`^(\\s*${escaped}\\s*=\\s*)[^;]+(;.*)$`, 'm');
    const serialized = typeByName.get(name) === 'quoted' ? JSON.stringify(String(val)) : String(val);
    updated = updated.replace(regex, `$1${serialized}$2`);
  }
  return updated;
}

function createMaterial(mode) {
  switch (mode) {
    case 'wireframe':
      return new THREE.MeshStandardMaterial({
        color: 0x00c9a7,
        wireframe: true,
        roughness: 0.4,
        metalness: 0.2,
      });
    case 'clay':
      return new THREE.MeshStandardMaterial({
        color: 0xd9cfc1,
        roughness: 0.85,
        metalness: 0.04,
      });
    case 'metal':
      return new THREE.MeshStandardMaterial({
        color: 0x9eb2c4,
        roughness: 0.26,
        metalness: 0.78,
      });
    case 'studio':
    default:
      return new THREE.MeshStandardMaterial({
        color: 0x2ec4b6,
        roughness: 0.42,
        metalness: 0.14,
      });
  }
}

export class PdModel3dViewer extends LitElement {
  static properties = {
    file: { type: Object },
    materialMode: { type: String },
    showGrid: { type: Boolean },
    autoRotate: { type: Boolean },
    _loadingText: { state: true },
    _error: { state: true },
  };

  static styles = css`
    :host {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: radial-gradient(circle at 50% 42%, #1d2430 0%, #0d1016 100%);
      user-select: none;
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
      outline: none;
    }
    .overlay {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      background: rgba(11, 14, 19, 0.72);
      color: #e6edf3;
      font: 500 13px/1.4 system-ui, sans-serif;
      backdrop-filter: blur(4px);
      z-index: 5;
      padding: 20px;
      text-align: center;
    }
    .overlay.error {
      color: #ff8b8b;
    }
    .hint {
      position: absolute;
      left: 12px;
      bottom: 10px;
      padding: 4px 9px;
      border-radius: 999px;
      background: rgba(10, 13, 18, 0.65);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #9ba7b4;
      font: 500 11px/1.2 system-ui, sans-serif;
      pointer-events: none;
    }
  `;

  constructor() {
    super();
    this.file = null;
    this.materialMode = 'studio';
    this.showGrid = true;
    this.autoRotate = false;
    this._loadingText = '';
    this._error = '';
    this._loadSeq = 0;
    this._stlBytes = null;
    this._raf = 0;
    this._radius = 30;
    this._centerY = 15;
  }

  firstUpdated() {
    this._initThree();
    if (this.file) this._loadFile(this.file);
  }

  updated(changed) {
    if (changed.has('file') && this.renderer) {
      this._loadFile(this.file);
    }
    if (changed.has('materialMode') && this._mesh) {
      const old = this._mesh.material;
      this._mesh.material = createMaterial(this.materialMode);
      old?.dispose?.();
    }
    if (changed.has('showGrid') && this._grid) {
      this._grid.visible = Boolean(this.showGrid);
    }
    if (changed.has('autoRotate') && this._controls) {
      this._controls.autoRotate = Boolean(this.autoRotate);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    ++this._loadSeq;
    cancelAnimationFrame(this._raf);
    this._resizeObs?.disconnect();
    this._disposeMesh();
    this._controls?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this._controls = null;
  }

  _initThree() {
    const canvas = this.renderRoot.querySelector('canvas');
    if (!canvas) return;

    this.scene = new THREE.Scene();
    const w = Math.max(1, this.clientWidth);
    const h = Math.max(1, this.clientHeight);
    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 10000);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this._controls = new OrbitControls(this.camera, canvas);
    this._controls.enableDamping = true;
    this._controls.dampingFactor = 0.08;
    this._controls.autoRotate = Boolean(this.autoRotate);
    this._controls.autoRotateSpeed = 1.8;

    const hemi = new THREE.HemisphereLight(0xf0f6ff, 0x222938, 0.9);
    hemi.position.set(0, 100, 0);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(80, 120, 90);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x88b8ff, 0.55);
    fill.position.set(-90, 40, -60);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0x00c9a7, 0.35);
    rim.position.set(0, -60, -90);
    this.scene.add(rim);

    this._grid = new THREE.GridHelper(200, 20, 0x3b485a, 0x222a36);
    this._grid.visible = Boolean(this.showGrid);
    this.scene.add(this._grid);

    const loop = () => {
      this._raf = requestAnimationFrame(loop);
      this._controls?.update();
      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
    };
    loop();

    this._resizeObs = new ResizeObserver(() => {
      if (!this.renderer || !this.camera) return;
      const rw = Math.max(1, this.clientWidth);
      const rh = Math.max(1, this.clientHeight);
      this.renderer.setSize(rw, rh, false);
      this.camera.aspect = rw / rh;
      this.camera.updateProjectionMatrix();
    });
    this._resizeObs.observe(this);
  }

  _disposeMesh() {
    if (!this._mesh) return;
    this.scene?.remove(this._mesh);
    this._mesh.geometry?.dispose?.();
    this._mesh.material?.dispose?.();
    this._mesh = null;
  }

  _emitStats(stats) {
    this.dispatchEvent(new CustomEvent('model-stats', { detail: stats, bubbles: true, composed: true }));
  }

  async _loadFile(file) {
    const seq = ++this._loadSeq;
    this._error = '';
    this._stlBytes = null;
    this._disposeMesh();
    if (!file) return;

    const lower = (file.name || '').toLowerCase();
    if (lower.endsWith('.scad')) {
      this._loadingText = `Reading ${file.name}…`;
      try {
        const code = await file.text();
        if (seq !== this._loadSeq) return;
        const parameters = parseScadParameters(code);
        this.dispatchEvent(new CustomEvent('scad-loaded', {
          detail: { code, parameters, filename: file.name },
          bubbles: true,
          composed: true,
        }));
        await this.renderScadCode(code, file.name, seq);
      } catch (err) {
        if (seq !== this._loadSeq) return;
        this._loadingText = '';
        this._error = err?.message || 'Failed to read OpenSCAD file';
        this._emitStats({ format: 'SCAD', error: this._error, hasStl: false });
      }
      return;
    }

    this._loadingText = `Loading ${file.name}…`;
    try {
      const buf = await file.arrayBuffer();
      if (seq !== this._loadSeq) return;
      const bytes = new Uint8Array(buf);
      this._stlBytes = bytes;
      this._loadStlBytes(bytes, 'STL');
      this._loadingText = '';
    } catch (err) {
      if (seq !== this._loadSeq) return;
      this._loadingText = '';
      this._error = err?.message || 'Could not parse STL mesh';
      this._emitStats({ format: 'STL', error: this._error, hasStl: false });
    }
  }

  async renderScadCode(code, filename = this.file?.name || 'model.scad', expectedSeq = null) {
    const seq = expectedSeq ?? ++this._loadSeq;
    this._error = '';
    this._loadingText = 'Compiling OpenSCAD via WASM…';
    this._emitStats({ format: 'SCAD', loading: true, hasStl: Boolean(this._stlBytes) });
    try {
      const stlBytes = await renderScadInWorker(code, filename);
      if (seq !== this._loadSeq) return null;
      this._stlBytes = stlBytes;
      this._loadStlBytes(stlBytes, 'SCAD');
      this._loadingText = '';
      return stlBytes;
    } catch (err) {
      if (seq !== this._loadSeq) return null;
      this._loadingText = '';
      this._error = err?.message || 'OpenSCAD compile failed';
      this._emitStats({ format: 'SCAD', error: this._error, hasStl: Boolean(this._stlBytes) });
      return null;
    }
  }

  _loadStlBytes(bytes, format = 'STL') {
    this._disposeMesh();
    const loader = new STLLoader();
    const arrayBuf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const geometry = loader.parse(arrayBuf);
    if (!geometry.attributes.normal) geometry.computeVertexNormals();

    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    // Rotate Z-up CAD models (STL/OpenSCAD convention) into Three.js Y-up space
    geometry.translate(-center.x, -center.y, -box.min.z);
    geometry.rotateX(-Math.PI / 2);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const sphere = geometry.boundingSphere;
    const radius = Math.max(sphere?.radius || 10, 0.5);
    this._radius = radius;
    this._centerY = (geometry.boundingBox.max.y - geometry.boundingBox.min.y) * 0.5;

    // Resize build-plate grid cleanly around the object
    if (this._grid) {
      this.scene.remove(this._grid);
      this._grid.geometry?.dispose?.();
      this._grid.material?.dispose?.();
    }
    const gridSize = Math.max(40, Math.ceil((radius * 3.5) / 10) * 10);
    this._grid = new THREE.GridHelper(gridSize, 20, 0x3b485a, 0x222a36);
    this._grid.visible = Boolean(this.showGrid);
    this.scene.add(this._grid);

    const material = createMaterial(this.materialMode);
    this._mesh = new THREE.Mesh(geometry, material);
    this.scene.add(this._mesh);

    this.resetCamera();

    const posCount = geometry.attributes.position?.count || 0;
    const triangles = geometry.index ? Math.round(geometry.index.count / 3) : Math.round(posCount / 3);
    this._emitStats({
      format,
      triangles,
      vertices: posCount,
      sizeX: Number(size.x.toFixed(2)),
      sizeY: Number(size.y.toFixed(2)),
      sizeZ: Number(size.z.toFixed(2)),
      hasStl: true,
      loading: false,
      error: '',
    });
  }

  resetCamera() {
    if (!this.camera || !this._controls) return;
    const r = this._radius || 30;
    this.camera.near = Math.max(0.01, r / 500);
    this.camera.far = Math.max(1000, r * 100);
    this.camera.position.set(r * 1.65, this._centerY + r * 1.1, r * 1.85);
    this._controls.target.set(0, this._centerY, 0);
    this.camera.updateProjectionMatrix();
    this._controls.update();
  }

  getStlBytes() {
    return this._stlBytes;
  }

  async captureSnapshotBlob() {
    const canvas = this.renderRoot.querySelector('canvas');
    if (!canvas || !this.renderer || !this.scene || !this.camera) return null;
    this.renderer.render(this.scene, this.camera);
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  }

  render() {
    return html`
      <canvas></canvas>
      ${this._loadingText ? html`<div class="overlay">⏳ ${this._loadingText}</div>` : ''}
      ${this._error ? html`<div class="overlay error">⚠️ ${this._error}</div>` : ''}
      <div class="hint">Drag: orbit · Scroll: zoom · Right-drag: pan</div>
    `;
  }
}

if (!customElements.get('pd-model3d-viewer')) {
  customElements.define('pd-model3d-viewer', PdModel3dViewer);
}
