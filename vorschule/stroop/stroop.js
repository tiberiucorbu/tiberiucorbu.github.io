import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {sound} from '../audio.js';
import {unlockSticker} from '/preschool-games/rewards.js';

export class TcVorschuleStroop extends LitElement {
  static properties = {
    step: { type: String }, // 'wizard' | 'game' | 'celebration'
    level: { type: Number }, // 1 | 2 | 3
    stimulus: { state: true }, // 'sun' | 'moon' | 'freeze'
    score: { type: Number },
    round: { type: Number },
    locked: { state: true },
    freezeActive: { state: true },
    feedback: { state: true },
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
      box-shadow: 0 6px 20px rgba(230, 57, 70, 0.1);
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
      color: #E63946;
      margin: 0;
    }

    .wizard-desc {
      font-size: 0.85rem;
      color: #64748B;
      margin: 0;
    }

    .levels-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .level-item {
      border: 2px solid #E2E8F0;
      border-radius: 12px;
      padding: 8px 12px;
      background: #F8FAFC;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 10px;
      text-align: left;
      transition: all 0.15s;
    }

    .level-item.active {
      border-color: #E63946;
      background: #FFF5F5;
      transform: scale(1.01);
      box-shadow: 0 4px 12px rgba(230, 57, 70, 0.15);
    }

    .level-icon { font-size: 1.5rem; }
    .level-title { font-weight: 800; font-size: 0.85rem; color: #1E293B; }
    .level-sub { font-size: 0.72rem; color: #64748B; }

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

    .rule-pill {
      background: #E63946;
      color: #fff;
      padding: 4px 14px;
      border-radius: 999px;
      font-weight: 800;
      font-size: 0.88rem;
      box-shadow: 0 4px 10px rgba(230, 57, 70, 0.25);
      cursor: pointer;
    }

    .stimulus-box {
      flex: 1;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      min-height: 0;
    }

    .stimulus-display {
      width: clamp(85px, 22vh, 135px);
      height: clamp(85px, 22vh, 135px);
      border-radius: 24px;
      background: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: clamp(3rem, 10vh, 5rem);
      box-shadow: 0 8px 24px rgba(0,0,0,0.1);
      border: 3px solid #E2E8F0;
      transition: transform 0.2s;
    }

    .stimulus-display.freeze {
      border-color: #EF4444;
      background: #FEF2F2;
      animation: pulse 0.5s infinite alternate;
    }

    @keyframes pulse {
      from { transform: scale(1); }
      to { transform: scale(1.08); }
    }

    .answers-row {
      display: flex;
      width: 100%;
      gap: 12px;
      max-height: clamp(60px, 14vh, 90px);
    }

    .btn-answer {
      flex: 1;
      height: clamp(55px, 13vh, 85px);
      border-radius: 16px;
      border: 3px solid #CBD5E1;
      background: #fff;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      transition: transform 0.15s, border-color 0.2s, background 0.2s;
      font-size: 0.9rem;
      font-weight: 800;
      color: #1E293B;
    }
    .btn-answer:active:not(:disabled) {
      transform: scale(0.95);
      border-color: #E63946;
      background: #FFF5F5;
    }
    .btn-answer:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .btn-answer-icon { font-size: 2.2rem; line-height: 1; }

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
    this.level = 1;
    this.stimulus = null;
    this.score = 0;
    this.round = 0;
    this.totalRounds = 10;
    this.locked = false;
    this.freezeActive = false;
    this.timer = null;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.timer) clearTimeout(this.timer);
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
          <div style="font-size: 2.5rem; line-height: 1;">☀️🌙</div>
          <h1 class="wizard-title">Verkehrte Welt (Stroop)</h1>
          <p class="wizard-desc">Trainiere deine Impulskontrolle & das Stopp-Signal:</p>

          <div class="levels-list">
            <div class="level-item ${this.level === 1 ? 'active' : ''}" @click="${() => this.setLevel(1)}">
              <span class="level-icon">☀️🌙</span>
              <div>
                <div class="level-title">Stufe 1: Tag & Nacht (Klassisch)</div>
                <div class="level-sub">Siehst du Sonne -> drücke Mond! Siehst du Mond -> drücke Sonne!</div>
              </div>
            </div>

            <div class="level-item ${this.level === 2 ? 'active' : ''}" @click="${() => this.setLevel(2)}">
              <span class="level-icon">⏳</span>
              <div>
                <div class="level-title">Stufe 2: Impuls-Bremse</div>
                <div class="level-sub">Erst 1 Sekunde Bedenkzeit, dann antworten!</div>
              </div>
            </div>

            <div class="level-item ${this.level === 3 ? 'active' : ''}" @click="${() => this.setLevel(3)}">
              <span class="level-icon">⚡</span>
              <div>
                <div class="level-title">Stufe 3: Stopp-Signal (Blitz-Freeze)</div>
                <div class="level-sub">Beim roten Blitz: Hände weg! Nichts berühren!</div>
              </div>
            </div>
          </div>

          <button class="btn-start" @click="${this.startGame}">
            Spiel starten! 🚀
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    return html`
      <div class="screen">
        <div class="game-area">
          <div class="rule-pill" @click="${() => sound.speak('Mache das Gegenteil! Siehst du die Sonne, drücke Mond!')}">
            📢 Sag das Gegenteil!
          </div>

          <div class="stimulus-box">
            <div class="stimulus-display ${this.stimulus === 'freeze' ? 'freeze' : ''}">
              ${this.stimulus === 'sun' ? '☀️' : ''}
              ${this.stimulus === 'moon' ? '🌙' : ''}
              ${this.stimulus === 'freeze' ? '⚡' : ''}
            </div>
          </div>

          <div class="answers-row">
            <button
              class="btn-answer"
              ?disabled="${this.locked}"
              @click="${() => this.handleAnswer('sun')}"
            >
              <span class="btn-answer-icon">☀️</span>
              <span style="display: flex; gap: 4px; align-items: baseline;">
                <span style="font-size: 0.85rem; color: #E63946; font-weight: 700;">der</span>
                <span style="font-weight: 800;">Tag</span>
              </span>
            </button>

            <button
              class="btn-answer"
              ?disabled="${this.locked}"
              @click="${() => this.handleAnswer('moon')}"
            >
              <span class="btn-answer-icon">🌙</span>
              <span style="display: flex; gap: 4px; align-items: baseline;">
                <span style="font-size: 0.85rem; color: #1D3557; font-weight: 700;">die</span>
                <span style="font-weight: 800;">Nacht</span>
              </span>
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
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🦉 ⭐ ☀️🌙</div>
          <h2 style="color: #E63946; margin: 0 0 8px 0;">Klasse reagiert!</h2>
          <p style="color: #475569; font-weight: 800; margin-bottom: 20px;">
            Du hast deine Impulskontrolle meisterhaft trainiert!
          </p>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              Andere Stufe 🔄
            </button>
            <a href="/vorschule/stickers" style="text-decoration:none;">
              <button class="btn-start" style="background:#E63946; color:#fff;">
                ⭐ Zum Sticker-Album 🦉
              </button>
            </a>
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

  setLevel(lvl) {
    this.level = lvl;
    sound.playClick();
  }

  startGame() {
    sound.playClick();
    this.step = 'game';
    this.round = 0;
    this.score = 0;
    this.nextStimulus();
    sound.speak('Mache das Gegenteil! Siehst du die Sonne, drücke die Nacht! Siehst du den Mond, drücke der Tag!');
  }

  nextStimulus() {
    if (this.round >= this.totalRounds) {
      sound.playSuccess();
      unlockSticker('stroop_champ');
      this.step = 'celebration';
      return;
    }

    const types = ['sun', 'moon'];
    if (this.level === 3 && Math.random() < 0.25) {
      types.push('freeze');
    }

    this.stimulus = types[Math.floor(Math.random() * types.length)];
    this.round++;

    if (this.level === 2) {
      this.locked = true;
      setTimeout(() => {
        this.locked = false;
        this.requestUpdate();
      }, 1000);
    } else {
      this.locked = false;
    }

    if (this.stimulus === 'freeze') {
      sound.playError();
      sound.speak('Blitz! Hände weg!');
      this.timer = setTimeout(() => {
        // Successful inhibition!
        sound.playSuccess();
        this.nextStimulus();
      }, 2000);
    }
  }

  handleAnswer(ans) {
    if (this.locked) return;

    if (this.stimulus === 'freeze') {
      clearTimeout(this.timer);
      sound.playError();
      sound.speak('Oh nein! Beim Blitz nicht berühren!');
      this.nextStimulus();
      return;
    }

    sound.speak(ans === 'sun' ? 'der Tag' : 'die Nacht');

    const correct = (this.stimulus === 'sun' && ans === 'moon') ||
                    (this.stimulus === 'moon' && ans === 'sun');

    if (correct) {
      sound.playPop();
      this.score++;
      this.nextStimulus();
    } else {
      sound.playError();
      sound.speak('Mache das Gegenteil!');
    }
  }
}

customElements.define('tc-vorschule-stroop', TcVorschuleStroop);
