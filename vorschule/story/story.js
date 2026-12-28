import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {sound} from '../audio.js';
import {unlockSticker} from '/preschool-games/rewards.js';
import {kidsStore} from '/preschool-games/kids-data-store.js';

export class TcVorschuleStory extends LitElement {
  static properties = {
    step: { type: String },
    selectedStoryKey: { type: String },
    slots: { state: true },
    pool: { state: true },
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
      overflow-y: auto;
      box-sizing: border-box;
      padding: 8px 12px 34px;
      justify-content: space-between;
      align-items: center;
    }

    .wizard-card {
      background: #fff;
      border-radius: 18px;
      padding: 12px 16px;
      box-shadow: 0 6px 20px rgba(139, 92, 246, 0.1);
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
      color: #8B5CF6;
      margin: 0;
    }

    .wizard-desc {
      font-size: 0.85rem;
      color: #64748B;
      margin: 0;
    }

    .stories-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
      width: 100%;
    }

    .story-option {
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

    .story-option.active {
      border-color: #8B5CF6;
      background: #F5F3FF;
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(139, 92, 246, 0.15);
    }

    .story-icon { font-size: 1.4rem; }
    .story-name { font-weight: 800; font-size: 0.82rem; color: #1E293B; }
    .story-desc { font-size: 0.7rem; color: #64748B; }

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
      max-width: 520px;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      box-sizing: border-box;
    }

    .prompt-banner {
      background: #8B5CF6;
      color: #fff;
      padding: 4px 14px;
      border-radius: 999px;
      font-size: 0.88rem;
      font-weight: 800;
      box-shadow: 0 4px 10px rgba(139, 92, 246, 0.25);
      cursor: pointer;
    }

    .slots-row {
      display: flex;
      width: 100%;
      justify-content: space-between;
      gap: 8px;
      flex: 1;
      max-height: clamp(80px, 19vh, 125px);
    }

    .story-slot {
      flex: 1;
      height: 100%;
      background: #fff;
      border: 3px dashed #CBD5E1;
      border-radius: 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      position: relative;
      cursor: pointer;
      padding: 2px;
      box-sizing: border-box;
    }

    .slot-num {
      position: absolute;
      top: 3px;
      left: 6px;
      font-size: 0.72rem;
      font-weight: 900;
      color: #94A3B8;
    }

    .pool-row {
      display: flex;
      width: 100%;
      justify-content: center;
      gap: 8px;
      flex: 1;
      max-height: clamp(80px, 19vh, 125px);
    }

    .story-card {
      width: clamp(75px, 21vw, 110px);
      height: 100%;
      max-height: clamp(80px, 19vh, 125px);
      background: #fff;
      border: 3px solid #8B5CF6;
      border-radius: 16px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.08);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      gap: 2px;
      padding: 4px 2px;
      box-sizing: border-box;
      transition: transform 0.1s;
    }
    .story-card:active { transform: scale(0.94); }

    .story-card-icon { font-size: clamp(1.6rem, 4.5vh, 2.4rem); line-height: 1; }
    .story-card-word {
      display: inline-flex;
      align-items: baseline;
      gap: 2px;
      line-height: 1;
    }
    .card-article {
      font-weight: 700;
      font-size: 0.7rem;
      color: #8B5CF6;
      text-transform: lowercase;
    }
    .card-noun {
      font-weight: 800;
      font-size: 0.75rem;
      color: #1E293B;
    }
    .story-card-text { font-size: 0.65rem; font-weight: 700; color: #64748B; text-align: center; line-height: 1; }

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
    this.selectedStoryKey = 'teeth';
    this.slots = [null, null, null];
    this.pool = [];

    this.stories = {
      teeth: {
        title: "Zähneputzen",
        icon: "🪥",
        desc: "Morgens & Abends",
        cards: [
          { step: 1, icon: "🪥", article: "die", noun: "Zahnpasta", text: "Auftragen", speakText: "die Zahnpasta" },
          { step: 2, icon: "🦷", article: "der", noun: "Zahn", text: "Putzen", speakText: "die Zähne putzen" },
          { step: 3, icon: "✨", article: "das", noun: "Lächeln", text: "Strahlend", speakText: "das Lächeln" }
        ],
        distractor: { step: 99, icon: "🛹", article: "das", noun: "Skateboard", text: "Skateboard fahren", speakText: "das Skateboard" }
      },
      apple: {
        title: "Apfel essen",
        icon: "🍎",
        desc: "Gesunder Snack",
        cards: [
          { step: 1, icon: "🍎", article: "der", noun: "Apfel", text: "Ganzer Apfel", speakText: "der Apfel" },
          { step: 2, icon: "😋", article: "der", noun: "Bissen", text: "Abbeißen", speakText: "der Bissen" },
          { step: 3, icon: "🍏", article: "der", noun: "Apfelgriebsch", text: "Gegessen", speakText: "der Apfelgriebsch" }
        ],
        distractor: { step: 99, icon: "🚗", article: "das", noun: "Auto", text: "Auto fahren", speakText: "das Auto" }
      },
      snowman: {
        title: "Schneemann",
        icon: "⛄",
        desc: "Winter-Abenteuer",
        cards: [
          { step: 1, icon: "❄️", article: "die", noun: "Schneekugel", text: "Kugeln rollen", speakText: "die Schneekugel" },
          { step: 2, icon: "⛄", article: "der", noun: "Schneemann", text: "Bauen", speakText: "der Schneemann" },
          { step: 3, icon: "🥕", article: "die", noun: "Karotte", text: "Aufsetzen", speakText: "die Karotte" }
        ],
        distractor: { step: 99, icon: "🏖️", article: "der", noun: "Strand", text: "Am Strand", speakText: "der Strand" }
      },
      plant: {
        title: "Sonnenblume",
        icon: "🌻",
        desc: "Garten-Zauber",
        cards: [
          { step: 1, icon: "🌱", article: "der", noun: "Samen", text: "Einpflanzen", speakText: "der Samen" },
          { step: 2, icon: "💧", article: "das", noun: "Wasser", text: "Gießen", speakText: "das Wasser" },
          { step: 3, icon: "🌻", article: "die", noun: "Sonnenblume", text: "Große Blume", speakText: "die Sonnenblume" }
        ],
        distractor: { step: 99, icon: "🚀", article: "die", noun: "Rakete", text: "Rakete fliegen", speakText: "die Rakete" }
      }
    };
  }

  getStories() {
    const base = { ...this.stories };
    try {
      const routineCards = kidsStore.getRoutineCards();
      const withTasks = routineCards.filter(c => c.tasks && c.tasks.length === 3 && c.enabled !== false);
      withTasks.forEach(c => {
        base['routine_' + c.id] = {
          title: c.title,
          icon: c.emoji,
          desc: "Eigene Alltags-Routine",
          cards: c.tasks.map(t => ({
            step: t.step,
            icon: t.emoji,
            article: "",
            noun: t.title,
            text: t.title,
            speakText: t.title
          })),
          distractor: { step: 99, icon: "🛹", article: "das", noun: "Skateboard", text: "Skateboard fahren", speakText: "das Skateboard" }
        };
      });
    } catch (e) {}
    return base;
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
    const allStories = this.getStories();

    return html`
      <div class="screen">
        <div class="wizard-card">
          <div style="font-size: 2.5rem; line-height: 1;">📖</div>
          <h1 class="wizard-title">Bilder-Geschichte (Logik)</h1>
          <p class="wizard-desc">Wähle eine Bilder-Geschichte zum Ordnen:</p>

          <div class="stories-grid">
            ${Object.entries(allStories).map(([key, st]) => html`
              <div
                class="story-option ${this.selectedStoryKey === key ? 'active' : ''}"
                @click="${() => this.selectStory(key)}"
              >
                <span class="story-icon">${st.icon}</span>
                <span class="story-name">${st.title}</span>
                <span class="story-desc">${st.desc}</span>
              </div>
            `)}
          </div>

          <button class="btn-start" @click="${this.startGame}">
            Geschichte starten! 🚀
          </button>
        </div>
      </div>
    `;
  }

  renderGame() {
    const allStories = this.getStories();
    const curStory = allStories[this.selectedStoryKey] || allStories.teeth;

    return html`
      <div class="screen">
        <div class="game-area">
          <div class="prompt-banner" @click="${() => sound.speak('Was passiert zuerst? Bringe die Geschichte in die richtige Reihenfolge!')}">
            📢 Was passiert zuerst?
          </div>

          <div class="slots-row">
            ${this.slots.map((item, idx) => html`
              <div class="story-slot" @click="${() => this.removeSlot(idx)}">
                <span class="slot-num">${idx + 1}.</span>
                ${item ? html`
                  <div class="story-card" style="border:none; box-shadow:none; width:100%; height:100%;">
                    <span class="story-card-icon">${item.icon}</span>
                    <div class="story-card-word">
                      <span class="card-article">${item.article}</span>
                      <span class="card-noun">${item.noun}</span>
                    </div>
                    <span class="story-card-text">${item.text}</span>
                  </div>
                ` : html`
                  <span style="color:#CBD5E1; font-weight:800; font-size:0.82rem;">Hierher</span>
                `}
              </div>
            `)}
          </div>

          <div style="font-weight:800; font-size:0.85rem; color:#475569;">
            Tippe Kärtchen für den nächsten Schritt:
          </div>

          <div class="pool-row">
            ${this.pool.map((card, idx) => html`
              <div class="story-card" @click="${() => this.addCard(idx)}">
                <span class="story-card-icon">${card.icon}</span>
                <div class="story-card-word">
                  <span class="card-article">${card.article}</span>
                  <span class="card-noun">${card.noun}</span>
                </div>
                <span class="story-card-text">${card.text}</span>
              </div>
            `)}
          </div>

          <button class="btn-start" style="padding:10px 30px;" @click="${this.checkStory}">
            Fertig! Prüfen ✨
          </button>
        </div>
      </div>
    `;
  }

  renderCelebration() {
    return html`
      <div class="celebration">
        <div class="celebration-box">
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🦉 ⭐ 📖</div>
          <h2 style="color: #8B5CF6; margin: 0 0 8px 0;">Perfekt erzählt!</h2>
          <p style="color: #475569; font-weight: 800; margin-bottom: 20px;">
            Du hast die richtige Reihenfolge gefunden und den Quatsch entlarvt!
          </p>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              Andere Geschichte 🔄
            </button>
            <a href="/vorschule/stickers" style="text-decoration:none;">
              <button class="btn-start" style="background:#8B5CF6; color:#fff;">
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

  selectStory(k) {
    this.selectedStoryKey = k;
    sound.playClick();
  }

  startGame() {
    sound.playClick();
    this.step = 'game';
    this.slots = [null, null, null];

    const stories = this.getStories();
    const cur = stories[this.selectedStoryKey] || stories.teeth;
    const all = [...cur.cards, cur.distractor];
    // Shuffle
    this.pool = all.sort(() => Math.random() - 0.5);

    setTimeout(() => {
      sound.speak("Was passiert zuerst beim " + cur.title + "?");
    }, 300);
  }

  addCard(poolIdx) {
    const card = this.pool[poolIdx];
    const emptySlotIdx = this.slots.findIndex(s => s === null);
    if (emptySlotIdx === -1) return;

    sound.playPop();
    sound.speak(card.speakText || `${card.article} ${card.noun}`);
    const newSlots = [...this.slots];
    newSlots[emptySlotIdx] = card;
    this.slots = newSlots;

    this.pool = this.pool.filter((_, i) => i !== poolIdx);
  }

  removeSlot(slotIdx) {
    const item = this.slots[slotIdx];
    if (!item) return;

    sound.playClick();
    sound.speak(item.speakText || `${item.article} ${item.noun}`);
    this.pool = [...this.pool, item];
    const newSlots = [...this.slots];
    newSlots[slotIdx] = null;
    this.slots = newSlots;
  }

  checkStory() {
    if (this.slots.some(s => s === null)) {
      sound.playError();
      sound.speak("Fülle bitte alle 3 Schritte aus!");
      return;
    }

    if (this.slots[0].step === 1 && this.slots[1].step === 2 && this.slots[2].step === 3) {
      sound.playSuccess();
      unlockSticker('story_teller');
      sound.speak("Bravo! Die Geschichte stimmt ganz genau!");
      setTimeout(() => {
        this.step = 'celebration';
      }, 1200);
    } else {
      sound.playError();
      sound.speak("Fast! Schau nochmal genau hin!");
    }
  }
}

customElements.define('tc-vorschule-story', TcVorschuleStory);
