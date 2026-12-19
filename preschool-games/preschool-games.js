import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {audio} from './audio.js';

export class TcPreschoolGames extends LitElement {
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
      background: #FFFBF0;
      font-family: 'Comic Sans MS', 'Chalkboard SE', 'Arial Rounded MT Bold', sans-serif;
      user-select: none;
      -webkit-user-select: none;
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
      gap: 8px;
      text-decoration: none;
      color: #2D3436;
      font-weight: 800;
      font-size: 1.05rem;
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

    .hub-container {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 8px 12px;
      min-height: 0;
      overflow: hidden;
      box-sizing: border-box;
      max-width: 800px;
      margin: 0 auto;
      width: 100%;
      gap: 10px;
    }

    .hub-title {
      text-align: center;
      margin: 0;
    }

    .hub-title h1 {
      font-size: clamp(1.2rem, 3.2vw, 1.8rem);
      color: #FF6B6B;
      margin: 0 0 2px 0;
    }

    .hub-title p {
      font-size: clamp(0.75rem, 1.8vw, 0.9rem);
      color: #718096;
      margin: 0;
    }

    .games-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
      width: 100%;
    }

    @media (min-width: 680px) {
      .games-grid {
        grid-template-columns: repeat(4, 1fr);
        gap: 12px;
      }
    }

    .game-card {
      background: #fff;
      border-radius: 14px;
      padding: 8px 10px;
      display: flex;
      align-items: center;
      gap: 8px;
      text-decoration: none;
      color: inherit;
      border: 2px solid transparent;
      box-shadow: 0 4px 12px rgba(255, 107, 107, 0.08);
      transition: all 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      cursor: pointer;
      min-width: 0;
    }

    .game-card:hover, .game-card:active {
      transform: translateY(-2px) scale(1.02);
      box-shadow: 0 8px 18px rgba(255, 107, 107, 0.18);
    }

    .card-balloons { border-color: #FF6B6B; }
    .card-shapes   { border-color: #4ECDC4; }
    .card-animals  { border-color: #FFA502; }
    .card-words    { border-color: #2ED573; }
    .card-music    { border-color: #1E90FF; }
    .card-paint    { border-color: #FF4757; }
    .card-stickers { border-color: #FFD32A; }
    .card-planner  { border-color: #0284C7; }

    .game-icon {
      font-size: 1.6rem;
      flex-shrink: 0;
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #FFF9E6;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .game-info {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
      overflow: hidden;
    }

    .game-name {
      font-weight: 800;
      font-size: 0.82rem;
      color: #2D3436;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .game-desc {
      font-size: 0.7rem;
      color: #718096;
      line-height: 1.15;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
  `;

  connectedCallback() {
    super.connectedCallback();
    this._onLangChange = () => this.requestUpdate();
    window.addEventListener('tc-voice-change', this._onLangChange);
    window.addEventListener('tc-language-change', this._onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('tc-voice-change', this._onLangChange);
    window.removeEventListener('tc-language-change', this._onLangChange);
  }

  render() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <header>
        <a href="/" class="brand">
          <span>🎈</span>
          <span>Tibi.Rocks</span>
        </a>
        <div class="header-tools">
          <tc-voice-selector lang="${isDe ? 'de' : 'en'}"></tc-voice-selector>
          <button class="btn-icon" @click="${() => { audio.muted = !audio.muted; this.requestUpdate(); }}" title="Mute/Unmute">
            ${audio.muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      <div class="hub-container">
        <div class="hub-title">
          <h1>${isDe ? '🎈 Vorschul-Spiele & Spaß' : '🎈 Preschool Games & Fun'}</h1>
          <p>${isDe ? 'Spielerische Lernaktivitäten & Routinen für Kleinkinder & Kindergarten' : 'Playful educational activities & routines for toddlers & preschoolers'}</p>
        </div>

        <div class="games-grid">
          <a href="/preschool-games/balloons" class="game-card card-balloons">
            <span class="game-icon">🎈</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Ballon-Platzer' : 'Balloon Popper'}</span>
              <span class="game-desc">${isDe ? 'Farben, Zahlen & Tiere fangen' : 'Hunt colors, numbers & animals'}</span>
            </div>
          </a>

          <a href="/preschool-games/shapes" class="game-card card-shapes">
            <span class="game-icon">🔷</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Formen & Farben' : 'Shapes & Colors'}</span>
              <span class="game-desc">${isDe ? 'Bunte Formen Körben zuordnen' : 'Match colorful shapes & learn names'}</span>
            </div>
          </a>

          <a href="/preschool-games/animals" class="game-card card-animals">
            <span class="game-icon">🦁</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Tierstimmen & Memory' : 'Animal Voices & Memory'}</span>
              <span class="game-desc">${isDe ? 'Hör-Soundboard & Pärchen finden' : 'Auditory soundboard & memory pairs'}</span>
            </div>
          </a>

          <a href="/preschool-games/words" class="game-card card-words">
            <span class="game-icon">🔤</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Erste Wörter' : 'First Words Explorer'}</span>
              <span class="game-desc">${isDe ? 'Bildkarten & Vokabel-Quiz' : 'Illustrated flashcards & quiz'}</span>
            </div>
          </a>

          <a href="/preschool-games/music" class="game-card card-music">
            <span class="game-icon">🎵</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Regenbogen-Xylophon' : 'Rainbow Xylophone'}</span>
              <span class="game-desc">${isDe ? 'Gestimmte Glocken & Kinderlieder' : 'Tuned chimes & nursery songs'}</span>
            </div>
          </a>

          <a href="/preschool-games/paint" class="game-card card-paint">
            <span class="game-icon">🎨</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Zauber-Fingerfarben' : 'Magic Finger Paint'}</span>
              <span class="game-desc">${isDe ? 'Bunte Farben, Pinsel & Stempel' : 'Vibrant colors, brushes & stamps'}</span>
            </div>
          </a>

          <a href="/preschool-games/stickers" class="game-card card-stickers">
            <span class="game-icon">⭐</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Sticker-Album' : 'Sticker Album'}</span>
              <span class="game-desc">${isDe ? 'Belohnungs-Tafel & Sticker-Spiele' : 'Reward board & sticker scenes'}</span>
            </div>
          </a>

          <a href="/preschool-games/planner" class="game-card card-planner">
            <span class="game-icon">📅</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Routinen-Planer' : 'Routine Planner'}</span>
              <span class="game-desc">${isDe ? 'Visueller Tages- & Wochenablauf' : 'Visual day & week routines'}</span>
            </div>
          </a>
        </div>
      </div>
    `;
  }
}

customElements.define('tc-preschool-games', TcPreschoolGames);
