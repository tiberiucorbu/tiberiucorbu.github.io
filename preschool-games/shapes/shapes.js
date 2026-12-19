import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {audio} from '../audio.js';
import {unlockSticker} from '../rewards.js';

export class TcPreschoolShapes extends LitElement {
  static properties = {
    step: { type: String },
    mode: { type: String }, // 'shapes' | 'colors' | 'mixed'
    score: { type: Number },
    round: { type: Number },
    activeCard: { state: true },
    bins: { state: true },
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
      box-shadow: 0 6px 20px rgba(255, 165, 2, 0.12);
      width: 90%;
      max-width: 440px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
      margin: auto;
      border: 3px solid #FFA502;
      box-sizing: border-box;
    }

    .wizard-title {
      font-size: clamp(1.15rem, 3.5vw, 1.35rem);
      color: #FFA502;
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
      border-color: #FFA502;
      background: #FFF9ED;
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(255, 165, 2, 0.2);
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

    /* Game Area */
    .game-area {
      width: 100%;
      max-width: 520px;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }

    .prompt-banner {
      background: #FFA502;
      color: #fff;
      padding: 4px 14px;
      border-radius: 999px;
      font-size: 0.88rem;
      font-weight: 800;
      box-shadow: 0 4px 10px rgba(255, 165, 2, 0.25);
      cursor: pointer;
    }

    .targets-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(95px, 1fr));
      gap: 8px;
      width: 100%;
      max-height: clamp(70px, 16vh, 110px);
    }

    .basket {
      background: #fff;
      border: 3px dashed #CBD5E1;
      border-radius: 14px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 4px;
      cursor: pointer;
      transition: transform 0.15s, border-color 0.15s, background 0.15s;
    }
    .basket:hover, .basket:active {
      transform: scale(1.04);
      border-color: #FFA502;
      background: #FFF9ED;
    }

    .basket-icon { font-size: clamp(1.8rem, 5vh, 2.2rem); line-height: 1; }
    .basket-label {
      font-size: 0.78rem;
      color: #334155;
      margin-top: 2px;
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
    }

    .stimulus-zone {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 0;
    }

    .shape-card {
      width: clamp(75px, 18vh, 120px);
      height: clamp(75px, 18vh, 120px);
      background: #fff;
      border-radius: 20px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.1);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      border: 3px solid #FFA502;
      gap: 2px;
      cursor: pointer;
    }
    .shape-card-icon { font-size: clamp(2rem, 6vh, 3.2rem); line-height: 1; }
    .shape-card-name {
      font-size: 0.88rem;
      color: #1E293B;
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
    }
    .article {
      font-weight: 700;
      font-size: 0.75rem;
      color: #FFA502;
      text-transform: lowercase;
    }
    .noun {
      font-weight: 800;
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
      border: 4px solid #FFD32A;
      box-shadow: 0 12px 32px rgba(0,0,0,0.25);
    }
  `;

  constructor() {
    super();
    this.step = 'wizard';
    this.mode = 'shapes';
    this.score = 0;
    this.round = 0;
    this.totalRounds = 8;
    this.activeCard = null;

    this.shapesData = [
      { key: 'circle', de: 'Kreis', deArticle: 'der', en: 'Circle', enArticle: 'the', icon: '⚪', shapeKey: 'circle' },
      { key: 'square', de: 'Quadrat', deArticle: 'das', en: 'Square', enArticle: 'the', icon: '🟦', shapeKey: 'square' },
      { key: 'triangle', de: 'Dreieck', deArticle: 'das', en: 'Triangle', enArticle: 'the', icon: '🔺', shapeKey: 'triangle' },
      { key: 'star', de: 'Stern', deArticle: 'der', en: 'Star', enArticle: 'the', icon: '⭐', shapeKey: 'star' },
    ];

    this.colorsData = [
      { key: 'red', de: 'Rot', deArticle: 'die Farbe', en: 'Red', enArticle: 'the color', icon: '🔴', colorKey: 'red' },
      { key: 'blue', de: 'Blau', deArticle: 'die Farbe', en: 'Blue', enArticle: 'the color', icon: '🔵', colorKey: 'blue' },
      { key: 'green', de: 'Grün', deArticle: 'die Farbe', en: 'Green', enArticle: 'the color', icon: '🟢', colorKey: 'green' },
      { key: 'yellow', de: 'Gelb', deArticle: 'die Farbe', en: 'Yellow', enArticle: 'the color', icon: '🟡', colorKey: 'yellow' },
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
          <div style="font-size: 2.8rem; line-height: 1;">🔷</div>
          <h1 class="wizard-title">Shapes & Colors Sort</h1>
          <p class="wizard-desc">Choose what to practice:</p>

          <div class="modes-list">
            <div
              class="mode-item ${this.mode === 'shapes' ? 'active' : ''}"
              @click="${() => { this.mode = 'shapes'; audio.playClick(); }}"
            >
              <span class="mode-icon">🔺⭐</span>
              <div>
                <div class="mode-name">Shapes Basket Sort</div>
                <div class="mode-sub">Circle, Square, Triangle, Star</div>
              </div>
            </div>

            <div
              class="mode-item ${this.mode === 'colors' ? 'active' : ''}"
              @click="${() => { this.mode = 'colors'; audio.playClick(); }}"
            >
              <span class="mode-icon">🔴🟢</span>
              <div>
                <div class="mode-name">Colors Basket Sort</div>
                <div class="mode-sub">Red, Blue, Green, Yellow</div>
              </div>
            </div>
          </div>

          <button class="btn-start" @click="${this.startGame}">
            Start Sorting! 🎯
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="screen">
        <div class="game-area">
          <div class="prompt-banner" @click="${() => audio.speak(isDe ? 'Sortiere jedes Bild in den richtigen Korb!' : 'Match each item to the right basket!', isDe ? 'de' : 'en')}">
            📢 ${isDe ? 'In den richtigen Korb sortieren!' : 'Match to the basket!'}
          </div>

          <div class="targets-grid">
            ${this.bins.map((bin, index) => html`
              <div class="basket" @click="${() => this.handleDrop(index)}">
                <span class="basket-icon">${bin.icon}</span>
                <span class="basket-label">
                  <span class="article">${isDe ? bin.deArticle : bin.enArticle}</span>
                  <span class="noun">${isDe ? bin.de : bin.en}</span>
                </span>
              </div>
            `)}
          </div>

          <div class="stimulus-zone">
            ${this.activeCard ? html`
              <div class="shape-card" @click="${() => this.playCard(this.activeCard)}">
                <span class="shape-card-icon">${this.activeCard.icon}</span>
                <span class="shape-card-name">
                  <span class="article">${isDe ? this.activeCard.deArticle : this.activeCard.enArticle}</span>
                  <span class="noun">${isDe ? this.activeCard.de : this.activeCard.en}</span>
                </span>
              </div>
            ` : ''}
          </div>

          <div style="font-size: 0.9rem; font-weight: 800; color: #475569;">
            ${isDe ? 'Sterne gesammelt:' : 'Stars earned:'} ${this.score} / ${this.totalRounds} ⭐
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
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🎉 ⭐ 🔷</div>
          <h2 style="color: #FFA502; margin: 0 0 8px 0;">
            ${isDe ? 'Großartig sortiert!' : 'Awesome Sorting!'}
          </h2>
          <p style="color: #555; font-weight: 800; margin-bottom: 20px;">
            ${isDe ? 'Du hast alle Formen und Farben perfekt zugeordnet!' : 'You placed every item in its correct basket!'}
          </p>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              ${isDe ? 'Nochmal spielen 🔄' : 'Play Again 🔄'}
            </button>
            <a href="/preschool-games/stickers" style="text-decoration:none;">
              <button class="btn-start" style="background:#FFA502; color:#fff;">
                ⭐ ${isDe ? 'Zum Sticker-Album 🎈' : 'To Sticker Album 🎈'}
              </button>
            </a>
            <a href="/preschool-games" style="text-decoration:none;">
              <button class="btn-start" style="background:#64748B;">
                ${isDe ? 'Spiele-Übersicht 🎈' : 'Games Hub 🎈'}
              </button>
            </a>
          </div>
        </div>
      </div>
    `;
  }

  playCard(card) {
    if (!card) return;
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const phrase = isDe ? `${card.deArticle} ${card.de}` : `${card.enArticle} ${card.en}`;
    audio.speakDebounced(phrase, isDe ? 'de' : 'en', 3000);
  }

  startGame() {
    audio.playClick();
    this.step = 'game';
    this.score = 0;
    this.round = 0;

    if (this.mode === 'shapes') {
      this.bins = this.shapesData;
    } else {
      this.bins = this.colorsData;
    }

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    this.nextCard();
    audio.speak(isDe ? "Lege das Bild in den passenden Korb!" : "Put the item into the matching basket!", isDe ? 'de' : 'en');
  }

  nextCard() {
    if (this.round >= this.totalRounds) {
      audio.playSuccess();
      unlockSticker('shape_sorter');
      this.step = 'celebration';
      return;
    }

    const candidates = this.activeCard
      ? this.bins.filter((b) => b.key !== this.activeCard.key)
      : this.bins;
    this.activeCard = candidates[Math.floor(Math.random() * candidates.length)] || this.bins[0];
    this.playCard(this.activeCard);
  }

  handleDrop(index) {
    if (!this.activeCard) return;
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const bin = this.bins[index];

    if (bin.key === this.activeCard.key) {
      audio.playPop();
      const cardPhrase = isDe ? `${this.activeCard.deArticle} ${this.activeCard.de}` : `${this.activeCard.enArticle} ${this.activeCard.en}`;
      audio.speak(isDe ? `Klasse! ${cardPhrase}!` : `Great job! ${cardPhrase}!`, isDe ? 'de' : 'en');
      this.score++;
      this.round++;
      this.nextCard();
    } else {
      audio.playClick();
      const binPhrase = isDe ? `${bin.deArticle} ${bin.de}` : `${bin.enArticle} ${bin.en}`;
      audio.speak(isDe ? `Das ist ${binPhrase}. Probiere einen anderen Korb!` : `That is ${binPhrase}. Try another basket!`, isDe ? 'de' : 'en');
    }
  }
}

customElements.define('tc-preschool-shapes', TcPreschoolShapes);
