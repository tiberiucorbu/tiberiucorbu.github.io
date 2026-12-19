import {LitElement, html, css} from 'lit';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import '/components/voice-selector/voice-selector.js';
import {audio} from '../audio.js';

export class TcPreschoolPaint extends LitElement {
  static properties = {
    step: { type: String },
    theme: { type: String }, // 'white' | 'dark' | 'green'
    currentColor: { type: String },
    currentStamp: { type: Object },
  };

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
      overflow-x: hidden;
      overflow-y: hidden;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      background: #FFF9E6;
      font-family: 'Comic Sans MS', 'Chalkboard SE', 'Arial Rounded MT Bold', sans-serif;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 12px;
      background: #fff;
      border-bottom: 2px solid #FFEAA7;
      flex-shrink: 0;
      height: 44px;
      box-sizing: border-box;
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      text-decoration: none;
      color: #2C3E50;
      font-weight: 800;
      font-size: 0.95rem;
    }

    .header-tools {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .btn-icon {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: 1px solid #FFEAA7;
      background: #fff;
      font-size: 0.95rem;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .btn-icon:active { transform: scale(0.92); }

    .screen {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: hidden;
      box-sizing: border-box;
      position: relative;
    }

    .wizard-card {
      background: #fff;
      border-radius: 20px;
      padding: clamp(12px, 3vh, 20px);
      box-shadow: 0 8px 24px rgba(255, 107, 129, 0.12);
      width: 90%;
      max-width: 440px;
      display: flex;
      flex-direction: column;
      gap: clamp(8px, 2vh, 14px);
      text-align: center;
      margin: auto;
      border: 3px solid #FF6B81;
      box-sizing: border-box;
    }

    .wizard-title {
      font-size: clamp(1.1rem, 3.5vh, 1.4rem);
      color: #FF6B81;
      margin: 0;
    }

    .wizard-desc {
      font-size: clamp(0.85rem, 2.5vh, 0.95rem);
      color: #555;
      margin: 0;
    }

    .themes-row {
      display: flex;
      gap: 10px;
      justify-content: center;
    }

    .theme-btn {
      flex: 1;
      padding: clamp(8px, 2vh, 12px);
      border-radius: 14px;
      border: 2px solid #E2E8F0;
      background: #F8FAFC;
      cursor: pointer;
      font-weight: 800;
      font-size: 0.9rem;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      transition: all 0.15s;
    }

    .theme-btn.active {
      border-color: #FF6B81;
      background: #FFF0F3;
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(255, 107, 129, 0.2);
    }

    .btn-start {
      background: #2ED573;
      color: #fff;
      font-size: clamp(1rem, 3vh, 1.2rem);
      font-weight: 900;
      padding: clamp(8px, 2vh, 12px) 24px;
      border: none;
      border-radius: 999px;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(46, 213, 115, 0.35);
      transition: transform 0.1s;
    }
    .btn-start:active { transform: scale(0.95); }

    /* Paint Stage */
    .paint-container {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      position: relative;
      overflow: hidden;
      min-height: 0;
    }

    .paint-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 10px;
      background: rgba(255, 255, 255, 0.95);
      border-bottom: 2px solid #FFEAA7;
      z-index: 10;
      overflow-x: auto;
      scrollbar-width: none;
      flex-shrink: 0;
      box-sizing: border-box;
    }
    .paint-toolbar::-webkit-scrollbar { display: none; }

    .swatches-row {
      display: flex;
      gap: 6px;
    }

    .swatch {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: 3px solid transparent;
      cursor: pointer;
      transition: transform 0.1s;
    }
    .swatch.active {
      transform: scale(1.2);
      border-color: #2C3E50;
    }

    .stamps-row {
      display: flex;
      gap: 6px;
    }

    .stamp-btn {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      border: 2px solid #CBD5E1;
      background: #fff;
      font-size: 1.3rem;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .stamp-btn.active {
      border-color: #FF6B81;
      background: #FFF0F3;
      transform: scale(1.15);
    }

    .canvas-box {
      flex: 1;
      position: relative;
      overflow: hidden;
      width: 100%;
      height: 100%;
    }

    canvas {
      display: block;
      width: 100%;
      height: 100%;
      touch-action: none;
    }
  `;

  constructor() {
    super();
    this.step = 'wizard';
    this.theme = 'white';
    this.currentColor = '#FF4757';
    this.currentStamp = null;

    this.colors = [
      { hex: '#FF4757', de: 'die Farbe Rot', en: 'red' },
      { hex: '#FFA502', de: 'die Farbe Orange', en: 'orange' },
      { hex: '#FFD32A', de: 'die Farbe Gelb', en: 'yellow' },
      { hex: '#2ED573', de: 'die Farbe Grün', en: 'green' },
      { hex: '#00D2D3', de: 'die Farbe Türkis', en: 'cyan' },
      { hex: '#1E90FF', de: 'die Farbe Blau', en: 'blue' },
      { hex: '#9B59B6', de: 'die Farbe Lila', en: 'purple' },
      { hex: '#2C3E50', de: 'die Farbe Schwarz', en: 'black' },
    ];
    this.stamps = [
      { emoji: '🐻', de: 'der Bär', en: 'the bear' },
      { emoji: '🦁', de: 'der Löwe', en: 'the lion' },
      { emoji: '🦄', de: 'das Einhorn', en: 'the unicorn' },
      { emoji: '🐶', de: 'der Hund', en: 'the dog' },
      { emoji: '⭐', de: 'der Stern', en: 'the star' },
      { emoji: '🎈', de: 'der Ballon', en: 'the balloon' },
      { emoji: '🚀', de: 'die Rakete', en: 'the rocket' },
      { emoji: '🌻', de: 'die Sonnenblume', en: 'the sunflower' },
    ];

    this.isDrawing = false;
    this.lastX = 0;
    this.lastY = 0;
  }

  render() {
    return html`
      <header>
        <a href="/preschool-games" class="brand">
          <span>←</span>
          <span>🎈 Preschool Games</span>
        </a>
        <div class="header-tools">
          <tc-voice-selector lang="en"></tc-voice-selector>
          <button class="btn-icon" @click="${() => { audio.muted = !audio.muted; this.requestUpdate(); }}">
            ${audio.muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      ${this.step === 'wizard' ? this.renderWizard() : ''}
      ${this.step === 'game' ? this.renderGame() : ''}
    `;
  }

  renderWizard() {
    return html`
      <div class="screen">
        <div class="wizard-card">
          <div style="font-size: 2.8rem; line-height: 1;">🎨</div>
          <h1 class="wizard-title">Magic Finger Paint</h1>
          <p class="wizard-desc">Choose your canvas background:</p>

          <div class="themes-row">
            <button
              class="theme-btn ${this.theme === 'white' ? 'active' : ''}"
              @click="${() => { this.theme = 'white'; audio.playClick(); }}"
            >
              <span style="font-size: 1.6rem;">📄</span>
              <span>White Paper</span>
            </button>

            <button
              class="theme-btn ${this.theme === 'dark' ? 'active' : ''}"
              @click="${() => { this.theme = 'dark'; audio.playClick(); }}"
            >
              <span style="font-size: 1.6rem;">🌌</span>
              <span>Night Sky</span>
            </button>

            <button
              class="theme-btn ${this.theme === 'green' ? 'active' : ''}"
              @click="${() => { this.theme = 'green'; audio.playClick(); }}"
            >
              <span style="font-size: 1.6rem;">🌿</span>
              <span>Meadow</span>
            </button>
          </div>

          <button class="btn-start" style="margin-top: 8px;" @click="${this.startGame}">
            Start Drawing! 🎨
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="screen">
        <div class="paint-container">
          <div class="paint-toolbar">
            <div class="swatches-row">
              ${this.colors.map((c) => html`
                <div
                  class="swatch ${this.currentColor === c.hex && !this.currentStamp ? 'active' : ''}"
                  style="background-color: ${c.hex};"
                  title="${isDe ? c.de : c.en}"
                  @click="${() => this.selectColor(c)}"
                ></div>
              `)}
            </div>

            <div class="stamps-row">
              ${this.stamps.map((s) => html`
                <button
                  class="stamp-btn ${this.currentStamp?.emoji === s.emoji ? 'active' : ''}"
                  title="${isDe ? s.de : s.en}"
                  @click="${() => this.selectStamp(s)}"
                >
                  ${s.emoji}
                </button>
              `)}
            </div>

            <button class="btn-icon" @click="${this.clearCanvas}" title="Clear Canvas">
              ✨
            </button>
          </div>

          <div class="canvas-box" id="canvas-wrapper">
            <canvas id="paint-canvas"></canvas>
          </div>
        </div>
      </div>
    `;
  }

  selectColor(c) {
    this.currentColor = c.hex;
    this.currentStamp = null;
    audio.playPop();
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    audio.speak(isDe ? c.de : c.en);
  }

  selectStamp(s) {
    this.currentStamp = s;
    audio.playPop();
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    audio.speak(isDe ? s.de : s.en);
  }

  startGame() {
    audio.playClick();
    this.step = 'game';
    this.updateComplete.then(() => {
      this.initCanvas();
    });
  }

  initCanvas() {
    this.canvas = this.renderRoot.querySelector('#paint-canvas');
    if (!this.canvas) return;

    this.ctx = this.canvas.getContext('2d');
    const wrapper = this.renderRoot.querySelector('#canvas-wrapper');
    this.canvas.width = wrapper.clientWidth || window.innerWidth;
    this.canvas.height = wrapper.clientHeight || (window.innerHeight - 100);

    const bgMap = {
      white: '#FFFFFF',
      dark: '#1E293B',
      green: '#E8F5E9'
    };
    this.ctx.fillStyle = bgMap[this.theme] || '#FFFFFF';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      const scaleX = rect.width > 0 ? this.canvas.width / rect.width : 1;
      const scaleY = rect.height > 0 ? this.canvas.height / rect.height : 1;
      return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
    };

    const startDraw = (e) => {
      e.preventDefault();
      const pos = getPos(e);

      if (this.currentStamp) {
        audio.playPop();
        const isDe = (getAppLanguage() || 'de').startsWith('de');
        audio.speak(isDe ? this.currentStamp.de : this.currentStamp.en);
        this.ctx.font = '54px sans-serif';
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this.ctx.fillText(this.currentStamp.emoji, pos.x, pos.y);
        return;
      }

      this.isDrawing = true;
      this.lastX = pos.x;
      this.lastY = pos.y;
    };

    const drawMove = (e) => {
      if (!this.isDrawing) return;
      e.preventDefault();
      const pos = getPos(e);

      this.ctx.beginPath();
      this.ctx.moveTo(this.lastX, this.lastY);
      this.ctx.lineTo(pos.x, pos.y);
      this.ctx.strokeStyle = this.currentColor;
      this.ctx.lineWidth = 14;
      this.ctx.lineCap = 'round';
      this.ctx.lineJoin = 'round';
      this.ctx.stroke();

      this.lastX = pos.x;
      this.lastY = pos.y;
    };

    const stopDraw = () => {
      this.isDrawing = false;
    };

    this.canvas.addEventListener('mousedown', startDraw);
    this.canvas.addEventListener('mousemove', drawMove);
    window.addEventListener('mouseup', stopDraw);

    this.canvas.addEventListener('touchstart', startDraw, { passive: false });
    this.canvas.addEventListener('touchmove', drawMove, { passive: false });
    window.addEventListener('touchend', stopDraw);
  }

  clearCanvas() {
    audio.playSuccess();
    const bgMap = {
      white: '#FFFFFF',
      dark: '#1E293B',
      green: '#E8F5E9'
    };
    this.ctx.fillStyle = bgMap[this.theme] || '#FFFFFF';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }
}

customElements.define('tc-preschool-paint', TcPreschoolPaint);
