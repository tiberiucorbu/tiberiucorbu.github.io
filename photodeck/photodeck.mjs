import { LitElement, html, css } from 'lit';
import { createDefaultBackend, WebLocalBackend } from './transport.mjs';

export class TcPhotoDeck extends LitElement {
  static properties = {
    mode: { type: String },            // 'library' | 'editor'
    backendMode: { type: String },     // 'web'
    backendLabel: { type: String },
    statusText: { type: String },
    scanning: { type: Boolean },
    scanProgressText: { type: String },
    cacheInfo: { type: Object },
    wasmPlugins: { type: Array },
    roots: { type: Array },
    folders: { type: Array },
    photos: { type: Array },
    activeFolderId: { type: String },
    query: { type: String },
    starredOnly: { type: Boolean },
    editedOnly: { type: Boolean },
    videosOnly: { type: Boolean },
    rawOnly: { type: Boolean },
    modelsOnly: { type: Boolean },
    duplicatesMode: { type: Boolean },
    duplicates: { type: Array },
    selectedId: { type: String },
    heldIds: { type: Object },         // Set<string> (replace ref on change)
    thumbSize: { type: Number },
    dragOver: { type: Boolean },
    sidebarOpen: { type: Boolean },
    // Editor state
    currentPhoto: { type: Object },
    currentExif: { type: Object },
    currentOps: { type: Array },
    activeTab: { type: String },       // 'basic' | 'tuning' | 'effects'
    compareMode: { type: String },     // 'none' | 'original' | 'aa' | 'ab'
    zoom1to1: { type: Boolean },
    cropMode: { type: Boolean },
    cropRatio: { type: Number },
    cropRect: { type: Object },
    previewUrl: { type: String },
    compareLeftUrl: { type: String },
    compareRightUrl: { type: String },
    compareLeftLabel: { type: String },
    compareRightLabel: { type: String },
    // Modals
    modal: { type: String },           // '' | 'plugins' | 'export'
    exportTargetIds: { type: Array },
    toastMsg: { type: String },
    healthReport: { type: Object },
    healthDismissed: { type: Boolean },
    healthExpanded: { type: Boolean },
    previewError: { type: String },
    mobileInspectorOpen: { type: Boolean },
    scrubPreview: { type: Object },
    canvasTool: { type: String },     // '' | 'retouch' | 'redeye' | 'focal'
    retouchRadius: { type: Number },
    redeyeRadius: { type: Number },
    textDraft: { type: String },
    textX: { type: Number },
    textY: { type: Number },
    textSize: { type: Number },
    textColor: { type: String },
    // 3D STL / OpenSCAD viewer state
    model3dReady: { type: Boolean },
    model3dMaterial: { type: String },
    model3dGrid: { type: Boolean },
    model3dAutoRotate: { type: Boolean },
    model3dStats: { type: Object },
    scadCode: { type: String },
    scadParams: { type: Array },
    scadParamValues: { type: Object },
    scadShowCode: { type: Boolean },
    // Virtual grid window
    _vStartRow: { type: Number, state: true },
    _vEndRow: { type: Number, state: true },
    _vCols: { type: Number, state: true },
    _vCardW: { type: Number, state: true },
    _vCardH: { type: Number, state: true },
    _vTotalH: { type: Number, state: true },
  };

  static styles = css`
    :host {
      --pd-bg: var(--tc-bg, #0d1016);
      --pd-surface: var(--tc-bg-surface, #141923);
      --pd-elevated: var(--tc-bg-elevated, #1c2331);
      --pd-glass: rgba(20, 25, 35, 0.82);
      --pd-text: var(--tc-text, #e6edf3);
      --pd-text-strong: var(--tc-text-strong, #ffffff);
      --pd-muted: var(--tc-text-muted, #8b949e);
      --pd-border: var(--tc-border, #252e3f);
      --pd-accent: #00c9a7;
      --pd-accent-dim: rgba(0, 201, 167, 0.16);
      --pd-star: #f5b942;
      --pd-danger: var(--tc-danger, #ff5470);
      --pd-radius: 10px;
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      min-height: 0;
      background: var(--pd-bg);
      color: var(--pd-text);
      font-family: var(--tc-font-body, 'Inter', system-ui, -apple-system, sans-serif);
      font-size: 13px;
      position: relative;
      overflow: hidden;
      user-select: none;
    }

    :host([data-light]) {
      --pd-glass: rgba(255, 255, 255, 0.88);
    }

    * { box-sizing: border-box; }

    /* Top Bar */
    .topbar {
      height: 54px;
      padding: 0 14px;
      background: var(--pd-surface);
      border-bottom: 1px solid var(--pd-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-shrink: 0;
      z-index: 10;
    }

    .row { display: flex; align-items: center; gap: 8px; min-width: 0; }

    .brand {
      display: flex;
      align-items: center;
      gap: 9px;
      font-weight: 700;
      font-size: 14.5px;
      letter-spacing: -0.01em;
      color: var(--pd-text-strong);
      white-space: nowrap;
    }

    .brand-mark {
      width: 24px;
      height: 24px;
      border-radius: 7px;
      background: linear-gradient(135deg, #00c9a7, #0088ff);
      display: grid;
      place-items: center;
      color: #071318;
      font-size: 13px;
      font-weight: 900;
      flex-shrink: 0;
    }

    .mode-pill {
      font-size: 11px;
      font-weight: 600;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--pd-accent-dim);
      color: var(--pd-accent);
      border: 1px solid rgba(0, 201, 167, 0.35);
      white-space: nowrap;
    }
    .scad-param { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; font-size: 12px; color: var(--pd-muted); }
    .scad-param .sp-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .scad-param input[type="number"], .scad-param input[type="text"], .scad-param select {
      width: 100%; height: 28px; padding: 0 8px; border-radius: 6px;
      border: 1px solid var(--pd-border); background: var(--pd-elevated); color: var(--pd-text); font-size: 12px;
    }
    .scad-code {
      width: 100%; min-height: 150px; padding: 8px; border-radius: 6px; resize: vertical;
      border: 1px solid var(--pd-border); background: #0c1016; color: #dbe7f3;
      font: 11.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; margin-top: 6px;
    }

    .status-pill {
      font-size: 11.5px;
      color: var(--pd-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .search-box {
      position: relative;
      display: flex;
      align-items: center;
    }
    .search-box input {
      width: clamp(140px, 18vw, 260px);
      height: 32px;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid var(--pd-border);
      background: var(--pd-elevated);
      color: var(--pd-text);
      font-size: 12.5px;
      outline: none;
      transition: border-color 0.15s;
    }
    .search-box input:focus { border-color: var(--pd-accent); }

    /* Buttons */
    .btn {
      height: 32px;
      padding: 0 11px;
      border-radius: 8px;
      border: 1px solid var(--pd-border);
      background: var(--pd-elevated);
      color: var(--pd-text);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      white-space: nowrap;
      transition: background 0.12s, border-color 0.12s, color 0.12s;
    }
    .btn:hover { background: rgba(255, 255, 255, 0.08); border-color: #3a465c; }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-primary {
      background: var(--pd-accent);
      border-color: var(--pd-accent);
      color: #061513;
      font-weight: 600;
    }
    .btn-primary:hover { background: #00ddb8; border-color: #00ddb8; }
    .btn-ghost { background: transparent; border-color: transparent; }
    .btn-ghost:hover { background: rgba(255, 255, 255, 0.07); }
    .btn.active {
      background: var(--pd-accent-dim);
      border-color: var(--pd-accent);
      color: var(--pd-accent);
      font-weight: 600;
    }
    .btn-sm { height: 26px; padding: 0 8px; font-size: 11.5px; border-radius: 6px; }
    .btn-danger { color: var(--pd-danger); border-color: rgba(255, 84, 112, 0.35); }
    .btn-danger:hover { background: rgba(255, 84, 112, 0.14); }

    .density-slider {
      display: flex;
      align-items: center;
      gap: 6px;
      color: var(--pd-muted);
      font-size: 11.5px;
    }
    input[type="range"] {
      accent-color: var(--pd-accent);
      cursor: pointer;
    }

    /* Main Library Layout */
    .workspace {
      flex: 1;
      display: flex;
      min-height: 0;
      position: relative;
    }

    .sidebar {
      width: 236px;
      background: var(--pd-surface);
      border-right: 1px solid var(--pd-border);
      display: flex;
      flex-direction: column;
      flex-shrink: 0;
      min-height: 0;
    }
    .sidebar.collapsed { display: none; }

    .side-group { padding: 12px 10px 4px; }
    .side-group.scroll { flex: 1; overflow-y: auto; }
    .side-label {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--pd-muted);
      padding: 0 8px 6px;
    }

    .folder-btn {
      width: 100%;
      border: none;
      background: transparent;
      color: var(--pd-text);
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 10px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 12.5px;
      text-align: left;
      margin-bottom: 2px;
      transition: background 0.12s;
    }
    .folder-btn:hover { background: rgba(255, 255, 255, 0.06); }
    .folder-btn.active {
      background: var(--pd-accent-dim);
      color: var(--pd-accent);
      font-weight: 600;
    }
    .folder-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-right: 8px; }
    .folder-cnt { font-size: 11px; color: var(--pd-muted); flex-shrink: 0; }
    .folder-btn.active .folder-cnt { color: var(--pd-accent); }

    .side-footer {
      padding: 10px 12px;
      border-top: 1px solid var(--pd-border);
      font-size: 11px;
      color: var(--pd-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Virtualized Photo Grid */
    .grid-wrap {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      position: relative;
      min-width: 0;
    }

    .vgrid-spacer { position: relative; width: 100%; }

    .tile {
      position: absolute;
      border-radius: var(--pd-radius);
      overflow: hidden;
      background: linear-gradient(110deg, var(--pd-surface) 30%, var(--pd-elevated) 50%, var(--pd-surface) 70%);
      background-size: 200% 100%;
      cursor: pointer;
      outline: 2px solid transparent;
      outline-offset: -2px;
      transition: outline-color 0.12s, transform 0.15s;
    }
    .tile.loading { animation: pd-shimmer 1.3s ease-in-out infinite; }
    @keyframes pd-shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
    .tile:hover img { transform: scale(1.03); }
    .tile.selected { outline-color: var(--pd-accent); }
    .tile.held { outline-color: #38bdf8; }

    .tile img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
      transition: transform 0.22s ease;
    }

    .tile-top {
      position: absolute;
      top: 7px;
      left: 7px;
      right: 7px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      pointer-events: none;
    }

    .tile-hold {
      pointer-events: auto;
      width: 24px;
      height: 24px;
      border-radius: 7px;
      border: 1px solid rgba(255, 255, 255, 0.25);
      background: rgba(10, 14, 20, 0.62);
      backdrop-filter: blur(6px);
      color: #fff;
      font-size: 13px;
      display: grid;
      place-items: center;
      cursor: pointer;
      opacity: 0;
      transition: opacity 0.14s, background 0.14s;
    }
    .tile:hover .tile-hold, .tile.held .tile-hold { opacity: 1; }
    .tile.held .tile-hold { background: #00c9a7; border-color: #00c9a7; color: #051613; font-weight: 700; }

    .badges { display: flex; gap: 4px; }
    .chip-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 6px;
      background: rgba(10, 14, 20, 0.72);
      backdrop-filter: blur(6px);
      color: #fff;
    }
    .chip-badge.star { color: var(--pd-star); }
    .chip-badge.edit { color: var(--pd-accent); }
    .chip-badge.raw { background: rgba(142, 68, 173, 0.85); }
    .chip-badge.video { background: rgba(231, 76, 60, 0.85); }
    .chip-badge.plugin { background: rgba(0, 201, 167, 0.88); color: #041915; }
    .plugin-list { display: flex; flex-direction: column; gap: 10px; max-height: 52vh; overflow-y: auto; margin: 10px 0; }
    .plugin-card { background: var(--pd-elevated); border: 1px solid var(--pd-border); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
    .plugin-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .plugin-title { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; }
    .plugin-meta { font-size: 11px; color: var(--pd-muted); }
    .plugin-exts { display: flex; flex-wrap: wrap; gap: 4px; }
    .plugin-ext { font-size: 10px; font-family: monospace; padding: 1px 6px; border-radius: 999px; background: rgba(0, 201, 167, 0.14); color: var(--pd-accent); border: 1px solid rgba(0, 201, 167, 0.3); }
    .plugin-opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding-top: 6px; border-top: 1px solid var(--pd-border); font-size: 11.5px; }
    .plugin-opt { display: flex; align-items: center; justify-content: space-between; gap: 6px; color: var(--pd-muted); }
    .plugin-opt input[type="color"] { width: 32px; height: 22px; border: 1px solid var(--pd-border); border-radius: 4px; background: transparent; padding: 0; cursor: pointer; }
    .plugin-opt input[type="number"], .plugin-opt select { width: 72px; height: 24px; border-radius: 6px; border: 1px solid var(--pd-border); background: var(--pd-bg); color: var(--pd-text); font-size: 11.5px; padding: 0 6px; }

    .tile-foot {
      position: absolute;
      left: 0; right: 0; bottom: 0;
      padding: 18px 9px 7px;
      background: linear-gradient(transparent, rgba(0, 0, 0, 0.78));
      color: #f0f4f8;
      font-size: 11.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      opacity: 0;
      transition: opacity 0.15s;
      pointer-events: none;
    }
    .tile:hover .tile-foot, .tile.selected .tile-foot { opacity: 1; }

    /* Empty / Dropzone Hero */
    .hero {
      max-width: 520px;
      margin: 72px auto;
      padding: 36px 28px;
      border-radius: 18px;
      background: var(--pd-surface);
      border: 1.5px dashed var(--pd-border);
      text-align: center;
    }
    .hero h2 { margin: 0 0 8px; font-size: 20px; color: var(--pd-text-strong); }
    .hero p { margin: 0 0 20px; color: var(--pd-muted); line-height: 1.55; font-size: 13.5px; }
    .hero-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
    .hero-note { margin-top: 16px; font-size: 11.5px; color: var(--pd-muted); }

    .drop-veil {
      position: fixed;
      inset: 0;
      background: rgba(0, 201, 167, 0.14);
      border: 3px dashed var(--pd-accent);
      backdrop-filter: blur(4px);
      display: grid;
      place-items: center;
      z-index: 200;
      pointer-events: none;
      font-size: 20px;
      font-weight: 700;
      color: var(--pd-accent);
    }

    /* Floating Glass Photo Tray */
    .tray-dock {
      position: absolute;
      bottom: 16px;
      left: 50%;
      transform: translateX(-50%);
      max-width: calc(100% - 32px);
      background: var(--pd-glass);
      backdrop-filter: blur(16px);
      border: 1px solid var(--pd-border);
      border-radius: 14px;
      padding: 8px 12px;
      display: flex;
      align-items: center;
      gap: 10px;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45);
      z-index: 30;
    }
    .tray-strip {
      display: flex;
      gap: 5px;
      max-width: 280px;
      overflow-x: auto;
    }
    .tray-mini {
      width: 38px;
      height: 38px;
      border-radius: 6px;
      overflow: hidden;
      flex-shrink: 0;
      border: 1.5px solid rgba(255, 255, 255, 0.25);
      cursor: pointer;
    }
    .tray-mini img { width: 100%; height: 100%; object-fit: cover; display: block; }

    /* Duplicates View */
    .dupes { display: flex; flex-direction: column; gap: 14px; max-width: 1100px; margin: 0 auto; }
    .dupe-card {
      background: var(--pd-surface);
      border: 1px solid var(--pd-border);
      border-radius: 12px;
      padding: 12px;
    }
    .dupe-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--pd-muted); margin-bottom: 10px; }
    .dupe-grid { display: flex; flex-wrap: wrap; gap: 10px; }
    .dupe-tile {
      width: 176px;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid var(--pd-border);
      background: var(--pd-elevated);
      cursor: pointer;
    }
    .dupe-tile img { width: 100%; height: 112px; object-fit: cover; display: block; }
    .dupe-path { padding: 6px 8px; font-size: 11px; color: var(--pd-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Modern Studio 1-Up Editor */
    .editor {
      flex: 1;
      display: flex;
      min-height: 0;
      background: #090b0f;
    }

    .stage-col {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      position: relative;
    }

    .stage-hud {
      height: 48px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: rgba(13, 16, 22, 0.85);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--pd-border);
      flex-shrink: 0;
    }

    .filename {
      font-weight: 600;
      color: var(--pd-text-strong);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 240px;
    }

    .canvas-area {
      flex: 1;
      position: relative;
      overflow: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }

    .img-frame { position: relative; display: inline-flex; line-height: 0; }
    .img-frame img {
      max-width: calc(100vw - 360px);
      max-height: calc(100vh - 175px);
      object-fit: contain;
      border-radius: 4px;
      box-shadow: 0 16px 48px rgba(0, 0, 0, 0.65);
    }
    .canvas-area.zoom1 img { max-width: none; max-height: none; }

    .compare-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      width: 100%;
      height: 100%;
    }
    .compare-cell {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #10141c;
      border-radius: 10px;
      overflow: hidden;
      padding: 8px;
    }
    .compare-cell img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .compare-tag {
      position: absolute;
      top: 10px; left: 10px;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.72);
      color: #fff;
      font-size: 11px;
      font-weight: 600;
    }

    .orig-pill {
      position: absolute;
      top: 16px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(0, 0, 0, 0.78);
      color: var(--pd-star);
      padding: 4px 14px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      pointer-events: none;
    }

    .crop-veil {
      position: absolute;
      inset: 0;
      cursor: crosshair;
      background: rgba(0, 0, 0, 0.35);
    }
    .crop-rect {
      position: absolute;
      border: 2px solid var(--pd-accent);
      box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.5);
      pointer-events: none;
    }

    video.stage-video {
      max-width: calc(100vw - 360px);
      max-height: calc(100vh - 180px);
      border-radius: 8px;
      background: #000;
    }

    .caption-dock {
      padding: 8px 16px 12px;
      display: flex;
      justify-content: center;
    }
    .caption-dock input {
      width: min(560px, 100%);
      height: 34px;
      border-radius: 999px;
      border: 1px solid var(--pd-border);
      background: rgba(20, 25, 35, 0.85);
      color: var(--pd-text);
      text-align: center;
      padding: 0 14px;
      font-size: 12.5px;
      outline: none;
    }
    .caption-dock input:focus { border-color: var(--pd-accent); }

    /* Right Studio Inspector */
    .inspector {
      width: 304px;
      background: var(--pd-surface);
      border-left: 1px solid var(--pd-border);
      display: flex;
      flex-direction: column;
      overflow-y: auto;
      flex-shrink: 0;
    }

    .seg-tabs {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
      padding: 10px 12px 6px;
    }
    .seg-tab {
      height: 30px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--pd-muted);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .seg-tab.active {
      background: var(--pd-elevated);
      color: var(--pd-accent);
      box-shadow: inset 0 0 0 1px rgba(0, 201, 167, 0.35);
    }

    .insp-sec {
      padding: 12px;
      border-bottom: 1px solid var(--pd-border);
      display: flex;
      flex-direction: column;
      gap: 11px;
    }

    .tool-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
    .tool-grid .btn { height: 34px; }

    .slider-row { display: flex; flex-direction: column; gap: 5px; }
    .slider-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--pd-muted); }
    .slider-head strong { color: var(--pd-text); font-weight: 500; }

    .subcard {
      background: var(--pd-elevated);
      border-radius: 10px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .chips { display: flex; flex-wrap: wrap; gap: 5px; }
    .op-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--pd-accent-dim);
      color: var(--pd-accent);
      font-size: 11px;
      font-weight: 600;
    }
    .op-chip button {
      border: none; background: none; color: inherit; cursor: pointer; padding: 0; font-size: 13px; line-height: 1;
    }

    canvas.hist {
      width: 100%;
      height: 82px;
      border-radius: 8px;
      background: #0b0e14;
      display: block;
    }

    .exif {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 4px 10px;
      margin: 0;
      font-size: 11.5px;
    }
    .exif dt { color: var(--pd-muted); }
    .exif dd { margin: 0; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Modal */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.62);
      backdrop-filter: blur(6px);
      display: grid;
      place-items: center;
      z-index: 100;
    }
    .modal-card {
      width: min(440px, 92vw);
      background: var(--pd-surface);
      border: 1px solid var(--pd-border);
      border-radius: 14px;
      padding: 20px;
      box-shadow: 0 20px 56px rgba(0, 0, 0, 0.55);
    }
    .modal-card h3 { margin: 0 0 8px; color: var(--pd-text-strong); font-size: 16px; }
    .modal-card p { margin: 0 0 14px; color: var(--pd-muted); font-size: 12.5px; line-height: 1.5; }
    .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 11px; }
    .field label { font-size: 11.5px; color: var(--pd-muted); font-weight: 600; }
    .field input[type="text"], .field select {
      height: 34px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--pd-border);
      background: var(--pd-elevated);
      color: var(--pd-text);
      font-size: 12.5px;
    }
    .field-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
    .modal-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }

    .toast {
      position: fixed;
      top: 66px;
      right: 16px;
      background: var(--pd-elevated);
      color: var(--pd-text-strong);
      border: 1px solid var(--pd-accent);
      padding: 8px 14px;
      border-radius: 10px;
      font-size: 12.5px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      z-index: 300;
    }

    .health-banner {
      background: rgba(255, 84, 112, 0.14);
      border-bottom: 1px solid rgba(255, 84, 112, 0.45);
      color: var(--pd-text-strong);
      padding: 8px 14px;
      font-size: 12.5px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      flex-shrink: 0;
    }
    .scan-bar {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 14px;
      background: rgba(0, 201, 167, 0.08);
      border-bottom: 1px solid rgba(0, 201, 167, 0.28);
      font-size: 12px;
      color: var(--pd-text-strong);
      flex-shrink: 0;
      overflow: hidden;
    }
    .scan-bar::after {
      content: '';
      position: absolute;
      left: 0; right: 0; bottom: 0;
      height: 2px;
      background: linear-gradient(90deg, transparent 0%, var(--pd-accent) 50%, transparent 100%);
      background-size: 200% 100%;
      animation: pd-shimmer 1.1s linear infinite;
    }
    .scan-bar-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .stage-loading {
      color: var(--pd-muted);
      font-size: 13px;
      padding: 18px 24px;
      border-radius: 10px;
      background: rgba(20, 25, 35, 0.75);
      border: 1px solid var(--pd-border);
    }
    .saved-list {
      margin-top: 18px;
      padding-top: 14px;
      border-top: 1px solid var(--pd-border);
      text-align: left;
    }
    .saved-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .saved-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 8px;
      border-radius: 8px;
      background: var(--pd-elevated);
      border: 1px solid var(--pd-border);
      font-size: 12px;
      color: var(--pd-text);
    }
    .saved-chip button {
      border: none;
      background: transparent;
      color: inherit;
      cursor: pointer;
      padding: 0 2px;
      font: inherit;
    }
    .saved-chip button:hover { color: var(--pd-accent); }
    .cache-box {
      padding: 8px 10px;
      border-top: 1px solid var(--pd-border);
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 11px;
      color: var(--pd-muted);
    }
    .cache-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      flex-wrap: wrap;
    }
    .health-banner-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .health-samples {
      font-family: monospace;
      font-size: 11px;
      color: var(--pd-muted);
      max-height: 110px;
      overflow-y: auto;
      padding: 6px 8px;
      border-radius: 6px;
      background: rgba(0, 0, 0, 0.25);
    }

    .unreadable-card {
      padding: 28px 32px;
      border-radius: 14px;
      background: var(--pd-surface);
      border: 1px solid var(--pd-border);
      text-align: center;
      max-width: 420px;
    }
    .unreadable-card h3 { margin: 0 0 6px; color: var(--pd-text-strong); font-size: 16px; }
    .unreadable-card p { margin: 0 0 14px; color: var(--pd-muted); font-size: 12.5px; word-break: break-word; }

    .mobile-only { display: none; }
    .insp-mobile-head {
      display: none;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px 4px;
      border-bottom: 1px solid var(--pd-border);
      flex-shrink: 0;
    }

    @media (max-width: 820px) {
      .mobile-only { display: inline-flex; }
      .topbar {
        height: auto;
        min-height: 46px;
        padding: 6px 10px;
        flex-wrap: wrap;
        gap: 6px 8px;
      }
      .topbar-left { flex: 1 1 auto; order: 1; gap: 6px; }
      .topbar-actions { flex: 0 0 auto; order: 2; gap: 6px; }
      .topbar-filters {
        flex: 1 0 100%;
        order: 3;
        overflow-x: auto;
        scrollbar-width: none;
        gap: 6px;
        padding-bottom: 1px;
      }
      .topbar-filters::-webkit-scrollbar { display: none; }
      .topbar-filters .search-box { flex: 1 1 120px; min-width: 110px; }
      .topbar-filters .search-box input { width: 100%; }
      .topbar .btn { height: 30px; padding: 0 9px; font-size: 11.5px; }

      .sidebar { position: absolute; left: 0; top: 0; bottom: 0; z-index: 40; box-shadow: 8px 0 32px rgba(0,0,0,0.5); }

      .editor { flex-direction: column; overflow: hidden; }
      .stage-col { flex: 1 1 auto; min-height: 0; }
      .stage-hud {
        height: auto;
        min-height: 42px;
        padding: 6px 10px;
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
        gap: 6px;
      }
      .stage-hud::-webkit-scrollbar { display: none; }
      .filename { max-width: 130px; font-size: 12px; }
      .canvas-area { padding: 8px; overflow: hidden; }
      .img-frame { max-width: 100%; max-height: 100%; align-items: center; justify-content: center; }
      .img-frame img { max-width: 100%; max-height: 100%; width: auto; height: auto; }
      video.stage-video { max-width: 100%; max-height: 100%; }

      /* Default mobile viewing: photo takes full stage; tap Adjust to open spacious bottom sheet */
      .inspector { display: none; width: 100%; border-left: none; border-top: 1px solid var(--pd-border); }
      .editor.inspect-open .stage-col { flex: 0 0 36%; min-height: 148px; }
      .editor.inspect-open .caption-dock { display: none; }
      .editor.inspect-open .inspector { display: flex; flex: 1 1 64%; max-height: none; min-height: 0; }
      .editor.inspect-open .insp-mobile-head { display: flex; }

      .status-pill, .density-slider { display: none; }
    }

    @media (max-width: 520px) {
      .brand-name { display: none; }
      .btn-label-sm { display: none; }
      .mode-pill { font-size: 10.5px; padding: 2px 7px; }
    }
  `;

  constructor() {
    super();
    this.mode = 'library';
    this.backendMode = 'web';
    this.backendLabel = 'Connecting…';
    this.statusText = '';
    this.scanning = false;
    this.scanProgressText = '';
    this.cacheInfo = null;
    this.wasmPlugins = [];
    this.roots = [];
    this.folders = [];
    this.photos = [];
    this.activeFolderId = '';
    this.query = '';
    this.starredOnly = false;
    this.editedOnly = false;
    this.videosOnly = false;
    this.rawOnly = false;
    this.modelsOnly = false;
    this.duplicatesMode = false;
    this.duplicates = [];
    this.selectedId = '';
    this.heldIds = new Set();
    this.thumbSize = 190;
    this.dragOver = false;
    this.sidebarOpen = window.innerWidth > 820;

    this.currentPhoto = null;
    this.currentExif = {};
    this.currentOps = [];
    this.activeTab = 'basic';
    this.compareMode = 'none';
    this.zoom1to1 = false;
    this.cropMode = false;
    this.cropRatio = 0;
    this.cropRect = { left: 0.1, top: 0.1, right: 0.9, bottom: 0.9 };
    this.previewUrl = '';
    this.compareLeftUrl = '';
    this.compareRightUrl = '';
    this.compareLeftLabel = '';
    this.compareRightLabel = '';

    this.modal = '';
    this.exportTargetIds = [];
    this.toastMsg = '';
    this.healthReport = null;
    this.healthDismissed = false;
    this.healthExpanded = false;
    this.previewError = '';
    this.mobileInspectorOpen = false;
    this.scrubPreview = null;
    this.canvasTool = '';
    this.retouchRadius = 0.035;
    this.redeyeRadius = 0.028;
    this.textDraft = '';
    this.textX = 0.5;
    this.textY = 0.88;
    this.textSize = 0.055;
    this.textColor = '#FFFFFF';
    this.model3dReady = false;
    this.model3dMaterial = 'studio';
    this.model3dGrid = true;
    this.model3dAutoRotate = false;
    this.model3dStats = null;
    this.scadCode = '';
    this.scadParams = [];
    this.scadParamValues = {};
    this.scadShowCode = false;
    this._model3dMod = null;

    this._vStartRow = 0;
    this._vEndRow = 20;
    this._vCols = 4;
    this._vCardW = 190;
    this._vCardH = 152;
    this._vTotalH = 0;

    this.photoById = new Map();
    this.thumbUrlCache = new Map();
    this.undoStack = [];
    this.redoStack = [];
    this.clipboardOps = null;
    this.comparePartnerId = null;
    this.backend = null;
    this._editorReqId = 0;
    this._mediaReqId = 0;
    this._histTimer = 0;
    this._refreshInFlight = false;
    this._refreshQueued = false;
    this._hasPaintedScanBatch = false;
    this._pushedEditorHistory = false;
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onPopState = this._handlePopState.bind(this);
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('popstate', this._onPopState);
    this._syncThemeAttr();
    this._onThemeChange = () => this._syncThemeAttr();
    window.addEventListener('tc-theme-change', this._onThemeChange);
    this._initBackend();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('popstate', this._onPopState);
    window.removeEventListener('tc-theme-change', this._onThemeChange);
    clearTimeout(this._progressTimer);
    clearTimeout(this._toastTimer);
    clearTimeout(this._histTimer);
    this._resizeObs?.disconnect();
    this.backend?.destroy();
  }

  _handlePopState() {
    // On Android/browser Back gesture while viewing a photo, return to Library instead of leaving the app
    if (this.mode === 'editor' && history.state?.photodeckView !== 'editor') {
      this.closeEditor({ fromPopstate: true });
    }
  }

  _syncThemeAttr() {
    if (document.documentElement.dataset.theme === 'light') this.setAttribute('data-light', '');
    else this.removeAttribute('data-light');
  }

  async _initBackend() {
    this.backend?.destroy();
    this.thumbUrlCache.clear();
    this.backend = await createDefaultBackend();

    this.backendMode = this.backend.mode;
    this.backendLabel = this.backend.label;

    this.backend.on('engine', () => { this.backendLabel = this.backend.label; });
    this.backend.on('connection', (ok) => {
      if (ok) this.refreshAll();
      else this.statusText = 'Reconnecting…';
    });
    this.backend.on('Library.changed', () => {
      clearTimeout(this._progressTimer);
      this._progressTimer = 0;
      this.scanning = false;
      this.scanProgressText = '';
      this._hasPaintedScanBatch = false;
      this.refreshAll();
    });
    this.backend.on('Library.progress', (st) => {
      this.scanning = Boolean(st?.scanning);
      const cur = st?.current_folder ? `${st.current_folder} · ` : '';
      const entries = st?.entries_scanned ? ` (${st.entries_scanned.toLocaleString()} entries)` : '';
      const paused = st?.paused ? ' [paused while viewing]' : '';
      const label = `Scanning ${cur}${st.photos_found.toLocaleString()} items · ${st.folders_found} folders${entries}${paused}`;
      this.statusText = label;
      this.scanProgressText = label;
      if (this.mode !== 'library') return; // don't churn grid while user is viewing an image
      if (!this._hasPaintedScanBatch && st.photos_found > 0) {
        this._hasPaintedScanBatch = true;
        this.refreshAll();
        return;
      }
      if (!this._progressTimer) {
        this._progressTimer = setTimeout(() => {
          this._progressTimer = 0;
          if (this.mode === 'library') this.refreshAll();
        }, 400);
      }
    });
    this.backend.on('Library.health', (report) => {
      this.healthReport = report;
      if (report?.possible_bug) this.healthDismissed = false;
    });
    this.backend.on('Cache.changed', (info) => {
      this.cacheInfo = info;
    });
    this.backend.on('Plugins.changed', (list) => {
      this.wasmPlugins = list || [];
      this.thumbUrlCache.clear();
      if (this.mode === 'library') this._ensureVisibleThumbs();
      else if (this.currentPhoto?.kind === 'plugin') this._loadEditorMedia(this.currentPhoto);
    });
    this.backend.on('Photo.updated', (summary) => this._onPhotoUpdated(summary));
    this.cacheInfo = this.backend.getCacheInfo?.() || null;
    this.wasmPlugins = this.backend.listPlugins?.() || [];

    await this.refreshAll();
  }

  firstUpdated() {
    const grid = this.renderRoot.querySelector('.grid-wrap');
    if (grid) {
      this._resizeObs = new ResizeObserver(() => this._recomputeVirtualWindow());
      this._resizeObs.observe(grid);
    }
  }

  _notify(msg) {
    this.toastMsg = msg;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { this.toastMsg = ''; }, 2600);
  }

  async refreshAll() {
    if (!this.backend) return;
    if (this._refreshInFlight) {
      this._refreshQueued = true;
      return;
    }
    this._refreshInFlight = true;
    try {
      const [st, folders, health] = await Promise.all([
        this.backend.call('Library.getStatus'),
        this.backend.call('Library.listFolders'),
        this.backend.call('Library.getHealth').catch(() => null),
      ]);
      this.backendLabel = this.backend.label;
      this.scanning = Boolean(st.scanning);
      this.roots = st.roots || [];
      this.folders = folders;
      if (health) this.healthReport = health;
      const cur = st.current_folder ? `${st.current_folder} · ` : '';
      const entries = st.entries_scanned ? ` (${st.entries_scanned.toLocaleString()} entries)` : '';
      const paused = st.paused ? ' [paused while viewing]' : '';
      this.statusText = st.scanning
        ? `Scanning ${cur}${st.photos_found.toLocaleString()} items · ${st.folders_found} folders${entries}${paused}`
        : `${st.photos_found.toLocaleString()} items · ${st.folders_found} folders (${st.elapsed_ms}ms)`;
      if (st.scanning) this.scanProgressText = this.statusText;
      if (this.duplicatesMode) await this._loadDuplicates();
      else await this.refreshPhotos();
    } catch (e) {
      this.statusText = `Disconnected (${e.message})`;
    } finally {
      this._refreshInFlight = false;
      if (this._refreshQueued) {
        this._refreshQueued = false;
        this.refreshAll();
      }
    }
  }

  async refreshPhotos() {
    if (!this.backend) return;
    const photos = await this.backend.call('Library.listPhotos', {
      folder_id: this.activeFolderId || null,
      query: this.query || null,
      starred_only: this.starredOnly,
      edited_only: this.editedOnly,
      videos_only: this.videosOnly,
      raw_only: this.rawOnly,
      models_only: this.modelsOnly,
    });
    this.photos = photos;
    for (const p of photos) this.photoById.set(p.id, p);
    await this.updateComplete;
    this._recomputeVirtualWindow();
    this._ensureVisibleThumbs();
  }

  _onPhotoUpdated(summary) {
    this.photoById.set(summary.id, summary);
    this.thumbUrlCache.delete(summary.id);
    const idx = this.photos.findIndex((p) => p.id === summary.id);
    if (idx >= 0) {
      const copy = [...this.photos];
      copy[idx] = summary;
      this.photos = copy;
    }
    if (this.currentPhoto?.id === summary.id) {
      const changed = this.currentPhoto.edit_hash !== summary.edit_hash || this.currentPhoto.mtime !== summary.mtime;
      this.currentPhoto = summary;
      if (changed) this._refreshEditorMedia();
    }
    this._ensureVisibleThumbs();
  }

  // --- Virtual Grid Window Math ---

  _recomputeVirtualWindow() {
    const grid = this.renderRoot?.querySelector('.grid-wrap');
    if (!grid || this.mode !== 'library' || this.duplicatesMode) return;
    const gap = 10;
    const availW = Math.max(200, grid.clientWidth - 32);
    const cols = Math.max(1, Math.floor((availW + gap) / (this.thumbSize + gap)));
    const cardW = Math.floor((availW - gap * (cols - 1)) / cols);
    const cardH = Math.round(cardW * 0.78);
    const stride = cardH + gap;
    const totalRows = Math.ceil(this.photos.length / cols);
    const totalH = Math.max(0, totalRows * stride - gap);

    const scrollTop = grid.scrollTop;
    const viewH = grid.clientHeight || 800;
    const startRow = Math.max(0, Math.floor(scrollTop / stride) - 2);
    const endRow = Math.min(totalRows, Math.ceil((scrollTop + viewH) / stride) + 2);

    this._vCols = cols;
    this._vCardW = cardW;
    this._vCardH = cardH;
    this._vTotalH = totalH;
    this._vStartRow = startRow;
    this._vEndRow = endRow;
    this._ensureVisibleThumbs();
  }

  _ensureVisibleThumbs() {
    if (!this.backend || this.backendMode === 'daemon') return;
    const startIdx = this._vStartRow * this._vCols;
    const endIdx = Math.min(this.photos.length, this._vEndRow * this._vCols);
    // Enqueue in reverse order so the backend's LIFO viewport-first queue pops
    // visible tiles strictly top-to-bottom, left-to-right (startIdx first).
    for (let i = endIdx - 1; i >= startIdx; i--) {
      const p = this.photos[i];
      const key = `${p.id}:${p.edit_hash}:${p.mtime}`;
      if (this.thumbUrlCache.has(key)) continue;
      this.thumbUrlCache.set(key, ''); // mark in-flight
      this.backend.getThumbUrl(p).then((url) => {
        this.thumbUrlCache.set(key, url);
        this.requestUpdate();
      }).catch(() => {
        this.thumbUrlCache.delete(key);
      });
    }
  }

  _thumbFor(p) {
    const key = `${p.id}:${p.edit_hash}:${p.mtime}`;
    if (this.backendMode === 'daemon') {
      return `${this.backend.baseUrl}/api/thumb/${p.id}?w=360&h=${encodeURIComponent(p.edit_hash)}&m=${p.mtime}`;
    }
    return this.thumbUrlCache.get(key) || '';
  }

  // --- Full-Web File & FSA Actions ---

  async _openFsaFolder() {
    if (this.backendMode !== 'web') {
      await this._initBackend('web');
    }
    try {
      const res = await this.backend.openFsaDirectory();
      this._notify(res?.cancelled ? `Scan stopped (${res.photos} loaded)` : `Loaded ${res?.photos ?? 0} item(s) locally`);
    } catch (e) {
      if (e.name !== 'AbortError') this._notify(e.message);
    }
  }

  async _reopenSavedFolder(savedId) {
    if (this.backendMode !== 'web') await this._initBackend('web');
    try {
      const res = await this.backend.reopenSavedFolder(savedId);
      this._notify(res?.cancelled ? `Scan stopped (${res.photos} loaded)` : `Reopened (${res?.photos ?? 0} item(s))`);
    } catch (e) {
      if (e.name !== 'AbortError') this._notify(e.message);
    }
  }

  async _pickCacheFolder() {
    if (this.backendMode !== 'web') await this._initBackend('web');
    try {
      const info = await this.backend.pickCacheFolder();
      this._notify(`Cache folder set: ${info.cacheFolderName}`);
    } catch (e) {
      if (e.name !== 'AbortError') this._notify(e.message);
    }
  }

  async _resumeCacheFolder() {
    if (this.backendMode !== 'web') return;
    const res = await this.backend.resumeCacheFolder();
    this._notify(res.ok ? `Cache folder active: ${res.info.cacheFolderName}` : 'Cache folder permission declined');
  }

  async _detachCacheFolder() {
    if (this.backendMode !== 'web') return;
    await this.backend.detachCacheFolder();
    this._notify('Switched back to browser IndexedDB cache');
  }

  async _clearThumbCache() {
    if (this.backendMode !== 'web') return;
    await this.backend.clearThumbCache();
    this._notify('Thumbnail cache cleared');
  }

  _triggerFilePicker() {
    this.renderRoot.querySelector('#hidden-file-input')?.click();
  }

  async _onFilesPicked(e) {
    const files = e.target.files;
    if (!files?.length) return;
    if (this.backendMode !== 'web') await this._initBackend('web');
    await this.backend.addFiles(files, 'Opened Photos');
    e.target.value = '';
    this._notify(`Loaded ${files.length} file(s) locally`);
  }

  async _onWasmPluginPicked(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (this.backendMode !== 'web') await this._initBackend('web');
    try {
      const info = await this.backend.installCustomPlugin(file);
      this._notify(`Installed WASM plugin "${info.name}" (${info.extensions.map((x) => '.' + x).join(', ')})`);
    } catch (err) {
      this._notify(`Plugin load failed: ${err?.message || err}`);
    }
  }

  _onDragOver(e) {
    e.preventDefault();
    if (!this.dragOver) this.dragOver = true;
  }

  _onDragLeave(e) {
    if (e.relatedTarget === null) this.dragOver = false;
  }

  async _onDrop(e) {
    e.preventDefault();
    this.dragOver = false;
    const files = e.dataTransfer?.files;
    if (!files?.length) return;
    if (this.backendMode !== 'web') await this._initBackend('web');
    await this.backend.addFiles(files, 'Dropped Photos');
    this._notify(`Loaded ${files.length} dropped file(s)`);
  }

  // --- Photo Tray & Duplicates ---

  _toggleHold(id, ev) {
    ev?.stopPropagation();
    const next = new Set(this.heldIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.heldIds = next;
  }

  async _loadDuplicates() {
    this.duplicates = [];
    this.duplicates = await this.backend.call('Library.findDuplicates');
    for (const g of this.duplicates) {
      for (const p of g.photos) this.photoById.set(p.id, p);
    }
  }

  // --- Editor ---

  async openEditor(photoId, compareMode = 'none', partnerId = null) {
    const reqId = ++this._editorReqId;
    ++this._mediaReqId;
    clearTimeout(this._histTimer);

    // Push a history entry when entering 1-up view so Android Back returns to Library instead of leaving the page
    const enteringEditor = this.mode !== 'editor';
    try {
      if (enteringEditor) {
        history.pushState({ photodeckView: 'editor', photoId }, '');
        this._pushedEditorHistory = true;
      } else if (this._pushedEditorHistory) {
        history.replaceState({ photodeckView: 'editor', photoId }, '');
      }
    } catch { /* ignore history errors in sandboxed iframes */ }

    // Pause background FSA scan & thumb queue so opening this photo gets 100% I/O & CPU
    this.backend?.setBackgroundPaused?.(true);

    this.mode = 'editor';
    this.selectedId = photoId;
    this.compareMode = compareMode;
    this.comparePartnerId = partnerId;
    this.cropMode = false;
    this.canvasTool = '';
    this.scrubPreview = null;
    if (enteringEditor) this.mobileInspectorOpen = false;
    this.undoStack = [];
    this.redoStack = [];

    // Immediately switch header & clear stale image so previous photo never lingers or flashes
    this.currentPhoto = this.photoById.get(photoId) || null;
    this.currentExif = {};
    this.currentOps = [];
    this.previewUrl = '';
    this.compareLeftUrl = '';
    this.compareRightUrl = '';
    this.previewError = '';
    this.model3dStats = null;
    this.scadCode = '';
    this.scadParams = [];
    this.scadParamValues = {};
    this.scadShowCode = false;

    try {
      const details = await this.backend.call('Metadata.getDetails', { photo_id: photoId });
      if (reqId !== this._editorReqId || this.mode !== 'editor') return;
      this.currentPhoto = details.summary;
      this.photoById.set(details.summary.id, details.summary);
      this.currentExif = details.exif || {};
      this.currentOps = structuredClone(details.edits.ops || []);
      const txtOp = this.currentOps.find((o) => o.type === 'text_overlay');
      this.textDraft = txtOp?.text || '';
      if (txtOp) {
        this.textX = txtOp.x ?? 0.5;
        this.textY = txtOp.y ?? 0.88;
        this.textSize = txtOp.size ?? 0.055;
        this.textColor = txtOp.color || '#FFFFFF';
      }
      await this._refreshEditorMedia(reqId);
    } catch (err) {
      if (reqId !== this._editorReqId || this.mode !== 'editor') return;
      this.previewError = err?.message || 'Cannot read file';
    }
  }

  closeEditor({ fromPopstate = false } = {}) {
    const shouldPopHistory = !fromPopstate && this._pushedEditorHistory && history.state?.photodeckView === 'editor';
    this._pushedEditorHistory = false;

    ++this._editorReqId;
    ++this._mediaReqId;
    clearTimeout(this._histTimer);
    const vid = this.renderRoot.querySelector('video.stage-video');
    if (vid) { vid.pause(); vid.removeAttribute('src'); }
    this.previewUrl = '';
    this.compareLeftUrl = '';
    this.compareRightUrl = '';
    this.previewError = '';
    this.model3dStats = null;
    this.scadCode = '';
    this.scadParams = [];
    this.scadParamValues = {};
    this.scadShowCode = false;
    this.mode = 'library';
    this.cropMode = false;
    this.canvasTool = '';
    this.mobileInspectorOpen = false;
    this.scrubPreview = null;
    this.backend?.setBackgroundPaused?.(false);
    this.updateComplete.then(() => {
      if (this.scanning) this.refreshAll();
      else this._recomputeVirtualWindow();
    });

    if (shouldPopHistory) {
      try { history.back(); } catch { /* ignore */ }
    }
  }

  async _ensureModel3dLoaded() {
    if (!this._model3dMod) {
      this._model3dMod = await import('./model3d-viewer.mjs');
    }
    if (!this.model3dReady) this.model3dReady = true;
    return this._model3dMod;
  }

  _getModel3dViewer() {
    return this.renderRoot.querySelector('pd-model3d-viewer');
  }

  _onModel3dStats(e) {
    this.model3dStats = e.detail || null;
  }

  _onScadLoaded(e) {
    const { code = '', parameters = [] } = e.detail || {};
    this.scadCode = code;
    this.scadParams = parameters;
    this.scadParamValues = Object.fromEntries(parameters.map((p) => [p.name, p.value]));
  }

  async _recompileScad({ fromCode = false } = {}) {
    const viewer = this._getModel3dViewer();
    if (!viewer) return;
    const mod = await this._ensureModel3dLoaded();
    const nextCode = fromCode
      ? this.scadCode
      : mod.updateScadParameters(this.scadCode, this.scadParamValues, this.scadParams);
    this.scadCode = nextCode;
    if (fromCode) {
      const parsed = mod.parseScadParameters(nextCode);
      this.scadParams = parsed;
      this.scadParamValues = Object.fromEntries(parsed.map((p) => [p.name, p.value]));
    }
    await viewer.renderScadCode(nextCode, this.currentPhoto?.filename || 'model.scad');
  }

  _downloadCurrentStl() {
    const viewer = this._getModel3dViewer();
    const bytes = viewer?.getStlBytes?.();
    if (!bytes) return this._notify('No compiled STL ready yet');
    const stem = (this.currentPhoto?.filename || 'model').replace(/\.[^.]+$/, '');
    const blob = new Blob([bytes], { type: 'model/stl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stem}.stl`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this._notify(`Downloaded ${stem}.stl`);
  }

  async _snapshotCurrent3d() {
    const viewer = this._getModel3dViewer();
    const blob = await viewer?.captureSnapshotBlob?.();
    if (!blob) return this._notify('3D viewport not ready');
    const stem = (this.currentPhoto?.filename || 'model').replace(/\.[^.]+$/, '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stem}_3d.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this._notify(`Saved ${stem}_3d.png`);
  }

  async _refreshEditorMedia(expectedEditorReqId = this._editorReqId) {
    const p = this.currentPhoto;
    if (!p || !this.backend || p.kind === 'video') return;
    if (p.kind === 'model3d') {
      await this._ensureModel3dLoaded();
      return;
    }
    const mediaReqId = ++this._mediaReqId;
    clearTimeout(this._histTimer);
    this.previewError = '';
    const isStale = () =>
      expectedEditorReqId !== this._editorReqId ||
      mediaReqId !== this._mediaReqId ||
      this.mode !== 'editor' ||
      this.currentPhoto?.id !== p.id;

    try {
      if (this.compareMode === 'aa') {
        this.compareLeftLabel = 'ORIGINAL';
        this.compareRightLabel = 'EDITED';
        const [leftUrl, rightUrl] = await Promise.all([
          this.backend.getPreviewUrl(p, true),
          this.backend.getPreviewUrl(p, false),
        ]);
        if (isStale()) return;
        this.compareLeftUrl = leftUrl;
        this.compareRightUrl = rightUrl;
      } else if (this.compareMode === 'ab') {
        const pid = this._pickComparePartnerId();
        const partner = this.photoById.get(pid) || p;
        this.compareLeftLabel = `A · ${p.filename}`;
        this.compareRightLabel = `B · ${partner.filename}`;
        const [leftUrl, rightUrl] = await Promise.all([
          this.backend.getPreviewUrl(p, false),
          this.backend.getPreviewUrl(partner, false),
        ]);
        if (isStale()) return;
        this.compareLeftUrl = leftUrl;
        this.compareRightUrl = rightUrl;
      } else {
        const url = await this.backend.getPreviewUrl(p, this.compareMode === 'original');
        if (isStale()) return;
        this.previewUrl = url;
      }
      // Defer histogram slightly so the main photo paints first
      this._histTimer = setTimeout(() => {
        if (!isStale()) this._drawHistogram(p, expectedEditorReqId, mediaReqId);
      }, 40);
    } catch (err) {
      if (isStale()) return;
      this.previewUrl = '';
      this.previewError = err?.message || 'Cannot read file';
    }
  }

  _onPreviewImgLoad(photo, ev) {
    if (this.currentPhoto?.id !== photo.id) return;
    const img = ev.target;
    if (!photo.width && img?.naturalWidth) {
      this.backend?.updatePhotoDimensions?.(photo.id, img.naturalWidth, img.naturalHeight);
      this.currentPhoto = { ...this.currentPhoto, width: img.naturalWidth, height: img.naturalHeight };
      this.photoById.set(photo.id, this.currentPhoto);
    }
  }

  _onPreviewImgError(photo) {
    if (this.currentPhoto?.id !== photo.id || !this.previewUrl) return;
    this.backend?.reportMediaError?.(photo, 'cannot decode image');
    this.previewError = 'File appears corrupted or unsupported.';
  }

  _pickComparePartnerId() {
    if (this.comparePartnerId && this.comparePartnerId !== this.currentPhoto?.id) return this.comparePartnerId;
    const held = Array.from(this.heldIds).find((id) => id !== this.currentPhoto?.id);
    if (held) return held;
    const idx = this.photos.findIndex((p) => p.id === this.currentPhoto?.id);
    if (idx >= 0 && this.photos.length > 1) return this.photos[(idx + 1) % this.photos.length].id;
    return this.currentPhoto?.id;
  }

  async _drawHistogram(photo, expectedEditorReqId = this._editorReqId, expectedMediaReqId = this._mediaReqId) {
    const hist = await this.backend.getHistogram(photo);
    if (
      !hist ||
      expectedEditorReqId !== this._editorReqId ||
      expectedMediaReqId !== this._mediaReqId ||
      this.mode !== 'editor' ||
      this.currentPhoto?.id !== photo.id
    ) return;
    await this.updateComplete;
    const canvas = this.renderRoot.querySelector('canvas.hist');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    let maxV = 1;
    for (let i = 2; i < 254; i++) maxV = Math.max(maxV, hist.r[i], hist.g[i], hist.b[i]);
    const fill = (arr, color) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * w, h - Math.min(1, arr[i] / maxV) * (h - 6));
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    ctx.globalCompositeOperation = 'screen';
    fill(hist.r, 'rgba(255, 84, 112, 0.55)');
    fill(hist.g, 'rgba(0, 201, 167, 0.55)');
    fill(hist.b, 'rgba(56, 189, 248, 0.55)');
    ctx.globalCompositeOperation = 'source-over';
  }

  _setScrub(patch) {
    this.scrubPreview = { ...(this.scrubPreview || {}), ...patch };
  }

  _clearScrub() {
    if (this.scrubPreview) this.scrubPreview = null;
  }

  _liveScrubStyle() {
    const s = this.scrubPreview;
    if (!s) return '';
    const filters = [];
    const transforms = [];
    // Compute delta relative to already-baked tuning/saturation/straighten so CSS preview feels natural
    const tun = this._findOp('tuning') || { fill_light: 0, highlights: 0, shadows: 0, color_temp: 0 };
    const satBase = this._findOp('saturation')?.amount ?? 0;
    const strBase = this._findOp('straighten')?.angle_deg ?? 0;

    const dFill = (s.fill_light ?? tun.fill_light) - tun.fill_light;
    const dHi = (s.highlights ?? tun.highlights) - tun.highlights;
    const dSh = (s.shadows ?? tun.shadows) - tun.shadows;
    const dTemp = (s.color_temp ?? tun.color_temp) - tun.color_temp;
    const dSat = (s.saturation ?? satBase) - satBase;
    const dStr = (s.straighten ?? strBase) - strBase;

    const bright = 1 + dFill * 0.45 + dHi * 0.25 - dSh * 0.25;
    if (Math.abs(bright - 1) > 0.005) filters.push(`brightness(${Math.max(0.35, bright).toFixed(3)})`);
    const contrast = 1 + (dHi + dSh) * 0.25 - dFill * 0.1;
    if (Math.abs(contrast - 1) > 0.005) filters.push(`contrast(${Math.max(0.4, contrast).toFixed(3)})`);
    const sat = 1 + dSat;
    if (Math.abs(sat - 1) > 0.005) filters.push(`saturate(${Math.max(0, sat).toFixed(3)})`);
    if (dTemp > 0.01) filters.push(`sepia(${(dTemp * 0.35).toFixed(3)})`);
    else if (dTemp < -0.01) filters.push(`hue-rotate(${(dTemp * 18).toFixed(1)}deg)`);
    if (Math.abs(dStr) > 0.05) {
      const rad = (Math.abs(dStr) * Math.PI) / 180;
      const sc = 1 + Math.sin(rad) * 0.4;
      transforms.push(`rotate(${(-dStr).toFixed(2)}deg) scale(${sc.toFixed(3)})`);
    }

    const parts = [];
    if (filters.length) parts.push(`filter:${filters.join(' ')}`);
    if (transforms.length) parts.push(`transform:${transforms.join(' ')}`);
    return parts.join(';');
  }

  _onStageTouchStart(e) {
    if (this.cropMode || this.zoom1to1 || e.touches?.length !== 1) {
      this._touchSwipe = null;
      return;
    }
    this._touchSwipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }

  _onStageTouchEnd(e) {
    const start = this._touchSwipe;
    this._touchSwipe = null;
    if (!start || this.cropMode || this.zoom1to1 || !e.changedTouches?.length) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Date.now() - start.t < 600 && Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      this._navigate(dx < 0 ? 1 : -1);
    }
  }

  _commitOps(nextOps, pushUndo = true) {
    this._clearScrub();
    return this._commitOpsAsync(nextOps, pushUndo);
  }

  async _commitOpsAsync(nextOps, pushUndo = true) {
    if (!this.currentPhoto) return;
    const targetId = this.currentPhoto.id;
    const reqId = this._editorReqId;
    if (pushUndo) {
      this.undoStack.push(structuredClone(this.currentOps));
      this.redoStack = [];
    }
    this.currentOps = nextOps;
    const updated = await this.backend.call('Edit.setStack', {
      photo_id: targetId,
      ops: nextOps,
    });
    if (reqId !== this._editorReqId || this.currentPhoto?.id !== targetId) return;
    this.currentPhoto = updated;
    await this._refreshEditorMedia(reqId);
  }

  _upsertOp(type, op, isZero = false) {
    const next = structuredClone(this.currentOps);
    const idx = next.findIndex((o) => o.type === type);
    if (isZero) { if (idx >= 0) next.splice(idx, 1); }
    else if (idx >= 0) next[idx] = op;
    else next.push(op);
    this._commitOps(next);
  }

  _toggleOp(type) {
    const next = structuredClone(this.currentOps);
    const idx = next.findIndex((o) => o.type === type);
    if (idx >= 0) next.splice(idx, 1);
    else next.push({ type });
    this._commitOps(next);
  }

  _rotate(delta) {
    const next = structuredClone(this.currentOps);
    const idx = next.findIndex((o) => o.type === 'rotate');
    const turns = ((idx >= 0 ? next[idx].turns : 0) + delta + 4) % 4;
    if (turns === 0) { if (idx >= 0) next.splice(idx, 1); }
    else if (idx >= 0) next[idx] = { type: 'rotate', turns };
    else next.unshift({ type: 'rotate', turns });
    this._commitOps(next);
  }

  _navigate(delta) {
    if (!this.currentPhoto || !this.photos.length) return;
    const idx = this.photos.findIndex((p) => p.id === this.currentPhoto.id);
    const next = this.photos[(idx + delta + this.photos.length) % this.photos.length];
    this.openEditor(next.id, this.compareMode === 'ab' ? 'ab' : 'none');
  }

  _handleKeyDown(e) {
    const tag = e.composedPath?.()[0]?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.ctrlKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      this.renderRoot.querySelector('.search-box input')?.focus();
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      const id = this.mode === 'editor' ? this.currentPhoto?.id : this.selectedId;
      if (id) this._toggleHold(id);
      return;
    }
    if (this.mode === 'library') {
      if (e.key === 'Enter' && this.selectedId) this.openEditor(this.selectedId);
      return;
    }
    if (e.key === 'Escape') this.closeEditor();
    else if (e.key === 'ArrowLeft') this._navigate(-1);
    else if (e.key === 'ArrowRight') this._navigate(1);
    else if (e.key === ' ') {
      e.preventDefault();
      this.compareMode = this.compareMode === 'original' ? 'none' : 'original';
      this._refreshEditorMedia();
    } else if (e.key.toLowerCase() === 's' && !e.ctrlKey) {
      this._toggleStar();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      this._rotate(e.shiftKey ? 3 : 1);
    } else if (e.ctrlKey && e.key.toLowerCase() === 'z' && this.undoStack.length) {
      e.preventDefault();
      this.redoStack.push(structuredClone(this.currentOps));
      this._commitOps(this.undoStack.pop(), false);
    } else if (e.ctrlKey && e.key.toLowerCase() === 'y' && this.redoStack.length) {
      e.preventDefault();
      this.undoStack.push(structuredClone(this.currentOps));
      this._commitOps(this.redoStack.pop(), false);
    }
  }

  async _toggleStar() {
    if (!this.currentPhoto) return;
    this.currentPhoto = await this.backend.call('Metadata.setStar', {
      photo_id: this.currentPhoto.id,
      starred: !this.currentPhoto.starred,
    });
  }

  // --- Crop Pointer Handling ---

  _onCropDown(e) {
    const veil = e.currentTarget;
    const r = veil.getBoundingClientRect();
    const sx = (e.clientX - r.left) / r.width;
    const sy = (e.clientY - r.top) / r.height;
    this._cropDrag = { sx, sy, r };
    this.cropRect = { left: sx, top: sy, right: sx, bottom: sy };
    veil.setPointerCapture(e.pointerId);
  }

  _onCropMove(e) {
    if (!this._cropDrag) return;
    const { sx, sy, r } = this._cropDrag;
    const cx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    let cy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    if (this.cropRatio > 0) {
      const dxPx = (cx - sx) * r.width;
      const dyPx = Math.sign(cy - sy || 1) * (Math.abs(dxPx) / this.cropRatio);
      cy = Math.max(0, Math.min(1, sy + dyPx / r.height));
    }
    this.cropRect = {
      left: Math.min(sx, cx),
      right: Math.max(sx, cx),
      top: Math.min(sy, cy),
      bottom: Math.max(sy, cy),
    };
  }

  _onCropUp() { this._cropDrag = null; }

  _onToolPointerDown(e) {
    if (!this.canvasTool) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    if (this.canvasTool === 'retouch') {
      this._retouchStart = { nx, ny, rect };
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (this.canvasTool === 'redeye') {
      const existing = this._findOp('red_eye');
      const spots = [...(existing?.spots || []), { x: nx, y: ny, radius: this.redeyeRadius }];
      this._upsertOp('red_eye', { type: 'red_eye', spots });
    } else if (this.canvasTool === 'focal') {
      const next = structuredClone(this.currentOps);
      let touched = false;
      for (const op of next) {
        if (op.type === 'focal_bw' || op.type === 'soft_focus') {
          op.center_x = nx;
          op.center_y = ny;
          touched = true;
        }
      }
      if (touched) this._commitOps(next);
      this.canvasTool = '';
    }
  }

  _onToolPointerUp(e) {
    if (this.canvasTool !== 'retouch' || !this._retouchStart) return;
    const { nx: dx, ny: dy, rect } = this._retouchStart;
    this._retouchStart = null;
    let sx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    let sy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    if (Math.hypot(sx - dx, sy - dy) < 0.01) {
      sx = Math.max(0.02, Math.min(0.98, dx + this.retouchRadius * 2.2));
      sy = dy;
    }
    const existing = this._findOp('retouch');
    const strokes = [...(existing?.strokes || []), { dst_x: dx, dst_y: dy, src_x: sx, src_y: sy, radius: this.retouchRadius }];
    this._upsertOp('retouch', { type: 'retouch', strokes });
  }

  // --- Render Helpers ---

  _findOp(t) { return this.currentOps.find((o) => o.type === t); }

  _renderTopbar() {
    return html`
      <header class="topbar">
        <div class="row topbar-left">
          ${this.mode === 'editor'
            ? html`<button class="btn btn-primary" @click=${() => this.closeEditor()}>← <span class="btn-label-sm">Library</span></button>`
            : html`<button class="btn btn-ghost" title="Toggle folders" @click=${() => (this.sidebarOpen = !this.sidebarOpen)}>☰</button>`}
          <div class="brand">
            <span class="brand-mark">P</span>
            <span class="brand-name">PhotoDeck</span>
          </div>
          <span class="mode-pill" title="100% client-side standalone browser studio">
            ● ${this.backendLabel}
          </span>
          <span class="status-pill">${this.statusText}</span>
        </div>

        ${this.mode === 'library' ? html`
          <div class="row topbar-filters">
            <div class="search-box">
              <input type="search" placeholder="Search… (Ctrl+F)" .value=${this.query}
                @input=${(e) => { this.query = e.target.value; this.refreshPhotos(); }} />
            </div>
            <button class="btn ${this.starredOnly ? 'active' : ''}" title="Starred" @click=${() => { this.starredOnly = !this.starredOnly; this.refreshPhotos(); }}>★</button>
            <button class="btn ${this.editedOnly ? 'active' : ''}" title="Edited" @click=${() => { this.editedOnly = !this.editedOnly; this.refreshPhotos(); }}>✎</button>
            <button class="btn ${this.videosOnly ? 'active' : ''}" title="Videos" @click=${() => { this.videosOnly = !this.videosOnly; this.refreshPhotos(); }}>🎬</button>
            <button class="btn ${this.rawOnly ? 'active' : ''}" title="RAW" @click=${() => { this.rawOnly = !this.rawOnly; this.refreshPhotos(); }}>RAW</button>
            <button class="btn ${this.modelsOnly ? 'active' : ''}" title="3D Models (STL / OpenSCAD)" @click=${() => { this.modelsOnly = !this.modelsOnly; this.refreshPhotos(); }}>🧊<span class="btn-label-sm"> 3D</span></button>
            <button class="btn ${this.duplicatesMode ? 'active' : ''}" title="Find Duplicates" @click=${async () => {
              this.duplicatesMode = !this.duplicatesMode;
              if (this.duplicatesMode) await this._loadDuplicates();
              else await this.refreshPhotos();
            }}>⧉<span class="btn-label-sm"> Dupes</span></button>
          </div>
        ` : ''}

        <div class="row topbar-actions">
          ${this.mode === 'library' ? html`
            <label class="density-slider">
              <input type="range" min="110" max="320" .value=${String(this.thumbSize)}
                @input=${(e) => { this.thumbSize = Number(e.target.value); this._recomputeVirtualWindow(); }} />
            </label>
          ` : ''}
          ${this.backendMode === 'web' ? html`
            <button class="btn" title="WASM Thumbnailer Plugins" @click=${() => (this.modal = 'plugins')}>🧩<span class="btn-label-sm"> Plugins (${this.wasmPlugins.filter((p) => p.enabled).length})</span></button>
            <button class="btn" title="Pick Photos / Videos / 3D Models" @click=${() => this._triggerFilePicker()}>🖼️<span class="btn-label-sm"> Files</span></button>
            <button class="btn btn-primary" title="Open Local Folder (FSA)" @click=${() => this._openFsaFolder()}>📂<span class="btn-label-sm"> Folder</span></button>
          ` : html`
            <button class="btn" title="Rescan" @click=${async () => { await this.backend.call('Library.scan'); await this.refreshAll(); }}>↻</button>
            <button class="btn btn-primary" @click=${() => (this.modal = 'add-root')}>+<span class="btn-label-sm"> Folder</span></button>
          `}
        </div>
      </header>
    `;
  }

  _renderLibrary() {
    const startIdx = this._vStartRow * this._vCols;
    const endIdx = Math.min(this.photos.length, this._vEndRow * this._vCols);
    const gap = 10;
    const stride = this._vCardH + gap;
    const visibleTiles = [];

    for (let i = startIdx; i < endIdx; i++) {
      const p = this.photos[i];
      const row = Math.floor(i / this._vCols);
      const col = i % this._vCols;
      const isHeld = this.heldIds.has(p.id);
      const label = p.caption ? `${p.caption} · ${p.filename}` : p.filename;
      const thumbSrc = this._thumbFor(p);
      visibleTiles.push(html`
        <div class="tile ${thumbSrc ? '' : 'loading'} ${this.selectedId === p.id ? 'selected' : ''} ${isHeld ? 'held' : ''}"
             style="left:${col * (this._vCardW + gap)}px;top:${row * stride}px;width:${this._vCardW}px;height:${this._vCardH}px"
             @click=${() => {
               this.selectedId = p.id;
               if (window.innerWidth <= 820) this.openEditor(p.id);
             }}
             @dblclick=${() => this.openEditor(p.id)}>
          ${thumbSrc ? html`<img src=${thumbSrc} loading="lazy" decoding="async" alt=${p.filename} />` : ''}
          <div class="tile-top">
            <button class="tile-hold" title="Hold in Photo Tray (Ctrl+H)" @click=${(e) => this._toggleHold(p.id, e)}>${isHeld ? '✓' : '+'}</button>
            <div class="badges">
              ${p.kind === 'video' ? html`<span class="chip-badge video">▶ VIDEO</span>` : ''}
              ${p.kind === 'raw' ? html`<span class="chip-badge raw">RAW</span>` : ''}
              ${p.kind === 'model3d' || p.kind === 'plugin' || p.kind === 'asset' ? html`<span class="chip-badge plugin">${(p.filename.split('.').pop() || '3D').toUpperCase()}</span>` : ''}
              ${p.starred ? html`<span class="chip-badge star">★</span>` : ''}
              ${p.has_edits ? html`<span class="chip-badge edit">●</span>` : ''}
            </div>
          </div>
          <div class="tile-foot" title=${label}>${label}</div>
        </div>
      `);
    }

    const totalAll = this.folders.reduce((a, f) => a + f.photo_count, 0);

    return html`
      <div class="workspace">
        <aside class="sidebar ${this.sidebarOpen ? '' : 'collapsed'}">
          <div class="side-group">
            <div class="side-label">Library</div>
            <button class="folder-btn ${!this.duplicatesMode && !this.activeFolderId ? 'active' : ''}"
              @click=${() => { this.duplicatesMode = false; this.activeFolderId = ''; this.refreshPhotos(); }}>
              <span class="folder-name">All Media</span>
              <span class="folder-cnt">${totalAll}</span>
            </button>
          </div>
          <div class="side-group scroll">
            <div class="side-label">Folders</div>
            ${this.folders.map((f) => html`
              <button class="folder-btn ${!this.duplicatesMode && this.activeFolderId === f.id ? 'active' : ''}"
                title=${f.path}
                @click=${() => { this.duplicatesMode = false; this.activeFolderId = f.id; this.refreshPhotos(); }}>
                <span class="folder-name">${f.name}</span>
                <span class="folder-cnt">${f.photo_count}</span>
              </button>
            `)}
          </div>
          ${this.backendMode === 'web' && this.cacheInfo?.savedFolders?.length ? html`
            <div class="side-group">
              <div class="side-label">Saved (IndexedDB)</div>
              ${this.cacheInfo.savedFolders.map((sf) => html`
                <div class="folder-btn" style="padding-right:4px">
                  <span class="folder-name" title="Reopen ${sf.name}" @click=${() => this._reopenSavedFolder(sf.id)}>↻ ${sf.name}</span>
                  <button class="btn btn-sm btn-ghost" style="height:20px;padding:0 5px" title="Forget saved folder"
                    @click=${(e) => { e.stopPropagation(); this.backend.removeSavedFolder(sf.id); }}>✕</button>
                </div>
              `)}
            </div>
          ` : ''}
          ${this.backendMode === 'web' && this.cacheInfo ? html`
            <div class="cache-box">
              <div class="cache-row">
                <span>
                  ${this.cacheInfo.mode === 'fsa-folder'
                    ? `💾 Cache: ${this.cacheInfo.cacheFolderName}`
                    : this.cacheInfo.cacheNeedsPermission
                      ? `💾 Cache paused: ${this.cacheInfo.cacheFolderName}`
                      : `💾 Cache: IndexedDB (${this.cacheInfo.idbThumbCount})`}
                </span>
              </div>
              <div class="cache-row">
                ${this.cacheInfo.cacheNeedsPermission ? html`
                  <button class="btn btn-sm btn-primary" @click=${() => this._resumeCacheFolder()}>↻ Grant Cache</button>
                ` : html`
                  <button class="btn btn-sm" title="Pick a second local folder for persistent thumbnail caching" @click=${() => this._pickCacheFolder()}>
                    ${this.cacheInfo.mode === 'fsa-folder' ? 'Change Dir' : '+ Cache Folder'}
                  </button>
                `}
                ${this.cacheInfo.cacheFolderName ? html`
                  <button class="btn btn-sm btn-ghost" title="Detach cache folder" @click=${() => this._detachCacheFolder()}>Detach</button>
                ` : ''}
                <button class="btn btn-sm btn-ghost" title="Clear cached thumbnails" @click=${() => this._clearThumbCache()}>Clear</button>
              </div>
            </div>
          ` : ''}
          <div class="side-footer" title=${this.roots.join(', ')}>
            ${this.roots.length ? this.roots.join(', ') : (this.backendMode === 'web' ? '100% client-side · private' : 'No folders watched')}
          </div>
        </aside>

        <section class="grid-wrap" @scroll=${() => this._recomputeVirtualWindow()}>
          ${this.duplicatesMode ? this._renderDuplicates() : this.photos.length === 0 ? html`
            <div class="hero">
              <h2>Fast, private photo studio</h2>
              <p>${this.backendMode === 'web'
                ? 'Open a local folder, pick photos, or drag & drop anywhere — everything runs client-side in your browser tab. Close the tab when done, zero drama.'
                : 'Add a folder path to scan recursively at native disk speed with live watching.'}</p>
              <div class="hero-actions">
                <button class="btn btn-primary" @click=${() => this._openFsaFolder()}>📂 Open Folder (FSA)</button>
                <button class="btn" @click=${() => this._triggerFilePicker()}>🖼️ Pick Photos / Videos / 3D</button>
                <button class="btn" title="Optional second folder for disk thumbnail cache" @click=${() => this._pickCacheFolder()}>💾 Cache Folder</button>
              </div>
              ${this.backendMode === 'web' && this.cacheInfo?.savedFolders?.length ? html`
                <div class="saved-list">
                  <div class="side-label">Saved Folders (1-click reopen)</div>
                  <div class="saved-chips">
                    ${this.cacheInfo.savedFolders.map((sf) => html`
                      <span class="saved-chip">
                        <button @click=${() => this._reopenSavedFolder(sf.id)}>↻ ${sf.name}</button>
                        <button title="Forget" @click=${() => this.backend.removeSavedFolder(sf.id)}>×</button>
                      </span>
                    `)}
                  </div>
                </div>
              ` : ''}
              <div class="hero-note">Non-destructive edits saved to <code>.photodeck.ini</code> · Originals never touched</div>
            </div>
          ` : html`
            <div class="vgrid-spacer" style="height:${this._vTotalH}px">
              ${visibleTiles}
            </div>
          `}
        </section>

        ${this.heldIds.size > 0 ? this._renderTray() : ''}
      </div>
    `;
  }

  _renderDuplicates() {
    if (!this.duplicates.length) {
      return html`<div class="hero"><h2>No exact duplicates</h2><p>Every indexed file has a unique content hash.</p></div>`;
    }
    const wasted = this.duplicates.reduce((a, g) => a + g.size_bytes * (g.photos.length - 1), 0);
    return html`
      <div class="dupes">
        <div class="status-pill">Found <strong>${this.duplicates.length}</strong> duplicate group(s) · ~${formatBytes(wasted)} reclaimable</div>
        ${this.duplicates.map((g) => html`
          <div class="dupe-card">
            <div class="dupe-head">
              <strong>${g.photos.length} identical files · ${formatBytes(g.size_bytes)} each</strong>
              <span>${g.hash.slice(0, 12)}…</span>
            </div>
            <div class="dupe-grid">
              ${g.photos.map((p) => html`
                <div class="dupe-tile" title=${p.path} @click=${() => this.openEditor(p.id)}>
                  <img src=${this._thumbFor(p)} loading="lazy" alt="" />
                  <div class="dupe-path">${p.path}</div>
                </div>
              `)}
            </div>
          </div>
        `)}
      </div>
    `;
  }

  _renderTray() {
    const ids = Array.from(this.heldIds);
    return html`
      <div class="tray-dock">
        <strong style="font-size:12px;color:var(--pd-accent)">${ids.length} held</strong>
        <div class="tray-strip">
          ${ids.map((id) => {
            const p = this.photoById.get(id);
            return p ? html`
              <div class="tray-mini" title=${p.filename} @click=${() => this.openEditor(p.id)}
                   @contextmenu=${(e) => { e.preventDefault(); this._toggleHold(id); }}>
                <img src=${this._thumbFor(p)} alt="" />
              </div>` : '';
          })}
        </div>
        <button class="btn btn-sm" ?disabled=${ids.length < 2} @click=${() => this.openEditor(ids[0], 'ab', ids[1])}>A/B</button>
        <button class="btn btn-sm" @click=${async () => {
          if (!this.clipboardOps) return this._notify('Copy FX from a photo first');
          await this.backend.call('Edit.batchApply', { photo_ids: ids, ops: this.clipboardOps, replace: false });
          this._notify(`Applied effects to ${ids.length} item(s)`);
        }}>Paste FX</button>
        <button class="btn btn-sm" @click=${() => this.backend.call('Edit.batchApply', { photo_ids: ids, ops: [{ type: 'feeling_lucky' }], replace: false })}>✨ Lucky</button>
        <button class="btn btn-sm" @click=${() => this.backend.call('Edit.batchApply', { photo_ids: ids, ops: [{ type: 'bw' }], replace: false })}>B&amp;W</button>
        <button class="btn btn-sm" @click=${() => this.backend.call('Edit.batchApply', { photo_ids: ids, ops: [{ type: 'rotate', turns: 1 }], replace: false })}>↻</button>
        <button class="btn btn-sm btn-primary" @click=${() => this._openExport(ids)}>Export</button>
        <button class="btn btn-sm btn-ghost" @click=${() => (this.heldIds = new Set())}>✕</button>
      </div>
    `;
  }

  _renderEditor() {
    const p = this.currentPhoto;
    if (!p) return '';
    const idx = this.photos.findIndex((x) => x.id === p.id);
    const isVideo = p.kind === 'video';
    const isModel3d = p.kind === 'model3d';
    const isScad = isModel3d && (p.filename || '').toLowerCase().endsWith('.scad');
    const tunBase = this._findOp('tuning') || { fill_light: 0, highlights: 0, shadows: 0, color_temp: 0 };
    const s = this.scrubPreview || {};
    const tun = {
      fill_light: s.fill_light ?? tunBase.fill_light,
      highlights: s.highlights ?? tunBase.highlights,
      shadows: s.shadows ?? tunBase.shadows,
      color_temp: s.color_temp ?? tunBase.color_temp,
    };
    const str = s.straighten ?? (this._findOp('straighten')?.angle_deg ?? 0);
    const sat = s.saturation ?? (this._findOp('saturation')?.amount ?? 0);
    const shp = s.sharpen ?? (this._findOp('sharpen')?.amount ?? 0);
    const vig = s.vignette ?? (this._findOp('vignette')?.strength ?? 0);
    const trim = this._findOp('video_trim');
    const liveStyle = this._liveScrubStyle();

    const updateTuning = (patch) => {
      const next = { type: 'tuning', ...tunBase, ...patch };
      const zero = next.fill_light === 0 && next.highlights === 0 && next.shadows === 0 && Math.abs(next.color_temp) < 0.001;
      this._upsertOp('tuning', next, zero);
    };

    return html`
      <div class="editor ${this.mobileInspectorOpen ? 'inspect-open' : ''}">
        <div class="stage-col">
          <div class="stage-hud">
            <div class="row" style="flex-shrink:0">
              <button class="btn btn-sm" @click=${() => this._navigate(-1)}>◀</button>
              <span class="status-pill">${idx >= 0 ? `${idx + 1} / ${this.photos.length}` : '—'}</span>
              <button class="btn btn-sm" @click=${() => this._navigate(1)}>▶</button>
              <span class="filename" title=${p.filename}>${p.filename}</span>
            </div>
            <div class="row" style="flex-shrink:0">
              <button class="btn btn-sm mobile-only ${this.mobileInspectorOpen ? 'active' : 'btn-primary'}"
                      @click=${() => (this.mobileInspectorOpen = !this.mobileInspectorOpen)}>
                ${this.mobileInspectorOpen ? '✕ Done' : '🎛 Adjust'}
              </button>
              <button class="btn btn-sm ${this.heldIds.has(p.id) ? 'active' : ''}" title="Hold in Tray" @click=${() => this._toggleHold(p.id)}>📌<span class="btn-label-sm"> Hold</span></button>
              <button class="btn btn-sm ${p.starred ? 'active' : ''}" title="Star" @click=${() => this._toggleStar()}>${p.starred ? '★' : '☆'}<span class="btn-label-sm"> ${p.starred ? 'Starred' : 'Star'}</span></button>
              ${isModel3d ? html`
                <button class="btn btn-sm" title="Reset 3D camera" @click=${() => this._getModel3dViewer()?.resetCamera?.()}>⌖ Reset</button>
                <button class="btn btn-sm ${this.model3dMaterial === 'wireframe' ? 'active' : ''}" title="Toggle wireframe"
                        @click=${() => { this.model3dMaterial = this.model3dMaterial === 'wireframe' ? 'studio' : 'wireframe'; }}>Wire</button>
                <button class="btn btn-sm ${this.model3dGrid ? 'active' : ''}" title="Toggle build-plate grid"
                        @click=${() => { this.model3dGrid = !this.model3dGrid; }}>Grid</button>
                <button class="btn btn-sm ${this.model3dAutoRotate ? 'active' : ''}" title="Auto-rotate"
                        @click=${() => { this.model3dAutoRotate = !this.model3dAutoRotate; }}>↻ Auto</button>
                <button class="btn btn-sm btn-primary" title="Download STL" @click=${() => this._downloadCurrentStl()}>⬇ STL</button>
              ` : !isVideo ? html`
                <button class="btn btn-sm" title="Rotate CCW" @click=${() => this._rotate(3)}>↺</button>
                <button class="btn btn-sm" title="Rotate CW" @click=${() => this._rotate(1)}>↻</button>
                <button class="btn btn-sm ${this.compareMode === 'original' ? 'active' : ''}" @click=${() => { this.compareMode = this.compareMode === 'original' ? 'none' : 'original'; this._refreshEditorMedia(); }}>Orig</button>
                <button class="btn btn-sm ${this.compareMode === 'aa' ? 'active' : ''}" @click=${() => { this.compareMode = this.compareMode === 'aa' ? 'none' : 'aa'; this._refreshEditorMedia(); }}>A/A</button>
                <button class="btn btn-sm ${this.compareMode === 'ab' ? 'active' : ''}" @click=${() => { this.compareMode = this.compareMode === 'ab' ? 'none' : 'ab'; this._refreshEditorMedia(); }}>A/B</button>
                <button class="btn btn-sm ${this.zoom1to1 ? 'active' : ''}" @click=${() => (this.zoom1to1 = !this.zoom1to1)}>1:1</button>
              ` : ''}
            </div>
          </div>

          <div class="canvas-area ${this.zoom1to1 ? 'zoom1' : ''}"
               @touchstart=${isModel3d ? null : this._onStageTouchStart}
               @touchend=${isModel3d ? null : this._onStageTouchEnd}>
            ${isModel3d ? html`
              ${this.model3dReady ? html`
                <pd-model3d-viewer
                  .file=${this.backend.getFile(p)}
                  .materialMode=${this.model3dMaterial}
                  .showGrid=${this.model3dGrid}
                  .autoRotate=${this.model3dAutoRotate}
                  @model-stats=${this._onModel3dStats}
                  @scad-loaded=${this._onScadLoaded}>
                </pd-model3d-viewer>
              ` : html`<div class="stage-loading">Loading 3D viewer…</div>`}
            ` : isVideo ? html`
              <video class="stage-video" controls playsinline src=${this.backend.getMediaUrl(p)}></video>
            ` : (this.compareMode === 'aa' || this.compareMode === 'ab') ? html`
              <div class="compare-grid">
                <div class="compare-cell"><span class="compare-tag">${this.compareLeftLabel}</span><img src=${this.compareLeftUrl} alt="" /></div>
                <div class="compare-cell"><span class="compare-tag">${this.compareRightLabel}</span><img src=${this.compareRightUrl} alt="" /></div>
              </div>
            ` : this.previewError ? html`
              <div class="unreadable-card">
                <h3>Cannot read file</h3>
                <p>${p.filename} — ${this.previewError}</p>
                <div class="row" style="justify-content:center">
                  <button class="btn btn-sm" @click=${() => this._navigate(-1)}>◀ Previous</button>
                  <button class="btn btn-sm btn-primary" @click=${() => this._navigate(1)}>Next ▶</button>
                </div>
              </div>
            ` : html`
              <div class="img-frame">
                ${this.previewUrl ? html`
                  <img src=${this.previewUrl} alt=${p.filename} draggable="false" style=${liveStyle}
                       @load=${(e) => this._onPreviewImgLoad(p, e)}
                       @error=${() => this._onPreviewImgError(p)} />
                ` : html`<div class="stage-loading">Loading ${p.filename}…</div>`}
                ${this.cropMode && this.previewUrl ? html`
                  <div class="crop-veil" @pointerdown=${this._onCropDown} @pointermove=${this._onCropMove} @pointerup=${this._onCropUp}>
                    <div class="crop-rect" style="left:${this.cropRect.left * 100}%;top:${this.cropRect.top * 100}%;width:${(this.cropRect.right - this.cropRect.left) * 100}%;height:${(this.cropRect.bottom - this.cropRect.top) * 100}%"></div>
                  </div>
                ` : this.canvasTool && this.previewUrl ? html`
                  <div class="crop-veil" style="background:transparent"
                       @pointerdown=${this._onToolPointerDown}
                       @pointerup=${this._onToolPointerUp}></div>
                ` : ''}
              </div>
              ${this.compareMode === 'original' ? html`<div class="orig-pill">ORIGINAL</div>`
                : this.canvasTool === 'retouch' ? html`<div class="orig-pill">RETOUCH: CLICK OR DRAG TO SOURCE</div>`
                : this.canvasTool === 'redeye' ? html`<div class="orig-pill">RED EYE: CLICK EACH EYE</div>`
                : this.canvasTool === 'focal' ? html`<div class="orig-pill">CLICK PHOTO TO SET FOCAL POINT</div>`
                : ''}
            `}
          </div>

          <div class="caption-dock">
            <input type="text" placeholder="Add a caption… (Enter to save)" .value=${p.caption || ''}
              @keydown=${async (e) => {
                if (e.key === 'Enter') {
                  e.target.blur();
                  await this.backend.call('Metadata.setCaption', { photo_id: p.id, caption: e.target.value });
                  this._notify('Caption saved');
                }
              }} />
          </div>
        </div>

        <aside class="inspector">
          <div class="insp-mobile-head">
            <span class="side-label" style="padding:0">Adjustments</span>
            <button class="btn btn-sm" @click=${() => (this.mobileInspectorOpen = false)}>✕ Hide</button>
          </div>
          ${isModel3d ? html`
            <div class="insp-sec">
              <div class="side-label">3D Viewport</div>
              <div class="chips" style="margin-bottom:8px">
                ${[['studio', 'Studio'], ['clay', 'Clay'], ['metal', 'Metal'], ['wireframe', 'Wireframe']].map(([m, label]) => html`
                  <button class="btn btn-sm ${this.model3dMaterial === m ? 'active' : ''}" @click=${() => { this.model3dMaterial = m; }}>${label}</button>
                `)}
              </div>
              <div class="tool-grid">
                <button class="btn ${this.model3dGrid ? 'active' : ''}" @click=${() => { this.model3dGrid = !this.model3dGrid; }}>▦ Grid</button>
                <button class="btn ${this.model3dAutoRotate ? 'active' : ''}" @click=${() => { this.model3dAutoRotate = !this.model3dAutoRotate; }}>↻ Spin</button>
                <button class="btn" @click=${() => this._getModel3dViewer()?.resetCamera?.()}>⌖ Reset View</button>
                <button class="btn" @click=${() => this._snapshotCurrent3d()}>📷 PNG Snap</button>
              </div>
              <div class="chips" style="margin-top:8px">
                <button class="btn btn-sm btn-primary" ?disabled=${!this.model3dStats?.hasStl} @click=${() => this._downloadCurrentStl()}>⬇ Download STL</button>
              </div>
            </div>

            ${isScad ? html`
              <div class="insp-sec">
                <div class="side-label">OpenSCAD (Experimental)</div>
                ${this.scadParams.length > 0 ? html`
                  ${this.scadParams.map((param) => html`
                    <div class="scad-param">
                      <div class="sp-row">
                        <label>${param.name}</label>
                        ${param.type === 'boolean' ? html`
                          <input type="checkbox" ?checked=${Boolean(this.scadParamValues[param.name])}
                            @change=${(e) => { this.scadParamValues = { ...this.scadParamValues, [param.name]: e.target.checked }; }} />
                        ` : html`<span style="color:var(--pd-text)">${this.scadParamValues[param.name]}</span>`}
                      </div>
                      ${param.type === 'select' ? html`
                        <select @change=${(e) => { this.scadParamValues = { ...this.scadParamValues, [param.name]: e.target.value }; }}>
                          ${param.options.map((opt) => html`<option value=${opt} ?selected=${String(this.scadParamValues[param.name]) === String(opt)}>${opt}</option>`)}
                        </select>
                      ` : param.type === 'number' ? html`
                        <input type="number" .value=${String(this.scadParamValues[param.name] ?? '')}
                          min=${param.min ?? ''} max=${param.max ?? ''} step=${param.step || 'any'}
                          @input=${(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isNaN(v)) this.scadParamValues = { ...this.scadParamValues, [param.name]: v };
                          }} />
                      ` : param.type === 'boolean' ? '' : html`
                        <input type="text" .value=${String(this.scadParamValues[param.name] ?? '')}
                          @input=${(e) => { this.scadParamValues = { ...this.scadParamValues, [param.name]: e.target.value }; }} />
                      `}
                    </div>
                  `)}
                  <button class="btn btn-sm btn-primary" style="width:100%" ?disabled=${this.model3dStats?.loading}
                          @click=${() => this._recompileScad({ fromCode: false })}>
                    ${this.model3dStats?.loading ? '⏳ Compiling…' : '▶ Render Parameters'}
                  </button>
                ` : html`<div class="status-pill" style="margin-bottom:8px">No top-level customizer parameters detected.</div>`}

                <div class="chips" style="margin-top:8px">
                  <button class="btn btn-sm" @click=${() => { this.scadShowCode = !this.scadShowCode; }}>
                    ${this.scadShowCode ? '▾ Hide SCAD Code' : '▸ Edit SCAD Code'}
                  </button>
                </div>
                ${this.scadShowCode ? html`
                  <textarea class="scad-code" .value=${this.scadCode}
                    @input=${(e) => { this.scadCode = e.target.value; }}></textarea>
                  <button class="btn btn-sm btn-primary" style="width:100%;margin-top:6px" ?disabled=${this.model3dStats?.loading}
                          @click=${() => this._recompileScad({ fromCode: true })}>
                    ${this.model3dStats?.loading ? '⏳ Compiling…' : '▶ Compile Code'}
                  </button>
                ` : ''}
              </div>
            ` : ''}

            <div class="insp-sec" style="border-bottom:none">
              <div class="side-label" style="padding:0">3D Mesh Info</div>
              <dl class="exif" style="margin-top:8px">
                <dt>Format</dt><dd>${this.model3dStats?.format || (isScad ? 'SCAD' : 'STL')}</dd>
                <dt>Triangles</dt><dd>${this.model3dStats?.triangles ? this.model3dStats.triangles.toLocaleString() : '—'}</dd>
                <dt>Bounds (mm)</dt><dd>${this.model3dStats?.sizeX != null ? `${this.model3dStats.sizeX} × ${this.model3dStats.sizeY} × ${this.model3dStats.sizeZ}` : '—'}</dd>
                <dt>Size</dt><dd>${formatBytes(p.size_bytes)}</dd>
                <dt>Date</dt><dd>${new Date(p.mtime * 1000).toLocaleDateString()}</dd>
              </dl>
            </div>
          ` : isVideo ? html`
            <div class="insp-sec">
              <div class="side-label">Video Tools</div>
              <div class="tool-grid">
                <button class="btn" @click=${() => {
                  const t = this.renderRoot.querySelector('video.stage-video')?.currentTime || 0;
                  this._upsertOp('video_trim', { type: 'video_trim', start_sec: t, end_sec: trim?.end_sec > t ? trim.end_sec : null });
                }}>[ Set In</button>
                <button class="btn" @click=${() => {
                  const t = this.renderRoot.querySelector('video.stage-video')?.currentTime || 0;
                  this._upsertOp('video_trim', { type: 'video_trim', start_sec: trim && trim.start_sec < t ? trim.start_sec : 0, end_sec: t });
                }}>] Set Out</button>
                <button class="btn" @click=${() => this._upsertOp('video_trim', null, true)}>Reset Trim</button>
                <button class="btn btn-primary" @click=${async () => {
                  const t = this.renderRoot.querySelector('video.stage-video')?.currentTime || 0;
                  try {
                    const res = await this.backend.call('Video.snapshot', { photo_id: p.id, time_sec: t });
                    this._notify(`Saved snapshot`);
                    console.info('Snapshot:', res.saved_path);
                  } catch (err) { this._notify(err.message); }
                }}>📷 Snapshot</button>
              </div>
              <div class="status-pill">${trim ? `Trim: ${trim.start_sec.toFixed(1)}s → ${trim.end_sec != null ? trim.end_sec.toFixed(1) + 's' : 'end'}` : 'No trim points set'}</div>
            </div>
          ` : html`
            <div class="seg-tabs">
              ${['basic', 'tuning', 'effects', 'creative'].map((t) => html`
                <button class="seg-tab ${this.activeTab === t ? 'active' : ''}" @click=${() => (this.activeTab = t)}>
                  ${t === 'basic' ? 'Basic' : t === 'tuning' ? 'Tone' : t === 'effects' ? 'FX' : 'Creative'}
                </button>
              `)}
            </div>

            ${this.activeTab === 'basic' ? html`
              <div class="insp-sec">
                <div class="tool-grid">
                  <button class="btn ${this._findOp('feeling_lucky') ? 'active' : ''}" @click=${() => this._toggleOp('feeling_lucky')}>✨ Lucky</button>
                  <button class="btn ${this._findOp('auto_contrast') ? 'active' : ''}" @click=${() => this._toggleOp('auto_contrast')}>◐ Contrast</button>
                  <button class="btn ${this._findOp('auto_color') ? 'active' : ''}" @click=${() => this._toggleOp('auto_color')}>🎨 Color</button>
                  <button class="btn ${this.cropMode ? 'active' : ''}" @click=${() => {
                    this.canvasTool = '';
                    this.cropMode = !this.cropMode;
                    if (this.cropMode) this.cropRect = { left: 0.1, top: 0.1, right: 0.9, bottom: 0.9 };
                  }}>✂ Crop</button>
                  <button class="btn ${this.canvasTool === 'retouch' ? 'active' : ''}" @click=${() => {
                    this.cropMode = false;
                    this.canvasTool = this.canvasTool === 'retouch' ? '' : 'retouch';
                  }}>🩹 Retouch</button>
                  <button class="btn ${this.canvasTool === 'redeye' ? 'active' : ''}" @click=${() => {
                    this.cropMode = false;
                    this.canvasTool = this.canvasTool === 'redeye' ? '' : 'redeye';
                  }}>👁 Red Eye</button>
                </div>

                ${this.canvasTool === 'retouch' ? html`
                  <div class="subcard">
                    <div class="slider-row">
                      <div class="slider-head"><strong>Brush Radius</strong><span>${(this.retouchRadius * 100).toFixed(1)}%</span></div>
                      <input type="range" min="0.01" max="0.12" step="0.005" .value=${String(this.retouchRadius)}
                        @input=${(e) => (this.retouchRadius = Number(e.target.value))} />
                    </div>
                    <div class="row" style="justify-content:space-between">
                      <span class="status-pill">${this._findOp('retouch')?.strokes?.length || 0} stroke(s)</span>
                      <button class="btn btn-sm" @click=${() => {
                        const ex = this._findOp('retouch');
                        if (!ex?.strokes?.length) return;
                        const next = ex.strokes.slice(0, -1);
                        this._upsertOp('retouch', { type: 'retouch', strokes: next }, next.length === 0);
                      }}>Undo Stroke</button>
                    </div>
                  </div>
                ` : this.canvasTool === 'redeye' ? html`
                  <div class="subcard">
                    <div class="slider-row">
                      <div class="slider-head"><strong>Spot Radius</strong><span>${(this.redeyeRadius * 100).toFixed(1)}%</span></div>
                      <input type="range" min="0.008" max="0.09" step="0.004" .value=${String(this.redeyeRadius)}
                        @input=${(e) => (this.redeyeRadius = Number(e.target.value))} />
                    </div>
                    <div class="row" style="justify-content:space-between">
                      <span class="status-pill">${this._findOp('red_eye')?.spots?.length || 0} spot(s)</span>
                      <button class="btn btn-sm" @click=${() => {
                        const ex = this._findOp('red_eye');
                        if (!ex?.spots?.length) return;
                        const next = ex.spots.slice(0, -1);
                        this._upsertOp('red_eye', { type: 'red_eye', spots: next }, next.length === 0);
                      }}>Undo Spot</button>
                    </div>
                  </div>
                ` : ''}

                ${this.cropMode ? html`
                  <div class="subcard">
                    <div class="chips">
                      ${[['Free', 0], ['4×6', 1.5], ['5×7', 1.4], ['16:9', 1.7778], ['1:1', 1]].map(([lbl, r]) => html`
                        <button class="btn btn-sm ${this.cropRatio === r ? 'active' : ''}" @click=${() => (this.cropRatio = r)}>${lbl}</button>
                      `)}
                    </div>
                    <div class="row">
                      <button class="btn btn-sm btn-primary" @click=${() => {
                        if (this.cropRect.right - this.cropRect.left > 0.02) this._upsertOp('crop', { type: 'crop', ...this.cropRect });
                        this.cropMode = false;
                      }}>Apply Crop</button>
                      <button class="btn btn-sm" @click=${() => (this.cropMode = false)}>Cancel</button>
                    </div>
                  </div>
                ` : ''}

                <div class="slider-row">
                  <div class="slider-head"><strong>Straighten</strong><span>${str.toFixed(1)}°</span></div>
                  <input type="range" min="-10" max="10" step="0.2" .value=${String(str)}
                    @input=${(e) => this._setScrub({ straighten: Number(e.target.value) })}
                    @change=${(e) => { const v = Number(e.target.value); this._upsertOp('straighten', { type: 'straighten', angle_deg: v }, Math.abs(v) < 0.05); }} />
                </div>
              </div>
            ` : this.activeTab === 'tuning' ? html`
              <div class="insp-sec">
                <div class="slider-row">
                  <div class="slider-head"><strong>Fill Light</strong><span>${Math.round(tun.fill_light * 100)}%</span></div>
                  <input type="range" min="0" max="1" step="0.02" .value=${String(tun.fill_light)}
                    @input=${(e) => this._setScrub({ fill_light: Number(e.target.value) })}
                    @change=${(e) => updateTuning({ fill_light: Number(e.target.value) })} />
                </div>
                <div class="slider-row">
                  <div class="slider-head"><strong>Highlights</strong><span>${Math.round(tun.highlights * 100)}%</span></div>
                  <input type="range" min="0" max="1" step="0.02" .value=${String(tun.highlights)}
                    @input=${(e) => this._setScrub({ highlights: Number(e.target.value) })}
                    @change=${(e) => updateTuning({ highlights: Number(e.target.value) })} />
                </div>
                <div class="slider-row">
                  <div class="slider-head"><strong>Shadows</strong><span>${Math.round(tun.shadows * 100)}%</span></div>
                  <input type="range" min="0" max="1" step="0.02" .value=${String(tun.shadows)}
                    @input=${(e) => this._setScrub({ shadows: Number(e.target.value) })}
                    @change=${(e) => updateTuning({ shadows: Number(e.target.value) })} />
                </div>
                <div class="slider-row">
                  <div class="slider-head"><strong>Temperature</strong><span>${Math.round(tun.color_temp * 100)}</span></div>
                  <input type="range" min="-1" max="1" step="0.04" .value=${String(tun.color_temp)}
                    @input=${(e) => this._setScrub({ color_temp: Number(e.target.value) })}
                    @change=${(e) => updateTuning({ color_temp: Number(e.target.value) })} />
                </div>
                <div class="slider-row">
                  <div class="slider-head"><strong>Clarity</strong><span>${Math.round((this._findOp('clarity')?.amount ?? 0) * 100)}%</span></div>
                  <input type="range" min="0" max="1" step="0.04" .value=${String(this._findOp('clarity')?.amount ?? 0)}
                    @change=${(e) => { const v = Number(e.target.value); this._upsertOp('clarity', { type: 'clarity', amount: v }, v < 0.02); }} />
                </div>
              </div>
            ` : this.activeTab === 'effects' ? html`
              <div class="insp-sec">
                <div class="tool-grid">
                  <button class="btn ${this._findOp('bw') ? 'active' : ''}" @click=${() => this._toggleOp('bw')}>B&amp;W</button>
                  <button class="btn ${this._findOp('sepia') ? 'active' : ''}" @click=${() => this._toggleOp('sepia')}>Sepia</button>
                  <button class="btn ${this._findOp('warmify') ? 'active' : ''}" @click=${() => this._toggleOp('warmify')}>Warmify</button>
                  <button class="btn ${this._findOp('invert') ? 'active' : ''}" @click=${() => this._toggleOp('invert')}>Invert</button>
                </div>
                <div class="slider-row">
                  <div class="slider-head"><strong>Saturation</strong><span>${Math.round(sat * 100)}%</span></div>
                  <input type="range" min="-1" max="1" step="0.05" .value=${String(sat)}
                    @input=${(e) => this._setScrub({ saturation: Number(e.target.value) })}
                    @change=${(e) => { const v = Number(e.target.value); this._upsertOp('saturation', { type: 'saturation', amount: v }, Math.abs(v) < 0.01); }} />
                </div>
                <div class="slider-row">
                  <div class="slider-head"><strong>Sharpen</strong><span>${shp.toFixed(1)}</span></div>
                  <input type="range" min="0" max="3" step="0.1" .value=${String(shp)}
                    @input=${(e) => this._setScrub({ sharpen: Number(e.target.value) })}
                    @change=${(e) => { const v = Number(e.target.value); this._upsertOp('sharpen', { type: 'sharpen', amount: v }, v < 0.05); }} />
                </div>
                <div class="slider-row">
                  <div class="slider-head"><strong>Vignette</strong><span>${Math.round(vig * 100)}%</span></div>
                  <input type="range" min="0" max="1" step="0.05" .value=${String(vig)}
                    @input=${(e) => this._setScrub({ vignette: Number(e.target.value) })}
                    @change=${(e) => { const v = Number(e.target.value); this._upsertOp('vignette', { type: 'vignette', strength: v, radius: 0.65 }, v < 0.02); }} />
                </div>
                <div class="side-label" style="padding:6px 0 2px">Filtered B&amp;W</div>
                <div class="chips">
                  ${[['Red', 0], ['Orange', 32], ['Yellow', 60], ['Green', 120], ['Blue', 240]].map(([lbl, h]) => {
                    const fbw = this._findOp('filtered_bw');
                    const on = fbw && Math.abs(fbw.hue_deg - h) < 5;
                    return html`<button class="btn btn-sm ${on ? 'active' : ''}" @click=${() => this._upsertOp('filtered_bw', { type: 'filtered_bw', hue_deg: h }, Boolean(on))}>${lbl}</button>`;
                  })}
                </div>
                <div class="side-label" style="padding:8px 0 2px">Graduated Tint</div>
                <div class="chips">
                  ${[['Sky', 210], ['Sunset', 25], ['Gold', 48], ['Emerald', 155], ['Rose', 335]].map(([lbl, h]) => {
                    const gt = this._findOp('graduated_tint');
                    const on = gt && Math.abs(gt.hue_deg - h) < 10;
                    return html`<button class="btn btn-sm ${on ? 'active' : ''}" @click=${() => this._upsertOp('graduated_tint', { type: 'graduated_tint', hue_deg: h, strength: gt?.strength || 0.5, horizon: gt?.horizon || 0.55 }, Boolean(on))}>${lbl}</button>`;
                  })}
                </div>
                ${this._findOp('graduated_tint') ? html`
                  <div class="slider-row">
                    <div class="slider-head"><strong>Tint Strength</strong><span>${Math.round(this._findOp('graduated_tint').strength * 100)}%</span></div>
                    <input type="range" min="0" max="1" step="0.05" .value=${String(this._findOp('graduated_tint').strength)}
                      @change=${(e) => {
                        const gt = this._findOp('graduated_tint');
                        const v = Number(e.target.value);
                        this._upsertOp('graduated_tint', { ...gt, strength: v }, v < 0.02);
                      }} />
                  </div>
                ` : ''}
              </div>
            ` : html`
              <div class="insp-sec">
                <div class="tool-grid">
                  <button class="btn ${this._findOp('focal_bw') ? 'active' : ''}" @click=${() => {
                    const ex = this._findOp('focal_bw');
                    this._upsertOp('focal_bw', { type: 'focal_bw', center_x: 0.5, center_y: 0.5, radius: 0.3, softness: 0.25 }, Boolean(ex));
                  }}>🎯 Focal B&amp;W</button>
                  <button class="btn ${this._findOp('soft_focus') ? 'active' : ''}" @click=${() => {
                    const ex = this._findOp('soft_focus');
                    this._upsertOp('soft_focus', { type: 'soft_focus', center_x: 0.5, center_y: 0.5, radius: 0.28, amount: 0.6 }, Boolean(ex));
                  }}>☁ Soft Focus</button>
                </div>
                ${(this._findOp('focal_bw') || this._findOp('soft_focus')) ? html`
                  <button class="btn btn-sm ${this.canvasTool === 'focal' ? 'active' : ''}" @click=${() => {
                    this.cropMode = false;
                    this.canvasTool = this.canvasTool === 'focal' ? '' : 'focal';
                  }}>📍 Click Photo to Set Focal Center</button>
                ` : ''}
                ${this._findOp('focal_bw') ? html`
                  <div class="slider-row">
                    <div class="slider-head"><strong>Focal B&amp;W Radius</strong><span>${Math.round(this._findOp('focal_bw').radius * 100)}%</span></div>
                    <input type="range" min="0.08" max="0.85" step="0.03" .value=${String(this._findOp('focal_bw').radius)}
                      @change=${(e) => this._upsertOp('focal_bw', { ...this._findOp('focal_bw'), radius: Number(e.target.value) })} />
                  </div>
                ` : ''}
                ${this._findOp('soft_focus') ? html`
                  <div class="slider-row">
                    <div class="slider-head"><strong>Soft Focus Amount</strong><span>${Math.round(this._findOp('soft_focus').amount * 100)}%</span></div>
                    <input type="range" min="0" max="1" step="0.05" .value=${String(this._findOp('soft_focus').amount)}
                      @change=${(e) => {
                        const v = Number(e.target.value);
                        this._upsertOp('soft_focus', { ...this._findOp('soft_focus'), amount: v }, v < 0.02);
                      }} />
                  </div>
                ` : ''}

                <div class="subcard">
                  <div class="side-label" style="padding:0">Text Overlay</div>
                  <input type="text" placeholder="Overlay text…" .value=${this.textDraft}
                    style="width:100%;height:30px;padding:0 8px;border-radius:6px;border:1px solid var(--pd-border);background:var(--pd-bg);color:var(--pd-text)"
                    @input=${(e) => (this.textDraft = e.target.value)} />
                  <div class="chips">
                    ${[['White', '#FFFFFF'], ['Black', '#111111'], ['Teal', '#00C9A7'], ['Gold', '#F5B942'], ['Red', '#FF5470']].map(([lbl, hex]) => html`
                      <button class="btn btn-sm ${this.textColor === hex ? 'active' : ''}" @click=${() => (this.textColor = hex)}>${lbl}</button>
                    `)}
                  </div>
                  <div class="slider-row">
                    <div class="slider-head"><strong>Position Y</strong><span>${Math.round(this.textY * 100)}%</span></div>
                    <input type="range" min="0.08" max="0.94" step="0.02" .value=${String(this.textY)} @input=${(e) => (this.textY = Number(e.target.value))} />
                  </div>
                  <div class="row">
                    <button class="btn btn-sm btn-primary" @click=${() => {
                      const t = this.textDraft.trim();
                      this._upsertOp('text_overlay', { type: 'text_overlay', text: t, x: this.textX, y: this.textY, size: this.textSize, color: this.textColor }, !t);
                    }}>Apply Text</button>
                    <button class="btn btn-sm" @click=${() => { this.textDraft = ''; this._upsertOp('text_overlay', null, true); }}>Remove</button>
                  </div>
                </div>
              </div>
            `}
          `}

          ${!isModel3d ? html`
          <div class="insp-sec">
            <div class="row" style="justify-content:space-between">
              <span class="side-label" style="padding:0">Edit Stack</span>
              <div class="row" style="gap:4px">
                <button class="btn btn-sm" ?disabled=${!this.undoStack.length} @click=${() => { this.redoStack.push(structuredClone(this.currentOps)); this._commitOps(this.undoStack.pop(), false); }}>↶</button>
                <button class="btn btn-sm" ?disabled=${!this.redoStack.length} @click=${() => { this.undoStack.push(structuredClone(this.currentOps)); this._commitOps(this.redoStack.pop(), false); }}>↷</button>
                <button class="btn btn-sm btn-danger" ?disabled=${!this.currentOps.length} @click=${async () => {
                  this.undoStack.push(structuredClone(this.currentOps));
                  this.redoStack = [];
                  this.currentPhoto = await this.backend.call('Edit.revert', { photo_id: p.id });
                  this.currentOps = [];
                  this._refreshEditorMedia();
                }}>Revert</button>
              </div>
            </div>
            <div class="chips">
              ${this.currentOps.length === 0
                ? html`<span class="status-pill">No edits (original)</span>`
                : this.currentOps.map((op, i) => html`
                    <span class="op-chip">${formatOp(op)}<button @click=${() => {
                      const next = structuredClone(this.currentOps);
                      next.splice(i, 1);
                      this._commitOps(next);
                    }}>×</button></span>
                  `)}
            </div>
            <div class="chips">
              <button class="btn btn-sm" @click=${() => { this.clipboardOps = structuredClone(this.currentOps); this._notify(`Copied ${this.clipboardOps.length} edit(s)`); }}>Copy FX</button>
              <button class="btn btn-sm" @click=${() => { if (!this.clipboardOps) return this._notify('Nothing copied'); this._commitOps(structuredClone(this.clipboardOps)); }}>Paste FX</button>
              <button class="btn btn-sm btn-primary" @click=${() => this._openExport([p.id])}>Download…</button>
            </div>
          </div>

          <div class="insp-sec" style="border-bottom:none">
            <div class="side-label" style="padding:0">Histogram &amp; Info</div>
            <canvas class="hist" width="268" height="82"></canvas>
            <dl class="exif">
              <dt>Type</dt><dd>${p.kind.toUpperCase()}</dd>
              <dt>Dimensions</dt><dd>${p.width && p.height ? `${p.width} × ${p.height}` : '—'}</dd>
              <dt>Size</dt><dd>${formatBytes(p.size_bytes)}</dd>
              <dt>Date</dt><dd>${this.currentExif.date_taken || new Date(p.mtime * 1000).toLocaleDateString()}</dd>
              <dt>Camera</dt><dd>${[this.currentExif.make, this.currentExif.model].filter(Boolean).join(' ') || '—'}</dd>
              <dt>Exposure</dt><dd>${[this.currentExif.focal_length, this.currentExif.aperture, this.currentExif.exposure_time, this.currentExif.iso ? `ISO ${this.currentExif.iso}` : ''].filter(Boolean).join(' · ') || '—'}</dd>
            </dl>
          </div>
          ` : ''}
        </aside>
      </div>
    `;
  }

  _openExport(ids) {
    this.exportTargetIds = ids;
    this.modal = 'export';
  }

  _renderModal() {
    if (!this.modal) return '';
    if (this.modal === 'plugins') {
      return html`
        <div class="modal-backdrop" @click=${(e) => e.target === e.currentTarget && (this.modal = '')}>
          <div class="modal-card" style="max-width:540px">
            <h3>🧩 Lazy Rust WASM Thumbnailers (THMB ABI v1)</h3>
            <p>Each format decoder compiles from the same Rust crate used natively by PhotoDeck Desktop/Server into a tiny (~75 KB) zero-import SIMD <code>.wasm</code> fetched lazily on first use.</p>
            <div class="plugin-list">
              ${this.wasmPlugins.length === 0 ? html`<div class="plugin-meta">No WASM plugins loaded yet.</div>` : this.wasmPlugins.map((p) => html`
                <div class="plugin-card">
                  <div class="plugin-head">
                    <div>
                      <div class="plugin-title">
                        <span>${p.name}</span>
                        <span class="plugin-meta">v${p.version}</span>
                        ${p.custom ? html`<span class="plugin-ext">custom</span>` : ''}
                      </div>
                      ${p.description ? html`<div class="plugin-meta">${p.description}</div>` : ''}
                    </div>
                    <div class="row" style="gap:6px">
                      <label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer">
                        <input type="checkbox" .checked=${p.enabled}
                          @change=${(e) => this.backend.setPluginEnabled(p.id, e.target.checked)} />
                        ${p.enabled ? 'On' : 'Off'}
                      </label>
                      ${p.custom ? html`
                        <button class="btn btn-sm btn-danger" title="Remove custom plugin"
                          @click=${() => this.backend.removeCustomPlugin(p.id)}>✕</button>
                      ` : ''}
                    </div>
                  </div>
                  <div class="plugin-exts">
                    ${p.extensions.map((ext) => html`<span class="plugin-ext">.${ext}</span>`)}
                  </div>
                  ${p.id === 'thumb-stl' ? html`
                    <div class="plugin-opts">
                      <label class="plugin-opt">Mesh Color
                        <input type="color" .value=${p.options?.color || '#00C9A7'}
                          @change=${(e) => this.backend.updatePluginOptions(p.id, { color: e.target.value })} />
                      </label>
                      <label class="plugin-opt">Background
                        <input type="color" .value=${p.options?.bg || '#141422'}
                          @change=${(e) => this.backend.updatePluginOptions(p.id, { bg: e.target.value })} />
                      </label>
                      <label class="plugin-opt">Yaw (°)
                        <input type="number" step="5" .value=${String(p.options?.yaw_deg ?? 38)}
                          @change=${(e) => this.backend.updatePluginOptions(p.id, { yaw_deg: Number(e.target.value) })} />
                      </label>
                      <label class="plugin-opt">Pitch (°)
                        <input type="number" step="5" .value=${String(p.options?.pitch_deg ?? 26)}
                          @change=${(e) => this.backend.updatePluginOptions(p.id, { pitch_deg: Number(e.target.value) })} />
                      </label>
                      <label class="plugin-opt">Anti-alias
                        <select .value=${String(p.options?.ssaa ?? 2)}
                          @change=${(e) => this.backend.updatePluginOptions(p.id, { ssaa: Number(e.target.value) })}>
                          <option value="1">1× (Fastest)</option>
                          <option value="2">2× SSAA</option>
                        </select>
                      </label>
                    </div>
                  ` : ''}
                </div>
              `)}
            </div>
            <div class="modal-foot">
              <button type="button" class="btn" @click=${() => this.renderRoot.querySelector('#hidden-wasm-input')?.click()}>+ Add .wasm Plugin</button>
              <button type="button" class="btn btn-primary" @click=${() => (this.modal = '')}>Done</button>
            </div>
          </div>
        </div>
      `;
    }
    if (this.modal === 'export') {
      const first = this.photoById.get(this.exportTargetIds[0]);
      const defDir = first?.path?.split('/').slice(0, -1).join('/') + '/PhotoDeck-Export';
      return html`
        <div class="modal-backdrop" @click=${(e) => e.target === e.currentTarget && (this.modal = '')}>
          <form class="modal-card" @submit=${async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            this.modal = '';
            try {
              const maxD = Number(fd.get('max_dim'));
              const res = await this.backend.call('Export.toFolder', {
                photo_ids: this.exportTargetIds,
                dest_dir: String(fd.get('dest_dir') || ''),
                max_dim: maxD > 0 ? maxD : null,
                format: String(fd.get('format') || 'jpeg'),
                quality: Number(fd.get('quality') || 92),
                rename_sequential: Boolean(fd.get('seq')),
                watermark: String(fd.get('watermark') || '').trim() || null,
              });
              this._notify(`Exported ${res.exported} item(s) to ${res.dest_dir}`);
            } catch (err) { this._notify(err.message); }
          }}>
            <h3>Download ${this.exportTargetIds.length} item(s)</h3>
            <div class="field-grid">
              <div class="field"><label>Format</label><select name="format"><option value="jpeg">JPEG</option><option value="webp">WebP</option><option value="png">PNG</option></select></div>
              <div class="field"><label>Max Edge</label><select name="max_dim"><option value="0">Original</option><option value="2048">2048px</option><option value="1600">1600px</option><option value="1024">1024px</option></select></div>
              <div class="field"><label>Quality</label><input name="quality" type="range" min="50" max="100" value="92" /></div>
            </div>
            <div class="modal-foot">
              <button type="button" class="btn" @click=${() => (this.modal = '')}>Cancel</button>
              <button type="submit" class="btn btn-primary">Download</button>
            </div>
          </form>
        </div>
      `;
    }
    return '';
  }

  _renderHealthBanner() {
    const h = this.healthReport;
    if (!h || !h.possible_bug || this.healthDismissed) return '';
    return html`
      <div class="health-banner" role="alert">
        <div class="health-banner-row">
          <span><strong>⚠ Possible decoder/storage issue:</strong> ${h.summary}</span>
          <div class="row">
            <button class="btn btn-sm" @click=${() => (this.healthExpanded = !this.healthExpanded)}>
              ${this.healthExpanded ? 'Hide details' : `Details (${h.samples?.length || 0})`}
            </button>
            <button class="btn btn-sm btn-ghost" @click=${() => (this.healthDismissed = true)}>✕</button>
          </div>
        </div>
        ${this.healthExpanded && h.samples?.length ? html`
          <div class="health-samples">
            ${h.samples.map((s) => html`<div>${s.filename}: ${s.error}</div>`)}
          </div>
        ` : ''}
      </div>
    `;
  }

  _renderScanBar() {
    if (!this.scanning) return '';
    return html`
      <div class="scan-bar" role="status" aria-live="polite">
        <span class="scan-bar-text">⏳ ${this.scanProgressText || this.statusText || 'Scanning folder…'}</span>
        ${this.backendMode === 'web' ? html`
          <button class="btn btn-sm btn-danger" title="Stop scanning remaining files & subfolders"
                  @click=${() => this.backend.cancelScan?.()}>⏹ Stop</button>
        ` : ''}
      </div>
    `;
  }

  render() {
    return html`
      <div style="display:flex;flex-direction:column;width:100%;height:100%"
           @dragover=${this._onDragOver} @dragleave=${this._onDragLeave} @drop=${this._onDrop}>
        ${this._renderTopbar()}
        ${this._renderScanBar()}
        ${this._renderHealthBanner()}
        ${this.mode === 'library' ? this._renderLibrary() : this._renderEditor()}
        ${this._renderModal()}
        ${this.dragOver ? html`<div class="drop-veil">Drop photos, videos, or plugin files (e.g. .stl) to open client-side</div>` : ''}
        ${this.toastMsg ? html`<div class="toast">${this.toastMsg}</div>` : ''}
        <input id="hidden-file-input" type="file" multiple accept=${this.backend?.getAcceptedExtensions ? `image/*,video/*,${this.backend.getAcceptedExtensions().join(',')}` : 'image/*,video/*,.stl,.scad'} style="display:none" @change=${this._onFilesPicked} />
        <input id="hidden-wasm-input" type="file" accept=".wasm,application/wasm" style="display:none" @change=${this._onWasmPluginPicked} />
      </div>
    `;
  }
}

function formatOp(op) {
  switch (op.type) {
    case 'rotate': return `Rotate ${op.turns * 90}°`;
    case 'crop': return 'Crop';
    case 'straighten': return `Tilt ${op.angle_deg.toFixed(1)}°`;
    case 'feeling_lucky': return 'Lucky';
    case 'auto_contrast': return 'Auto Contrast';
    case 'auto_color': return 'Auto Color';
    case 'tuning': return 'Tone';
    case 'bw': return 'B&W';
    case 'sepia': return 'Sepia';
    case 'warmify': return 'Warmify';
    case 'saturation': return `Sat ${Math.round(op.amount * 100)}%`;
    case 'sharpen': return `Sharpen ${op.amount.toFixed(1)}`;
    case 'vignette': return `Vignette ${Math.round(op.strength * 100)}%`;
    case 'invert': return 'Invert';
    case 'clarity': return `Clarity ${Math.round(op.amount * 100)}%`;
    case 'filtered_bw': return `Filter B&W ${Math.round(op.hue_deg)}°`;
    case 'graduated_tint': return `Grad Tint ${Math.round(op.strength * 100)}%`;
    case 'focal_bw': return 'Focal B&W';
    case 'soft_focus': return `Soft Focus ${Math.round(op.amount * 100)}%`;
    case 'text_overlay': return 'Text';
    case 'retouch': return `Retouch (${op.strokes?.length || 0})`;
    case 'red_eye': return `Red Eye (${op.spots?.length || 0})`;
    case 'video_trim': return `Trim ${op.start_sec.toFixed(1)}s`;
    default: return op.type;
  }
}

function formatBytes(n) {
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

customElements.define('tc-photodeck', TcPhotoDeck);
