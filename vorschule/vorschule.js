import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {sound} from './audio.js';

export class TcVorschule extends LitElement {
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
      gap: 8px;
      text-decoration: none;
      color: #1D3557;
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
      border: 1px solid #CBD5E1;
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
      color: #4E54C8;
      margin: 0 0 2px 0;
    }

    .hub-title p {
      font-size: clamp(0.75rem, 1.8vw, 0.9rem);
      color: #64748B;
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
        grid-template-columns: repeat(3, 1fr);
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
      box-shadow: 0 4px 12px rgba(78, 84, 200, 0.08);
      transition: all 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      cursor: pointer;
      min-width: 0;
    }

    .game-card:hover, .game-card:active {
      transform: translateY(-2px) scale(1.02);
      box-shadow: 0 8px 18px rgba(78, 84, 200, 0.16);
    }

    .card-dccs { border-color: #F59E0B; }
    .card-stroop { border-color: #EF4444; }
    .card-sentence { border-color: #10B981; }
    .card-story { border-color: #8B5CF6; }
    .card-timer { border-color: #F4A261; }
    .card-stickers { border-color: #FFD32A; }
    .card-planner { border-color: #0284C7; }

    .game-icon {
      font-size: 1.6rem;
      flex-shrink: 0;
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #F8FAFC;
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
      color: #1E293B;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .game-desc {
      font-size: 0.7rem;
      color: #64748B;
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
          <span>🐻</span>
          <span>Tibi.Rocks</span>
        </a>
        <div class="header-tools">
          <tc-voice-selector lang="${isDe ? 'de' : 'en'}"></tc-voice-selector>
          <button class="btn-icon" @click="${() => { sound.muted = !sound.muted; this.requestUpdate(); }}" title="${isDe ? 'Ton an/aus' : 'Sound on/off'}">
            ${sound.muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      <div class="hub-container">
        <div class="hub-title">
          <h1>${isDe ? '🦉 Vorschul-Held' : '🦉 Preschool Hero'}</h1>
          <p>${isDe ? 'Spielerische Kindergarten- & Vorschul-Übungen' : 'Playful kindergarten & preschool practice games'}</p>
        </div>

        <div class="games-grid">
          <a href="/vorschule/dccs" class="game-card card-dccs">
            <span class="game-icon">🔄</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Regel-Wechsler (DCCS)' : 'Rule Switcher (DCCS)'}</span>
              <span class="game-desc">${isDe ? 'Kognitive Flexibilität & Regelwechsel (inspiriert von DCCS)' : 'Cognitive flexibility & set shifting (inspired by DCCS)'}</span>
            </div>
          </a>

          <a href="/vorschule/stroop" class="game-card card-stroop">
            <span class="game-icon">☀️🌙</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Verkehrte Welt' : 'Day & Night Stroop'}</span>
              <span class="game-desc">${isDe ? 'Impulskontrolle & Stopp-Signal (Blitz-Freeze)' : 'Impulse control & response inhibition'}</span>
            </div>
          </a>

          <a href="/vorschule/sentence" class="game-card card-sentence">
            <span class="game-icon">🎧</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Satz-Reise' : 'Sentence Journey'}</span>
              <span class="game-desc">${isDe ? 'Sprachgefühl & verbales Satzgedächtnis spielerisch üben' : 'Playful language & verbal memory practice'}</span>
            </div>
          </a>

          <a href="/vorschule/story" class="game-card card-story">
            <span class="game-icon">📖</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Bilder-Geschichte' : 'Picture Story'}</span>
              <span class="game-desc">${isDe ? 'Sequenzierung & Handlungsplanung in 3 Schritten' : 'Sequencing & event ordering in 3 steps'}</span>
            </div>
          </a>

          <a href="/vorschule/timer" class="game-card card-timer">
            <span class="game-icon">🚀</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Raketen-Timer' : 'Rocket Timer'}</span>
              <span class="game-desc">${isDe ? 'Visuelle Übergänge & Zeit-Scaffolding im Alltag' : 'Visual transitions & countdown timer'}</span>
            </div>
          </a>

          <a href="/vorschule/stickers" class="game-card card-stickers">
            <span class="game-icon">⭐</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Sticker-Album' : 'Sticker Album'}</span>
              <span class="game-desc">${isDe ? 'Belohnungs-Tafel & gewonnene Abzeichen' : 'Interactive reward sticker album'}</span>
            </div>
          </a>

          <a href="/vorschule/planner" class="game-card card-planner">
            <span class="game-icon">📅</span>
            <div class="game-info">
              <span class="game-name">${isDe ? 'Tages- & Wochen-Planer' : 'Routine Planner'}</span>
              <span class="game-desc">${isDe ? 'Visuelle Alltags-Abläufe mit Emojis' : 'Visual daily routine with emojis'}</span>
            </div>
          </a>
        </div>

        <p style="margin-top: 28px; font-size: 0.85rem; color: #64748b; text-align: center; max-width: 680px; margin-left: auto; margin-right: auto; line-height: 1.5;">
          ${isDe
            ? 'Hinweis: Alle Spiele sind rein spielerische Alltagsübungen (inspiriert von entwicklungspsychologischen Aufgabenformaten) und kein standardisierter medizinischer, psychologischer oder schulärztlicher Diagnosetest.'
            : 'Note: All activities are playful everyday practice games inspired by developmental psychology concepts — not a standardized medical, psychological, or school-readiness diagnostic assessment.'}
        </p>
      </div>
    `;
  }
}

customElements.define('tc-vorschule', TcVorschule);
