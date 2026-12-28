import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {audio} from '../audio.js';
import {
  STICKER_CATALOG,
  getUnlockedStickerIds,
  STORAGE_KEY_BOARD,
  STORAGE_KEY_SCENE
} from '../rewards.js';

const SCENES = [
  { id: 'meadow', icon: '🏞️', deName: 'Grüne Wiese', enName: 'Sunny Meadow' },
  { id: 'space', icon: '🌌', deName: 'Weltall', enName: 'Deep Space' },
  { id: 'ocean', icon: '🌊', deName: 'Unterwasser', enName: 'Undersea' },
  { id: 'castle', icon: '🏰', deName: 'Märchenland', enName: 'Fairytale' },
  { id: 'cork', icon: '📌', deName: 'Pinnwand', enName: 'Corkboard' }
];

export class TcStickerBoard extends LitElement {
  static styles = css`
    *, *::before, *::after {
      box-sizing: border-box;
    }

    :host {
      display: flex;
      flex-direction: column;
      width: 100%;
      max-width: 100vw;
      height: 100%;
      height: 100dvh;
      max-height: 100dvh;
      overflow: hidden;
      margin: 0;
      padding: 0;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
      font-family: 'Comic Sans MS', 'Chalkboard SE', 'Arial Rounded MT Bold', sans-serif;
      position: relative;
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 12px;
      background: #ffffff;
      border-bottom: 2px solid #FFEAA7;
      flex-shrink: 0;
      height: 48px;
      box-sizing: border-box;
      z-index: 200;
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      text-decoration: none;
      color: #2D3436;
      font-weight: 800;
      font-size: clamp(0.85rem, 2.5vw, 1.05rem);
    }

    .header-tools {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .btn-icon {
      height: 34px;
      min-width: 34px;
      padding: 0 8px;
      border-radius: 17px;
      border: 1px solid #FFEAA7;
      background: #fff;
      font-size: 0.95rem;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      cursor: pointer;
      font-weight: 700;
      color: #2D3436;
      transition: transform 0.1s;
    }

    .btn-icon:active {
      transform: scale(0.92);
    }

    /* Canvas / Board Stage */
    .board-stage {
      flex: 1;
      position: relative;
      overflow: hidden;
      width: 100%;
      height: 100%;
      touch-action: none;
    }

    /* Background Scenes */
    .scene-meadow {
      background: linear-gradient(to bottom, #81ECEC 0%, #74B9FF 50%, #55EFC4 50%, #00B894 100%);
    }

    .scene-space {
      background: radial-gradient(circle at 50% 30%, #2c3e50 0%, #000000 100%);
    }

    .scene-ocean {
      background: linear-gradient(to bottom, #0984E3 0%, #00CEC9 65%, #FFEAA7 95%);
    }

    .scene-castle {
      background: linear-gradient(135deg, #FD79A8 0%, #A29BFE 60%, #FFEAA7 100%);
    }

    .scene-cork {
      background-color: #DEB887;
      background-image: radial-gradient(#C69963 15%, transparent 16%), radial-gradient(#D2A370 15%, transparent 16%);
      background-size: 24px 24px;
      background-position: 0 0, 12px 12px;
    }

    /* Scenic decorative SVG overlays */
    .scene-overlay {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }

    /* Placed Sticker */
    .placed-sticker {
      position: absolute;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: grab;
      touch-action: none;
      transform-origin: center center;
      will-change: transform, left, top;
    }

    .placed-sticker:active {
      cursor: grabbing;
    }

    .sticker-glyph {
      display: inline-block;
      line-height: 1;
      font-size: clamp(3rem, 10vw, 5rem);
      filter: drop-shadow(0 6px 10px rgba(0,0,0,0.25));
      transition: transform 0.15s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }

    .placed-sticker.selected .sticker-glyph {
      filter: drop-shadow(0 0 12px #FFD32A) drop-shadow(0 6px 12px rgba(0,0,0,0.3));
    }

    .placed-sticker.selected::after {
      content: '';
      position: absolute;
      inset: -6px;
      border: 3px dashed #FFD32A;
      border-radius: 20px;
      pointer-events: none;
      animation: rotateDash 10s linear infinite;
    }

    @keyframes rotateDash {
      to { transform: rotate(360deg); }
    }

    @keyframes stickerBounce {
      0% { transform: scale(1); }
      30% { transform: scale(1.3) rotate(8deg); }
      60% { transform: scale(0.9) rotate(-8deg); }
      100% { transform: scale(1); }
    }

    .sticker-bouncing {
      animation: stickerBounce 0.45s ease-out;
    }

    /* Floating Toolbar for Selected Sticker */
    .sticker-tools {
      position: absolute;
      top: -46px;
      left: 50%;
      transform: translateX(-50%);
      background: #ffffff;
      border: 2px solid #FFD32A;
      border-radius: 24px;
      padding: 3px 6px;
      display: flex;
      align-items: center;
      gap: 4px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.25);
      z-index: 100;
      white-space: nowrap;
    }

    .tool-btn {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: none;
      background: #F1F2F6;
      font-size: 0.9rem;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
    }

    .tool-btn:active {
      transform: scale(0.88);
    }

    .tool-btn.btn-del {
      background: #FFEAA7;
      color: #D63031;
    }

    /* Bottom Sticker Drawer */
    .drawer {
      flex-shrink: 0;
      background: #ffffff;
      border-top: 3px solid #FFEAA7;
      box-shadow: 0 -4px 16px rgba(0,0,0,0.1);
      display: flex;
      flex-direction: column;
      max-height: 38vh;
      min-height: 120px;
      z-index: 150;
      transition: transform 0.3s ease;
    }

    .drawer-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 10px;
      background: #FFF9E6;
      border-bottom: 1px solid #FFEAA7;
    }

    .drawer-tabs {
      display: flex;
      gap: 6px;
    }

    .tab-btn {
      padding: 4px 10px;
      border-radius: 12px;
      border: 1px solid transparent;
      background: transparent;
      font-family: inherit;
      font-weight: 800;
      font-size: 0.78rem;
      cursor: pointer;
      color: #636E72;
    }

    .tab-btn.active {
      background: #FFD32A;
      color: #2D3436;
      border-color: #FF9F1A;
    }

    .drawer-counter {
      font-size: 0.76rem;
      font-weight: 800;
      color: #D35400;
    }

    .stickers-scroll {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 12px 30px;
      overflow-x: auto;
      overflow-y: hidden;
      white-space: nowrap;
      -webkit-overflow-scrolling: touch;
      min-height: 72px;
    }

    .stickers-scroll::-webkit-scrollbar {
      height: 6px;
    }
    .stickers-scroll::-webkit-scrollbar-thumb {
      background: #FFEAA7;
      border-radius: 3px;
    }

    .tray-sticker {
      flex-shrink: 0;
      width: 58px;
      height: 58px;
      border-radius: 16px;
      background: #F8F9FA;
      border: 2px solid #E4E7EB;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-size: 1.8rem;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0,0,0,0.06);
      transition: transform 0.15s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      position: relative;
    }

    .tray-sticker:hover, .tray-sticker:active {
      transform: scale(1.12) translateY(-2px);
      border-color: #FFD32A;
      box-shadow: 0 4px 12px rgba(255, 211, 42, 0.4);
    }

    .tray-sticker.locked {
      opacity: 0.55;
      background: #ECEFF1;
      border-style: dashed;
      cursor: help;
    }

    .tray-sticker.locked:hover {
      transform: none;
    }

    .lock-badge {
      position: absolute;
      top: -3px;
      right: -3px;
      font-size: 0.75rem;
    }

    /* Modal / Popup */
    .modal-backdrop {
      position: absolute;
      inset: 0;
      background: rgba(0,0,0,0.65);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 500;
      padding: 16px;
    }

    .modal-card {
      background: #fff;
      border-radius: 24px;
      border: 4px solid #FFD32A;
      padding: 16px 20px;
      text-align: center;
      max-width: 380px;
      width: 90%;
      box-shadow: 0 16px 36px rgba(0,0,0,0.3);
    }

    .scene-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px;
      margin: 14px 0;
    }

    .scene-choice {
      padding: 10px;
      border-radius: 14px;
      border: 2px solid #E2E8F0;
      background: #F8FAFC;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      cursor: pointer;
      font-weight: 800;
      font-size: 0.85rem;
    }

    .scene-choice.active {
      border-color: #FF4757;
      background: #FFF1F2;
    }
  `;

  constructor() {
    super();
    this.currentScene = 'meadow';
    this.stickers = [];
    this.selectedStickerId = null;
    this.activeTab = 'unlocked'; // 'unlocked' | 'locked'
    this.showScenePicker = false;
    this.showClearConfirm = false;
    this.dragTarget = null;
    this.dragOffset = { x: 0, y: 0 };

    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onLangChange = () => this.requestUpdate();
  }

  connectedCallback() {
    super.connectedCallback();
    this.loadState();
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('tc-voice-change', this._onLangChange);
    window.addEventListener('tc-language-change', this._onLangChange);
    window.addEventListener('tc-sticker-unlocked', () => this.requestUpdate());
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('tc-voice-change', this._onLangChange);
    window.removeEventListener('tc-language-change', this._onLangChange);
  }

  loadState() {
    try {
      const savedScene = localStorage.getItem(STORAGE_KEY_SCENE);
      if (savedScene && SCENES.some(s => s.id === savedScene)) {
        this.currentScene = savedScene;
      }
      const savedStickers = localStorage.getItem(STORAGE_KEY_BOARD);
      if (savedStickers) {
        this.stickers = JSON.parse(savedStickers);
      } else {
        // Initial friendly starter stickers on board
        this.stickers = [
          { id: 'init-1', stickerId: 'rainbow', emoji: '🌈', x: 180, y: 110, scale: 1.2, rotation: 0 },
          { id: 'init-2', stickerId: 'star_gold', emoji: '⭐', x: 80, y: 80, scale: 1, rotation: 12 },
          { id: 'init-3', stickerId: 'unicorn', emoji: '🦄', x: 260, y: 190, scale: 1.1, rotation: -6 }
        ];
      }
    } catch (e) {
      console.warn('Failed to load sticker board state', e);
    }
  }

  saveState() {
    try {
      localStorage.setItem(STORAGE_KEY_SCENE, this.currentScene);
      localStorage.setItem(STORAGE_KEY_BOARD, JSON.stringify(this.stickers));
    } catch (e) {
      console.warn('Failed to save sticker board state', e);
    }
  }

  _onPointerMove(e) {
    if (!this.dragTarget) return;
    const stage = this.renderRoot.querySelector('.board-stage');
    if (!stage) return;
    const rect = stage.getBoundingClientRect();

    const newX = e.clientX - rect.left - this.dragOffset.x;
    const newY = e.clientY - rect.top - this.dragOffset.y;

    const sticker = this.stickers.find(s => s.id === this.dragTarget);
    if (sticker) {
      sticker.x = Math.max(10, Math.min(rect.width - 60, newX));
      sticker.y = Math.max(10, Math.min(rect.height - 60, newY));
      this.requestUpdate();
    }
  }

  _onPointerUp() {
    if (this.dragTarget) {
      this.dragTarget = null;
      this.saveState();
    }
  }

  startDragSticker(sticker, e) {
    e.stopPropagation();
    this.selectedStickerId = sticker.id;
    this.dragTarget = sticker.id;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    this.dragOffset = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };

    audio.playStickerPop();
    const item = STICKER_CATALOG.find(s => s.id === sticker.stickerId);
    if (item) {
      const isDe = (getAppLanguage() || 'de').startsWith('de');
      audio.speakDebounced(isDe ? item.deName : item.enName, isDe ? 'de' : 'en', 2000);
    }
    this.requestUpdate();
  }

  addStickerToBoard(stickerDef) {
    const stage = this.renderRoot.querySelector('.board-stage');
    const width = stage ? stage.clientWidth : 320;
    const height = stage ? stage.clientHeight : 320;

    // Place randomly near center
    const x = Math.max(30, (width / 2) - 40 + (Math.random() * 80 - 40));
    const y = Math.max(30, (height / 2) - 40 + (Math.random() * 80 - 40));

    const newSticker = {
      id: 'stk-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      stickerId: stickerDef.id,
      emoji: stickerDef.emoji,
      x,
      y,
      scale: 1,
      rotation: Math.round((Math.random() * 24 - 12))
    };

    this.stickers.push(newSticker);
    this.selectedStickerId = newSticker.id;
    audio.playStickerPop();
    this.saveState();
    this.requestUpdate();

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    audio.speakDebounced(isDe ? stickerDef.deName : stickerDef.enName, isDe ? 'de' : 'en', 1500);
  }

  changeScale(sticker, delta) {
    sticker.scale = Math.max(0.6, Math.min(2.5, (sticker.scale || 1) + delta));
    audio.playClick();
    this.saveState();
    this.requestUpdate();
  }

  rotateSticker(sticker) {
    sticker.rotation = ((sticker.rotation || 0) + 45) % 360;
    audio.playClick();
    this.saveState();
    this.requestUpdate();
  }

  removeSticker(stickerId) {
    this.stickers = this.stickers.filter(s => s.id !== stickerId);
    if (this.selectedStickerId === stickerId) {
      this.selectedStickerId = null;
    }
    audio.playPop();
    this.saveState();
    this.requestUpdate();
  }

  clearBoard() {
    this.stickers = [];
    this.selectedStickerId = null;
    this.showClearConfirm = false;
    audio.playPop();
    this.saveState();
    this.requestUpdate();
  }

  render() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const isVorschule = window.location.pathname.includes('/vorschule');
    const unlockedIds = getUnlockedStickerIds();
    const unlockedStickers = STICKER_CATALOG.filter(s => unlockedIds.includes(s.id));
    const lockedStickers = STICKER_CATALOG.filter(s => !unlockedIds.includes(s.id));

    return html`
      <header>
        <a href="${isVorschule ? '/vorschule' : '/preschool-games'}" class="brand">
          <span>←</span>
          <span>${isVorschule ? '🦉' : '🎈'} ${isDe ? 'Sticker-Album' : 'Sticker Board'}</span>
        </a>

        <div class="header-tools">
          <button class="btn-icon" @click="${() => { this.showScenePicker = true; audio.playClick(); }}" title="${isDe ? 'Hintergrund ändern' : 'Change Scene'}">
            <span>🎨</span>
            <span style="font-size: 0.78rem;">${isDe ? 'Hintergrund' : 'Scene'}</span>
          </button>

          <button class="btn-icon" @click="${() => { this.showClearConfirm = true; audio.playClick(); }}" title="${isDe ? 'Tafel leeren' : 'Clear Board'}">
            <span>🧹</span>
          </button>

          <tc-voice-selector lang="${isDe ? 'de' : 'en'}"></tc-voice-selector>
          <button class="btn-icon" @click="${() => { audio.muted = !audio.muted; this.requestUpdate(); }}">
            ${audio.muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      <div
        class="board-stage scene-${this.currentScene}"
        @pointerdown="${() => { this.selectedStickerId = null; }}"
      >
        ${this.renderSceneOverlay()}

        ${this.stickers.map((stk) => {
          const isSelected = this.selectedStickerId === stk.id;
          return html`
            <div
              class="placed-sticker ${isSelected ? 'selected' : ''}"
              style="
                left: ${stk.x}px;
                top: ${stk.y}px;
                transform: rotate(${stk.rotation || 0}deg) scale(${stk.scale || 1});
              "
              @pointerdown="${(e) => this.startDragSticker(stk, e)}"
            >
              ${isSelected ? html`
                <div class="sticker-tools" @pointerdown="${(e) => e.stopPropagation()}">
                  <button class="tool-btn" @click="${() => this.changeScale(stk, -0.2)}" title="Kleiner">➖</button>
                  <button class="tool-btn" @click="${() => this.changeScale(stk, 0.2)}" title="Größer">➕</button>
                  <button class="tool-btn" @click="${() => this.rotateSticker(stk)}" title="Drehen">🔄</button>
                  <button class="tool-btn" @click="${() => {
                    const item = STICKER_CATALOG.find(s => s.id === stk.stickerId);
                    if (item) audio.speak(isDe ? item.deName : item.enName, isDe ? 'de' : 'en');
                  }}" title="Vorlesen">🔊</button>
                  <button class="tool-btn btn-del" @click="${() => this.removeSticker(stk.id)}" title="Löschen">🗑️</button>
                </div>
              ` : ''}

              <span class="sticker-glyph">${stk.emoji}</span>
            </div>
          `;
        })}
      </div>

      <div class="drawer">
        <div class="drawer-header">
          <div class="drawer-tabs">
            <button
              class="tab-btn ${this.activeTab === 'unlocked' ? 'active' : ''}"
              @click="${() => { this.activeTab = 'unlocked'; audio.playClick(); }}"
            >
              ⭐ ${isDe ? 'Meine Sticker' : 'My Stickers'} (${unlockedStickers.length})
            </button>
            <button
              class="tab-btn ${this.activeTab === 'locked' ? 'active' : ''}"
              @click="${() => { this.activeTab = 'locked'; audio.playClick(); }}"
            >
              🔒 ${isDe ? 'Versteckte Sticker' : 'Locked'} (${lockedStickers.length})
            </button>
          </div>

          <div class="drawer-counter">
            ${unlockedStickers.length} / ${STICKER_CATALOG.length} ${isDe ? 'gesammelt' : 'collected'}
          </div>
        </div>

        <div class="stickers-scroll">
          ${this.activeTab === 'unlocked' ? html`
            ${unlockedStickers.map((item) => html`
              <button
                class="tray-sticker"
                @click="${() => this.addStickerToBoard(item)}"
                title="${isDe ? item.deName : item.enName}"
              >
                <span>${item.emoji}</span>
              </button>
            `)}
          ` : html`
            ${lockedStickers.map((item) => html`
              <button
                class="tray-sticker locked"
                @click="${() => {
                  const hint = isDe
                    ? `Gesperrt! Spiele "${item.deDesc}" um ${item.deName} freizuschalten!`
                    : `Locked! Complete "${item.enDesc}" to unlock ${item.enName}!`;
                  audio.speakDebounced(hint, isDe ? 'de' : 'en', 1500);
                }}"
                title="${isDe ? `${item.deName}: ${item.deDesc}` : `${item.enName}: ${item.enDesc}`}"
              >
                <span>${item.emoji}</span>
                <span class="lock-badge">🔒</span>
              </button>
            `)}
          `}
        </div>
      </div>

      ${this.showScenePicker ? this.renderSceneModal() : ''}
      ${this.showClearConfirm ? this.renderClearModal() : ''}
    `;
  }

  renderSceneOverlay() {
    if (this.currentScene === 'meadow') {
      return html`
        <div class="scene-overlay">
          <svg width="100%" height="100%" style="position: absolute; bottom: 0; left: 0;" preserveAspectRatio="none" viewBox="0 0 1000 300">
            <path d="M0,180 Q250,90 500,170 T1000,160 L1000,300 L0,300 Z" fill="#2ECC71" opacity="0.85"/>
            <path d="M0,210 Q350,140 700,220 T1000,200 L1000,300 L0,300 Z" fill="#27AE60"/>
          </svg>
          <div style="position: absolute; top: 18px; left: 24px; font-size: 2.8rem; filter: drop-shadow(0 0 10px #FFD32A);">☀️</div>
          <div style="position: absolute; top: 30px; right: 40px; font-size: 2.2rem; opacity: 0.85;">☁️</div>
          <div style="position: absolute; top: 70px; left: 45%; font-size: 1.8rem; opacity: 0.75;">☁️</div>
        </div>
      `;
    }
    if (this.currentScene === 'space') {
      return html`
        <div class="scene-overlay">
          <div style="position: absolute; top: 20px; right: 25px; font-size: 2.5rem;">🪐</div>
          <div style="position: absolute; top: 70px; left: 30px; font-size: 1.8rem;">🌙</div>
          <div style="position: absolute; bottom: 120px; left: 45%; font-size: 1.4rem;">✨</div>
          <div style="position: absolute; top: 140px; right: 30%; font-size: 1.2rem;">⭐</div>
          <div style="position: absolute; bottom: 60px; left: 15%; font-size: 1.5rem;">☄️</div>
        </div>
      `;
    }
    if (this.currentScene === 'ocean') {
      return html`
        <div class="scene-overlay">
          <div style="position: absolute; bottom: 20px; left: 20px; font-size: 2.2rem;">🪸</div>
          <div style="position: absolute; bottom: 15px; right: 30px; font-size: 2rem;">🐚</div>
          <div style="position: absolute; top: 40px; left: 15%; font-size: 1.2rem; opacity: 0.7;">🫧</div>
          <div style="position: absolute; top: 110px; right: 25%; font-size: 1.5rem; opacity: 0.8;">🫧</div>
          <div style="position: absolute; top: 160px; left: 35%; font-size: 1rem; opacity: 0.6;">🫧</div>
        </div>
      `;
    }
    if (this.currentScene === 'castle') {
      return html`
        <div class="scene-overlay">
          <div style="position: absolute; bottom: 20px; left: 50%; transform: translateX(-50%); font-size: 4.5rem; opacity: 0.35;">🏰</div>
          <div style="position: absolute; top: 15px; left: 20px; font-size: 3rem; opacity: 0.7;">🌈</div>
          <div style="position: absolute; top: 50px; right: 30px; font-size: 2.2rem; opacity: 0.6;">✨</div>
        </div>
      `;
    }
    return '';
  }

  renderSceneModal() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="modal-backdrop" @click="${() => this.showScenePicker = false}">
        <div class="modal-card" @click="${(e) => e.stopPropagation()}">
          <h2 style="margin: 0 0 10px 0; color: #2D3436; font-size: 1.3rem;">
            🎨 ${isDe ? 'Hintergrund wählen' : 'Choose Background'}
          </h2>
          <div class="scene-grid">
            ${SCENES.map((sc) => html`
              <button
                class="scene-choice ${this.currentScene === sc.id ? 'active' : ''}"
                @click="${() => {
                  this.currentScene = sc.id;
                  this.saveState();
                  audio.playClick();
                  this.showScenePicker = false;
                }}"
              >
                <span style="font-size: 2rem;">${sc.icon}</span>
                <span>${isDe ? sc.deName : sc.enName}</span>
              </button>
            `)}
          </div>
          <button
            class="btn-icon"
            style="margin: 0 auto; width: 100%; border-radius: 12px; background: #F1F2F6; height: 38px;"
            @click="${() => this.showScenePicker = false}"
          >
            ${isDe ? 'Schließen' : 'Close'}
          </button>
        </div>
      </div>
    `;
  }

  renderClearModal() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="modal-backdrop" @click="${() => this.showClearConfirm = false}">
        <div class="modal-card" @click="${(e) => e.stopPropagation()}">
          <div style="font-size: 3rem; margin-bottom: 8px;">🧹</div>
          <h2 style="margin: 0 0 8px 0; color: #D63031; font-size: 1.25rem;">
            ${isDe ? 'Tafel wirklich leeren?' : 'Clear the sticker board?'}
          </h2>
          <p style="color: #636E72; font-weight: 700; margin: 0 0 16px 0; font-size: 0.9rem;">
            ${isDe ? 'Alle aufgeklebten Sticker werden von der Tafel entfernt.' : 'All stickers on the board will be removed.'}
          </p>
          <div style="display: flex; gap: 10px; justify-content: center;">
            <button
              class="btn-icon"
              style="background: #FF4757; color: #fff; border: none; padding: 8px 16px; border-radius: 14px; font-weight: 800;"
              @click="${this.clearBoard}"
            >
              ${isDe ? 'Ja, alles leeren 🧹' : 'Yes, clear all 🧹'}
            </button>
            <button
              class="btn-icon"
              style="background: #F1F2F6; border: none; padding: 8px 16px; border-radius: 14px; font-weight: 800;"
              @click="${() => this.showClearConfirm = false}"
            >
              ${isDe ? 'Abbrechen' : 'Cancel'}
            </button>
          </div>
        </div>
      </div>
    `;
  }
}

customElements.define('tc-sticker-board', TcStickerBoard);
