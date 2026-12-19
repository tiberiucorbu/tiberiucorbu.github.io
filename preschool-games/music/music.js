import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {audio} from '../audio.js';

export class TcPreschoolMusic extends LitElement {
  static properties = {
    step: { type: String },
    selectedSongKey: { type: String },
    songStep: { type: Number },
    activeNoteIndex: { state: true },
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
      box-shadow: 0 6px 20px rgba(30, 144, 255, 0.12);
      width: 90%;
      max-width: 440px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
      margin: auto;
      border: 3px solid #1E90FF;
      box-sizing: border-box;
    }

    .wizard-title {
      font-size: clamp(1.15rem, 3.5vw, 1.35rem);
      color: #1E90FF;
      margin: 0;
    }

    .wizard-desc {
      font-size: 0.85rem;
      color: #555;
      margin: 0;
    }

    .songs-list {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
    }

    .song-item {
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

    .song-item.active {
      border-color: #1E90FF;
      background: #F0F7FF;
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(30, 144, 255, 0.2);
    }

    .song-icon { font-size: 1.4rem; }
    .song-name { font-weight: 800; font-size: 0.85rem; color: #1E293B; }
    .song-sub { font-size: 0.7rem; color: #64748B; }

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

    /* Xylophone Stage */
    .xylo-area {
      width: 100%;
      max-width: 580px;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }

    .prompt-banner {
      background: #1E90FF;
      color: #fff;
      padding: 4px 14px;
      border-radius: 999px;
      font-size: 0.88rem;
      font-weight: 800;
      box-shadow: 0 4px 10px rgba(30, 144, 255, 0.25);
    }

    .xylophone-frame {
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 6px;
      width: 100%;
      flex: 1;
      min-height: 0;
      padding: 6px;
      box-sizing: border-box;
    }

    .bar {
      flex: 1;
      max-width: 55px;
      border-radius: 14px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 10px 2px;
      box-sizing: border-box;
      box-shadow: 0 6px 16px rgba(0,0,0,0.15);
      color: #fff;
      font-weight: 900;
      font-size: 1rem;
      transition: transform 0.1s;
      position: relative;
    }
    .bar:active { transform: scale(0.95); }

    .bar.highlighted {
      animation: barGlow 0.6s infinite alternate;
    }

    @keyframes barGlow {
      from { transform: scale(1); box-shadow: 0 0 10px #FFD32A; }
      to { transform: scale(1.06); box-shadow: 0 0 25px #FFD32A; }
    }

    .star-guide {
      position: absolute;
      top: -24px;
      font-size: 1.5rem;
      animation: bounceStar 0.5s infinite alternate;
    }

    @keyframes bounceStar {
      from { transform: translateY(0); }
      to { transform: translateY(-8px); }
    }

    .bar-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: rgba(255,255,255,0.7);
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
      border: 4px solid #1E90FF;
      box-shadow: 0 12px 32px rgba(0,0,0,0.25);
    }
  `;

  constructor() {
    super();
    this.step = 'wizard';
    this.selectedSongKey = 'free';
    this.songStep = 0;
    this.activeNoteIndex = null;

    this.bars = [
      { note: 'C4', name: 'Do', freq: 261.63, color: '#FF4757', height: '100%' },
      { note: 'D4', name: 'Re', freq: 293.66, color: '#FFA502', height: '94%' },
      { note: 'E4', name: 'Mi', freq: 329.63, color: '#FFD32A', height: '88%' },
      { note: 'F4', name: 'Fa', freq: 349.23, color: '#2ED573', height: '82%' },
      { note: 'G4', name: 'Sol', freq: 392.00, color: '#1E90FF', height: '76%' },
      { note: 'A4', name: 'La', freq: 440.00, color: '#3742FA', height: '70%' },
      { note: 'B4', name: 'Ti', freq: 493.88, color: '#9B59B6', height: '64%' },
      { note: 'C5', name: 'Do²', freq: 523.25, color: '#FF6B81', height: '58%' },
    ];

    this.songs = {
      free: { title: "Freies Spiel", desc: "Spiele deine eigene Melodie", notes: [] },
      twinkle: {
        title: "Twinkle Twinkle",
        desc: "Little Star",
        notes: [0, 0, 4, 4, 5, 5, 4, 3, 3, 2, 2, 1, 1, 0]
      },
      entchen: {
        title: "Alle meine Entchen",
        desc: "Schwimmen auf dem See",
        notes: [0, 1, 2, 3, 4, 4, 5, 5, 5, 5, 4]
      },
      macdonald: {
        title: "Old MacDonald",
        desc: "Had a Farm",
        notes: [0, 0, 0, 4, 5, 5, 4, 2, 2, 1, 1, 0]
      }
    };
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
          <div style="font-size: 2.8rem; line-height: 1;">🎵</div>
          <h1 class="wizard-title">Rainbow Xylophone</h1>
          <p class="wizard-desc">Wähle ein Lied oder freies Spiel:</p>

          <div class="songs-list">
            ${Object.entries(this.songs).map(([key, s]) => html`
              <div
                class="song-item ${this.selectedSongKey === key ? 'active' : ''}"
                @click="${() => { this.selectedSongKey = key; audio.playClick(); }}"
              >
                <span class="song-icon">🎶</span>
                <div>
                  <div class="song-name">${s.title}</div>
                  <div class="song-sub">${s.desc}</div>
                </div>
              </div>
            `)}
          </div>

          <button class="btn-start" @click="${this.startGame}">
            Musik machen! 🎵
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const curSong = this.songs[this.selectedSongKey];
    const isFree = this.selectedSongKey === 'free';
    const targetBarIdx = !isFree && this.songStep < curSong.notes.length ? curSong.notes[this.songStep] : null;

    return html`
      <div class="screen">
        <div class="xylo-area">
          <div class="prompt-banner">
            ${isFree ? '🎵 Tippe auf die bunten Klangstäbe!' : `⭐ Folge dem leuchtenden Stern: ${curSong.title}`}
          </div>

          <div class="xylophone-frame">
            ${this.bars.map((bar, idx) => {
              const isTarget = targetBarIdx === idx;
              return html`
                <div
                  class="bar ${isTarget ? 'highlighted' : ''}"
                  style="background-color: ${bar.color}; height: ${bar.height};"
                  @click="${() => this.playBar(idx)}"
                >
                  ${isTarget ? html`<span class="star-guide">⭐</span>` : ''}
                  <div class="bar-dot"></div>
                  <div>${bar.name}</div>
                  <div class="bar-dot"></div>
                </div>
              `;
            })}
          </div>

          <div style="font-size: 0.9rem; font-weight: 800; color: #475569;">
            ${isFree ? '8 gestimmte Klangstäbe (C4–C5)' : `Schritt ${this.songStep + 1} von ${curSong.notes.length}`}
          </div>
        </div>
      </div>
    `;
  }

  renderCelebration() {
    return html`
      <div class="celebration">
        <div class="celebration-box">
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🎉 ⭐ 🎶</div>
          <h2 style="color: #1E90FF; margin: 0 0 8px 0;">Wundervolles Lied!</h2>
          <p style="color: #555; font-weight: 800; margin-bottom: 20px;">
            Du hast die Melodie komplett nachgespielt!
          </p>
          <div style="display: flex; gap: 10px; justify-content: center;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              Anderes Lied 🔄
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

  startGame() {
    audio.playClick();
    this.step = 'game';
    this.songStep = 0;
  }

  playBar(idx) {
    const bar = this.bars[idx];
    audio.playXylophone(bar.freq);

    if (this.selectedSongKey !== 'free') {
      const curSong = this.songs[this.selectedSongKey];
      if (this.songStep < curSong.notes.length && curSong.notes[this.songStep] === idx) {
        this.songStep++;
        if (this.songStep >= curSong.notes.length) {
          audio.playSuccess();
          setTimeout(() => {
            this.step = 'celebration';
          }, 800);
        }
      }
    }
  }
}

customElements.define('tc-preschool-music', TcPreschoolMusic);
