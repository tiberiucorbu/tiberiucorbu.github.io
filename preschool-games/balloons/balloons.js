import {LitElement, html, css} from 'lit';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import '/components/voice-selector/voice-selector.js';
import {audio} from '../audio.js';
import {unlockSticker} from '../rewards.js';

const COLOR_ITEMS = {
  blue: {
    id: 'blue',
    icon: '🔵',
    bg: '#1E90FF',
    border: '#005BBB',
    deArt: 'der',
    deNoun: 'blaue Ballon',
    enArt: 'the',
    enNoun: 'blue balloon',
    deSpeak: 'der blaue Ballon',
    enSpeak: 'the blue balloon',
    deTargetName: 'blauen Ballons',
    enTargetName: 'blue balloons',
    deHintName: 'der blaue Ballon',
    enHintName: 'the blue balloon',
  },
  red: {
    id: 'red',
    icon: '🔴',
    bg: '#FF4757',
    border: '#B71C1C',
    deArt: 'der',
    deNoun: 'rote Ballon',
    enArt: 'the',
    enNoun: 'red balloon',
    deSpeak: 'der rote Ballon',
    enSpeak: 'the red balloon',
    deTargetName: 'roten Ballons',
    enTargetName: 'red balloons',
    deHintName: 'der rote Ballon',
    enHintName: 'the red balloon',
  },
  green: {
    id: 'green',
    icon: '🟢',
    bg: '#2ED573',
    border: '#1B7837',
    deArt: 'der',
    deNoun: 'grüne Ballon',
    enArt: 'the',
    enNoun: 'green balloon',
    deSpeak: 'der grüne Ballon',
    enSpeak: 'the green balloon',
    deTargetName: 'grünen Ballons',
    enTargetName: 'green balloons',
    deHintName: 'der grüne Ballon',
    enHintName: 'the green balloon',
  },
  yellow: {
    id: 'yellow',
    icon: '🟡',
    bg: '#FFA502',
    border: '#D35400',
    deArt: 'der',
    deNoun: 'gelbe Ballon',
    enArt: 'the',
    enNoun: 'yellow balloon',
    deSpeak: 'der gelbe Ballon',
    enSpeak: 'the yellow balloon',
    deTargetName: 'gelben Ballons',
    enTargetName: 'yellow balloons',
    deHintName: 'der gelbe Ballon',
    enHintName: 'the yellow balloon',
  },
  purple: {
    id: 'purple',
    icon: '🟣',
    bg: '#9B59B6',
    border: '#6C3483',
    deArt: 'der',
    deNoun: 'lila Ballon',
    enArt: 'the',
    enNoun: 'purple balloon',
    deSpeak: 'der lila Ballon',
    enSpeak: 'the purple balloon',
    deTargetName: 'lila Ballons',
    enTargetName: 'purple balloons',
    deHintName: 'der lila Ballon',
    enHintName: 'the purple balloon',
  },
  orange: {
    id: 'orange',
    icon: '🟠',
    bg: '#FF7F50',
    border: '#C0392B',
    deArt: 'der',
    deNoun: 'orange Ballon',
    enArt: 'the',
    enNoun: 'orange balloon',
    deSpeak: 'der orange Ballon',
    enSpeak: 'the orange balloon',
    deTargetName: 'orangen Ballons',
    enTargetName: 'orange balloons',
    deHintName: 'der orange Ballon',
    enHintName: 'the orange balloon',
  },
};

const NUMBER_ITEMS = {
  1: { id: 1, icon: '1', bg: '#FF4757', border: '#B71C1C', deArt: 'die', deNoun: 'Eins', enArt: 'the', enNoun: 'One', deSpeak: 'die Eins', enSpeak: 'number one', deHintName: 'die Eins', enHintName: 'number one' },
  2: { id: 2, icon: '2', bg: '#1E90FF', border: '#005BBB', deArt: 'die', deNoun: 'Zwei', enArt: 'the', enNoun: 'Two', deSpeak: 'die Zwei', enSpeak: 'number two', deHintName: 'die Zwei', enHintName: 'number two' },
  3: { id: 3, icon: '3', bg: '#2ED573', border: '#1B7837', deArt: 'die', deNoun: 'Drei', enArt: 'the', enNoun: 'Three', deSpeak: 'die Drei', enSpeak: 'number three', deHintName: 'die Drei', enHintName: 'number three' },
  4: { id: 4, icon: '4', bg: '#FFA502', border: '#D35400', deArt: 'die', deNoun: 'Vier', enArt: 'the', enNoun: 'Four', deSpeak: 'die Vier', enSpeak: 'number four', deHintName: 'die Vier', enHintName: 'number four' },
  5: { id: 5, icon: '5', bg: '#9B59B6', border: '#6C3483', deArt: 'die', deNoun: 'Fünf', enArt: 'the', enNoun: 'Five', deSpeak: 'die Fünf', enSpeak: 'number five', deHintName: 'die Fünf', enHintName: 'number five' },
  6: { id: 6, icon: '6', bg: '#00D2D3', border: '#019292', deArt: 'die', deNoun: 'Sechs', enArt: 'the', enNoun: 'Six', deSpeak: 'die Sechs', enSpeak: 'number six', deHintName: 'die Sechs', enHintName: 'number six' },
  7: { id: 7, icon: '7', bg: '#FF6B81', border: '#C2185B', deArt: 'die', deNoun: 'Sieben', enArt: 'the', enNoun: 'Seven', deSpeak: 'die Sieben', enSpeak: 'number seven', deHintName: 'die Sieben', enHintName: 'number seven' },
  8: { id: 8, icon: '8', bg: '#5352ED', border: '#3719C4', deArt: 'die', deNoun: 'Acht', enArt: 'the', enNoun: 'Eight', deSpeak: 'die Acht', enSpeak: 'number eight', deHintName: 'die Acht', enHintName: 'number eight' },
  9: { id: 9, icon: '9', bg: '#20BF6B', border: '#0A793A', deArt: 'die', deNoun: 'Neun', enArt: 'the', enNoun: 'Nine', deSpeak: 'die Neun', enSpeak: 'number nine', deHintName: 'die Neun', enHintName: 'number nine' },
  10: { id: 10, icon: '10', bg: '#EB3B5A', border: '#A8132F', deArt: 'die', deNoun: 'Zehn', enArt: 'the', enNoun: 'Ten', deSpeak: 'die Zehn', enSpeak: 'number ten', deHintName: 'die Zehn', enHintName: 'number ten' },
};

const ANIMAL_ITEMS = {
  lion: { id: 'lion', icon: '🦁', bg: '#FFA502', border: '#D35400', deArt: 'der', deNoun: 'Löwe', enArt: 'the', enNoun: 'Lion', deSpeak: 'der Löwe', enSpeak: 'the lion', deTargetName: 'Löwen', enTargetName: 'lions', deHintName: 'der Löwe', enHintName: 'the lion' },
  frog: { id: 'frog', icon: '🐸', bg: '#2ED573', border: '#1B7837', deArt: 'der', deNoun: 'Frosch', enArt: 'the', enNoun: 'Frog', deSpeak: 'der Frosch', enSpeak: 'the frog', deTargetName: 'Frösche', enTargetName: 'frogs', deHintName: 'der Frosch', enHintName: 'the frog' },
  pig: { id: 'pig', icon: '🐷', bg: '#FF6B81', border: '#C2185B', deArt: 'das', deNoun: 'Schwein', enArt: 'the', enNoun: 'Pig', deSpeak: 'das Schwein', enSpeak: 'the pig', deTargetName: 'Schweine', enTargetName: 'pigs', deHintName: 'das Schwein', enHintName: 'the pig' },
  duck: { id: 'duck', icon: '🦆', bg: '#00D2D3', border: '#019292', deArt: 'die', deNoun: 'Ente', enArt: 'the', enNoun: 'Duck', deSpeak: 'die Ente', enSpeak: 'the duck', deTargetName: 'Enten', enTargetName: 'ducks', deHintName: 'die Ente', enHintName: 'the duck' },
  monkey: { id: 'monkey', icon: '🐵', bg: '#E17055', border: '#B33920', deArt: 'der', deNoun: 'Affe', enArt: 'the', enNoun: 'Monkey', deSpeak: 'der Affe', enSpeak: 'the monkey', deTargetName: 'Affen', enTargetName: 'monkeys', deHintName: 'der Affe', enHintName: 'the monkey' },
  elephant: { id: 'elephant', icon: '🐘', bg: '#70A1FF', border: '#2F3542', deArt: 'der', deNoun: 'Elefant', enArt: 'the', enNoun: 'Elephant', deSpeak: 'der Elefant', enSpeak: 'the elephant', deTargetName: 'Elefanten', enTargetName: 'elephants', deHintName: 'der Elefant', enHintName: 'the elephant' },
};

export class TcPreschoolBalloons extends LitElement {
  static properties = {
    step: { type: String }, // 'wizard' | 'game' | 'celebration'
    gameMode: { type: String }, // 'colors' | 'numbers' | 'animals'
    targetColorKey: { type: String },
    targetAnimalKey: { type: String },
    currentNumberTarget: { type: Number },
    targetCount: { type: Number },
    currentScore: { type: Number },
    speedSetting: { type: String },
    balloons: { state: true },
    particles: { state: true },
    feedbacks: { state: true },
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
      z-index: 10;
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
      color: #2C3E50;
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
      overflow-y: hidden;
      box-sizing: border-box;
      position: relative;
    }

    .wizard-card {
      background: #fff;
      border-radius: 20px;
      padding: clamp(10px, 2vh, 16px) clamp(12px, 3vw, 20px);
      box-shadow: 0 6px 20px rgba(255, 71, 87, 0.12);
      width: 92%;
      max-width: 440px;
      display: flex;
      flex-direction: column;
      gap: clamp(6px, 1.2vh, 10px);
      text-align: center;
      margin: auto;
      border: 3px solid #FFD32A;
      box-sizing: border-box;
      max-height: calc(100dvh - 60px);
      overflow-y: auto;
    }

    .wizard-title {
      font-size: clamp(1.15rem, 3.2vw, 1.35rem);
      color: #FF4757;
      margin: 0;
      font-weight: 900;
    }

    .wizard-section-title {
      font-size: 0.8rem;
      font-weight: 800;
      color: #64748B;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin: 2px 0 0 0;
    }

    .mode-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
    }

    .mode-btn {
      padding: 8px 4px;
      border-radius: 12px;
      border: 2px solid #E2E8F0;
      background: #F8FAFC;
      cursor: pointer;
      font-weight: 800;
      font-size: 0.82rem;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      transition: all 0.15s;
      color: #334155;
    }

    .mode-btn.active {
      border-color: #FF4757;
      background: #FFF0F2;
      color: #FF4757;
      transform: scale(1.02);
      box-shadow: 0 4px 10px rgba(255, 71, 87, 0.18);
    }

    .chips-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: center;
    }

    .chip-btn {
      padding: 4px 10px;
      border-radius: 999px;
      border: 2px solid #E2E8F0;
      background: #F8FAFC;
      cursor: pointer;
      font-weight: 700;
      font-size: 0.8rem;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: all 0.15s;
      color: #334155;
    }

    .chip-btn.active {
      border-color: #2ED573;
      background: #E8F8F0;
      color: #1B7837;
      font-weight: 800;
      transform: scale(1.03);
    }

    .options-row {
      display: flex;
      gap: 6px;
      justify-content: center;
    }

    .opt-btn {
      flex: 1;
      padding: 7px 6px;
      border-radius: 12px;
      border: 2px solid #E2E8F0;
      background: #F8FAFC;
      cursor: pointer;
      font-weight: 800;
      font-size: 0.85rem;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      transition: all 0.15s;
      color: #334155;
    }

    .opt-btn.active {
      border-color: #FFA502;
      background: #FFF9ED;
      color: #D35400;
      transform: scale(1.02);
      box-shadow: 0 4px 10px rgba(255, 165, 2, 0.2);
    }

    .btn-start {
      background: #2ED573;
      color: #fff;
      font-size: 1.05rem;
      font-weight: 900;
      padding: 10px 20px;
      border: none;
      border-radius: 999px;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(46, 213, 115, 0.35);
      transition: transform 0.1s;
      margin-top: 2px;
    }
    .btn-start:active { transform: scale(0.95); }

    /* Game stage */
    .game-stage {
      width: 100%;
      height: 100%;
      position: relative;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
    }

    .hud-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 14px;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(6px);
      border-bottom: 2px solid rgba(255, 211, 42, 0.5);
      z-index: 20;
      box-sizing: border-box;
      gap: 8px;
    }

    .mission-banner {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #FFF0F2;
      border: 2px solid #FF4757;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: clamp(0.82rem, 2.4vw, 0.95rem);
      font-weight: 800;
      color: #2C3E50;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(255, 71, 87, 0.15);
      transition: transform 0.15s;
    }
    .mission-banner:active {
      transform: scale(0.95);
    }

    .hud-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .score-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #fff;
      border: 2px solid #FFD32A;
      padding: 4px 10px;
      border-radius: 999px;
      font-weight: 900;
      font-size: 0.9rem;
      color: #2C3E50;
      box-shadow: 0 2px 6px rgba(0,0,0,0.06);
    }

    .balloon-stage-area {
      flex: 1;
      position: relative;
      overflow: hidden;
      min-height: 0;
      width: 100%;
    }

    .balloon {
      position: absolute;
      width: clamp(75px, 18vw, 92px);
      height: clamp(98px, 23vw, 120px);
      border-radius: 50% 50% 50% 50% / 40% 40% 60% 60%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: inset -6px -6px 14px rgba(0,0,0,0.2), inset 3px 3px 6px rgba(255,255,255,0.4), 0 8px 20px rgba(0,0,0,0.15);
      text-shadow: 1px 1px 3px rgba(0,0,0,0.45);
      transition: transform 0.1s;
      gap: 1px;
      padding: 4px;
      box-sizing: border-box;
      will-change: transform, left, top;
    }
    .balloon:active {
      transform: scale(0.94);
    }

    .balloon-shine {
      position: absolute;
      top: 10px;
      left: 12px;
      width: 14px;
      height: 22px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.45);
      transform: rotate(25deg);
      pointer-events: none;
    }

    .balloon-icon {
      font-size: clamp(1.8rem, 4.5vh, 2.4rem);
      line-height: 1;
    }

    .balloon-num {
      font-size: clamp(2rem, 5vh, 2.6rem);
      font-weight: 900;
      color: #fff;
      line-height: 1;
    }

    .balloon-word {
      font-size: clamp(0.65rem, 1.8vh, 0.75rem);
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
      line-height: 1;
      color: #fff;
      background: rgba(0,0,0,0.22);
      padding: 2px 6px;
      border-radius: 999px;
      margin-top: 2px;
    }
    .b-article {
      font-weight: 700;
      opacity: 0.95;
      text-transform: lowercase;
    }
    .b-noun {
      font-weight: 900;
    }

    .balloon::after {
      content: '';
      position: absolute;
      bottom: -8px;
      left: 50%;
      transform: translateX(-50%);
      width: 0;
      height: 0;
      border-left: 6px solid transparent;
      border-right: 6px solid transparent;
      border-bottom: 9px solid currentColor;
    }

    .balloon::before {
      content: '';
      position: absolute;
      bottom: -28px;
      left: 50%;
      width: 2px;
      height: 20px;
      background: rgba(120, 120, 120, 0.75);
      transform: translateX(-50%);
    }

    /* Wrong balloon skewch animation */
    .balloon.skewed {
      animation: balloonSkewch 0.6s ease-out forwards;
      pointer-events: none;
      filter: saturate(1.4);
    }

    @keyframes balloonSkewch {
      0% {
        transform: scale(1) skewX(0);
      }
      20% {
        transform: scale(0.65, 1.4) skewX(-24deg) rotate(-16deg);
      }
      45% {
        transform: scale(1.3, 0.7) skewX(22deg) rotate(14deg);
      }
      70% {
        transform: scale(0.8, 1.2) skewX(-12deg) rotate(-8deg);
      }
      100% {
        transform: scale(0.95, 1.05) skewX(0) rotate(0);
      }
    }

    /* Floating Feedback */
    .floating-feedback {
      position: absolute;
      font-weight: 900;
      font-size: clamp(1.4rem, 4vh, 1.9rem);
      pointer-events: none;
      z-index: 100;
      animation: floatFade 0.7s ease-out forwards;
      user-select: none;
    }
    .floating-feedback.minus {
      color: #FF4757;
      text-shadow: 0 2px 10px rgba(255, 71, 87, 0.5), 0 0 2px #fff;
    }
    .floating-feedback.plus {
      color: #2ED573;
      text-shadow: 0 2px 10px rgba(46, 213, 115, 0.5), 0 0 2px #fff;
    }

    @keyframes floatFade {
      0% {
        transform: translate(-50%, -20%) scale(0.6);
        opacity: 0;
      }
      25% {
        transform: translate(-50%, -50%) scale(1.3);
        opacity: 1;
      }
      100% {
        transform: translate(-50%, -120%) scale(1);
        opacity: 0;
      }
    }

    /* Pop particles */
    .pop-particle {
      position: absolute;
      border-radius: 50%;
      pointer-events: none;
      z-index: 95;
      transform: translate(-50%, -50%);
      box-shadow: 0 1px 4px rgba(0,0,0,0.15);
    }

    .celebration {
      position: absolute;
      inset: 0;
      background: rgba(0,0,0,0.78);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 16px;
    }

    .celebration-box {
      background: #fff;
      border-radius: 24px;
      padding: clamp(16px, 4vh, 24px);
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
    this.gameMode = 'colors'; // 'colors' | 'numbers' | 'animals'
    this.targetColorKey = 'blue';
    this.targetAnimalKey = 'lion';
    this.currentNumberTarget = 1;
    this.targetCount = 5;
    this.currentScore = 0;
    this.speedSetting = 'normal';

    this.balloons = [];
    this.particles = [];
    this.feedbacks = [];
    this.spawnTimer = null;
    this.animId = null;

    this._animate = this._animate.bind(this);
    this._spawnBalloon = this._spawnBalloon.bind(this);
    this._onLangChange = () => this.requestUpdate();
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
    if (this.spawnTimer) clearInterval(this.spawnTimer);
    if (this.animId) cancelAnimationFrame(this.animId);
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
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="screen">
        <div class="wizard-card">
          <div style="font-size: 2.6rem; line-height: 1;">🎈</div>
          <h1 class="wizard-title">
            ${isDe ? 'Ballon-Platzer & Entdecker' : 'Balloon Pop Adventure'}
          </h1>

          <div class="wizard-section-title">
            ${isDe ? '1. Spiel-Modus wählen:' : '1. Choose Game Mode:'}
          </div>
          <div class="mode-row">
            <button
              class="mode-btn ${this.gameMode === 'colors' ? 'active' : ''}"
              @click="${() => { this.gameMode = 'colors'; audio.playClick(); }}"
            >
              <span style="font-size: 1.4rem;">🎨</span>
              <span>${isDe ? 'Farben' : 'Colors'}</span>
            </button>

            <button
              class="mode-btn ${this.gameMode === 'numbers' ? 'active' : ''}"
              @click="${() => { this.gameMode = 'numbers'; audio.playClick(); }}"
            >
              <span style="font-size: 1.4rem;">🔢</span>
              <span>${isDe ? 'Zahlen' : 'Numbers'}</span>
            </button>

            <button
              class="mode-btn ${this.gameMode === 'animals' ? 'active' : ''}"
              @click="${() => { this.gameMode = 'animals'; audio.playClick(); }}"
            >
              <span style="font-size: 1.4rem;">🦁</span>
              <span>${isDe ? 'Tiere' : 'Animals'}</span>
            </button>
          </div>

          ${this.gameMode === 'colors' ? html`
            <div class="wizard-section-title">
              ${isDe ? '2. Ziel-Farbe wählen:' : '2. Choose Target Color:'}
            </div>
            <div class="chips-row">
              <button
                class="chip-btn ${this.targetColorKey === 'random' ? 'active' : ''}"
                @click="${() => { this.targetColorKey = 'random'; audio.playClick(); }}"
              >
                <span>🎲</span>
                <span>${isDe ? 'Zufall' : 'Random'}</span>
              </button>
              ${Object.keys(COLOR_ITEMS).map((k) => {
                const item = COLOR_ITEMS[k];
                return html`
                  <button
                    class="chip-btn ${this.targetColorKey === k ? 'active' : ''}"
                    @click="${() => { this.targetColorKey = k; audio.playClick(); }}"
                  >
                    <span>${item.icon}</span>
                    <span>${isDe ? item.deNoun.split(' ')[0] : item.enNoun.split(' ')[0]}</span>
                  </button>
                `;
              })}
            </div>
          ` : ''}

          ${this.gameMode === 'numbers' ? html`
            <div class="wizard-section-title">
              ${isDe ? '2. Zahlen-Bereich:' : '2. Number Range:'}
            </div>
            <div class="options-row">
              <button
                class="opt-btn ${this.targetCount === 5 ? 'active' : ''}"
                @click="${() => { this.targetCount = 5; audio.playClick(); }}"
              >
                <span>⭐</span>
                <span>1 bis 5</span>
              </button>
              <button
                class="opt-btn ${this.targetCount === 10 ? 'active' : ''}"
                @click="${() => { this.targetCount = 10; audio.playClick(); }}"
              >
                <span>🚀</span>
                <span>1 bis 10</span>
              </button>
            </div>
          ` : ''}

          ${this.gameMode === 'animals' ? html`
            <div class="wizard-section-title">
              ${isDe ? '2. Ziel-Tier wählen:' : '2. Choose Target Animal:'}
            </div>
            <div class="chips-row">
              <button
                class="chip-btn ${this.targetAnimalKey === 'random' ? 'active' : ''}"
                @click="${() => { this.targetAnimalKey = 'random'; audio.playClick(); }}"
              >
                <span>🎲</span>
                <span>${isDe ? 'Zufall' : 'Random'}</span>
              </button>
              ${Object.keys(ANIMAL_ITEMS).map((k) => {
                const item = ANIMAL_ITEMS[k];
                return html`
                  <button
                    class="chip-btn ${this.targetAnimalKey === k ? 'active' : ''}"
                    @click="${() => { this.targetAnimalKey = k; audio.playClick(); }}"
                  >
                    <span>${item.icon}</span>
                    <span>${isDe ? item.deNoun : item.enNoun}</span>
                  </button>
                `;
              })}
            </div>
          ` : ''}

          ${this.gameMode !== 'numbers' ? html`
            <div class="wizard-section-title">
              ${isDe ? '3. Ziel-Anzahl:' : '3. Target Count:'}
            </div>
            <div class="options-row">
              <button
                class="opt-btn ${this.targetCount === 5 ? 'active' : ''}"
                @click="${() => { this.targetCount = 5; audio.playClick(); }}"
              >
                <span>⭐ 5</span>
              </button>
              <button
                class="opt-btn ${this.targetCount === 10 ? 'active' : ''}"
                @click="${() => { this.targetCount = 10; audio.playClick(); }}"
              >
                <span>🚀 10</span>
              </button>
            </div>
          ` : ''}

          <div class="wizard-section-title">
            ${isDe ? (this.gameMode === 'numbers' ? '3. Ballon-Tempo:' : '4. Ballon-Tempo:') : (this.gameMode === 'numbers' ? '3. Balloon Speed:' : '4. Balloon Speed:')}
          </div>
          <div class="options-row">
            <button
              class="opt-btn ${this.speedSetting === 'slow' ? 'active' : ''}"
              @click="${() => { this.speedSetting = 'slow'; audio.playClick(); }}"
            >
              <span>🐢</span>
              <span>${isDe ? 'Sanft' : 'Gentle'}</span>
            </button>
            <button
              class="opt-btn ${this.speedSetting === 'normal' ? 'active' : ''}"
              @click="${() => { this.speedSetting = 'normal'; audio.playClick(); }}"
            >
              <span>🐇</span>
              <span>${isDe ? 'Schnell' : 'Fast'}</span>
            </button>
          </div>

          <button class="btn-start" @click="${this.startGame}">
            ${isDe ? 'Los geht\'s! 🎈' : 'Start Popping! 🎈'}
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="screen">
        <div class="game-stage">
          <div class="hud-bar">
            <button class="mission-banner" @click="${this.speakMissionPrompt}">
              <span>🎯</span>
              <span>${this.getMissionBannerText()}</span>
              <span style="font-size: 0.85rem; opacity: 0.75;">🔊</span>
            </button>

            <div class="hud-right">
              <div class="score-pill">
                ${this.gameMode === 'numbers' ? html`
                  <span style="font-size: 1.1rem;">🔢</span>
                  <span>${this.currentNumberTarget - 1} / ${this.targetCount}</span>
                ` : html`
                  <span style="font-size: 1.1rem; color: #FFA502;">⭐</span>
                  <span>${this.currentScore} / ${this.targetCount}</span>
                `}
              </div>

              <button
                class="btn-icon"
                title="${isDe ? 'Einstellungen' : 'Settings'}"
                @click="${() => { audio.playClick(); this.step = 'wizard'; }}"
              >
                ⚙️
              </button>
            </div>
          </div>

          <div class="balloon-stage-area" id="stage-area">
            ${this.balloons.map((b) => {
              const item = b.itemData;
              return html`
                <div
                  class="balloon ${b.skewed ? 'skewed' : ''}"
                  style="
                    left: ${b.x}px;
                    top: ${b.y}px;
                    background-color: ${b.color.bg};
                    color: ${b.color.border};
                  "
                  @pointerdown="${(e) => this.handleBalloonTap(b, e)}"
                >
                  <div class="balloon-shine"></div>

                  ${this.gameMode === 'numbers' ? html`
                    <span class="balloon-num">${item.icon}</span>
                  ` : html`
                    <span class="balloon-icon">${item.icon}</span>
                  `}

                  <div class="balloon-word">
                    <span class="b-article">${isDe ? item.deArt : item.enArt}</span>
                    <span class="b-noun">${isDe ? item.deNoun : item.enNoun}</span>
                  </div>
                </div>
              `;
            })}

            ${this.particles.map(
              (p) => html`
                <div
                  class="pop-particle"
                  style="
                    left: ${p.x}px;
                    top: ${p.y}px;
                    width: ${p.size}px;
                    height: ${p.size}px;
                    background: ${p.color};
                    opacity: ${p.life};
                  "
                ></div>
              `
            )}

            ${this.feedbacks.map(
              (f) => html`
                <div
                  class="floating-feedback ${f.type}"
                  style="left: ${f.x}px; top: ${f.y}px;"
                >
                  ${f.text}
                </div>
              `
            )}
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
          <div style="font-size: clamp(2.5rem, 6vh, 3.4rem); margin-bottom: 6px;">🎉 ⭐ 🎈</div>
          <h2 style="color: #FF4757; margin: 0 0 8px 0; font-size: clamp(1.2rem, 3.5vh, 1.5rem);">
            ${isDe ? 'Großartig gemacht!' : 'Hooray! Great Job!'}
          </h2>
          <p style="color: #555; font-weight: 800; margin: 0 0 16px 0; font-size: clamp(0.85rem, 2.2vh, 1rem);">
            ${this.getCelebrationText()}
          </p>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button class="btn-start" @click="${() => { audio.playClick(); this.step = 'wizard'; }}">
              ${isDe ? 'Nochmal spielen 🔄' : 'Play Again 🔄'}
            </button>
            <a href="/preschool-games/stickers" style="text-decoration:none;">
              <button class="btn-start" style="background:#FFD32A; color:#2D3436; border: 2px solid #FF9F1A;">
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

  getMissionBannerText() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const targetItem = this.getCurrentTargetItem();
    if (!targetItem) return '';

    if (this.gameMode === 'numbers') {
      return isDe
        ? `Suche: ${targetItem.deNoun} (${this.currentNumberTarget})`
        : `Find: ${targetItem.enNoun} (${this.currentNumberTarget})`;
    }
    if (this.gameMode === 'colors') {
      return isDe
        ? `Suche: ${targetItem.icon} ${targetItem.deTargetName}`
        : `Find: ${targetItem.icon} ${targetItem.enTargetName}`;
    }
    if (this.gameMode === 'animals') {
      return isDe
        ? `Suche: ${targetItem.icon} ${targetItem.deTargetName}`
        : `Find: ${targetItem.icon} ${targetItem.enTargetName}`;
    }
    return '';
  }

  getCelebrationText() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const targetItem = this.getCurrentTargetItem();
    const targetName = targetItem ? (isDe ? targetItem.deTargetName : targetItem.enTargetName) : '';

    if (this.gameMode === 'numbers') {
      return isDe
        ? `Du hast alle Zahlen von 1 bis ${this.targetCount} gefunden!`
        : `You counted all the way from 1 to ${this.targetCount}!`;
    }
    if (this.gameMode === 'colors') {
      return isDe
        ? `Du hast ${this.targetCount} ${targetName} gefangen!`
        : `You caught ${this.targetCount} ${targetName}!`;
    }
    if (this.gameMode === 'animals') {
      return isDe
        ? `Du hast alle ${targetName} auf der Safari entdeckt!`
        : `You found all the ${targetName} on safari!`;
    }
    return '';
  }

  getCurrentTargetItem() {
    if (this.gameMode === 'numbers') {
      return NUMBER_ITEMS[this.currentNumberTarget];
    }
    if (this.gameMode === 'colors') {
      return COLOR_ITEMS[this.effectiveTargetColorKey];
    }
    if (this.gameMode === 'animals') {
      return ANIMAL_ITEMS[this.effectiveTargetAnimalKey];
    }
    return null;
  }

  speakMissionPrompt() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const targetItem = this.getCurrentTargetItem();
    if (!targetItem) return;

    if (this.gameMode === 'numbers') {
      audio.speak(
        isDe
          ? `Lass den Ballon mit der ${targetItem.deNoun} platzen!`
          : `Pop the balloon with number ${targetItem.enNoun}!`
      );
    } else if (this.gameMode === 'colors') {
      audio.speak(
        isDe
          ? `Lass alle ${targetItem.deTargetName} platzen!`
          : `Pop all ${targetItem.enTargetName}!`
      );
    } else if (this.gameMode === 'animals') {
      audio.speak(
        isDe
          ? `Lass alle ${targetItem.deTargetName} platzen!`
          : `Pop all ${targetItem.enTargetName}!`
      );
    }
  }

  startGame() {
    audio.playClick();
    this.step = 'game';
    this.currentScore = 0;
    this.currentNumberTarget = 1;
    this.balloons = [];
    this.particles = [];
    this.feedbacks = [];

    // Resolve random targets if needed
    if (this.gameMode === 'colors') {
      if (this.targetColorKey === 'random' || !COLOR_ITEMS[this.targetColorKey]) {
        const keys = Object.keys(COLOR_ITEMS);
        this.effectiveTargetColorKey = keys[Math.floor(Math.random() * keys.length)];
      } else {
        this.effectiveTargetColorKey = this.targetColorKey;
      }
    } else if (this.gameMode === 'animals') {
      if (this.targetAnimalKey === 'random' || !ANIMAL_ITEMS[this.targetAnimalKey]) {
        const keys = Object.keys(ANIMAL_ITEMS);
        this.effectiveTargetAnimalKey = keys[Math.floor(Math.random() * keys.length)];
      } else {
        this.effectiveTargetAnimalKey = this.targetAnimalKey;
      }
    }

    setTimeout(() => {
      this.speakMissionPrompt();
    }, 150);

    const intervalMs = this.speedSetting === 'slow' ? 1700 : 1200;
    if (this.spawnTimer) clearInterval(this.spawnTimer);
    this.spawnTimer = setInterval(this._spawnBalloon, intervalMs);

    // Initial balloons with stagger
    for (let i = 0; i < 3; i++) {
      setTimeout(this._spawnBalloon, i * 320);
    }

    if (this.animId) cancelAnimationFrame(this.animId);
    this.animId = requestAnimationFrame(this._animate);
  }

  _isCorrectBalloon(b) {
    if (!b || !b.itemData) return false;
    if (this.gameMode === 'numbers') {
      return b.itemData.id === this.currentNumberTarget;
    }
    if (this.gameMode === 'colors') {
      return b.itemData.id === this.effectiveTargetColorKey;
    }
    if (this.gameMode === 'animals') {
      return b.itemData.id === this.effectiveTargetAnimalKey;
    }
    return false;
  }

  _spawnBalloon() {
    if (this.step !== 'game') return;
    if (this.balloons.length >= 6) return;

    const area = this.renderRoot.querySelector('#stage-area');
    const width = area ? area.clientWidth : window.innerWidth;
    const height = area ? area.clientHeight : (window.innerHeight - 100);

    const x = Math.max(12, Math.random() * (width - 100));
    const speed = this.speedSetting === 'slow'
      ? (0.7 + Math.random() * 0.4)
      : (1.2 + Math.random() * 0.6);

    // Determine target vs distractor
    const targetsOnStage = this.balloons.filter((b) => this._isCorrectBalloon(b) && !b.skewed).length;
    let spawnTarget = false;

    if (targetsOnStage === 0) {
      // Guarantee high chance for target so player isn't waiting
      spawnTarget = Math.random() < 0.65;
    } else if (targetsOnStage === 1) {
      spawnTarget = Math.random() < 0.35;
    } else {
      spawnTarget = Math.random() < 0.2;
    }

    let itemData = null;

    if (this.gameMode === 'numbers') {
      if (spawnTarget) {
        itemData = NUMBER_ITEMS[this.currentNumberTarget];
      } else {
        const available = Object.keys(NUMBER_ITEMS)
          .map(Number)
          .filter((n) => n <= Math.max(5, this.targetCount) && n !== this.currentNumberTarget);
        const randNum = available[Math.floor(Math.random() * available.length)] || 2;
        itemData = NUMBER_ITEMS[randNum];
      }
    } else if (this.gameMode === 'colors') {
      if (spawnTarget) {
        itemData = COLOR_ITEMS[this.effectiveTargetColorKey];
      } else {
        const distractors = Object.keys(COLOR_ITEMS).filter((k) => k !== this.effectiveTargetColorKey);
        const randKey = distractors[Math.floor(Math.random() * distractors.length)];
        itemData = COLOR_ITEMS[randKey];
      }
    } else if (this.gameMode === 'animals') {
      if (spawnTarget) {
        itemData = ANIMAL_ITEMS[this.effectiveTargetAnimalKey];
      } else {
        const distractors = Object.keys(ANIMAL_ITEMS).filter((k) => k !== this.effectiveTargetAnimalKey);
        const randKey = distractors[Math.floor(Math.random() * distractors.length)];
        itemData = ANIMAL_ITEMS[randKey];
      }
    }

    if (!itemData) return;

    const newBalloon = {
      id: Math.random().toString(36).substr(2, 9),
      itemData,
      color: { bg: itemData.bg, border: itemData.border },
      x,
      y: height + 15,
      speed,
      vx: 0,
      skewed: false,
      wobblePhase: Math.random() * Math.PI * 2,
    };

    this.balloons = [...this.balloons, newBalloon];
  }

  _animate() {
    if (this.step === 'game') {
      // Update balloons
      if (this.balloons.length > 0) {
        this.balloons = this.balloons
          .map((b) => {
            const vx = b.vx || 0;
            const vy = b.speed;
            const wobble = b.skewed
              ? Math.sin(b.y * 0.2) * 2.5
              : Math.sin(b.y * 0.04 + b.wobblePhase) * 0.8;
            return {
              ...b,
              y: b.y - vy,
              x: b.x + wobble + vx,
            };
          })
          .filter((b) => b.y > -150 && b.x > -120 && b.x < 1500);
      }

      // Update particles
      if (this.particles.length > 0) {
        this.particles = this.particles
          .map((p) => ({
            ...p,
            x: p.x + p.vx,
            y: p.y + p.vy,
            vy: p.vy + 0.25, // gravity
            life: p.life - 0.045,
          }))
          .filter((p) => p.life > 0);
      }

      // Update floating feedbacks
      if (this.feedbacks.length > 0) {
        const now = Date.now();
        this.feedbacks = this.feedbacks.filter((f) => now - f.createdAt < 700);
      }
    }

    this.animId = requestAnimationFrame(this._animate);
  }

  _spawnParticles(x, y, color) {
    const colors = [color, '#FFFFFF', '#FFD32A', '#FF4757', '#2ED573', '#70A1FF'];
    const newParticles = [];
    for (let i = 0; i < 14; i++) {
      const angle = (Math.PI * 2 * i) / 14 + (Math.random() - 0.5) * 0.4;
      const speed = 2.5 + Math.random() * 4.5;
      newParticles.push({
        id: Math.random().toString(36).substr(2, 9),
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.5,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: 5 + Math.random() * 6,
        life: 1.0,
      });
    }
    this.particles = [...this.particles, ...newParticles];
  }

  handleBalloonTap(b, event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (b.skewed) return;

    const stage = this.renderRoot.querySelector('#stage-area');
    const stageRect = stage ? stage.getBoundingClientRect() : { left: 0, top: 0 };
    const clickX = (event && event.clientX) ? event.clientX : (stageRect.left + b.x + 40);
    const clickY = (event && event.clientY) ? event.clientY : (stageRect.top + b.y + 50);
    const localX = clickX - stageRect.left;
    const localY = clickY - stageRect.top;

    const isCorrect = this._isCorrectBalloon(b);
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    if (isCorrect) {
      // 1. Crisp pop sound
      audio.playPop();

      // 2. Bursting confetti particles
      this._spawnParticles(localX, localY, b.color.bg);

      // 3. Floating +1
      this.feedbacks = [
        ...this.feedbacks,
        { id: Math.random().toString(), text: '+1', type: 'plus', x: localX, y: localY, createdAt: Date.now() }
      ];

      // 4. Remove popped balloon
      this.balloons = this.balloons.filter((bl) => bl.id !== b.id);

      // 5. Update score
      this.currentScore++;

      // 6. Speak the word with article
      const item = b.itemData;
      if (item) {
        audio.speak(isDe ? item.deSpeak : item.enSpeak);
      }

      // 7. Advance target or check win condition
      if (this.gameMode === 'numbers') {
        this.currentNumberTarget++;
        if (this.currentNumberTarget > this.targetCount) {
          this._triggerWin();
        } else {
          // Announce next number gently after a small delay
          const nextItem = NUMBER_ITEMS[this.currentNumberTarget];
          if (nextItem) {
            setTimeout(() => {
              if (this.step === 'game') {
                audio.speak(
                  isDe
                    ? `Suche jetzt ${nextItem.deSpeak}!`
                    : `Now find ${nextItem.enSpeak}!`
                );
              }
            }, 650);
          }
        }
      } else {
        if (this.currentScore >= this.targetCount) {
          this._triggerWin();
        }
      }
    } else {
      // WRONG BALLOON TAP!
      // 1. Rubbery cartoon skewch sound
      audio.playSkewch();

      // 2. Visually skew and rapidly shoot away sideways & up
      this.balloons = this.balloons.map((bl) => {
        if (bl.id === b.id) {
          return {
            ...bl,
            skewed: true,
            speed: bl.speed * 2.8 + 2.5,
            vx: (Math.random() > 0.5 ? 1 : -1) * (5 + Math.random() * 3),
          };
        }
        return bl;
      });

      // 3. Score goes down with floating -1 tag if score > 0
      if (this.currentScore > 0) {
        this.currentScore--;
        this.feedbacks = [
          ...this.feedbacks,
          { id: Math.random().toString(), text: '-1', type: 'minus', x: localX, y: localY, createdAt: Date.now() }
        ];
      }

      // 4. Corrective speech hint
      this._speakHint(b);
    }
  }

  _speakHint(wrongBalloon) {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const wrongItem = wrongBalloon.itemData;
    const targetItem = this.getCurrentTargetItem();
    if (!wrongItem || !targetItem) return;

    if (this.gameMode === 'numbers') {
      const wrongName = isDe ? wrongItem.deHintName : wrongItem.enHintName;
      const targetName = isDe ? targetItem.deHintName : targetItem.enHintName;
      audio.speak(
        isDe
          ? `Das ist ${wrongName}! Suche ${targetName}!`
          : `That is ${wrongName}! Find ${targetName}!`
      );
    } else if (this.gameMode === 'colors') {
      const wrongName = isDe ? wrongItem.deHintName : wrongItem.enHintName;
      const targetName = isDe ? targetItem.deTargetName : targetItem.enTargetName;
      audio.speak(
        isDe
          ? `Das ist ${wrongName}! Suche die ${targetName}!`
          : `That is ${wrongName}! Find the ${targetName}!`
      );
    } else if (this.gameMode === 'animals') {
      const wrongName = isDe ? wrongItem.deHintName : wrongItem.enHintName;
      const targetName = isDe ? targetItem.deTargetName : targetItem.enTargetName;
      audio.speak(
        isDe
          ? `Das ist ${wrongName}! Suche die ${targetName}!`
          : `That is ${wrongName}! Find the ${targetName}!`
      );
    }
  }

  _triggerWin() {
    if (this.spawnTimer) clearInterval(this.spawnTimer);
    audio.playSuccess();
    unlockSticker('balloon_hero');
    setTimeout(() => {
      this.step = 'celebration';
      const isDe = (getAppLanguage() || 'de').startsWith('de');
      audio.speak(
        isDe
          ? 'Großartig gemacht! Du hast alle Ballons gefunden!'
          : 'Great job! You found all the balloons!'
      );
    }, 600);
  }
}

customElements.define('tc-preschool-balloons', TcPreschoolBalloons);
