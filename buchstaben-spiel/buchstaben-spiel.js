import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {speakWithActiveVoice} from '/components/voice-selector/voice-selector.js';

export class TcBuchstabenSpiel extends LitElement {
  static properties = {
    started: { type: Boolean },
    wordText: { type: String },
    showWord: { type: Boolean },
    bubbles: { state: true },
    reactions: { state: true },
    snowballs: { state: true },
  };

  static styles = css`
    *, *::before, *::after {
      box-sizing: border-box;
    }

    :host {
      display: block;
      width: 100%;
      max-width: 100vw;
      height: 100%;
      height: 100dvh;
      max-height: 100dvh;
      overflow-x: hidden;
      overflow-y: hidden;
      overscroll-behavior: none;
      touch-action: manipulation;
      user-select: none;
      -webkit-user-select: none;
      background-color: #f0f8ff;
      font-family: 'Comic Sans MS', 'Chalkboard SE', 'Arial Rounded MT Bold', sans-serif;
      position: relative;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    #game-container {
      position: relative;
      width: 100%;
      height: 100%;
      height: 100dvh;
      max-height: 100dvh;
      overflow: hidden;
    }

    .bubble {
      position: absolute;
      width: clamp(75px, 18vw, 110px);
      height: clamp(75px, 18vw, 110px);
      border-radius: 50%;
      display: flex;
      justify-content: center;
      align-items: center;
      font-size: clamp(38px, 9vw, 58px);
      font-weight: bold;
      color: #444;
      box-shadow: inset -8px -8px 16px rgba(0, 0, 0, 0.1), 4px 10px 20px rgba(0, 0, 0, 0.15);
      cursor: pointer;
      transition: opacity 0.2s, transform 0.2s;
      text-shadow: 2px 2px 4px rgba(255, 255, 255, 0.8);
      z-index: 10;
    }

    .bubble:active {
      transform: scale(0.8) !important;
    }

    #word-display {
      position: absolute;
      bottom: clamp(16px, 4vh, 36px);
      width: 100%;
      text-align: center;
      font-size: clamp(28px, 6vh, 44px);
      font-weight: bold;
      color: #333;
      pointer-events: none;
      text-shadow: 2px 2px 0 #fff;
      opacity: 0;
      transition: opacity 0.3s;
      z-index: 5;
    }

    #word-display.visible {
      opacity: 1;
    }

    #squirrel {
      position: absolute;
      bottom: clamp(10px, 2vh, 20px);
      right: clamp(12px, 3vw, 36px);
      font-size: clamp(55px, 12vh, 90px);
      z-index: 20;
      transform: scaleX(-1);
      transition: transform 0.15s;
      pointer-events: none;
    }

    #squirrel.throw {
      transform: scaleX(-1) scale(1.2) rotate(-15deg);
    }

    .snowball {
      position: absolute;
      font-size: 34px;
      z-index: 15;
      pointer-events: none;
      transition: all 0.6s linear;
    }

    .reaction {
      position: absolute;
      font-size: 44px;
      z-index: 25;
      pointer-events: none;
      animation: floatUp 1.5s ease-out forwards;
    }

    @keyframes floatUp {
      0% {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
      100% {
        opacity: 0;
        transform: translateY(-80px) scale(1.4);
      }
    }

    #start-overlay {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.82);
      display: flex;
      justify-content: center;
      align-items: center;
      flex-direction: column;
      color: white;
      z-index: 1000;
      padding: clamp(12px, 3vh, 24px);
      box-sizing: border-box;
      text-align: center;
    }

    #start-btn {
      padding: clamp(10px, 2vh, 14px) clamp(24px, 5vw, 40px);
      font-size: clamp(1.2rem, 3.5vh, 1.6rem);
      border: none;
      border-radius: 12px;
      background: #ff6b35;
      color: white;
      cursor: pointer;
      margin-top: clamp(12px, 3vh, 24px);
      font-weight: bold;
      box-shadow: 0 5px 15px rgba(255, 107, 53, 0.4);
      transition: transform 0.1s;
    }

    #start-btn:active {
      transform: scale(0.95);
    }

    .top-bar {
      position: absolute;
      top: 10px;
      left: 10px;
      z-index: 2000;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .home-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      text-decoration: none;
      font-weight: bold;
      font-size: 0.9rem;
      background: white;
      padding: 6px 14px;
      border-radius: 999px;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
      color: #333;
    }
  `;

  constructor() {
    super();
    this.started = false;
    this.wordText = '';
    this.showWord = false;
    this.bubbles = [];
    this.reactions = [];
    this.snowballs = [];
    this.isSquirrelThrowing = false;

    this.words = {
      A: { article: 'der', word: 'Apfel', emoji: '🍎' },
      B: { article: 'der', word: 'Baum', emoji: '🌳' },
      C: { article: 'der', word: 'Clown', emoji: '🤡' },
      D: { article: 'das', word: 'Dach', emoji: '🏠' },
      E: { article: 'der', word: 'Elefant', emoji: '🐘' },
      F: { article: 'der', word: 'Fisch', emoji: '🐟' },
      G: { article: 'die', word: 'Gans', emoji: '🪿' },
      H: { article: 'das', word: 'Haus', emoji: '🏡' },
      I: { article: 'der', word: 'Igel', emoji: '🦔' },
      J: { article: 'die', word: 'Jacke', emoji: '🧥' },
      K: { article: 'die', word: 'Katze', emoji: '🐱' },
      L: { article: 'der', word: 'Löwe', emoji: '🦁' },
      M: { article: 'die', word: 'Maus', emoji: '🐭' },
      N: { article: 'die', word: 'Nase', emoji: '👃' },
      O: { article: 'der', word: 'Opa', emoji: '👴' },
      P: { article: 'der', word: 'Pinguin', emoji: '🐧' },
      Q: { article: 'die', word: 'Qualle', emoji: '🪼' },
      R: { article: 'der', word: 'Riese', emoji: '👹' },
      S: { article: 'die', word: 'Sonne', emoji: '☀️' },
      T: { article: 'der', word: 'Tisch', emoji: '🪑' },
      U: { article: 'die', word: 'Uhr', emoji: '⏰' },
      V: { article: 'der', word: 'Vogel', emoji: '🐦' },
      W: { article: 'der', word: 'Wald', emoji: '🌲' },
      X: { article: 'das', word: 'Xylophon', emoji: '🎵' },
      Y: { article: 'die', word: 'Yacht', emoji: '⛵' },
      Z: { article: 'der', word: 'Zug', emoji: '🚂' },
    };
    this.currentWordItem = null;
    this.letters = Object.keys(this.words);
    this.maxBubbles = 3;
    this.goodEmojis = ['😊', '🌟', '🥳', '🎉', '🤩'];
    this.badEmojis = ['🤪', '🙈', '🙃', '🙊', '😅'];

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onResize = this._onResize.bind(this);
    this._animate = this._animate.bind(this);

    this.animTime = 0;
    this.wordTimeout = null;
    this.animId = null;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('resize', this._onResize);
    this._animate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('resize', this._onResize);
    if (this.animId) cancelAnimationFrame(this.animId);
    if (this.wordTimeout) clearTimeout(this.wordTimeout);
  }

  render() {
    return html`
      ${!this.started
        ? html`
            <div id="start-overlay">
              <h1 style="font-size: clamp(1.8rem, 5vh, 2.8rem); margin: 0 0 10px;">Lern Deutsch!</h1>
              <p style="font-size: clamp(1rem, 3vh, 1.3rem); margin: 0; max-width: 480px;">Type the letters on your keyboard or tap them to play.</p>
              <div style="margin: 16px 0;">
                <tc-voice-selector lang="de"></tc-voice-selector>
              </div>
              <button id="start-btn" @click="${this.startGame}">Start</button>
            </div>
          `
        : ''}

      <div class="top-bar">
        <a href="/" class="home-link">🐻 Home</a>
        <tc-voice-selector lang="de"></tc-voice-selector>
      </div>

      <div id="game-container">
        <div id="squirrel" class="${this.isSquirrelThrowing ? 'throw' : ''}">🐿️</div>

        ${this.bubbles.map(
          (b) => html`
            <div
              class="bubble"
              style="left: ${b.x}px; top: ${b.y}px; background: ${b.bg}; transform: translate(${b.offsetX || 0}px, ${b.offsetY || 0}px);"
              @pointerdown="${(e) => this.initiateHit(b, e)}"
            >
              <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1;">
                <span>${b.letter}</span>
                <span style="font-size: clamp(14px, 3.5vw, 22px); margin-top: 2px;">${b.item ? b.item.emoji : ''}</span>
              </div>
            </div>
          `
        )}

        ${this.snowballs.map(
          (s) => html`
            <div
              class="snowball"
              style="left: ${s.x}px; top: ${s.y}px; transform: rotate(${s.rot || 0}deg);"
            >
              ⚪
            </div>
          `
        )}

        ${this.reactions.map(
          (r) => html`
            <div class="reaction" style="left: ${r.x}px; top: ${r.y}px;">
              ${r.emoji}
            </div>
          `
        )}
      </div>

      <div
        id="word-display"
        class="${this.showWord ? 'visible' : ''}"
        style="pointer-events: auto; cursor: pointer;"
        @click="${() => this.currentWordItem && speakWithActiveVoice(`${this.currentWordItem.article} ${this.currentWordItem.word}`, 'de')}"
        title="Klicke, um das Wort noch einmal zu hören!"
      >
        ${this.wordText}
      </div>
    `;
  }

  startGame() {
    this.started = true;
    if (window.speechSynthesis) {
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    }
    for (let i = 0; i < this.maxBubbles; i++) {
      setTimeout(() => this.createBubble(), i * 300);
    }
  }

  createBubble() {
    if (this.bubbles.length >= this.maxBubbles) return;
    const letter = this.letters[Math.floor(Math.random() * this.letters.length)];
    const size = Math.min(100, Math.floor((window.innerWidth || 800) * 0.2));
    const maxX = Math.max(20, (window.innerWidth || 800) - size - 40);
    const maxY = Math.max(80, (window.innerHeight || 600) - size - 120);
    const x = Math.max(10, Math.random() * maxX);
    const y = Math.max(70, Math.random() * maxY);
    const hue = Math.floor(Math.random() * 360);

    const newBubble = {
      id: Math.random().toString(36).substr(2, 9),
      letter,
      item: this.words[letter],
      x,
      y,
      bg: `radial-gradient(circle at 30% 30%, hsl(${hue}, 80%, 85%), hsl(${hue}, 70%, 65%))`,
      phaseX: Math.random() * Math.PI * 2,
      phaseY: Math.random() * Math.PI * 2,
      speed: 0.5 + Math.random() * 1.5,
      isTargeted: false,
      offsetX: 0,
      offsetY: 0,
    };

    this.bubbles = [...this.bubbles, newBubble];
  }

  initiateHit(bubble, event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!bubble || bubble.isTargeted) return;

    bubble.isTargeted = true;

    this.isSquirrelThrowing = true;
    this.requestUpdate();
    setTimeout(() => {
      this.isSquirrelThrowing = false;
      this.requestUpdate();
    }, 150);

    const startX = (window.innerWidth || 800) - 100;
    const startY = (window.innerHeight || 600) - 100;

    const destX = bubble.x + 40;
    const destY = bubble.y + 40;

    const snowballId = Math.random().toString(36).substr(2, 9);
    const snowball = {
      id: snowballId,
      x: startX,
      y: startY,
      rot: 0,
    };

    this.snowballs = [...this.snowballs, snowball];

    requestAnimationFrame(() => {
      this.snowballs = this.snowballs.map((s) =>
        s.id === snowballId ? { ...s, x: destX, y: destY, rot: -720 } : s
      );
    });

    setTimeout(() => {
      this.snowballs = this.snowballs.filter((s) => s.id !== snowballId);
      this.executeHit(bubble);
    }, 600);
  }

  executeHit(bubble) {
    const item = this.words[bubble.letter];
    this.currentWordItem = item;
    this.speak(bubble.letter, item);
    this.showReaction(bubble.x + 35, bubble.y - 20, true);

    this.bubbles = this.bubbles.filter((b) => b.id !== bubble.id);
    setTimeout(() => this.createBubble(), 200);
  }

  speak(letter, item) {
    if (!item) return;
    this.currentWordItem = item;
    this.wordText = `${item.emoji} ${letter} wie ${item.article} ${item.word}`;
    this.showWord = true;

    try {
      speakWithActiveVoice(`${letter}. ${item.article} ${item.word}.`, 'de');
    } catch (e) {
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
        const msg = new SpeechSynthesisUtterance(`${letter}. ${item.article} ${item.word}.`);
        msg.lang = 'de-DE';
        window.speechSynthesis.speak(msg);
      }
    }

    if (this.wordTimeout) clearTimeout(this.wordTimeout);
    this.wordTimeout = setTimeout(() => {
      this.showWord = false;
    }, 2800);
  }

  showReaction(x, y, isGood) {
    const list = isGood ? this.goodEmojis : this.badEmojis;
    const emoji = list[Math.floor(Math.random() * list.length)];
    const reactionId = Math.random().toString(36).substr(2, 9);
    const reaction = { id: reactionId, x, y, emoji };

    this.reactions = [...this.reactions, reaction];
    setTimeout(() => {
      this.reactions = this.reactions.filter((r) => r.id !== reactionId);
    }, 1500);
  }

  _onKeyDown(e) {
    if (!this.started) return;
    const key = e.key ? e.key.toUpperCase() : '';
    const match = this.bubbles.find((b) => b.letter === key && !b.isTargeted);

    if (match) {
      this.initiateHit(match);
    } else if (/^[A-Z]$/.test(key)) {
      this.showReaction((window.innerWidth || 800) / 2, (window.innerHeight || 600) / 2, false);
    }
  }

  _animate() {
    this.animId = requestAnimationFrame(this._animate);
    this.animTime += 0.02;

    if (this.bubbles.length > 0) {
      let updated = false;
      const newBubbles = this.bubbles.map((b) => {
        if (!b.isTargeted) {
          const offsetX = Math.sin(this.animTime * b.speed + b.phaseX) * 15;
          const offsetY = Math.cos(this.animTime * b.speed + b.phaseY) * 15;
          if (b.offsetX !== offsetX || b.offsetY !== offsetY) {
            updated = true;
            return { ...b, offsetX, offsetY };
          }
        }
        return b;
      });
      if (updated) {
        this.bubbles = newBubbles;
      }
    }
  }

  _onResize() {
    const w = window.innerWidth || 800;
    const h = window.innerHeight || 600;
    this.bubbles = this.bubbles.map((b) => {
      let x = b.x;
      let y = b.y;
      if (x > w - 140) x = Math.max(20, w - 140);
      if (y > h - 140) y = Math.max(20, h - 140);
      return { ...b, x, y };
    });
  }
}

customElements.define('tc-buchstaben-spiel', TcBuchstabenSpiel);
