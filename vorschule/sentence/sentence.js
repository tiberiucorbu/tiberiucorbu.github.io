import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {sound} from '../audio.js';
import {unlockSticker} from '/preschool-games/rewards.js';

const SENTENCES_DATA = {
  de: {
    easy: [
      {
        text: "Der braune Hund",
        words: [
          { word: "Der", emoji: "👆" },
          { word: "braune", emoji: "🟤" },
          { word: "Hund", emoji: "🐶" }
        ]
      },
      {
        text: "Die kleine Katze",
        words: [
          { word: "Die", emoji: "👆" },
          { word: "kleine", emoji: "🤏" },
          { word: "Katze", emoji: "🐱" }
        ]
      },
      {
        text: "Das rote Auto",
        words: [
          { word: "Das", emoji: "👆" },
          { word: "rote", emoji: "🔴" },
          { word: "Auto", emoji: "🚗" }
        ]
      }
    ],
    medium: [
      {
        text: "Der Hund frisst Äpfel",
        words: [
          { word: "Der", emoji: "👆" },
          { word: "Hund", emoji: "🐶" },
          { word: "frisst", emoji: "🍖" },
          { word: "Äpfel", emoji: "🍎" }
        ]
      },
      {
        text: "Die Katze schläft gerne",
        words: [
          { word: "Die", emoji: "👆" },
          { word: "Katze", emoji: "🐱" },
          { word: "schläft", emoji: "😴" },
          { word: "gerne", emoji: "❤️" }
        ]
      },
      {
        text: "Der Vogel singt laut",
        words: [
          { word: "Der", emoji: "👆" },
          { word: "Vogel", emoji: "🐦" },
          { word: "singt", emoji: "🎵" },
          { word: "laut", emoji: "📢" }
        ]
      }
    ],
    hard: [
      {
        text: "Der grüne Frosch hüpft schnell",
        words: [
          { word: "Der", emoji: "👆" },
          { word: "grüne", emoji: "🟢" },
          { word: "Frosch", emoji: "🐸" },
          { word: "hüpft", emoji: "🦘" },
          { word: "schnell", emoji: "⚡" }
        ]
      },
      {
        text: "Das kleine Kind malt Blumen",
        words: [
          { word: "Das", emoji: "👆" },
          { word: "kleine", emoji: "🤏" },
          { word: "Kind", emoji: "🧒" },
          { word: "malt", emoji: "🎨" },
          { word: "Blumen", emoji: "🌸" }
        ]
      }
    ],
    complex: [
      {
        text: "Der große Bär sucht leckeren Honig",
        words: [
          { word: "Der", emoji: "👆" },
          { word: "große", emoji: "🐘" },
          { word: "Bär", emoji: "🐻" },
          { word: "sucht", emoji: "🔍" },
          { word: "leckeren", emoji: "😋" },
          { word: "Honig", emoji: "🍯" }
        ]
      }
    ]
  },
  en: {
    easy: [
      {
        text: "The brown dog",
        words: [
          { word: "The", emoji: "👆" },
          { word: "brown", emoji: "🟤" },
          { word: "dog", emoji: "🐶" }
        ]
      },
      {
        text: "The little cat",
        words: [
          { word: "The", emoji: "👆" },
          { word: "little", emoji: "🤏" },
          { word: "cat", emoji: "🐱" }
        ]
      },
      {
        text: "The red car",
        words: [
          { word: "The", emoji: "👆" },
          { word: "red", emoji: "🔴" },
          { word: "car", emoji: "🚗" }
        ]
      }
    ],
    medium: [
      {
        text: "The dog eats apples",
        words: [
          { word: "The", emoji: "👆" },
          { word: "dog", emoji: "🐶" },
          { word: "eats", emoji: "🍖" },
          { word: "apples", emoji: "🍎" }
        ]
      },
      {
        text: "The cat loves sleeping",
        words: [
          { word: "The", emoji: "👆" },
          { word: "cat", emoji: "🐱" },
          { word: "loves", emoji: "❤️" },
          { word: "sleeping", emoji: "😴" }
        ]
      },
      {
        text: "The bird sings loudly",
        words: [
          { word: "The", emoji: "👆" },
          { word: "bird", emoji: "🐦" },
          { word: "sings", emoji: "🎵" },
          { word: "loudly", emoji: "📢" }
        ]
      }
    ],
    hard: [
      {
        text: "The green frog jumps quickly",
        words: [
          { word: "The", emoji: "👆" },
          { word: "green", emoji: "🟢" },
          { word: "frog", emoji: "🐸" },
          { word: "jumps", emoji: "🦘" },
          { word: "quickly", emoji: "⚡" }
        ]
      },
      {
        text: "The little child paints flowers",
        words: [
          { word: "The", emoji: "👆" },
          { word: "little", emoji: "🤏" },
          { word: "child", emoji: "🧒" },
          { word: "paints", emoji: "🎨" },
          { word: "flowers", emoji: "🌸" }
        ]
      }
    ],
    complex: [
      {
        text: "The big bear seeks sweet honey",
        words: [
          { word: "The", emoji: "👆" },
          { word: "big", emoji: "🐘" },
          { word: "bear", emoji: "🐻" },
          { word: "seeks", emoji: "🔍" },
          { word: "sweet", emoji: "😋" },
          { word: "honey", emoji: "🍯" }
        ]
      }
    ]
  }
};

export class TcVorschuleSentence extends LitElement {
  static properties = {
    step: { type: String },
    level: { type: String }, // 'easy' | 'medium' | 'hard' | 'complex'
    currentSentenceIndex: { type: Number },
    placedWords: { state: true },
    availableWords: { state: true },
    feedback: { state: true },
    locked: { state: true },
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
      z-index: 10;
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
      box-shadow: 0 6px 20px rgba(42, 157, 143, 0.1);
      width: 100%;
      max-width: 440px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
      margin: auto;
      box-sizing: border-box;
      max-height: calc(100dvh - 64px);
      overflow-y: auto;
    }

    .wizard-title {
      font-size: clamp(1.1rem, 3.2vw, 1.3rem);
      color: #2A9D8F;
      margin: 0;
      font-weight: 900;
    }

    .wizard-desc {
      font-size: 0.82rem;
      color: #64748B;
      margin: 0;
    }

    .levels-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
    }

    .level-card {
      border: 2px solid #E2E8F0;
      border-radius: 12px;
      padding: 8px 6px;
      background: #F8FAFC;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      transition: all 0.15s;
    }

    .level-card.active {
      border-color: #2A9D8F;
      background: #E6F4F1;
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(42, 157, 143, 0.15);
    }

    .level-icon { font-size: 1.3rem; }
    .level-name { font-weight: 800; font-size: 0.8rem; color: #1E293B; }
    .level-desc { font-size: 0.7rem; color: #64748B; display: inline-flex; align-items: center; gap: 2px; }

    .btn-start {
      background: #2ED573;
      color: #fff;
      font-size: 1.05rem;
      font-weight: 900;
      padding: 9px 24px;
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
      max-width: 520px;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      box-sizing: border-box;
    }

    /* Target Sentence Display */
    .target-card {
      width: 100%;
      background: #FFFFFF;
      border: 2px solid #2A9D8F;
      border-radius: 16px;
      padding: clamp(6px, 1.4vh, 10px) clamp(10px, 2.5vw, 14px);
      box-shadow: 0 4px 12px rgba(42, 157, 143, 0.12);
      display: flex;
      flex-direction: column;
      gap: 4px;
      box-sizing: border-box;
      cursor: pointer;
    }

    .target-card-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      width: 100%;
    }

    .target-title {
      font-weight: 800;
      font-size: clamp(0.75rem, 1.8vh, 0.85rem);
      color: #2A9D8F;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    .btn-listen-inline {
      background: #E6F4F1;
      color: #2A9D8F;
      border: 1px solid #2A9D8F;
      padding: 2px 10px;
      border-radius: 999px;
      font-weight: 800;
      font-size: 0.78rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: transform 0.1s;
    }
    .btn-listen-inline:active { transform: scale(0.94); }

    .target-words-flow {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
      justify-content: center;
    }

    .target-word-pill {
      background: #F0FDF4;
      border: 1.5px solid #86EFAC;
      border-radius: 10px;
      padding: 3px 8px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: clamp(0.82rem, 2vh, 0.95rem);
      font-weight: 800;
      color: #166534;
      cursor: pointer;
      transition: transform 0.1s;
    }
    .target-word-pill:active { transform: scale(0.94); }

    .pill-emoji {
      font-size: 1.1rem;
      line-height: 1;
    }
    .pill-word {
      font-weight: 800;
    }

    /* Slots area */
    .section-label {
      font-size: 0.8rem;
      font-weight: 800;
      color: #475569;
      margin: 0;
      text-align: center;
    }

    .slots-container {
      width: 100%;
      min-height: clamp(52px, 11vh, 72px);
      background: #fff;
      border: 3px dashed #CBD5E1;
      border-radius: 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      padding: 6px 8px;
      gap: 6px;
      box-sizing: border-box;
      transition: border-color 0.2s, background-color 0.2s;
    }

    .slot-placeholder {
      min-width: clamp(62px, 13vw, 80px);
      height: clamp(36px, 5.5vh, 44px);
      border: 2px dashed #CBD5E1;
      border-radius: 10px;
      background: #F8FAFC;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      color: #94A3B8;
      font-weight: 800;
      font-size: 0.82rem;
      padding: 2px 6px;
      box-sizing: border-box;
    }
    .slot-num {
      font-size: 0.72rem;
      color: #94A3B8;
    }
    .slot-hint {
      font-size: 1.05rem;
      opacity: 0.65;
    }

    .word-card {
      background: #4E54C8;
      color: #fff;
      padding: clamp(5px, 1.2vh, 8px) clamp(8px, 2vw, 12px);
      border-radius: 10px;
      font-weight: 800;
      font-size: clamp(0.85rem, 2.1vh, 1rem);
      cursor: pointer;
      box-shadow: 0 3px 8px rgba(78, 84, 200, 0.25);
      transition: transform 0.1s;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .word-card:active { transform: scale(0.92); }

    .word-card.placed {
      background: #2A9D8F;
      box-shadow: 0 3px 8px rgba(42, 157, 143, 0.25);
    }
    .remove-x {
      font-size: 0.7rem;
      opacity: 0.75;
      margin-left: 2px;
    }

    .word-card.in-pool {
      background: #fff;
      color: #1E293B;
      border: 2px solid #CBD5E1;
      box-shadow: 0 2px 6px rgba(0,0,0,0.06);
    }
    .word-card.in-pool:active {
      border-color: #2A9D8F;
      background: #E6F4F1;
    }

    .word-emoji {
      font-size: clamp(1.15rem, 2.8vh, 1.4rem);
      line-height: 1;
    }
    .word-text {
      font-weight: 800;
    }

    .pool-container {
      width: 100%;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px;
      min-height: 65px;
      align-items: center;
      padding: 4px;
      box-sizing: border-box;
    }

    .action-row {
      display: flex;
      gap: 8px;
      justify-content: center;
      width: 100%;
    }

    .btn-reset {
      background: #F1F5F9;
      color: #64748B;
      border: 2px solid #CBD5E1;
      border-radius: 999px;
      padding: 8px 16px;
      font-size: 0.9rem;
      font-weight: 800;
      cursor: pointer;
    }
    .btn-reset:active { transform: scale(0.95); }

    .slots-container.success-pulse {
      border-color: #2ED573 !important;
      background: #E8F8F0 !important;
      animation: pulseGreen 0.4s ease-out;
    }

    @keyframes pulseGreen {
      0% { transform: scale(1); }
      50% { transform: scale(1.03); }
      100% { transform: scale(1); }
    }

    .slots-container.shake {
      border-color: #EF4444 !important;
      background: #FFF5F5 !important;
      animation: shake 0.4s ease-in-out;
    }

    @keyframes shake {
      0%, 100% { transform: translateX(0); }
      20%, 60% { transform: translateX(-8px); }
      40%, 80% { transform: translateX(8px); }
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
    this.level = 'easy';
    this.currentSentenceIndex = 0;
    this.placedWords = [];
    this.availableWords = [];
    this.feedback = '';
    this.locked = false;

    this._onLangChange = () => {
      if (this.step === 'game') {
        this.loadSentence();
      } else {
        this.requestUpdate();
      }
    };
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('tc-voice-change', this._onLangChange);
    window.addEventListener('tc-language-change', this._onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('tc-voice-change', this._onLangChange);
    window.removeEventListener('tc-language-change', this._onLangChange);
  }

  getCurrentSentenceList() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const langKey = isDe ? 'de' : 'en';
    const dict = SENTENCES_DATA[langKey] || SENTENCES_DATA.de;
    return dict[this.level] || dict.easy;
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
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="screen">
        <div class="wizard-card">
          <div style="font-size: 2.5rem; line-height: 1;">🎧</div>
          <h1 class="wizard-title">
            ${isDe ? 'Satz-Baumeister (Sprachstand)' : 'Sentence Builder'}
          </h1>
          <p class="wizard-desc">
            ${isDe
              ? 'Wähle eine Stufe zum Nachbauen der Bild-Sätze:'
              : 'Choose a level to match and build picture sentences:'}
          </p>

          <div class="levels-grid">
            <div class="level-card ${this.level === 'easy' ? 'active' : ''}" @click="${() => this.setLevel('easy')}">
              <span class="level-icon">🟢</span>
              <span class="level-name">${isDe ? 'Leicht (3 Wörter)' : 'Easy (3 words)'}</span>
              <span class="level-desc">👆 🟤 🐶 ${isDe ? 'Hund' : 'Dog'}</span>
            </div>

            <div class="level-card ${this.level === 'medium' ? 'active' : ''}" @click="${() => this.setLevel('medium')}">
              <span class="level-icon">🟡</span>
              <span class="level-name">${isDe ? 'Mittel (4 Wörter)' : 'Medium (4 words)'}</span>
              <span class="level-desc">👆 🐦 🎵 📢 ${isDe ? 'Vogel' : 'Bird'}</span>
            </div>

            <div class="level-card ${this.level === 'hard' ? 'active' : ''}" @click="${() => this.setLevel('hard')}">
              <span class="level-icon">🟠</span>
              <span class="level-name">${isDe ? 'Schwer (5 Wörter)' : 'Hard (5 words)'}</span>
              <span class="level-desc">👆 🟢 🐸 🦘 ⚡ ${isDe ? 'Frosch' : 'Frog'}</span>
            </div>

            <div class="level-card ${this.level === 'complex' ? 'active' : ''}" @click="${() => this.setLevel('complex')}">
              <span class="level-icon">🔴</span>
              <span class="level-name">${isDe ? 'Meister (6 Wörter)' : 'Master (6 words)'}</span>
              <span class="level-desc">👆 🐘 🐻 🔍 🍯 ${isDe ? 'Bär' : 'Bear'}</span>
            </div>
          </div>

          <button class="btn-start" @click="${this.startGame}">
            ${isDe ? 'Spiel starten! 🚀' : 'Start Playing! 🚀'}
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const list = this.getCurrentSentenceList();
    const cur = list[this.currentSentenceIndex] || list[0];

    return html`
      <div class="screen">
        <div class="game-area">
          <!-- 1. The TARGET sentence to match -->
          <div class="target-card" @click="${() => sound.speak(cur.text, isDe ? 'de' : 'en')}">
            <div class="target-card-top">
              <span class="target-title">🎯 ${isDe ? 'Ziel-Satz nachbauen:' : 'Target sentence to build:'}</span>
              <button
                class="btn-listen-inline"
                @click="${(e) => { e.stopPropagation(); sound.speak(cur.text, isDe ? 'de' : 'en'); }}"
              >
                <span>🔊</span>
                <span>${isDe ? 'Anhören' : 'Listen'}</span>
              </button>
            </div>
            <div class="target-words-flow">
              ${cur.words.map((w) => html`
                <div
                  class="target-word-pill"
                  @click="${(e) => { e.stopPropagation(); sound.speakDebounced(w.word, isDe ? 'de' : 'en', 1500); }}"
                  title="${isDe ? 'Tippe zum Anhören' : 'Tap to hear'}"
                >
                  <span class="pill-emoji">${w.emoji}</span>
                  <span class="pill-word">${w.word}</span>
                </div>
              `)}
            </div>
          </div>

          <!-- 2. The Built Slots -->
          <div class="section-label">
            ${isDe ? 'Dein gebauter Satz (tippe zum Entfernen):' : 'Your sentence (tap to remove):'}
          </div>

          <div class="slots-container ${this.feedback === 'error' ? 'shake' : ''} ${this.feedback === 'success' ? 'success-pulse' : ''}">
            ${cur.words.map((targetWord, idx) => {
              const placed = this.placedWords[idx];
              if (placed) {
                return html`
                  <div class="word-card placed" @click="${() => this.removeWord(idx)}">
                    <span class="word-emoji">${placed.emoji}</span>
                    <span class="word-text">${placed.word}</span>
                    <span class="remove-x">✕</span>
                  </div>
                `;
              }
              return html`
                <div class="slot-placeholder">
                  <span class="slot-num">${idx + 1}</span>
                  <span class="slot-hint">${targetWord.emoji}</span>
                </div>
              `;
            })}
          </div>

          <!-- 3. The Pool of available words -->
          <div class="section-label">
            ${isDe ? 'Wörter-Kärtchen zum Einsetzen:' : 'Words to place in order:'}
          </div>

          <div class="pool-container">
            ${this.availableWords.map((item, idx) => html`
              <div class="word-card in-pool" @click="${() => this.addWord(idx)}">
                <span class="word-emoji">${item.emoji}</span>
                <span class="word-text">${item.word}</span>
              </div>
            `)}
          </div>

          <!-- 4. Action Row -->
          <div class="action-row">
            ${this.placedWords.length > 0 ? html`
              <button class="btn-reset" @click="${this.resetPlaced}">
                ${isDe ? 'Zurücksetzen 🔄' : 'Reset 🔄'}
              </button>
            ` : ''}

            <button
              class="btn-start"
              style="padding: 10px 28px;"
              @click="${this.checkSentence}"
            >
              ${isDe ? 'Prüfen ✨' : 'Check ✨'}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  renderCelebration() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="celebration">
        <div class="celebration-box">
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🦉 ⭐ 🎧</div>
          <h2 style="color: #2A9D8F; margin: 0 0 8px 0;">
            ${isDe ? 'Wunderbar gesprochen!' : 'Wonderful job!'}
          </h2>
          <p style="color: #475569; font-weight: 800; margin-bottom: 20px;">
            ${isDe
              ? 'Du hast alle Sätze in dieser Stufe fehlerfrei nachgebaut!'
              : 'You successfully built every sentence in this level!'}
          </p>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              ${isDe ? 'Andere Stufe 🔄' : 'Other Level 🔄'}
            </button>
            <a href="/vorschule/stickers" style="text-decoration:none;">
              <button class="btn-start" style="background:#2A9D8F; color:#fff;">
                ⭐ ${isDe ? 'Zum Sticker-Album 🦉' : 'To Sticker Album 🦉'}
              </button>
            </a>
            <a href="/vorschule" style="text-decoration:none;">
              <button class="btn-start" style="background:#64748B;">
                ${isDe ? 'Menü 🦉' : 'Menu 🦉'}
              </button>
            </a>
          </div>
        </div>
      </div>
    `;
  }

  setLevel(l) {
    this.level = l;
    sound.playClick();
  }

  startGame() {
    sound.playClick();
    this.step = 'game';
    this.currentSentenceIndex = 0;
    this.locked = false;
    this.feedback = '';
    this.loadSentence();
  }

  loadSentence() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const list = this.getCurrentSentenceList();
    if (this.currentSentenceIndex >= list.length) {
      sound.playSuccess();
      unlockSticker('sentence_hero');
      this.step = 'celebration';
      return;
    }

    const cur = list[this.currentSentenceIndex];
    this.placedWords = [];
    this.feedback = '';
    this.locked = false;

    // Shuffle words for the pool with unique ids
    this.availableWords = cur.words
      .map((w, idx) => ({ ...w, uid: `${this.currentSentenceIndex}-${idx}` }))
      .sort(() => Math.random() - 0.5);

    setTimeout(() => {
      sound.speak(cur.text, isDe ? 'de' : 'en');
    }, 350);
  }

  addWord(idx) {
    if (this.locked) return;
    const item = this.availableWords[idx];
    if (!item) return;

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    sound.playPop();
    sound.speakDebounced(item.word, isDe ? 'de' : 'en', 1000);

    const updatedPlaced = [...this.placedWords, item];
    const updatedAvailable = this.availableWords.filter((_, i) => i !== idx);

    this.placedWords = updatedPlaced;
    this.availableWords = updatedAvailable;

    // Auto-check if all slots filled
    const list = this.getCurrentSentenceList();
    const cur = list[this.currentSentenceIndex];
    if (updatedPlaced.length === cur.words.length) {
      setTimeout(() => this.checkSentence(), 250);
    }
  }

  removeWord(idx) {
    if (this.locked) return;
    const item = this.placedWords[idx];
    if (!item) return;

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    sound.playClick();
    sound.speakDebounced(item.word, isDe ? 'de' : 'en', 1000);

    this.availableWords = [...this.availableWords, item];
    this.placedWords = this.placedWords.filter((_, i) => i !== idx);
    this.feedback = '';
  }

  resetPlaced() {
    if (this.locked) return;
    sound.playClick();
    this.availableWords = [...this.availableWords, ...this.placedWords];
    this.placedWords = [];
    this.feedback = '';
  }

  checkSentence() {
    if (this.locked) return;
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const list = this.getCurrentSentenceList();
    const cur = list[this.currentSentenceIndex];

    const built = this.placedWords.map((w) => w.word).join(" ");

    if (built === cur.text) {
      this.locked = true;
      this.feedback = 'success';
      sound.playSuccess();
      sound.speak(isDe ? `Richtig! ${cur.text}!` : `Correct! ${cur.text}!`, isDe ? 'de' : 'en');
      this.currentSentenceIndex++;

      setTimeout(() => {
        this.loadSentence();
      }, 1500);
    } else {
      this.feedback = 'error';
      sound.playError();
      sound.speak(isDe ? "Nochmal versuchen!" : "Try again!", isDe ? 'de' : 'en');
      setTimeout(() => {
        if (this.feedback === 'error') this.feedback = '';
      }, 700);
    }
  }
}

customElements.define('tc-vorschule-sentence', TcVorschuleSentence);
