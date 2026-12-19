import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {audio} from '../audio.js';

export class TcPreschoolWords extends LitElement {
  static properties = {
    step: { type: String },
    category: { type: String }, // 'school' | 'vacation' | 'quiz'
    wordsList: { state: true },
    quizTarget: { state: true },
    quizOptions: { state: true },
    score: { type: Number },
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
      box-shadow: 0 6px 20px rgba(155, 89, 182, 0.12);
      width: 90%;
      max-width: 440px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
      margin: auto;
      border: 3px solid #9B59B6;
      box-sizing: border-box;
    }

    .wizard-title {
      font-size: clamp(1.15rem, 3.5vw, 1.35rem);
      color: #9B59B6;
      margin: 0;
    }

    .wizard-desc {
      font-size: 0.85rem;
      color: #555;
      margin: 0;
    }

    .category-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .cat-item {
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

    .cat-item.active {
      border-color: #9B59B6;
      background: #F9F2FB;
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(155, 89, 182, 0.2);
    }

    .cat-icon { font-size: 1.5rem; }
    .cat-name { font-weight: 800; font-size: 0.88rem; color: #1E293B; }
    .cat-sub { font-size: 0.72rem; color: #64748B; }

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

    /* Explore Cards Grid */
    .words-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(90px, 1fr));
      gap: 8px;
      width: 100%;
      max-width: 520px;
      flex: 1;
      align-content: center;
      margin: auto;
    }

    .word-card {
      background: #fff;
      border-radius: 16px;
      border: 3px solid #E2E8F0;
      padding: 8px 4px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0,0,0,0.06);
      transition: transform 0.15s, border-color 0.15s;
    }
    .word-card:active {
      transform: scale(0.92);
      border-color: #9B59B6;
    }

    .word-icon { font-size: clamp(1.8rem, 5vh, 2.5rem); line-height: 1; }
    .word-label {
      font-size: 0.8rem;
      color: #334155;
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
    }
    .word-article {
      font-weight: 700;
      font-size: 0.75rem;
      color: #9B59B6;
      text-transform: lowercase;
    }
    .word-noun {
      font-weight: 800;
      font-size: 0.82rem;
      color: #1E293B;
    }

    /* Quiz Layout */
    .quiz-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      height: 100%;
      width: 100%;
      max-width: 480px;
      margin: auto;
    }

    .quiz-prompt-card {
      background: #9B59B6;
      color: #fff;
      padding: 8px 20px;
      border-radius: 16px;
      font-size: clamp(1rem, 3.5vw, 1.15rem);
      font-weight: 800;
      box-shadow: 0 4px 14px rgba(155, 89, 182, 0.25);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .quiz-options-row {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 14px;
      width: 100%;
    }

    .quiz-btn {
      background: #fff;
      border: 3px solid #E2E8F0;
      border-radius: 20px;
      padding: 16px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      font-size: 1rem;
      font-weight: 800;
      color: #1E293B;
      transition: transform 0.15s, border-color 0.15s;
    }
    .quiz-btn:active {
      transform: scale(0.94);
      border-color: #9B59B6;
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
      border: 4px solid #9B59B6;
      box-shadow: 0 12px 32px rgba(0,0,0,0.25);
    }
  `;

  constructor() {
    super();
    this.step = 'wizard';
    this.category = 'school';
    this.score = 0;
    this.quizTarget = null;
    this.quizOptions = [];

    this.schoolWords = [
      { de: 'Schultüte', deArticle: 'die', en: 'Candy Cone', enArticle: 'the', icon: '🎁' },
      { de: 'Ranzen', deArticle: 'der', en: 'Backpack', enArticle: 'the', icon: '🎒' },
      { de: 'Tafel', deArticle: 'die', en: 'Chalkboard', enArticle: 'the', icon: '📋' },
      { de: 'Bleistift', deArticle: 'der', en: 'Pencil', enArticle: 'the', icon: '✏️' },
      { de: 'Buch', deArticle: 'das', en: 'Book', enArticle: 'the', icon: '📖' },
      { de: 'Schere', deArticle: 'die', en: 'Scissors', enArticle: 'the', icon: '✂️' },
    ];

    this.vacationWords = [
      { de: 'Strand', deArticle: 'der', en: 'Beach', enArticle: 'the', icon: '🏖️' },
      { de: 'Koffer', deArticle: 'der', en: 'Suitcase', enArticle: 'the', icon: '🧳' },
      { de: 'Sonnenbrille', deArticle: 'die', en: 'Sunglasses', enArticle: 'the', icon: '🕶️' },
      { de: 'Eis', deArticle: 'das', en: 'Ice Cream', enArticle: 'the', icon: '🍦' },
      { de: 'Muschel', deArticle: 'die', en: 'Seashell', enArticle: 'the', icon: '🐚' },
      { de: 'Flugzeug', deArticle: 'das', en: 'Airplane', enArticle: 'the', icon: '✈️' },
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
          <tc-voice-selector lang="de"></tc-voice-selector>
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
          <div style="font-size: 2.8rem; line-height: 1;">📚</div>
          <h1 class="wizard-title">Wort-Entdecker & Quiz</h1>
          <p class="wizard-desc">Wähle eine Themenwelt zum Erkunden:</p>

          <div class="category-list">
            <div
              class="cat-item ${this.category === 'school' ? 'active' : ''}"
              @click="${() => { this.category = 'school'; audio.playClick(); }}"
            >
              <span class="cat-icon">🏫</span>
              <div>
                <div class="cat-name">Schule & Kindergarten</div>
                <div class="cat-sub">Ranzen, Tafel, Bleistift, Buch & Schere</div>
              </div>
            </div>

            <div
              class="cat-item ${this.category === 'vacation' ? 'active' : ''}"
              @click="${() => { this.category = 'vacation'; audio.playClick(); }}"
            >
              <span class="cat-icon">🏖️</span>
              <div>
                <div class="cat-name">Urlaub & Ferien</div>
                <div class="cat-sub">Strand, Koffer, Eis, Muschel & Flugzeug</div>
              </div>
            </div>

            <div
              class="cat-item ${this.category === 'quiz' ? 'active' : ''}"
              @click="${() => { this.category = 'quiz'; audio.playClick(); }}"
            >
              <span class="cat-icon">❓</span>
              <div>
                <div class="cat-name">Finde das Wort (Quiz)</div>
                <div class="cat-sub">Höre das Wort und tippe auf das richtige Bild!</div>
              </div>
            </div>
          </div>

          <button class="btn-start" @click="${this.startGame}">
            Welt entdecken! 🚀
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    if (this.category === 'quiz') {
      const targetPhrase = this.quizTarget ? (isDe ? `${this.quizTarget.deArticle} ${this.quizTarget.de}` : `${this.quizTarget.enArticle} ${this.quizTarget.en}`) : '';
      return html`
        <div class="screen">
          <div class="quiz-box">
            <div
              class="quiz-prompt-card"
              @click="${() => audio.speak(isDe ? `Wo ist: ${targetPhrase}?` : `Where is: ${targetPhrase}?`, isDe ? 'de' : 'en')}"
            >
              <span>📢</span>
              <span>${isDe ? `Wo ist: "${targetPhrase}"?` : `Where is: "${targetPhrase}"?`}</span>
            </div>

            <div class="quiz-options-row">
              ${this.quizOptions.map((opt) => html`
                <div class="quiz-btn" @click="${() => this.handleQuizPick(opt)}">
                  <span style="font-size: 3rem;">${opt.icon}</span>
                  <span class="word-label">
                    <span class="word-article">${isDe ? opt.deArticle : opt.enArticle}</span>
                    <span class="word-noun">${isDe ? opt.de : opt.en}</span>
                  </span>
                </div>
              `)}
            </div>

            <div style="font-weight: 800; color: #64748B;">
              ${isDe ? 'Richtig erraten:' : 'Correct:'} ${this.score} / 5 ⭐
            </div>
          </div>
        </div>
      `;
    }

    const words = this.category === 'school' ? this.schoolWords : this.vacationWords;
    return html`
      <div class="screen">
        <div style="font-size: 0.95rem; font-weight: 800; color: #475569; text-align: center;">
          ${isDe ? 'Tippe auf eine Karte, um das Wort zu hören:' : 'Tap a card to hear the word:'}
        </div>

        <div class="words-grid">
          ${words.map((w) => html`
            <div class="word-card" @click="${() => this.playWord(w)}">
              <span class="word-icon">${w.icon}</span>
              <span class="word-label">
                <span class="word-article">${isDe ? w.deArticle : w.enArticle}</span>
                <span class="word-noun">${isDe ? w.de : w.en}</span>
              </span>
            </div>
          `)}
        </div>
      </div>
    `;
  }

  renderCelebration() {
    return html`
      <div class="celebration">
        <div class="celebration-box">
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🎉 ⭐ 📖</div>
          <h2 style="color: #9B59B6; margin: 0 0 8px 0;">Wort-Meister!</h2>
          <p style="color: #555; font-weight: 800; margin-bottom: 20px;">
            Du hast alle Quiz-Fragen perfekt beantwortet!
          </p>
          <div style="display: flex; gap: 10px; justify-content: center;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              Neue Runde 🔄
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

  playWord(w) {
    audio.playPop();
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const phrase = isDe ? `${w.deArticle} ${w.de}` : `${w.enArticle} ${w.en}`;
    audio.speak(phrase, isDe ? 'de' : 'en');
  }

  startGame() {
    audio.playClick();
    this.step = 'game';
    this.score = 0;

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    if (this.category === 'quiz') {
      this.nextQuizRound();
    } else {
      const intro = this.category === 'school' ? (isDe ? 'Schule und Kindergarten' : 'School and Kindergarten') : (isDe ? 'Urlaub und Ferien' : 'Vacation and Holidays');
      audio.speak(isDe ? `Entdecke ${intro}! Tippe auf ein Bild!` : `Explore ${intro}! Tap a picture!`, isDe ? 'de' : 'en');
    }
  }

  nextQuizRound() {
    if (this.score >= 5) {
      audio.playSuccess();
      this.step = 'celebration';
      return;
    }

    const all = [...this.schoolWords, ...this.vacationWords];
    const target = all[Math.floor(Math.random() * all.length)];
    const distractors = all
      .filter((w) => w.de !== target.de)
      .sort(() => Math.random() - 0.5)
      .slice(0, 3);

    this.quizTarget = target;
    this.quizOptions = [target, ...distractors].sort(() => Math.random() - 0.5);

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const targetPhrase = isDe ? `${target.deArticle} ${target.de}` : `${target.enArticle} ${target.en}`;
    setTimeout(() => {
      audio.speak(isDe ? `Wo ist: ${targetPhrase}?` : `Where is: ${targetPhrase}?`, isDe ? 'de' : 'en');
    }, 300);
  }

  handleQuizPick(opt) {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const optPhrase = isDe ? `${opt.deArticle} ${opt.de}` : `${opt.enArticle} ${opt.en}`;
    const targetPhrase = this.quizTarget ? (isDe ? `${this.quizTarget.deArticle} ${this.quizTarget.de}` : `${this.quizTarget.enArticle} ${this.quizTarget.en}`) : '';

    if (opt.de === this.quizTarget.de) {
      audio.playSuccess();
      audio.speak(isDe ? `Richtig! Das ist ${optPhrase}!` : `Correct! That is ${optPhrase}!`, isDe ? 'de' : 'en');
      this.score++;
      setTimeout(() => this.nextQuizRound(), 1200);
    } else {
      audio.playClick();
      audio.speak(isDe ? `Das ist ${optPhrase}. Wo ist ${targetPhrase}?` : `That is ${optPhrase}. Where is ${targetPhrase}?`, isDe ? 'de' : 'en');
    }
  }
}

customElements.define('tc-preschool-words', TcPreschoolWords);
