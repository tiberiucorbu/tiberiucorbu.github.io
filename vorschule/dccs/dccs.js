import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {sound} from '../audio.js';
import {unlockSticker} from '/preschool-games/rewards.js';

const COLOR_HEX = {
  red: '#EF4444',
  blue: '#3B82F6',
  green: '#10B981',
  yellow: '#F59E0B',
  brown: '#8D5B4C',
  cyan: '#06B6D4',
};

function renderDccsShapeIcon(shape, colorKey) {
  const color = COLOR_HEX[colorKey] || '#3B82F6';
  switch (shape) {
    case 'circle':
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <circle cx="32" cy="32" r="26" fill="${color}" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>
          <ellipse cx="24" cy="22" rx="7" ry="3.5" fill="rgba(255,255,255,0.4)" transform="rotate(-30 24 22)"/>
        </svg>
      `;
    case 'square':
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <rect x="8" y="8" width="48" height="48" rx="10" fill="${color}" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>
          <rect x="12" y="12" width="40" height="10" rx="5" fill="rgba(255,255,255,0.25)"/>
        </svg>
      `;
    case 'rocket':
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <path d="M12 46 L22 38 L22 50 Z" fill="${color}" opacity="0.8"/>
          <path d="M52 46 L42 38 L42 50 Z" fill="${color}" opacity="0.8"/>
          <path d="M32 6 C24 17 20 31 20 48 L44 48 C44 31 40 17 32 6 Z" fill="${color}" stroke="rgba(0,0,0,0.15)" stroke-width="2"/>
          <circle cx="32" cy="24" r="6.5" fill="#FFFFFF" stroke="rgba(0,0,0,0.15)" stroke-width="1.5"/>
          <circle cx="32" cy="24" r="4" fill="#38BDF8"/>
          <ellipse cx="32" cy="51" rx="5" ry="3.5" fill="#FFA502"/>
          <ellipse cx="32" cy="53" rx="3" ry="2.5" fill="#FF4757"/>
        </svg>
      `;
    case 'dragon':
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <path d="M20 26 C10 16 8 30 14 38 C18 38 20 34 20 26 Z" fill="${color}" opacity="0.85"/>
          <path d="M44 26 C54 16 56 30 50 38 C46 38 44 34 44 26 Z" fill="${color}" opacity="0.85"/>
          <ellipse cx="32" cy="40" rx="15" ry="13" fill="${color}" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>
          <circle cx="32" cy="22" r="12" fill="${color}" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>
          <polygon points="26,12 23,4 29,10" fill="#FDE047"/>
          <polygon points="38,12 41,4 35,10" fill="#FDE047"/>
          <ellipse cx="32" cy="25" rx="8" ry="5.5" fill="${color}"/>
          <circle cx="28" cy="20" r="2.2" fill="#1E293B"/>
          <circle cx="36" cy="20" r="2.2" fill="#1E293B"/>
          <circle cx="28.8" cy="19.2" r="0.7" fill="#FFFFFF"/>
          <circle cx="36.8" cy="19.2" r="0.7" fill="#FFFFFF"/>
          <ellipse cx="32" cy="43" rx="9" ry="7" fill="#FEF08A"/>
        </svg>
      `;
    case 'dog':
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <ellipse cx="16" cy="24" rx="6" ry="12" fill="${color}" opacity="0.85"/>
          <ellipse cx="48" cy="24" rx="6" ry="12" fill="${color}" opacity="0.85"/>
          <circle cx="32" cy="34" r="17" fill="${color}" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>
          <ellipse cx="32" cy="39" rx="9" ry="7" fill="#FFFFFF" opacity="0.9"/>
          <ellipse cx="32" cy="36" rx="4" ry="2.8" fill="#1E293B"/>
          <circle cx="26" cy="30" r="2.5" fill="#1E293B"/>
          <circle cx="38" cy="30" r="2.5" fill="#1E293B"/>
          <circle cx="27" cy="29" r="0.8" fill="#FFFFFF"/>
          <circle cx="39" cy="29" r="0.8" fill="#FFFFFF"/>
        </svg>
      `;
    case 'car':
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <path d="M18 32 L24 18 L40 18 L46 32 Z" fill="${color}" opacity="0.9"/>
          <polygon points="25,20 20,30 29,30 29,20" fill="#E0F2FE"/>
          <polygon points="35,20 35,30 44,30 39,20" fill="#E0F2FE"/>
          <rect x="8" y="30" width="48" height="15" rx="5" fill="${color}" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>
          <circle cx="20" cy="46" r="6.5" fill="#334155"/>
          <circle cx="20" cy="46" r="2.5" fill="#94A3B8"/>
          <circle cx="44" cy="46" r="6.5" fill="#334155"/>
          <circle cx="44" cy="46" r="2.5" fill="#94A3B8"/>
          <rect x="52" y="33" width="3" height="4" rx="1.5" fill="#FDE047"/>
        </svg>
      `;
    case 'bus':
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <rect x="8" y="14" width="48" height="32" rx="7" fill="${color}" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>
          <rect x="12" y="18" width="9" height="10" rx="2" fill="#E0F2FE"/>
          <rect x="24" y="18" width="9" height="10" rx="2" fill="#E0F2FE"/>
          <rect x="36" y="18" width="16" height="10" rx="2" fill="#E0F2FE"/>
          <circle cx="18" cy="47" r="6" fill="#334155"/>
          <circle cx="18" cy="47" r="2.5" fill="#CBD5E1"/>
          <circle cx="46" cy="47" r="6" fill="#334155"/>
          <circle cx="46" cy="47" r="2.5" fill="#CBD5E1"/>
        </svg>
      `;
    case 'plane':
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <path d="M26 22 L34 32 L8 40 L8 36 Z" fill="${color}" opacity="0.85"/>
          <path d="M38 32 L46 22 L56 36 L56 40 Z" fill="${color}" opacity="0.85"/>
          <polygon points="32,54 24,58 32,46" fill="${color}" opacity="0.8"/>
          <polygon points="32,54 40,58 32,46" fill="${color}" opacity="0.8"/>
          <ellipse cx="32" cy="31" rx="8" ry="22" fill="${color}" stroke="rgba(0,0,0,0.12)" stroke-width="2"/>
          <ellipse cx="32" cy="14" rx="4" ry="2.5" fill="#E0F2FE"/>
        </svg>
      `;
    default:
      return html`
        <svg viewBox="0 0 64 64" width="100%" height="100%">
          <circle cx="32" cy="32" r="26" fill="${color}"/>
        </svg>
      `;
  }
}

export class TcVorschuleDccs extends LitElement {
  static properties = {
    step: { type: String }, // 'wizard' | 'game' | 'celebration'
    selectedSet: { type: String },
    currentDimension: { type: String }, // 'color' | 'shape'
    score: { type: Number },
    round: { type: Number },
    activeCard: { state: true },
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
      transition: transform 0.1s;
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

    /* --- WIZARD STEP --- */
    .wizard-card {
      background: #fff;
      border-radius: 18px;
      padding: 12px 16px;
      box-shadow: 0 6px 20px rgba(78, 84, 200, 0.1);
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
      color: #4E54C8;
      margin: 0;
      font-weight: 900;
    }

    .wizard-desc {
      font-size: 0.82rem;
      color: #64748B;
      margin: 0;
    }

    .sets-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
      width: 100%;
    }

    .set-option {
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

    .set-option.active {
      border-color: #4E54C8;
      background: #EEF2FF;
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(78, 84, 200, 0.15);
    }

    .set-icon-pair {
      display: flex;
      gap: 6px;
      align-items: center;
      justify-content: center;
      height: 32px;
    }
    .set-icon-item {
      width: 28px;
      height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .set-name { font-weight: 800; font-size: 0.82rem; color: #1E293B; }
    .set-detail { font-size: 0.7rem; color: #64748B; }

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

    /* --- GAME STEP --- */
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

    .rule-banner {
      background: #4E54C8;
      color: #fff;
      padding: 5px 16px;
      border-radius: 999px;
      font-size: clamp(0.85rem, 2.3vw, 0.95rem);
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 3px 8px rgba(78, 84, 200, 0.25);
      cursor: pointer;
      transition: transform 0.1s;
    }
    .rule-banner:active { transform: scale(0.96); }

    .targets-row {
      display: flex;
      width: 100%;
      justify-content: space-between;
      gap: 12px;
      flex: 1;
      max-height: clamp(85px, 19vh, 125px);
      align-items: center;
    }

    .target-bin {
      flex: 1;
      height: 100%;
      max-height: clamp(80px, 19vh, 120px);
      background: #fff;
      border: 3px dashed #CBD5E1;
      border-radius: 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: transform 0.15s, border-color 0.2s, background 0.2s;
      padding: 6px 4px;
      box-sizing: border-box;
      position: relative;
    }
    .target-bin:hover, .target-bin:active {
      transform: scale(1.03);
    }

    .target-bin-icon {
      width: clamp(40px, 9vh, 52px);
      height: clamp(40px, 9vh, 52px);
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .target-bin-label {
      font-size: 0.78rem;
      margin-top: 3px;
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
    }
    .bin-article, .card-article {
      font-weight: 700;
      font-size: 0.72rem;
      color: #4E54C8;
      text-transform: lowercase;
    }
    .bin-noun, .card-noun {
      font-weight: 800;
      font-size: 0.78rem;
      color: #1E293B;
    }

    .stimulus-zone {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      flex: 1;
      min-height: 0;
    }

    .stimulus-card {
      width: clamp(92px, 20vh, 132px);
      height: clamp(92px, 20vh, 132px);
      background: #fff;
      border-radius: 18px;
      border: 3px solid #4E54C8;
      box-shadow: 0 6px 20px rgba(0,0,0,0.12);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: transform 0.15s;
      padding: 6px;
      box-sizing: border-box;
      gap: 2px;
      position: relative;
    }
    .stimulus-card:active { transform: scale(0.95); }

    .stimulus-card-icon {
      width: clamp(52px, 12vh, 72px);
      height: clamp(52px, 12vh, 72px);
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .stimulus-card-label {
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
    }
    .stimulus-card.shake {
      animation: shake 0.4s ease-in-out;
      border-color: #EF4444;
    }

    @keyframes shake {
      0%, 100% { transform: translateX(0); }
      20%, 60% { transform: translateX(-8px); }
      40%, 80% { transform: translateX(8px); }
    }

    /* Color indicators & Badges */
    .card-color-dot {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      position: absolute;
      top: 6px;
      right: 6px;
      box-shadow: 0 1px 4px rgba(0,0,0,0.25);
      border: 1px solid rgba(255,255,255,0.8);
    }

    .bin-color-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      position: absolute;
      top: 6px;
      right: 6px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.2);
    }

    /* Card & Bin color styling */
    .color-border-red {
      border-color: #EF4444 !important;
      background: #FFF5F5 !important;
    }
    .color-border-blue {
      border-color: #3B82F6 !important;
      background: #EFF6FF !important;
    }
    .color-border-green {
      border-color: #10B981 !important;
      background: #ECFDF5 !important;
    }
    .color-border-yellow {
      border-color: #F59E0B !important;
      background: #FFFBEB !important;
    }
    .color-border-brown {
      border-color: #8D5B4C !important;
      background: #FAF5F0 !important;
    }
    .color-border-cyan {
      border-color: #06B6D4 !important;
      background: #ECFEFF !important;
    }

    .progress-dots {
      display: flex;
      gap: 6px;
      margin-bottom: 4px;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #CBD5E1;
    }
    .dot.done { background: #2ED573; }

    /* Celebration Overlay */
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
    this.selectedSet = 'colors';
    this.currentDimension = 'color';
    this.score = 0;
    this.round = 0;
    this.totalRounds = 8;
    this.activeCard = null;
    this.feedback = '';
    this.locked = false;

    this._onLangChange = () => this.requestUpdate();

    this.sets = {
      colors: {
        nameDe: 'Kreis vs. Quadrat',
        nameEn: 'Circle vs. Square',
        descDe: 'Formen & Farben',
        descEn: 'Shapes & Colors',
        dim1NameDe: 'Farbe',
        dim1NameEn: 'Color',
        dim2NameDe: 'Form',
        dim2NameEn: 'Shape',
        shape1: 'circle',
        color1: 'red',
        shape2: 'square',
        color2: 'blue',
        bins: [
          {
            color: 'red',
            shape: 'circle',
            matchColor: 'red',
            matchShape: 'circle',
            deArt: 'der',
            deNoun: 'rote Kreis',
            enArt: 'the',
            enNoun: 'red circle'
          },
          {
            color: 'blue',
            shape: 'square',
            matchColor: 'blue',
            matchShape: 'square',
            deArt: 'das',
            deNoun: 'blaue Quadrat',
            enArt: 'the',
            enNoun: 'blue square'
          }
        ],
        deck: [
          { color: 'red', shape: 'circle', deArt: 'der', deNoun: 'rote Kreis', enArt: 'the', enNoun: 'red circle' },
          { color: 'blue', shape: 'square', deArt: 'das', deNoun: 'blaue Quadrat', enArt: 'the', enNoun: 'blue square' },
          { color: 'red', shape: 'square', deArt: 'das', deNoun: 'rote Quadrat', enArt: 'the', enNoun: 'red square' },
          { color: 'blue', shape: 'circle', deArt: 'der', deNoun: 'blaue Kreis', enArt: 'the', enNoun: 'blue circle' },
        ]
      },
      zelazo: {
        nameDe: 'Klassisch (Farbe & Form)',
        nameEn: 'Classic (Color & Shape)',
        descDe: 'Drache vs. Rakete',
        descEn: 'Dragon vs. Rocket',
        dim1NameDe: 'Farbe',
        dim1NameEn: 'Color',
        dim2NameDe: 'Form',
        dim2NameEn: 'Shape',
        shape1: 'dragon',
        color1: 'red',
        shape2: 'rocket',
        color2: 'blue',
        bins: [
          {
            color: 'red',
            shape: 'dragon',
            matchColor: 'red',
            matchShape: 'dragon',
            deArt: 'der',
            deNoun: 'rote Drache',
            enArt: 'the',
            enNoun: 'red dragon'
          },
          {
            color: 'blue',
            shape: 'rocket',
            matchColor: 'blue',
            matchShape: 'rocket',
            deArt: 'die',
            deNoun: 'blaue Rakete',
            enArt: 'the',
            enNoun: 'blue rocket'
          }
        ],
        deck: [
          { color: 'red', shape: 'dragon', deArt: 'der', deNoun: 'rote Drache', enArt: 'the', enNoun: 'red dragon' },
          { color: 'blue', shape: 'rocket', deArt: 'die', deNoun: 'blaue Rakete', enArt: 'the', enNoun: 'blue rocket' },
          { color: 'red', shape: 'rocket', deArt: 'die', deNoun: 'rote Rakete', enArt: 'the', enNoun: 'red rocket' },
          { color: 'blue', shape: 'dragon', deArt: 'der', deNoun: 'blaue Drache', enArt: 'the', enNoun: 'blue dragon' },
        ]
      },
      living: {
        nameDe: 'Hund vs. Auto',
        nameEn: 'Dog vs. Car',
        descDe: 'Tier vs. Fahrzeug',
        descEn: 'Animal vs. Vehicle',
        dim1NameDe: 'Farbe',
        dim1NameEn: 'Color',
        dim2NameDe: 'Form',
        dim2NameEn: 'Shape',
        shape1: 'dog',
        color1: 'brown',
        shape2: 'car',
        color2: 'yellow',
        bins: [
          {
            color: 'brown',
            shape: 'dog',
            matchColor: 'brown',
            matchShape: 'dog',
            deArt: 'der',
            deNoun: 'braune Hund',
            enArt: 'the',
            enNoun: 'brown dog'
          },
          {
            color: 'yellow',
            shape: 'car',
            matchColor: 'yellow',
            matchShape: 'car',
            deArt: 'das',
            deNoun: 'gelbe Auto',
            enArt: 'the',
            enNoun: 'yellow car'
          }
        ],
        deck: [
          { color: 'brown', shape: 'dog', deArt: 'der', deNoun: 'braune Hund', enArt: 'the', enNoun: 'brown dog' },
          { color: 'yellow', shape: 'car', deArt: 'das', deNoun: 'gelbe Auto', enArt: 'the', enNoun: 'yellow car' },
          { color: 'brown', shape: 'car', deArt: 'das', deNoun: 'braune Auto', enArt: 'the', enNoun: 'brown car' },
          { color: 'yellow', shape: 'dog', deArt: 'der', deNoun: 'gelbe Hund', enArt: 'the', enNoun: 'yellow dog' },
        ]
      },
      transport: {
        nameDe: 'Bus vs. Flugzeug',
        nameEn: 'Bus vs. Airplane',
        descDe: 'Boden vs. Luft',
        descEn: 'Ground vs. Air',
        dim1NameDe: 'Farbe',
        dim1NameEn: 'Color',
        dim2NameDe: 'Form',
        dim2NameEn: 'Shape',
        shape1: 'bus',
        color1: 'green',
        shape2: 'plane',
        color2: 'blue',
        bins: [
          {
            color: 'green',
            shape: 'bus',
            matchColor: 'green',
            matchShape: 'bus',
            deArt: 'der',
            deNoun: 'grüne Bus',
            enArt: 'the',
            enNoun: 'green bus'
          },
          {
            color: 'blue',
            shape: 'plane',
            matchColor: 'blue',
            matchShape: 'plane',
            deArt: 'das',
            deNoun: 'blaue Flugzeug',
            enArt: 'the',
            enNoun: 'blue airplane'
          }
        ],
        deck: [
          { color: 'green', shape: 'bus', deArt: 'der', deNoun: 'grüne Bus', enArt: 'the', enNoun: 'green bus' },
          { color: 'blue', shape: 'plane', deArt: 'das', deNoun: 'blaue Flugzeug', enArt: 'the', enNoun: 'blue airplane' },
          { color: 'green', shape: 'plane', deArt: 'das', deNoun: 'grüne Flugzeug', enArt: 'the', enNoun: 'green airplane' },
          { color: 'blue', shape: 'bus', deArt: 'der', deNoun: 'blaue Bus', enArt: 'the', enNoun: 'blue bus' },
        ]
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

  render() {
    return html`
      <header>
        <a href="/vorschule" class="brand">
          <span>←</span>
          <span>🦉 Vorschul-Held</span>
        </a>
        <div class="header-tools">
          <tc-voice-selector lang="de"></tc-voice-selector>
          <button class="btn-icon" @click="${this.toggleSound}" title="Ton an/aus">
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
          <div style="font-size: 2.5rem; line-height: 1;">🔄</div>
          <h1 class="wizard-title">
            ${isDe ? 'Regel-Wechsler (DCCS)' : 'Dimensional Card Sort (DCCS)'}
          </h1>
          <p class="wizard-desc">
            ${isDe
              ? 'Wähle ein Set für das Flexibilitäts-Training:'
              : 'Choose a card set for cognitive flexibility:'}
          </p>

          <div class="sets-grid">
            ${Object.keys(this.sets).map((key) => {
              const s = this.sets[key];
              return html`
                <div
                  class="set-option ${this.selectedSet === key ? 'active' : ''}"
                  @click="${() => this.selectSet(key)}"
                >
                  <div class="set-icon-pair">
                    <div class="set-icon-item">
                      ${renderDccsShapeIcon(s.shape1, s.color1)}
                    </div>
                    <div class="set-icon-item">
                      ${renderDccsShapeIcon(s.shape2, s.color2)}
                    </div>
                  </div>
                  <span class="set-name">${isDe ? s.nameDe : s.nameEn}</span>
                  <span class="set-detail">${isDe ? s.descDe : s.descEn}</span>
                </div>
              `;
            })}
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
    const setDef = this.sets[this.selectedSet];
    const dimName = this.currentDimension === 'color'
      ? (isDe ? setDef.dim1NameDe : setDef.dim1NameEn)
      : (isDe ? setDef.dim2NameDe : setDef.dim2NameEn);
    const ruleLabel = isDe ? `Sortiere nach ${dimName}!` : `Sort by ${dimName}!`;

    return html`
      <div class="screen">
        <div class="game-area">
          <div class="rule-banner" @click="${() => sound.speak(ruleLabel, isDe ? 'de' : 'en')}">
            <span>📢</span>
            <span>${ruleLabel}</span>
            <span style="font-size: 0.8rem; opacity: 0.8;">🔊</span>
          </div>

          <div class="targets-row">
            ${setDef.bins.map((bin, index) => html`
              <div
                class="target-bin color-border-${bin.color}"
                @click="${() => this.handleDrop(index)}"
              >
                <span class="bin-color-dot" style="background: ${COLOR_HEX[bin.color]};"></span>
                <div class="target-bin-icon">
                  ${renderDccsShapeIcon(bin.shape, bin.color)}
                </div>
                <div class="target-bin-label">
                  <span class="bin-article">${isDe ? bin.deArt : bin.enArt}</span>
                  <span class="bin-noun">${isDe ? bin.deNoun : bin.enNoun}</span>
                </div>
              </div>
            `)}
          </div>

          <div class="stimulus-zone">
            ${this.activeCard ? html`
              <div
                class="stimulus-card color-border-${this.activeCard.color} ${this.feedback === 'error' ? 'shake' : ''}"
                @click="${() => {
                  const cardPhrase = isDe
                    ? `${this.activeCard.deArt} ${this.activeCard.deNoun}`
                    : `${this.activeCard.enArt} ${this.activeCard.enNoun}`;
                  sound.speakDebounced(cardPhrase, isDe ? 'de' : 'en', 1000);
                }}"
                title="${isDe ? 'Tippe, um das Wort zu hören' : 'Tap to hear the name'}"
              >
                <span class="card-color-dot" style="background: ${COLOR_HEX[this.activeCard.color]};"></span>
                <div class="stimulus-card-icon">
                  ${renderDccsShapeIcon(this.activeCard.shape, this.activeCard.color)}
                </div>
                <div class="stimulus-card-label">
                  <span class="card-article">${isDe ? this.activeCard.deArt : this.activeCard.enArt}</span>
                  <span class="card-noun">${isDe ? this.activeCard.deNoun : this.activeCard.enNoun}</span>
                </div>
              </div>
            ` : ''}
          </div>

          <div class="progress-dots">
            ${Array.from({length: this.totalRounds}).map((_, i) => html`
              <div class="dot ${i < this.round ? 'done' : ''}"></div>
            `)}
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
          <div style="font-size: 3.5rem; margin-bottom: 8px;">🦉 ⭐ 🏆</div>
          <h2 style="color: #4E54C8; margin: 0 0 8px 0;">
            ${isDe ? 'Super gemacht!' : 'Awesome Job!'}
          </h2>
          <p style="color: #475569; font-weight: 800; margin-bottom: 20px;">
            ${isDe
              ? `Du hast alle ${this.totalRounds} Runden erfolgreich gelöst!`
              : `You successfully finished all ${this.totalRounds} rounds!`}
          </p>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button class="btn-start" @click="${() => this.step = 'wizard'}">
              ${isDe ? 'Anderes Set 🔄' : 'Other Set 🔄'}
            </button>
            <a href="/vorschule/stickers" style="text-decoration:none;">
              <button class="btn-start" style="background:#F59E0B; color:#fff;">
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

  selectSet(key) {
    this.selectedSet = key;
    sound.playClick();
  }

  toggleSound() {
    sound.muted = !sound.muted;
    this.requestUpdate();
  }

  startGame() {
    sound.playClick();
    this.step = 'game';
    this.round = 0;
    this.score = 0;
    this.locked = false;
    this.currentDimension = 'color';
    this.nextStimulus();

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const setDef = this.sets[this.selectedSet];
    const dimName = isDe ? setDef.dim1NameDe : setDef.dim1NameEn;
    const ruleText = isDe ? `Sortiere nach ${dimName}!` : `Sort by ${dimName}!`;
    setTimeout(() => sound.speak(ruleText, isDe ? 'de' : 'en'), 350);
  }

  nextStimulus() {
    if (this.round >= this.totalRounds) {
      sound.playSuccess();
      unlockSticker('dccs_genius');
      this.step = 'celebration';
      return;
    }

    const setDef = this.sets[this.selectedSet];
    const deck = setDef.deck;
    // Exclude previously active card to prevent repetitive cards
    const candidates = this.activeCard
      ? deck.filter((c) => !(c.color === this.activeCard.color && c.shape === this.activeCard.shape))
      : deck;
    this.activeCard = candidates[Math.floor(Math.random() * candidates.length)] || deck[0];

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const cardPhrase = isDe
      ? `${this.activeCard.deArt} ${this.activeCard.deNoun}`
      : `${this.activeCard.enArt} ${this.activeCard.enNoun}`;

    // Debounce check: if this word was previously spoken within 3 seconds, do not repeat
    sound.speakDebounced(cardPhrase, isDe ? 'de' : 'en', 3000);
  }

  handleDrop(binIndex) {
    if (!this.activeCard || this.locked) return;
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const setDef = this.sets[this.selectedSet];
    const bin = setDef.bins[binIndex];

    const matchesColor = bin.matchColor === this.activeCard.color;
    const matchesShape = bin.matchShape === this.activeCard.shape;

    const isCorrect = this.currentDimension === 'color' ? matchesColor : matchesShape;
    const cardPhrase = isDe
      ? `${this.activeCard.deArt} ${this.activeCard.deNoun}`
      : `${this.activeCard.enArt} ${this.activeCard.enNoun}`;

    if (isCorrect) {
      this.locked = true;
      sound.playPop();
      sound.speak(isDe ? `Richtig! ${cardPhrase}!` : `Correct! ${cardPhrase}!`, isDe ? 'de' : 'en');
      this.score++;
      this.round++;
      this.feedback = '';

      if (this.round === 4) {
        // Dimension switch (core DCCS mechanic)
        this.currentDimension = this.currentDimension === 'color' ? 'shape' : 'color';
        const newDimLabel = this.currentDimension === 'color'
          ? (isDe ? setDef.dim1NameDe : setDef.dim1NameEn)
          : (isDe ? setDef.dim2NameDe : setDef.dim2NameEn);
        setTimeout(() => {
          sound.playSuccess();
          sound.speak(
            isDe
              ? `Regel-Wechsel! Ab jetzt sortieren wir nach ${newDimLabel}!`
              : `Rule change! From now on, sort by ${newDimLabel}!`,
            isDe ? 'de' : 'en'
          );
        }, 900);
      }

      setTimeout(() => {
        this.locked = false;
        this.nextStimulus();
      }, 1200);
    } else {
      sound.playError();
      this.feedback = 'error';
      const curDimLabel = this.currentDimension === 'color'
        ? (isDe ? setDef.dim1NameDe : setDef.dim1NameEn)
        : (isDe ? setDef.dim2NameDe : setDef.dim2NameEn);
      sound.speak(
        isDe
          ? `Nicht ganz! Achte auf die Regel: Sortiere nach ${curDimLabel}!`
          : `Not quite! Remember the rule: Sort by ${curDimLabel}!`,
        isDe ? 'de' : 'en'
      );
      setTimeout(() => { this.feedback = ''; }, 600);
    }
  }
}

customElements.define('tc-vorschule-dccs', TcVorschuleDccs);
