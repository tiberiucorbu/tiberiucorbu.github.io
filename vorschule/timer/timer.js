import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {sound} from '../audio.js';

export class TcVorschuleTimer extends LitElement {
  static properties = {
    step: { type: String },
    presetSeconds: { type: Number },
    remainingSeconds: { type: Number },
    running: { type: Boolean },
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
      background: #F8F9FA;
      font-family: 'Comic Sans MS', 'Chalkboard SE', 'Arial Rounded MT Bold', sans-serif;
      user-select: none;
      -webkit-user-select: none;
      touch-action: manipulation;
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 14px;
      background: #fff;
      border-bottom: 2px solid #E2E8F0;
      flex-shrink: 0;
      height: 48px;
      box-sizing: border-box;
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      text-decoration: none;
      color: #1D3557;
      font-weight: 800;
      font-size: 1rem;
    }

    .header-tools {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .btn-icon {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: 1px solid #CBD5E1;
      background: #fff;
      font-size: 1rem;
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
      width: 100%;
      max-width: 100vw;
      overflow-x: hidden;
      box-sizing: border-box;
      padding: 8px 12px;
      justify-content: space-between;
      align-items: center;
    }

    .wizard-card {
      background: #fff;
      border-radius: 18px;
      padding: 12px 16px;
      box-shadow: 0 6px 20px rgba(244, 162, 97, 0.12);
      width: 100%;
      max-width: 440px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
      margin: auto;
      box-sizing: border-box;
    }

    .wizard-title {
      font-size: clamp(1.1rem, 3.2vw, 1.3rem);
      color: #F4A261;
      margin: 0;
    }

    .wizard-desc {
      font-size: 0.85rem;
      color: #64748B;
      margin: 0;
    }

    .presets-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
    }

    .preset-item {
      border: 2px solid #E2E8F0;
      border-radius: 12px;
      padding: 8px 10px;
      background: #F8FAFC;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
      text-align: left;
      transition: all 0.15s;
    }

    .preset-item.active {
      border-color: #F4A261;
      background: #FFF7ED;
      transform: scale(1.01);
      box-shadow: 0 4px 12px rgba(244, 162, 97, 0.2);
    }

    .preset-icon { font-size: 1.4rem; }
    .preset-name { font-weight: 800; font-size: 0.85rem; color: #1E293B; }
    .preset-time { font-size: 0.7rem; color: #64748B; }

    .btn-start {
      background: #2ED573;
      color: #fff;
      font-size: 1.05rem;
      font-weight: 900;
      padding: 10px 22px;
      border: none;
      border-radius: 999px;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(46, 213, 115, 0.35);
      transition: transform 0.1s;
    }
    .btn-start:active { transform: scale(0.95); }

    /* Game area */
    .game-area {
      width: 100%;
      max-width: 480px;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }

    .rocket-gauge {
      width: clamp(80px, 18vh, 110px);
      height: clamp(100px, 22vh, 150px);
      background: #E2E8F0;
      border-radius: 60px 60px 20px 20px;
      position: relative;
      overflow: hidden;
      border: 4px solid #CBD5E1;
      display: flex;
      flex-direction: column-reverse;
      align-items: center;
      box-shadow: inset 0 4px 12px rgba(0,0,0,0.1);
    }

    .fuel-fill {
      width: 100%;
      background: linear-gradient(to top, #FF4757, #FFA502);
      transition: height 0.5s ease-out;
    }

    .rocket-icon {
      position: absolute;
      top: 10px;
      font-size: clamp(2.2rem, 6vh, 3.2rem);
      z-index: 2;
    }

    .countdown-text {
      font-size: clamp(2.5rem, 8vh, 3.5rem);
      font-weight: 900;
      color: #1E293B;
      font-family: monospace;
      letter-spacing: 2px;
      line-height: 1;
    }

    .controls-row {
      display: flex;
      gap: 12px;
      align-items: center;
    }

    .celebration {
      position: absolute;
      inset: 0;
      background: rgba(0,0,0,0.8);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 16px;
    }
    .celebration-box {
      background: #fff;
      border-radius: 24px;
      padding: 24px;
      text-align: center;
      max-width: 400px;
      width: 90%;
      box-shadow: 0 12px 32px rgba(0,0,0,0.25);
    }
  `;

  constructor() {
    super();
    this.step = 'wizard';
    this.presetSeconds = 120;
    this.remainingSeconds = 120;
    this.running = false;
    this.intervalId = null;

    this.presets = [
      { sec: 60, icon: "⚡", article: "der", noun: "Blitz", name: "Blitz-Sprint (1 Min)", desc: "Schnell anziehen oder aufräumen", speakText: "der Blitz" },
      { sec: 120, icon: "🪥", article: "die", noun: "Zahnbürste", name: "Zähneputzen (2 Min)", desc: "Gründlich KAI-Methode putzen", speakText: "die Zahnbürste" },
      { sec: 300, icon: "🧸", article: "der", noun: "Teddybär", name: "Aufräum-Zeit (5 Min)", desc: "Gemeinsam das Zimmer blitzblank machen", speakText: "der Teddybär" }
    ];
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.intervalId) clearInterval(this.intervalId);
  }

  render() {
    return html`
      <header>
        <a href="/vorschule" class="brand">
          <span>←</span>
          <span>🦉 Vorschul-Held</span>
        </a>
        <div class="header-tools">
          <tc-voice-selector lang="de"></tc-voice-selector>
          <button class="btn-icon" @click="${() => { sound.muted = !sound.muted; this.requestUpdate(); }}">
            ${sound.muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      ${this.step === 'wizard' ? this.renderWizard() : ''}
      ${this.step === 'game' ? this.renderGame() : ''}
      ${this.step === 'celebration' ? this.renderCelebration() : ''}
    `;
  }

  renderWizard() {
    return html`
      <div class="screen">
        <div class="wizard-card">
          <div style="font-size: 2.5rem; line-height: 1;">🚀</div>
          <h1 class="wizard-title">Raketen-Timer</h1>
          <p class="wizard-desc">Wähle die passende Zeit für deine Aufgabe:</p>

          <div class="presets-grid">
            ${this.presets.map((p) => html`
              <div
                class="preset-item ${this.presetSeconds === p.sec ? 'active' : ''}"
                @click="${() => this.selectPreset(p)}"
              >
                <span class="preset-icon">${p.icon}</span>
                <div>
                  <div class="preset-name">
                    <span style="color:#F4A261; font-weight:700;">${p.article}</span> <span>${p.noun}</span>
                    <span style="font-size:0.75rem; color:#64748B;">(${p.sec / 60} Min)</span>
                  </div>
                  <div class="preset-time">${p.desc}</div>
                </div>
              </div>
            `)}
          </div>

          <button class="btn-start" @click="${this.startGame}">
            Rakete starten! 🚀
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const fraction = this.presetSeconds > 0 ? (this.remainingSeconds / this.presetSeconds) : 0;
    const heightPercent = Math.max(0, Math.min(100, fraction * 100));

    const mins = Math.floor(this.remainingSeconds / 60).toString().padStart(2, '0');
    const secs = (this.remainingSeconds % 60).toString().padStart(2, '0');

    return html`
      <div class="screen">
        <div class="game-area">
          <div class="rocket-gauge">
            <span class="rocket-icon">🚀</span>
            <div class="fuel-fill" style="height: ${heightPercent}%;"></div>
          </div>

          <div class="countdown-text">
            ${mins}:${secs}
          </div>

          <div class="controls-row">
            <button class="btn-start" @click="${this.toggleTimer}">
              ${this.running ? 'Pause ⏸️' : 'Weiter ▶️'}
            </button>
            <button class="btn-icon" style="width:48px; height:48px; font-size:1.3rem;" @click="${this.resetTimer}">
              🔄
            </button>
          </div>
        </div>
      </div>
    `;
  }

  renderCelebration() {
    return html`
      <div class="celebration">
        <div class="celebration-box">
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🚀 ⭐ 🏆</div>
          <h2 style="color: #F4A261; margin: 0 0 8px 0;">Zeit geschafft!</h2>
          <p style="color: #475569; font-weight: 800; margin-bottom: 20px;">
            Die Rakete ist erfolgreich gelandet! Du hast deine Aufgabe super gemeistert!
          </p>
          <div style="display: flex; gap: 10px; justify-content: center;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              Neue Zeit 🔄
            </button>
            <a href="/vorschule" style="text-decoration:none;">
              <button class="btn-start" style="background:#64748B;">
                Menü 🦉
              </button>
            </a>
          </div>
        </div>
      </div>
    `;
  }

  selectPreset(p) {
    this.presetSeconds = p.sec;
    sound.playClick();
    if (p.speakText) sound.speak(p.speakText);
  }

  startGame() {
    sound.playClick();
    this.step = 'game';
    this.remainingSeconds = this.presetSeconds;
    this.running = true;
    this.startInterval();
    sound.speak("Auf die Plätze, fertig, los!");
  }

  toggleTimer() {
    sound.playClick();
    this.running = !this.running;
    if (this.running) {
      this.startInterval();
    } else {
      if (this.intervalId) clearInterval(this.intervalId);
    }
  }

  resetTimer() {
    sound.playClick();
    if (this.intervalId) clearInterval(this.intervalId);
    this.remainingSeconds = this.presetSeconds;
    this.running = false;
  }

  startInterval() {
    if (this.intervalId) clearInterval(this.intervalId);
    this.intervalId = setInterval(() => {
      if (this.remainingSeconds > 0) {
        this.remainingSeconds--;

        if (this.remainingSeconds === Math.floor(this.presetSeconds / 2)) {
          sound.speak("Halbzeit! Weiter so!");
        } else if (this.remainingSeconds === 30) {
          sound.speak("Noch 30 Sekunden!");
        } else if (this.remainingSeconds === 10) {
          sound.speak("Endspurt! 10 Sekunden!");
        }
      } else {
        clearInterval(this.intervalId);
        sound.playSuccess();
        sound.speak("Fertig! Rakete ist gelandet!");
        this.step = 'celebration';
      }
    }, 1000);
  }
}

customElements.define('tc-vorschule-timer', TcVorschuleTimer);
