import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {audio} from '../audio.js';

export class TcPreschoolAnimals extends LitElement {
  static properties = {
    step: { type: String },
    mode: { type: String }, // 'soundboard' | 'memory'
    memoryCards: { state: true },
    flippedIndexes: { state: true },
    matchedPairs: { state: true },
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
      touch-action: manipulation;
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 14px;
      background: #fff;
      border-bottom: 2px solid #FFEAA7;
      flex-shrink: 0;
      height: 48px;
      box-sizing: border-box;
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      text-decoration: none;
      color: #2C3E50;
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
      border: 1px solid #FFEAA7;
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
      box-shadow: 0 6px 20px rgba(46, 213, 115, 0.12);
      width: 90%;
      max-width: 440px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
      margin: auto;
      border: 3px solid #2ED573;
      box-sizing: border-box;
    }

    .wizard-title {
      font-size: clamp(1.15rem, 3.5vw, 1.35rem);
      color: #2ED573;
      margin: 0;
    }

    .wizard-desc {
      font-size: 0.85rem;
      color: #555;
      margin: 0;
    }

    .modes-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .mode-item {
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

    .mode-item.active {
      border-color: #2ED573;
      background: #E8F8F0;
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(46, 213, 115, 0.2);
    }

    .mode-icon { font-size: 1.5rem; }
    .mode-name { font-weight: 800; font-size: 0.88rem; color: #1E293B; }
    .mode-sub { font-size: 0.72rem; color: #64748B; }

    .btn-start {
      background: #2ED573;
      color: #fff;
      font-size: 1.1rem;
      font-weight: 900;
      padding: 10px 24px;
      border: none;
      border-radius: 999px;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(46, 213, 115, 0.35);
      transition: transform 0.1s;
    }
    .btn-start:active { transform: scale(0.95); }

    /* Soundboard grid */
    .animals-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(80px, 1fr));
      gap: 8px;
      width: 100%;
      max-width: 520px;
      flex: 1;
      align-content: center;
      margin: auto;
    }

    .animal-card {
      background: #fff;
      border-radius: 16px;
      border: 3px solid #E2E8F0;
      padding: 8px 4px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0,0,0,0.06);
      transition: transform 0.15s, border-color 0.15s;
    }
    .animal-card:active {
      transform: scale(0.92);
      border-color: #2ED573;
    }

    .animal-icon { font-size: clamp(1.8rem, 5vh, 2.4rem); line-height: 1; }
    .animal-name {
      font-size: 0.78rem;
      color: #334155;
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
    }
    .animal-article {
      font-weight: 700;
      font-size: 0.72rem;
      color: #2ED573;
      text-transform: lowercase;
    }
    .animal-noun {
      font-weight: 800;
      font-size: 0.8rem;
      color: #1E293B;
    }

    /* Memory Grid */
    .memory-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      width: 100%;
      max-width: clamp(260px, 60vh, 380px);
      flex: 1;
      align-content: center;
      margin: auto;
    }

    .mem-card {
      aspect-ratio: 1;
      background: #4E54C8;
      border-radius: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: clamp(2rem, 6vh, 2.8rem);
      cursor: pointer;
      color: #fff;
      box-shadow: 0 4px 14px rgba(78, 84, 200, 0.2);
      transition: transform 0.2s;
    }
    .mem-card.flipped {
      background: #fff;
      border: 3px solid #2ED573;
      transform: rotateY(180deg);
    }
    .mem-card.matched {
      background: #E8F8F0;
      border: 3px solid #2ED573;
      opacity: 0.85;
      cursor: default;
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
      border: 4px solid #2ED573;
      box-shadow: 0 12px 32px rgba(0,0,0,0.25);
    }
  `;

  constructor() {
    super();
    this.step = 'wizard';
    this.mode = 'soundboard';
    this.memoryCards = [];
    this.flippedIndexes = [];
    this.matchedPairs = [];

    this.animals = [
      { de: 'Hund', deArticle: 'der', en: 'Dog', enArticle: 'the', icon: '🐶', sound: 'Woof woof!' },
      { de: 'Katze', deArticle: 'die', en: 'Cat', enArticle: 'the', icon: '🐱', sound: 'Miau miau!' },
      { de: 'Kuh', deArticle: 'die', en: 'Cow', enArticle: 'the', icon: '🐮', sound: 'Muh muh!' },
      { de: 'Löwe', deArticle: 'der', en: 'Lion', enArticle: 'the', icon: '🦁', sound: 'Roar!' },
      { de: 'Frosch', deArticle: 'der', en: 'Frog', enArticle: 'the', icon: '🐸', sound: 'Quak quak!' },
      { de: 'Schwein', deArticle: 'das', en: 'Pig', enArticle: 'the', icon: '🐷', sound: 'Oink oink!' },
      { de: 'Ente', deArticle: 'die', en: 'Duck', enArticle: 'the', icon: '🦆', sound: 'Quak quak!' },
      { de: 'Schaf', deArticle: 'das', en: 'Sheep', enArticle: 'the', icon: '🐑', sound: 'Mäh mäh!' },
      { de: 'Affe', deArticle: 'der', en: 'Monkey', enArticle: 'the', icon: '🐵', sound: 'Ooh ooh aah aah!' },
      { de: 'Elefant', deArticle: 'der', en: 'Elephant', enArticle: 'the', icon: '🐘', sound: 'Törööö!' },
      { de: 'Pferd', deArticle: 'das', en: 'Horse', enArticle: 'the', icon: '🐴', sound: 'Hott hott!' },
      { de: 'Huhn', deArticle: 'das', en: 'Chicken', enArticle: 'the', icon: '🐔', sound: 'Gack gack!' },
    ];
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
      ${this.step === 'celebration' ? this.renderCelebration() : ''}
    `;
  }

  renderWizard() {
    return html`
      <div class="screen">
        <div class="wizard-card">
          <div style="font-size: 2.8rem; line-height: 1;">🦁</div>
          <h1 class="wizard-title">Animal Safari & Sounds</h1>
          <p class="wizard-desc">Choose your activity:</p>

          <div class="modes-list">
            <div
              class="mode-item ${this.mode === 'soundboard' ? 'active' : ''}"
              @click="${() => { this.mode = 'soundboard'; audio.playClick(); }}"
            >
              <span class="mode-icon">🔊</span>
              <div>
                <div class="mode-name">Animal Sounds Safari</div>
                <div class="mode-sub">Tap animals to hear voices and sounds</div>
              </div>
            </div>

            <div
              class="mode-item ${this.mode === 'memory' ? 'active' : ''}"
              @click="${() => { this.mode = 'memory'; audio.playClick(); }}"
            >
              <span class="mode-icon">🃏</span>
              <div>
                <div class="mode-name">Baby Animal Memory</div>
                <div class="mode-sub">Flip cards to match the friendly pairs</div>
              </div>
            </div>
          </div>

          <button class="btn-start" @click="${this.startGame}">
            Start Safari! 🚀
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    if (this.mode === 'soundboard') {
      return html`
        <div class="screen">
          <div style="font-size: 0.95rem; font-weight: 800; color: #475569; text-align: center;">
            ${isDe ? 'Tippe auf ein Tier, um den Namen mit Artikel zu hören:' : 'Tap any animal to hear its name:'}
          </div>

          <div class="animals-grid">
            ${this.animals.map((a) => html`
              <div class="animal-card" @click="${() => this.playAnimal(a)}">
                <span class="animal-icon">${a.icon}</span>
                <span class="animal-name">
                  <span class="animal-article">${isDe ? a.deArticle : a.enArticle}</span>
                  <span class="animal-noun">${isDe ? a.de : a.en}</span>
                </span>
              </div>
            `)}
          </div>
        </div>
      `;
    }

    return html`
      <div class="screen">
        <div style="font-size: 0.95rem; font-weight: 800; color: #475569; text-align: center;">
          ${isDe ? 'Finde alle passenden Tierpaare!' : 'Find all matching animal pairs!'} (${this.matchedPairs.length} / 3)
        </div>

        <div class="memory-grid">
          ${this.memoryCards.map((card, idx) => {
            const isFlipped = this.flippedIndexes.includes(idx) || this.matchedPairs.includes(card.de);
            return html`
              <div
                class="mem-card ${isFlipped ? 'flipped' : ''} ${this.matchedPairs.includes(card.de) ? 'matched' : ''}"
                @click="${() => this.flipCard(idx)}"
              >
                ${isFlipped ? html`
                  <span style="font-size: clamp(1.8rem, 5vh, 2.4rem); line-height: 1;">${card.icon}</span>
                  <span class="animal-name" style="margin-top: 4px; font-size: 0.72rem;">
                    <span class="animal-article">${isDe ? card.deArticle : card.enArticle}</span>
                    <span class="animal-noun">${isDe ? card.de : card.en}</span>
                  </span>
                ` : '❓'}
              </div>
            `;
          })}
        </div>
      </div>
    `;
  }

  renderCelebration() {
    return html`
      <div class="celebration">
        <div class="celebration-box">
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🎉 ⭐ 🐾</div>
          <h2 style="color: #2ED573; margin: 0 0 8px 0;">Safari Champion!</h2>
          <p style="color: #555; font-weight: 800; margin-bottom: 20px;">
            You found all matching animal friends!
          </p>
          <div style="display: flex; gap: 10px; justify-content: center;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              Play Again 🔄
            </button>
            <a href="/preschool-games" style="text-decoration:none;">
              <button class="btn-start" style="background:#64748B;">
                Games Hub 🎈
              </button>
            </a>
          </div>
        </div>
      </div>
    `;
  }

  playAnimal(a) {
    audio.playPop();
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const phrase = isDe ? `${a.deArticle} ${a.de}` : `${a.enArticle} ${a.en}`;
    audio.speak(`${phrase}. ${a.sound}`, isDe ? 'de' : 'en');
  }

  startGame() {
    audio.playClick();
    this.step = 'game';
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    if (this.mode === 'memory') {
      const selectedAnimals = [...this.animals].sort(() => Math.random() - 0.5).slice(0, 3);
      const deck = [
        ...selectedAnimals.map((a) => ({ ...a, cardUid: Math.random() })),
        ...selectedAnimals.map((a) => ({ ...a, cardUid: Math.random() })),
      ].sort(() => Math.random() - 0.5);

      this.memoryCards = deck;
      this.flippedIndexes = [];
      this.matchedPairs = [];
      audio.speak(isDe ? "Finde die Tier-Paare!" : "Find the animal pairs!", isDe ? 'de' : 'en');
    } else {
      audio.speak(isDe ? "Willkommen bei den Tieren! Tippe auf ein Tier!" : "Welcome to the Animal Safari! Tap an animal!", isDe ? 'de' : 'en');
    }
  }

  flipCard(idx) {
    if (this.flippedIndexes.length >= 2) return;
    if (this.flippedIndexes.includes(idx)) return;
    const card = this.memoryCards[idx];
    if (this.matchedPairs.includes(card.de)) return;

    audio.playClick();
    this.flippedIndexes = [...this.flippedIndexes, idx];

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const phrase = isDe ? `${card.deArticle} ${card.de}` : `${card.enArticle} ${card.en}`;
    audio.speak(phrase, isDe ? 'de' : 'en');

    if (this.flippedIndexes.length === 2) {
      const card1 = this.memoryCards[this.flippedIndexes[0]];
      const card2 = this.memoryCards[this.flippedIndexes[1]];

      if (card1.de === card2.de) {
        audio.playPop();
        const winPhrase = isDe ? `Richtig! ${card1.deArticle} ${card1.de}!` : `Correct! ${card1.enArticle} ${card1.en}!`;
        audio.speak(`${winPhrase} ${card1.sound}`, isDe ? 'de' : 'en');
        this.matchedPairs = [...this.matchedPairs, card1.de];
        this.flippedIndexes = [];

        if (this.matchedPairs.length >= 3) {
          audio.playSuccess();
          setTimeout(() => {
            this.step = 'celebration';
          }, 800);
        }
      } else {
        setTimeout(() => {
          this.flippedIndexes = [];
        }, 1000);
      }
    }
  }
}

customElements.define('tc-preschool-animals', TcPreschoolAnimals);
