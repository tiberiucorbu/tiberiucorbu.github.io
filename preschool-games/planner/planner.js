import {LitElement, html, css} from 'lit';
import '/components/voice-selector/voice-selector.js';
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';
import {audio} from '../audio.js';
import {STICKER_CATALOG, parentAwardSticker} from '../rewards.js';
import {kidsStore, DEFAULT_ROUTINE_CARDS} from '../kids-data-store.js';

const EMOJI_PALETTE = [
  '🪥', '👕', '🥣', '🎒', '👟', '🧥', '🧼', '🚰', '🛏️', '🧸',
  '🍲', '🍎', '🥛', '🚽', '🐾', '⚽', '🎨', '🚲', '🧩', '🌳',
  '🏊', '🎵', '📚', '📖', '🛁', '😴', '🧘', '🥪', '🧹', '🪴',
  '🧁', '🎈', '🍿', '🏖️', '🍦', '👵', '🧑‍🍳', '🖍️', '🧦', '👖'
];

export class TcKidsPlanner extends LitElement {
  static get properties() {
    return {
      viewMode: { type: String },
      selectedSlot: { type: String },
      parentActiveTab: { type: String },
      selectedCardSlot: { type: String },
      profile: { state: true },
      routineCards: { state: true },
      completedIds: { state: true },
      weekPlan: { state: true },
      pendingAwards: { state: true },
      activityLog: { state: true },
      activeArrangeCard: { state: true },
      arrangeSlots: { state: true },
      arrangePool: { state: true },
      arrangeFeedback: { state: true },
      editingCard: { state: true },
      showCardModal: { state: true },
      showStickerPickerModal: { state: true },
      showJsonModal: { state: true },
      jsonModalText: { state: true },
      jsonModalError: { state: true },
      copySuccessFeedback: { state: true },
    };
  }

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
      overflow: hidden;
      margin: 0;
      padding: 0;
      user-select: none;
      -webkit-user-select: none;
      touch-action: manipulation;
      font-family: 'Comic Sans MS', 'Chalkboard SE', 'Arial Rounded MT Bold', sans-serif;
      background: #F0F9FF;
      position: relative;
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 12px;
      background: #ffffff;
      border-bottom: 2px solid #BAE6FD;
      flex-shrink: 0;
      height: 48px;
      box-sizing: border-box;
      z-index: 200;
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      text-decoration: none;
      color: #0369A1;
      font-weight: 800;
      font-size: clamp(0.85rem, 2.5vw, 1.05rem);
    }

    .header-tools {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .btn-icon {
      height: 34px;
      min-width: 34px;
      padding: 0 8px;
      border-radius: 17px;
      border: 1px solid #BAE6FD;
      background: #fff;
      font-size: 0.95rem;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      cursor: pointer;
      font-weight: 700;
      color: #0369A1;
      transition: transform 0.1s;
    }
    .btn-icon:active { transform: scale(0.92); }

    .btn-parent {
      background: #FEF3C7;
      border-color: #F59E0B;
      color: #92400E;
    }

    /* Sub-header Controls Bar */
    .controls-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 12px;
      background: #E0F2FE;
      border-bottom: 1px solid #BAE6FD;
      flex-shrink: 0;
      gap: 8px;
    }

    .view-toggle {
      display: flex;
      background: #fff;
      border-radius: 14px;
      padding: 2px;
      border: 1px solid #BAE6FD;
      box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    }

    .toggle-btn {
      padding: 4px 10px;
      border-radius: 12px;
      border: none;
      background: transparent;
      font-family: inherit;
      font-weight: 800;
      font-size: clamp(0.72rem, 2vw, 0.82rem);
      color: #64748B;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .toggle-btn.active {
      background: #0284C7;
      color: #ffffff;
      box-shadow: 0 2px 6px rgba(2, 132, 199, 0.3);
    }

    .star-progress {
      display: flex;
      align-items: center;
      gap: 6px;
      background: #fff;
      padding: 4px 10px;
      border-radius: 14px;
      font-size: 0.82rem;
      font-weight: 800;
      color: #D97706;
      border: 1px solid #FDE68A;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }

    /* Slot Nav tabs for Day Periods */
    .slot-tabs {
      display: flex;
      padding: 6px 8px;
      gap: 6px;
      background: #fff;
      border-bottom: 2px solid #BAE6FD;
      flex-shrink: 0;
      overflow-x: auto;
      justify-content: safe center;
      box-shadow: 0 1px 4px rgba(0,0,0,0.04);
    }

    @media (max-width: 600px) {
      .slot-tabs {
        justify-content: flex-start;
      }
    }

    .slot-tab {
      padding: 6px 12px;
      border-radius: 12px;
      border: 1px solid #CBD5E1;
      background: #F8FAFC;
      font-family: inherit;
      font-size: 0.78rem;
      font-weight: 800;
      color: #475569;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
      transition: all 0.15s;
    }
    .slot-tab:hover {
      background: #E0F2FE;
      border-color: #38BDF8;
    }

    .slot-tab.active {
      background: #0284C7;
      border-color: #0284C7;
      color: #ffffff;
      box-shadow: 0 2px 8px rgba(2, 132, 199, 0.25);
    }

    /* Main Planner Stage */
    .planner-stage {
      flex: 1;
      display: flex;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 8px;
      min-height: 0;
      gap: 8px;
      box-sizing: border-box;
      -webkit-overflow-scrolling: touch;
      justify-content: center;
    }

    .planner-stage.show-all {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      overflow-y: auto;
      align-items: stretch;
      width: 100%;
    }

    /* Slot Column */
    .slot-column {
      flex: 1;
      width: 100%;
      max-width: 580px;
      background: #ffffff;
      border-radius: 16px;
      border: 2px solid #E2E8F0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 2px 8px rgba(0,0,0,0.04);
    }

    .planner-stage.show-all .slot-column {
      max-width: none;
    }

    .slot-header {
      padding: 8px 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px solid #F1F5F9;
      font-weight: 800;
      font-size: 0.88rem;
    }

    .header-morning   { background: #FEF3C7; color: #92400E; }
    .header-forenoon  { background: #E0F2FE; color: #0369A1; }
    .header-midday    { background: #FFEDD5; color: #9A3412; }
    .header-afternoon { background: #E0E7FF; color: #3730A3; }
    .header-evening   { background: #F3E8FF; color: #6B21A8; }

    .items-list {
      flex: 1;
      overflow-y: auto;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-height: 0;
    }

    /* Activity Card */
    .activity-card {
      background: #F8FAFC;
      border: 2px solid #E2E8F0;
      border-radius: 14px;
      padding: 6px 8px;
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      transition: all 0.18s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      position: relative;
    }

    .activity-card:hover {
      border-color: #0284C7;
      transform: translateY(-1px);
    }

    .activity-card.checked {
      background: #ECFDF5;
      border-color: #10B981;
      box-shadow: 0 2px 8px rgba(16, 185, 129, 0.2);
    }

    .activity-emoji {
      font-size: 1.8rem;
      width: 40px;
      height: 40px;
      border-radius: 10px;
      background: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      box-shadow: 0 1px 4px rgba(0,0,0,0.06);
    }

    .activity-info {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      gap: 2px;
    }

    .activity-title {
      font-weight: 800;
      font-size: 0.84rem;
      color: #1E293B;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .activity-card.checked .activity-title {
      text-decoration: line-through;
      color: #64748B;
    }

    .btn-arrange-steps {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #EDE9FE;
      color: #6D28D9;
      border: 1px solid #DDD6FE;
      border-radius: 8px;
      padding: 2px 6px;
      font-size: 0.68rem;
      font-weight: 800;
      cursor: pointer;
      width: fit-content;
      transition: transform 0.1s;
    }
    .btn-arrange-steps:hover {
      background: #DDD6FE;
      transform: scale(1.03);
    }

    .activity-check {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: 2px solid #CBD5E1;
      background: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.95rem;
      flex-shrink: 0;
      transition: all 0.2s;
    }

    .activity-card.checked .activity-check {
      background: #10B981;
      border-color: #059669;
      color: #fff;
      transform: scale(1.1);
    }

    /* Week View */
    .week-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
      width: 100%;
      height: 100%;
      overflow-y: auto;
      padding: 6px;
      box-sizing: border-box;
    }

    @media (min-width: 680px) {
      .week-grid {
        grid-template-columns: repeat(7, 1fr);
        overflow-y: hidden;
      }
    }

    .day-column {
      background: #fff;
      border-radius: 16px;
      border: 2px solid #E2E8F0;
      padding: 8px 6px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      box-shadow: 0 2px 6px rgba(0,0,0,0.04);
      gap: 6px;
    }

    .day-column.today {
      border-color: #0284C7;
      background: #F0F9FF;
      box-shadow: 0 4px 14px rgba(2, 132, 199, 0.2);
    }

    .today-pill {
      background: #0284C7;
      color: #fff;
      font-size: 0.65rem;
      font-weight: 800;
      padding: 2px 6px;
      border-radius: 10px;
      text-transform: uppercase;
    }

    .day-name { font-weight: 800; font-size: 0.9rem; color: #1E293B; }
    .day-avatar { font-size: 2rem; line-height: 1; }

    .day-event-box {
      margin-top: auto;
      width: 100%;
      background: #F8FAFC;
      border-radius: 12px;
      border: 1px dashed #CBD5E1;
      padding: 6px 4px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      cursor: pointer;
    }
    .day-event-box:hover { background: #E0F2FE; border-color: #0284C7; }
    .day-event-emoji { font-size: 1.6rem; }
    .day-event-label { font-size: 0.68rem; font-weight: 800; color: #334155; line-height: 1.15; }

    /* "Arrange in Order" Game View */
    .arrange-stage {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 12px;
      overflow-y: auto;
      min-height: 0;
      background: #FAF5FF;
      gap: 12px;
    }

    .arrange-banner {
      background: #fff;
      border: 3px solid #8B5CF6;
      border-radius: 18px;
      padding: 10px 16px;
      display: flex;
      align-items: center;
      gap: 12px;
      box-shadow: 0 4px 12px rgba(139, 92, 246, 0.15);
      width: 100%;
      max-width: 600px;
    }

    .arrange-slots-row {
      display: flex;
      gap: 10px;
      width: 100%;
      max-width: 650px;
      justify-content: center;
      flex-wrap: wrap;
    }

    .arrange-slot {
      flex: 1;
      min-width: 90px;
      max-width: 180px;
      height: 120px;
      border-radius: 16px;
      border: 2px dashed #C4B5FD;
      background: #fff;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 8px;
      position: relative;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0,0,0,0.04);
    }

    .arrange-slot.filled {
      border: 2px solid #8B5CF6;
      background: #F3E8FF;
    }

    .slot-badge-num {
      position: absolute;
      top: 6px;
      left: 6px;
      font-size: 0.75rem;
      font-weight: 900;
      color: #6D28D9;
      background: #EDE9FE;
      border-radius: 50%;
      width: 20px;
      height: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .arrange-pool-row {
      display: flex;
      gap: 10px;
      width: 100%;
      max-width: 650px;
      justify-content: center;
      flex-wrap: wrap;
      background: #fff;
      border: 2px solid #E2E8F0;
      border-radius: 18px;
      padding: 12px;
      min-height: 110px;
    }

    .step-card {
      background: #F8FAFC;
      border: 2px solid #CBD5E1;
      border-radius: 14px;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      cursor: pointer;
      width: 100px;
      height: 90px;
      box-shadow: 0 2px 6px rgba(0,0,0,0.06);
      transition: transform 0.15s;
    }
    .step-card:active { transform: scale(0.94); }
    .step-card-emoji { font-size: 1.8rem; line-height: 1; }
    .step-card-text { font-size: 0.68rem; font-weight: 800; color: #1E293B; line-height: 1.15; margin-top: 4px; }

    /* Parent Hub Area */
    .parent-stage {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow-y: auto;
      padding: 10px 14px;
      background: #FFFBEB;
      gap: 10px;
      min-height: 0;
    }

    .parent-nav-tabs {
      display: flex;
      gap: 6px;
      background: #FEF3C7;
      padding: 4px;
      border-radius: 14px;
      border: 1px solid #FDE68A;
      flex-shrink: 0;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }

    .parent-tab-btn {
      flex: 1;
      min-width: fit-content;
      padding: 6px 10px;
      border-radius: 10px;
      border: none;
      background: transparent;
      font-family: inherit;
      font-weight: 800;
      font-size: 0.78rem;
      color: #92400E;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      white-space: nowrap;
    }

    .parent-tab-btn.active {
      background: #D97706;
      color: #fff;
    }

    .parent-card-box {
      background: #fff;
      border-radius: 16px;
      border: 2px solid #FDE68A;
      padding: 12px 14px;
      box-shadow: 0 2px 8px rgba(217, 119, 6, 0.08);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .parent-section-title {
      font-weight: 800;
      font-size: 0.92rem;
      color: #92400E;
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0;
    }

    /* Modal / Popups */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.65);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 99999;
      padding: 16px;
      touch-action: manipulation;
    }

    .modal-card {
      background: #fff;
      border-radius: 24px;
      border: 4px solid #38BDF8;
      padding: 16px 18px;
      text-align: center;
      max-width: 580px;
      width: 95%;
      box-shadow: 0 16px 36px rgba(0,0,0,0.3);
      max-height: 88vh;
      display: flex;
      flex-direction: column;
      gap: 8px;
      overflow-y: auto;
      user-select: text;
      -webkit-user-select: text;
    }

    textarea, input {
      user-select: text !important;
      -webkit-user-select: text !important;
      touch-action: pan-y !important;
    }

    .btn-start {
      background: #0284C7;
      color: #fff;
      border: none;
      padding: 10px 22px;
      border-radius: 16px;
      font-family: inherit;
      font-weight: 800;
      font-size: 0.95rem;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(2, 132, 199, 0.3);
      transition: transform 0.1s;
    }
    .btn-start:active { transform: scale(0.95); }
  `;

  constructor() {
    super();
    this.viewMode = 'day'; // 'day' | 'week' | 'parent' | 'arrange'
    const curHour = new Date().getHours();
    if (curHour >= 6 && curHour < 9) {
      this.selectedSlot = 'morning';
    } else if (curHour >= 9 && curHour < 12) {
      this.selectedSlot = 'forenoon';
    } else if (curHour >= 12 && curHour < 14) {
      this.selectedSlot = 'midday';
    } else if (curHour >= 14 && curHour < 18) {
      this.selectedSlot = 'afternoon';
    } else {
      this.selectedSlot = 'evening';
    }

    this.parentActiveTab = 'rewards'; // 'rewards' | 'cards' | 'log'
    this.selectedCardSlot = 'morning';

    this.profile = kidsStore.getProfile();
    this.routineCards = kidsStore.getRoutineCards();
    this.completedIds = kidsStore.getCompletedToday();
    this.weekPlan = kidsStore.getWeekPlan();
    this.pendingAwards = kidsStore.getPendingAwards();
    this.activityLog = kidsStore.getActivityLog();

    // Arrange Game state
    this.activeArrangeCard = null;
    this.arrangeSlots = [];
    this.arrangePool = [];
    this.arrangeFeedback = '';

    // Card Editor state
    this.editingCard = null;
    this.showCardModal = false;
    this.showStickerPickerModal = false;
    this.showJsonModal = false;
    this.jsonModalText = '';
    this.jsonModalError = '';
    this.copySuccessFeedback = false;
    this._modalOpenedAt = 0;

    this._onLangChange = () => this.requestUpdate();
  }

  connectedCallback() {
    super.connectedCallback();
    this.refreshState();
    window.addEventListener('tc-voice-change', this._onLangChange);
    window.addEventListener('tc-language-change', this._onLangChange);
    window.addEventListener('tc-kids-routine-updated', () => this.refreshState());
    window.addEventListener('tc-kids-completed-changed', () => this.refreshState());
    window.addEventListener('tc-kids-profile-updated', () => this.refreshState());
    window.addEventListener('tc-kids-pending-award', () => this.refreshState());
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('tc-voice-change', this._onLangChange);
    window.removeEventListener('tc-language-change', this._onLangChange);
  }

  refreshState() {
    this.profile = kidsStore.getProfile();
    this.routineCards = kidsStore.getRoutineCards();
    this.completedIds = kidsStore.getCompletedToday();
    this.weekPlan = kidsStore.getWeekPlan();
    this.pendingAwards = kidsStore.getPendingAwards();
    this.activityLog = kidsStore.getActivityLog();
    this.requestUpdate();
  }

  performUpdate() {
    try {
      super.performUpdate();
    } catch (err) {
      console.error('[TcKidsPlanner performUpdate caught error]', err);
      this.isUpdatePending = false;
    }
  }

  setMode(mode) {
    this.viewMode = mode;
    audio.playClick();
    this.requestUpdate('viewMode');
    this.requestUpdate();
  }

  setSlot(slot) {
    this.selectedSlot = slot;
    audio.playClick();
    this.requestUpdate('selectedSlot');
    this.requestUpdate();
  }

  setParentTab(tab) {
    this.parentActiveTab = tab;
    audio.playClick();
    this.requestUpdate('parentActiveTab');
    this.requestUpdate();
  }

  // --- Parent Mode Access ---
  openParentMode() {
    this.parentActiveTab = 'rewards';
    this.setMode('parent');
  }

  // --- Kid Planner Checkoff ---
  toggleCard(card) {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const res = kidsStore.toggleCompleted(card.id);
    this.completedIds = res.completed;

    if (res.isNowCompleted) {
      audio.playSparkle();
      const phrase = isDe
        ? `${card.title}! Toll gemacht! ⭐`
        : `${card.enTitle || card.title}! Awesome! ⭐`;
      audio.speakDebounced(phrase, isDe ? 'de' : 'en', 1500);

      // Check if all active cards done today
      const activeCards = this.routineCards.filter(c => c.enabled !== false);
      if (activeCards.length > 0 && this.completedIds.length === activeCards.length) {
        audio.playFanfare();
        kidsStore.addPendingAward({
          badgeId: 'routine_master',
          name: isDe ? 'Alltags-Held' : 'Routine Hero',
          emoji: '🌟',
          desc: isDe ? 'Alle Tagesaufgaben gemeistert!' : 'Completed all daily routines!',
          source: 'planner'
        });
      }
    } else {
      audio.playPop();
    }
    this.requestUpdate();
  }

  // --- Subtasks "Arrange in Order" Game ---
  startArrangeGame(card, e) {
    if (e) e.stopPropagation();
    if (!card.tasks || card.tasks.length === 0) return;

    this.activeArrangeCard = card;
    this.arrangeSlots = new Array(card.tasks.length).fill(null);
    // Shuffle tasks
    this.arrangePool = [...card.tasks].sort(() => Math.random() - 0.5);
    this.arrangeFeedback = '';
    this.viewMode = 'arrange';
    audio.playClick();

    const isDe = (getAppLanguage() || 'de').startsWith('de');
    setTimeout(() => {
      audio.speak(
        isDe
          ? `Bringe die Schritte für ${card.title} in die richtige Reihenfolge!`
          : `Arrange the steps for ${card.enTitle || card.title} in the right order!`,
        isDe ? 'de' : 'en'
      );
    }, 300);
  }

  addStepToArrange(poolIdx) {
    const stepItem = this.arrangePool[poolIdx];
    if (!stepItem) return;
    const emptySlotIdx = this.arrangeSlots.findIndex(s => s === null);
    if (emptySlotIdx === -1) return;

    audio.playStickerPop();
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    audio.speakDebounced(isDe ? stepItem.title : (stepItem.enTitle || stepItem.title), isDe ? 'de' : 'en', 1200);

    const newSlots = [...this.arrangeSlots];
    newSlots[emptySlotIdx] = stepItem;
    const newPool = this.arrangePool.filter((_, i) => i !== poolIdx);

    this.arrangeSlots = newSlots;
    this.arrangePool = newPool;

    // If all filled, auto check
    if (newSlots.every(s => s !== null)) {
      setTimeout(() => this.checkArrangeOrder(), 350);
    } else {
      this.requestUpdate();
    }
  }

  removeStepFromArrange(slotIdx) {
    const stepItem = this.arrangeSlots[slotIdx];
    if (!stepItem) return;

    audio.playPop();
    const newSlots = [...this.arrangeSlots];
    newSlots[slotIdx] = null;
    this.arrangeSlots = newSlots;
    this.arrangePool = [...this.arrangePool, stepItem];
    this.arrangeFeedback = '';
    this.requestUpdate();
  }

  checkArrangeOrder() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const isCorrect = this.arrangeSlots.every((s, idx) => s && s.step === (idx + 1));

    if (isCorrect) {
      audio.playSuccess();
      audio.playFanfare();
      this.arrangeFeedback = 'success';

      // Complete card in planner
      if (!this.completedIds.includes(this.activeArrangeCard.id)) {
        kidsStore.toggleCompleted(this.activeArrangeCard.id);
      }
      kidsStore.logActivityEvent('arrange_won', this.activeArrangeCard.id, {
        title: this.activeArrangeCard.title + ' (Schritte geordnet)'
      });

      const praise = isDe
        ? `Perfekt! Du weißt genau, wie man ${this.activeArrangeCard.title} macht!`
        : `Perfect! You know exactly how to do ${this.activeArrangeCard.enTitle || this.activeArrangeCard.title}!`;
      audio.speak(praise, isDe ? 'de' : 'en');
      this.requestUpdate();
    } else {
      audio.playSkewch();
      this.arrangeFeedback = 'error';
      audio.speak(
        isDe ? 'Fast geschafft! Schau nochmal genau hin: Was macht man zuerst?' : 'Almost! Look closely: what happens first?',
        isDe ? 'de' : 'en'
      );
      setTimeout(() => {
        if (this.arrangeFeedback === 'error') this.arrangeFeedback = '';
        this.requestUpdate();
      }, 900);
    }
  }

  // --- Parent Card Management ---
  openCreateCardModal(slot = 'morning') {
    this._modalOpenedAt = Date.now();
    this.editingCard = {
      id: 'c-' + Date.now(),
      slot,
      emoji: '⭐',
      title: '',
      enTitle: '',
      article: 'Das',
      enArticle: 'The',
      enabled: true,
      tasks: [
        { step: 1, emoji: '1️⃣', title: 'Schritt 1', enTitle: 'Step 1' },
        { step: 2, emoji: '2️⃣', title: 'Schritt 2', enTitle: 'Step 2' },
        { step: 3, emoji: '3️⃣', title: 'Schritt 3', enTitle: 'Step 3' }
      ]
    };
    this.showCardModal = true;
    audio.playClick();
    this.requestUpdate();
  }

  openEditCardModal(card) {
    this._modalOpenedAt = Date.now();
    this.editingCard = JSON.parse(JSON.stringify(card));
    if (!this.editingCard.tasks) this.editingCard.tasks = [];
    this.showCardModal = true;
    audio.playClick();
    this.requestUpdate();
  }

  saveEditingCard() {
    if (!this.editingCard.title.trim()) {
      alert('Bitte gib der Karte einen Namen!');
      return;
    }
    let cards = [...this.routineCards];
    const idx = cards.findIndex(c => c.id === this.editingCard.id);
    if (idx >= 0) {
      cards[idx] = this.editingCard;
    } else {
      cards.push(this.editingCard);
    }
    kidsStore.saveRoutineCards(cards);
    this.routineCards = cards;
    this.showCardModal = false;
    audio.playSparkle();
    this.requestUpdate();
  }

  deleteCard(cardId) {
    if (confirm('Möchtest du diese Routine-Karte wirklich löschen?')) {
      const cards = this.routineCards.filter(c => c.id !== cardId);
      kidsStore.saveRoutineCards(cards);
      this.routineCards = cards;
      audio.playPop();
      this.requestUpdate();
    }
  }

  moveCard(cardId, direction) {
    const cards = [...this.routineCards];
    const idx = cards.findIndex(c => c.id === cardId);
    if (idx < 0) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= cards.length) return;

    const temp = cards[idx];
    cards[idx] = cards[targetIdx];
    cards[targetIdx] = temp;
    kidsStore.saveRoutineCards(cards);
    this.routineCards = cards;
    audio.playClick();
    this.requestUpdate();
  }

  restoreDefaultCards() {
    if (confirm('Möchtest du alle Karten auf die Standard-Vorschulroutinen zurücksetzen?')) {
      kidsStore.saveRoutineCards(DEFAULT_ROUTINE_CARDS);
      this.routineCards = [...DEFAULT_ROUTINE_CARDS];
      audio.playSparkle();
      this.requestUpdate();
    }
  }

  // --- Parent Export & Import ---
  refreshJsonModalText() {
    let data;
    try {
      data = kidsStore.exportFullData();
    } catch (e) {
      console.warn('[kidsStore.exportFullData fallback]', e);
      data = {
        version: 1,
        exportedAt: new Date().toISOString(),
        profile: this.profile || {},
        routineCards: this.routineCards || [],
        weekPlan: this.weekPlan || []
      };
    }
    this.jsonModalText = JSON.stringify(data, null, 2);
    this.jsonModalError = '';
    this.copySuccessFeedback = false;
  }

  openBackupTab() {
    audio.playClick();
    this.parentActiveTab = 'backup';
    this.refreshJsonModalText();
    this.requestUpdate();
  }

  openJsonModal() {
    audio.playClick();
    this._modalOpenedAt = Date.now();
    this.refreshJsonModalText();
    this.showJsonModal = true;
    this.requestUpdate('showJsonModal');
    this.requestUpdate();
  }

  exportToFile() {
    audio.playPop();
    this.parentActiveTab = 'backup';
    this.openJsonModal();
  }

  async shareData() {
    audio.playPop();
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    try {
      let data;
      try {
        data = kidsStore.exportFullData();
      } catch (e) {
        data = {
          version: 1,
          exportedAt: new Date().toISOString(),
          profile: this.profile || {},
          routineCards: this.routineCards || [],
          weekPlan: this.weekPlan || []
        };
      }
      const jsonStr = JSON.stringify(data, null, 2);
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `tagesplaner-routine-karten-${dateStr}.json`;
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });

      if (typeof navigator !== 'undefined' && navigator.share) {
        if (typeof File !== 'undefined' && navigator.canShare) {
          try {
            const file = new File([blob], filename, { type: 'application/json' });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({
                files: [file],
                title: isDe ? 'Tagesplaner Routine-Karten' : 'Routine Cards Backup',
                text: isDe ? 'Sicherung der Routine-Karten als JSON-Datei' : 'Routine cards backup as JSON'
              });
              audio.playSparkle();
              return;
            }
          } catch (fileErr) {
            console.warn('[File share fallback to text]', fileErr);
          }
        }
        await navigator.share({
          title: isDe ? 'Tagesplaner Routine-Karten' : 'Routine Cards Backup',
          text: jsonStr
        });
        audio.playSparkle();
      } else {
        this.openBackupTab();
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      console.warn('[Share fallback]', err);
      this.openBackupTab();
    }
  }

  triggerFileInput() {
    const input = this.renderRoot.querySelector('#json-file-input');
    if (input) {
      input.value = '';
      input.click();
    }
  }

  handleFileImport(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const content = evt.target.result;
        const res = kidsStore.importFullData(content);
        audio.playFanfare();
        alert(isDe
          ? `✓ Erfolgreich importiert!\n${res.cardCount} Routine-Karten wurden aktualisiert.`
          : `✓ Successfully imported!\n${res.cardCount} routine cards updated.`
        );
        this.showJsonModal = false;
        this.refreshState();
        this.refreshJsonModalText();
      } catch (err) {
        audio.playClick();
        if (this.showJsonModal || this.parentActiveTab === 'backup') {
          this.jsonModalError = err.message;
          this.requestUpdate();
        } else {
          alert(isDe ? `Fehler beim Importieren:\n${err.message}` : `Import error:\n${err.message}`);
        }
      }
    };
    reader.readAsText(file);
  }

  async copyJsonToClipboard(explicitText = null) {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const textToCopy = explicitText || this.jsonModalText || (kidsStore ? JSON.stringify(kidsStore.exportFullData(), null, 2) : '');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textarea = this.renderRoot.querySelector('#json-editor-textarea') || this.renderRoot.querySelector('#backup-tab-textarea');
        if (textarea) {
          textarea.focus();
          textarea.select();
          document.execCommand('copy');
        }
      }
      audio.playPop();
      this.copySuccessFeedback = true;
      this.requestUpdate();
      setTimeout(() => {
        this.copySuccessFeedback = false;
        this.requestUpdate();
      }, 2500);
    } catch (e) {
      this.jsonModalError = (isDe ? 'Kopieren fehlgeschlagen: ' : 'Copy failed: ') + e.message;
      this.requestUpdate();
    }
  }

  applyJsonModalImport(explicitText = null) {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const text = explicitText || this.jsonModalText;
    try {
      this.jsonModalError = '';
      const res = kidsStore.importFullData(text);
      audio.playFanfare();
      alert(isDe
        ? `✓ Import erfolgreich!\n${res.cardCount} Routine-Karten wurden aktualisiert.`
        : `✓ Import successful!\n${res.cardCount} routine cards updated.`
      );
      this.showJsonModal = false;
      this.refreshState();
      this.refreshJsonModalText();
    } catch (err) {
      audio.playClick();
      this.jsonModalError = err.message;
      this.requestUpdate();
    }
  }

  // --- Parent Subtask Builder helpers ---
  addSubtaskStep() {
    if (!this.editingCard.tasks) this.editingCard.tasks = [];
    const nextStepNum = this.editingCard.tasks.length + 1;
    this.editingCard.tasks.push({
      step: nextStepNum,
      emoji: '👉',
      title: `Schritt ${nextStepNum}`,
      enTitle: `Step ${nextStepNum}`
    });
    this.requestUpdate();
  }

  removeSubtaskStep(idx) {
    this.editingCard.tasks.splice(idx, 1);
    this.editingCard.tasks.forEach((t, i) => t.step = i + 1);
    this.requestUpdate();
  }

  // --- Parent Sticker Awarding ---
  handleParentAward(badgeId, awardId) {
    parentAwardSticker(badgeId);
    audio.playFanfare();
    if (awardId) kidsStore.dismissPendingAward(awardId);
    kidsStore.dismissPendingAward(badgeId);
    this.pendingAwards = kidsStore.getPendingAwards();
    this.requestUpdate();
  }

  awardCustomSticker(sticker) {
    parentAwardSticker(sticker.id);
    audio.playFanfare();
    this.showStickerPickerModal = false;
    alert(`Sticker ${sticker.emoji} "${sticker.deName}" wurde verliehen!`);
    this.requestUpdate();
  }

  render() {
    try {
      return this._renderApp();
    } catch (err) {
      console.error('[TcKidsPlanner render error]', err);
      const isDe = (getAppLanguage() || 'de').startsWith('de');
      return html`
        <div style="padding: 20px; margin: 16px; background: #fee2e2; border: 2px solid #ef4444; border-radius: 16px; color: #991b1b; font-family: inherit;">
          <h3 style="margin: 0 0 8px 0;">⚠️ ${isDe ? 'Anzeige-Fehler aufgetreten' : 'Render Error'}</h3>
          <p style="margin: 0 0 12px 0; font-size: 0.85rem;">${err && err.message ? err.message : String(err)}</p>
          <div style="display: flex; gap: 8px;">
            <button class="btn-start" style="padding: 6px 14px; font-size: 0.8rem;" @click="${() => this.refreshState()}">
              🔄 ${isDe ? 'Neu laden' : 'Reload'}
            </button>
            <button class="btn-start" style="background: #dc2626; padding: 6px 14px; font-size: 0.8rem;" @click="${() => { kidsStore.resetAll(); location.reload(); }}">
              🗑️ ${isDe ? 'Speicher zurücksetzen' : 'Reset Storage'}
            </button>
          </div>
        </div>
      `;
    }
  }

  _renderApp() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const isVorschule = window.location.pathname.includes('/vorschule');
    const profile = this.profile || { name: 'Mein Held', avatar: '🦁' };
    const routineCards = Array.isArray(this.routineCards) ? this.routineCards : [];
    const completedIds = Array.isArray(this.completedIds) ? this.completedIds : [];

    return html`
      <header>
        <a href="${isVorschule ? '/vorschule' : '/preschool-games'}" class="brand">
          <span>←</span>
          <span>${profile.avatar || '🦁'} ${profile.name || 'Planer'}</span>
        </a>

        <div class="header-tools">
          <button
            class="btn-icon btn-parent ${this.viewMode === 'parent' ? 'active' : ''}"
            @click="${() => this.setMode(this.viewMode === 'parent' ? 'day' : 'parent')}"
            title="${this.viewMode === 'parent' ? (isDe ? 'Zurück zum Tagesplan' : 'Back to Daily Plan') : (isDe ? 'Eltern-Bereich' : 'Parent Zone')}"
          >
            <span>⚙️</span>
            <span style="font-size: 0.78rem;">${this.viewMode === 'parent' ? (isDe ? 'Zum Plan' : 'To Plan') : (isDe ? 'Eltern' : 'Parent')}</span>
          </button>

          <tc-voice-selector lang="${isDe ? 'de' : 'en'}"></tc-voice-selector>
          <button class="btn-icon" @click="${() => { audio.muted = !audio.muted; this.requestUpdate(); }}">
            ${audio.muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      ${this.viewMode === 'arrange' ? this.renderArrangeGame() : html`
        <div class="controls-bar">
          <div class="view-toggle">
            <button
              class="toggle-btn ${this.viewMode === 'day' ? 'active' : ''}"
              @click="${() => this.setMode('day')}"
            >
              <span>☀️</span>
              <span>${isDe ? 'Mein Tag' : 'My Day'}</span>
            </button>
            <button
              class="toggle-btn ${this.viewMode === 'week' ? 'active' : ''}"
              @click="${() => this.setMode('week')}"
            >
              <span>📅</span>
              <span>${isDe ? 'Woche' : 'Week'}</span>
            </button>
            <button
              class="toggle-btn ${this.viewMode === 'parent' ? 'active' : ''}"
              style="${this.viewMode === 'parent' ? 'background:#D97706; color:#fff;' : ''}"
              @click="${() => this.setMode('parent')}"
            >
              <span>⚙️</span>
              <span>${isDe ? 'Eltern' : 'Parent'}</span>
            </button>
          </div>

          <div style="display: flex; gap: 6px; align-items: center;">
            <div class="star-progress" title="${isDe ? 'Erledigte Aufgaben' : 'Completed tasks'}">
              <span>⭐</span>
              <span>${completedIds.length} / ${routineCards.filter(c => c && c.enabled !== false).length}</span>
            </div>
            <button class="btn-icon" @click="${() => { kidsStore.resetToday(); audio.playPop(); this.refreshState(); }}" title="${isDe ? 'Neuer Tag' : 'Reset Day'}">
              <span>🌅</span>
            </button>
          </div>
        </div>

        ${this.viewMode === 'day' ? this.renderDayView() : ''}
        ${this.viewMode === 'week' ? this.renderWeekView() : ''}
        ${this.viewMode === 'parent' ? this.renderParentHub() : ''}
      `}

      ${this.showCardModal ? this.renderCardEditorModal() : ''}
      ${this.showStickerPickerModal ? this.renderStickerPickerModal() : ''}
      ${this.showJsonModal ? this.renderJsonModal() : ''}
      <input type="file" id="json-file-input" accept=".json,application/json" style="display:none" @change="${(e) => this.handleFileImport(e)}" />
    `;
  }

  // --- Day View (Kid Mode) ---
  renderDayView() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');

    return html`
      <div class="slot-tabs">
        <button
          class="slot-tab ${this.selectedSlot === 'all' ? 'active' : ''}"
          @click="${() => this.setSlot('all')}"
        >
          <span>🌟</span>
          <span>${isDe ? 'Alle' : 'All'}</span>
        </button>
        <button
          class="slot-tab ${this.selectedSlot === 'morning' ? 'active' : ''}"
          @click="${() => this.setSlot('morning')}"
        >
          <span>🌅</span>
          <span>${isDe ? 'Morgen' : 'Morning'}</span>
        </button>
        <button
          class="slot-tab ${this.selectedSlot === 'forenoon' ? 'active' : ''}"
          @click="${() => this.setSlot('forenoon')}"
        >
          <span>🏫</span>
          <span>${isDe ? 'Vormittag' : 'Forenoon'}</span>
        </button>
        <button
          class="slot-tab ${this.selectedSlot === 'midday' ? 'active' : ''}"
          @click="${() => this.setSlot('midday')}"
        >
          <span>☀️</span>
          <span>${isDe ? 'Mittag' : 'Midday'}</span>
        </button>
        <button
          class="slot-tab ${this.selectedSlot === 'afternoon' ? 'active' : ''}"
          @click="${() => this.setSlot('afternoon')}"
        >
          <span>🌤️</span>
          <span>${isDe ? 'Nachmittag' : 'Afternoon'}</span>
        </button>
        <button
          class="slot-tab ${this.selectedSlot === 'evening' ? 'active' : ''}"
          @click="${() => this.setSlot('evening')}"
        >
          <span>🌙</span>
          <span>${isDe ? 'Abend' : 'Evening'}</span>
        </button>
      </div>

      <div class="planner-stage ${this.selectedSlot === 'all' ? 'show-all' : 'single-slot'}">
        ${(this.selectedSlot === 'all' || this.selectedSlot === 'morning') ? this.renderSlotColumn('morning', '🌅', isDe ? 'Morgen' : 'Morning', 'header-morning') : ''}
        ${(this.selectedSlot === 'all' || this.selectedSlot === 'forenoon') ? this.renderSlotColumn('forenoon', '🏫', isDe ? 'Vormittag' : 'Forenoon', 'header-forenoon') : ''}
        ${(this.selectedSlot === 'all' || this.selectedSlot === 'midday') ? this.renderSlotColumn('midday', '☀️', isDe ? 'Mittag' : 'Midday', 'header-midday') : ''}
        ${(this.selectedSlot === 'all' || this.selectedSlot === 'afternoon') ? this.renderSlotColumn('afternoon', '🌤️', isDe ? 'Nachmittag' : 'Afternoon', 'header-afternoon') : ''}
        ${(this.selectedSlot === 'all' || this.selectedSlot === 'evening') ? this.renderSlotColumn('evening', '🌙', isDe ? 'Abend' : 'Evening', 'header-evening') : ''}
      </div>
    `;
  }

  renderSlotColumn(slotKey, icon, title, headerClass) {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const routineCards = Array.isArray(this.routineCards) ? this.routineCards : [];
    const completedIds = Array.isArray(this.completedIds) ? this.completedIds : [];
    const items = routineCards.filter(a => a && a.slot === slotKey && a.enabled !== false);

    return html`
      <div class="slot-column">
        <div class="slot-header ${headerClass}">
          <span style="display: flex; align-items: center; gap: 6px;">
            <span style="font-size: 1.2rem;">${icon}</span>
            <span>${title}</span>
          </span>
          <span style="font-size: 0.76rem; opacity: 0.85;">
            ${items.filter(c => c && completedIds.includes(c.id)).length} / ${items.length}
          </span>
        </div>

        <div class="items-list">
          ${items.map(card => {
            const isChecked = completedIds.includes(card.id);
            const hasTasks = card.tasks && card.tasks.length > 0;
            return html`
              <div
                class="activity-card ${isChecked ? 'checked' : ''}"
                @click="${() => this.toggleCard(card)}"
              >
                <span class="activity-emoji">${card.emoji}</span>
                <div class="activity-info">
                  <span class="activity-title">${isDe ? card.title : (card.enTitle || card.title)}</span>
                  ${hasTasks ? html`
                    <button
                      class="btn-arrange-steps"
                      @click="${(e) => this.startArrangeGame(card, e)}"
                      title="Schritte in die richtige Reihenfolge bringen"
                    >
                      <span>🧩</span>
                      <span>${isDe ? `Schritte (${card.tasks.length})` : `Order (${card.tasks.length})`}</span>
                    </button>
                  ` : ''}
                </div>

                <button
                  class="btn-icon"
                  style="border: none; background: transparent; height: 26px; min-width: 26px; padding: 0; font-size: 0.85rem;"
                  @click="${(e) => {
                    e.stopPropagation();
                    const phrase = isDe ? `${card.article || 'Das'} ${card.title}` : `${card.enArticle || 'The'} ${card.enTitle || card.title}`;
                    audio.speak(phrase, isDe ? 'de' : 'en');
                  }}"
                  title="Vorlesen"
                >
                  🔊
                </button>

                <div class="activity-check">
                  ${isChecked ? '✓' : ''}
                </div>
              </div>
            `;
          })}
        </div>
      </div>
    `;
  }

  // --- "Arrange in Order" Subtasks Game View ---
  renderArrangeGame() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const card = this.activeArrangeCard;
    if (!card) return '';

    return html`
      <div class="arrange-stage">
        <div class="arrange-banner">
          <span style="font-size: 2.6rem;">${card.emoji}</span>
          <div style="flex:1;">
            <div style="font-size:0.75rem; color:#7C3AED; font-weight:800; text-transform:uppercase;">
              ${isDe ? 'Schritte in Reihenfolge bringen' : 'Arrange Steps in Order'}
            </div>
            <div style="font-size:1.15rem; font-weight:800; color:#1E1B4B;">
              ${isDe ? card.title : (card.enTitle || card.title)}
            </div>
          </div>
          <button
            class="btn-icon"
            style="background:#EDE9FE; border-color:#DDD6FE;"
            @click="${() => this.setMode('day')}"
          >
            ←
          </button>
        </div>

        <div style="text-align: center; font-weight: 800; color: #4B5563; font-size: 0.9rem;">
          ${isDe ? '1. Was macht man zuerst? Tippe auf die Kärtchen unten:' : '1. What happens first? Tap cards below:'}
        </div>

        <!-- Target sequential slots -->
        <div class="arrange-slots-row">
          ${(this.arrangeSlots || []).map((item, idx) => html`
            <div
              class="arrange-slot ${item ? 'filled' : ''}"
              @click="${() => this.removeStepFromArrange(idx)}"
            >
              <div class="slot-badge-num">${idx + 1}</div>
              ${item ? html`
                <span style="font-size: 2.2rem; line-height: 1;">${item.emoji}</span>
                <span style="font-size: 0.72rem; font-weight: 800; color: #4C1D95; margin-top: 4px; text-align: center;">
                  ${isDe ? item.title : (item.enTitle || item.title)}
                </span>
                <span style="font-size: 0.65rem; color: #7C3AED; margin-top: 2px;">(Tippen zum Entfernen)</span>
              ` : html`
                <span style="color: #9CA3AF; font-size: 0.8rem; font-weight: 700;">
                  ${isDe ? `Schritt ${idx + 1}` : `Step ${idx + 1}`}
                </span>
              `}
            </div>
          `)}
        </div>

        <div style="font-weight: 800; font-size: 0.85rem; color: #6D28D9;">
          ${isDe ? 'Verfügbare Schritte zum Einsetzen:' : 'Available steps:'}
        </div>

        <!-- Pool of remaining steps -->
        <div class="arrange-pool-row">
          ${(this.arrangePool || []).map((stepItem, idx) => html`
            <div class="step-card" @click="${() => this.addStepToArrange(idx)}">
              <span class="step-card-emoji">${stepItem.emoji}</span>
              <span class="step-card-text">${isDe ? stepItem.title : (stepItem.enTitle || stepItem.title)}</span>
            </div>
          `)}
          ${(!this.arrangePool || this.arrangePool.length === 0) ? html`
            <div style="display:flex; align-items:center; color:#10B981; font-weight:800; font-size:0.9rem;">
              ${this.arrangeFeedback === 'success' ? '🎉 Alle Schritte perfekt angeordnet!' : 'Prüfe Reihenfolge...'}
            </div>
          ` : ''}
        </div>

        <div style="display: flex; gap: 10px;">
          ${this.arrangeFeedback === 'success' ? html`
            <button
              class="btn-start"
              style="background: #10B981;"
              @click="${() => this.setMode('day')}"
            >
              ${isDe ? 'Fertig! Zurück zum Plan ⭐' : 'Done! Back to Plan ⭐'}
            </button>
          ` : html`
            <button
              class="btn-start"
              @click="${() => this.checkArrangeOrder()}"
              ?disabled="${(this.arrangeSlots || []).some(s => s === null)}"
            >
              ${isDe ? 'Reihenfolge prüfen ✨' : 'Check Order ✨'}
            </button>
          `}
        </div>
      </div>
    `;
  }

  // --- Week View ---
  renderWeekView() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const todayIndex = new Date().getDay();
    const weekPlan = Array.isArray(this.weekPlan) ? this.weekPlan : [];

    return html`
      <div class="planner-stage" style="display: block;">
        <div class="week-grid">
          ${weekPlan.map(day => {
            const isToday = day && day.dayIndex === todayIndex;
            return html`
              <div class="day-column ${isToday ? 'today' : ''}">
                ${isToday ? html`<span class="today-pill">${isDe ? 'Heute' : 'Today'}</span>` : ''}
                <span class="day-name">${isDe ? day.deDay : day.enDay}</span>
                <span class="day-avatar">${day.animal}</span>

                <div class="day-event-box">
                  <span class="day-event-emoji">${day.emoji}</span>
                  <span class="day-event-label">${isDe ? day.deEvent : day.enEvent}</span>
                </div>
              </div>
            `;
          })}
        </div>
      </div>
    `;
  }

  // --- Parent Hub Area ---
  renderParentHub() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const pendingAwards = Array.isArray(this.pendingAwards) ? this.pendingAwards : [];

    return html`
      <div class="parent-stage">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
          <button
            class="btn-icon"
            style="background: #FEF3C7; border: 2px solid #FDE68A; padding: 6px 14px; border-radius: 12px; font-weight: 800; font-size: 0.85rem; color: #92400E; display: flex; align-items: center; gap: 6px; cursor: pointer;"
            @click="${() => this.setMode('day')}"
          >
            ← ${isDe ? 'Zurück zum Tagesplan' : 'Back to Daily Plan'}
          </button>
          <span style="font-weight: 900; font-size: 0.95rem; color: #92400E;">⚙️ ${isDe ? 'Eltern-Bereich' : 'Parent Hub'}</span>
        </div>

        <div class="parent-nav-tabs">
          <button
            class="parent-tab-btn ${this.parentActiveTab === 'rewards' ? 'active' : ''}"
            @click="${() => this.setParentTab('rewards')}"
          >
            <span>⭐</span>
            <span>${isDe ? 'Belohnungen' : 'Rewards'} (${pendingAwards.length})</span>
          </button>

          <button
            class="parent-tab-btn ${this.parentActiveTab === 'cards' ? 'active' : ''}"
            @click="${() => this.setParentTab('cards')}"
          >
            <span>📝</span>
            <span>${isDe ? 'Karten & Schritte' : 'Cards & Steps'}</span>
          </button>

          <button
            class="parent-tab-btn ${this.parentActiveTab === 'backup' ? 'active' : ''}"
            @click="${() => this.openBackupTab()}"
          >
            <span>💾</span>
            <span>${isDe ? 'Backup & JSON' : 'Backup & JSON'}</span>
          </button>

          <button
            class="parent-tab-btn ${this.parentActiveTab === 'log' ? 'active' : ''}"
            @click="${() => this.setParentTab('log')}"
          >
            <span>📜</span>
            <span>${isDe ? 'Protokoll' : 'History'}</span>
          </button>
        </div>

        ${this.parentActiveTab === 'rewards' ? this.renderParentRewardsTab() : ''}
        ${this.parentActiveTab === 'cards' ? this.renderParentCardsTab() : ''}
        ${this.parentActiveTab === 'backup' ? this.renderParentBackupTab() : ''}
        ${this.parentActiveTab === 'log' ? this.renderParentLogTab() : ''}
      </div>
    `;
  }

  renderParentRewardsTab() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const profile = this.profile || { name: 'Mein Held', avatar: '🦁' };
    const pendingAwards = Array.isArray(this.pendingAwards) ? this.pendingAwards : [];

    return html`
      <div class="parent-card-box">
        <h3 class="parent-section-title">
          <span>👶</span>
          <span>${isDe ? 'Kinder-Profil' : 'Child Profile'}</span>
        </h3>
        <div style="display:flex; gap:10px; align-items:center;">
          <input
            type="text"
            .value="${profile.name || ''}"
            @change="${(e) => kidsStore.saveProfile({ name: e.target.value })}"
            placeholder="Name des Kindes"
            style="flex:1; padding:8px 12px; border-radius:10px; border:1px solid #CBD5E1; font-family:inherit; font-weight:800;"
          />
          <button
            class="btn-icon"
            style="font-size: 1.5rem;"
            @click="${() => {
              const avatars = ['🦁', '🦄', '🚀', '🐼', '🦖', '🎈', '👑', '🦸', '🐱', '🐶'];
              const curIdx = avatars.indexOf(profile.avatar);
              const next = avatars[(curIdx + 1) % avatars.length];
              kidsStore.saveProfile({ avatar: next });
            }}"
            title="Avatar ändern"
          >
            ${profile.avatar || '🦁'}
          </button>
        </div>
      </div>

      <div class="parent-card-box">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <h3 class="parent-section-title">
            <span>🎁</span>
            <span>${isDe ? 'Ausstehende Belohnungen zur Verleihung' : 'Pending Awards'} (${pendingAwards.length})</span>
          </h3>
          <button
            class="btn-icon"
            style="background:#D97706; color:#fff; border:none; padding:4px 10px; border-radius:10px; font-size:0.75rem; font-weight:800;"
            @click="${() => { this.showStickerPickerModal = true; audio.playClick(); this.requestUpdate(); }}"
          >
            + Beliebigen Sticker schenken
          </button>
        </div>

        ${pendingAwards.length === 0 ? html`
          <p style="color:#64748B; font-size:0.85rem; margin:4px 0;">
            ${isDe ? 'Aktuell keine offenen Belohnungen. Das Kind sammelt fleißig Sterne im Alltag!' : 'No pending awards. Great job!'}
          </p>
        ` : html`
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${pendingAwards.map(award => html`
              <div style="display:flex; align-items:center; justify-content:space-between; background:#FEF3C7; padding:8px 12px; border-radius:12px; border:1px solid #FDE68A;">
                <div style="display:flex; align-items:center; gap:8px;">
                  <span style="font-size:1.8rem;">${award.emoji || '⭐'}</span>
                  <div>
                    <div style="font-weight:800; font-size:0.88rem; color:#92400E;">${award.name}</div>
                    <div style="font-size:0.72rem; color:#B45309;">${award.desc} (${award.timeStr || ''})</div>
                  </div>
                </div>
                <button
                  class="btn-start"
                  style="background:#D97706; padding:6px 12px; font-size:0.8rem;"
                  @click="${() => this.handleParentAward(award.badgeId, award.id)}"
                >
                  ⭐ Jetzt verleihen!
                </button>
              </div>
            `)}
          </div>
        `}
      </div>
    `;
  }

  renderParentCardsTab() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const routineCards = Array.isArray(this.routineCards) ? this.routineCards : [];
    const slotCards = routineCards.filter(c => c && c.slot === (this.selectedCardSlot || 'morning'));
    const jsonStr = this.jsonModalText || (kidsStore ? JSON.stringify(kidsStore.exportFullData(), null, 2) : '');
    const encodedData = 'data:application/json;charset=utf-8,' + encodeURIComponent(jsonStr);
    const dateStr = new Date().toISOString().split('T')[0];
    const filename = `tagesplaner-routine-karten-${dateStr}.json`;

    return html`
      <div class="parent-card-box">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <h3 class="parent-section-title">
            <span>📝</span>
            <span>${isDe ? 'Routine-Karten bearbeiten' : 'Edit Routine Cards'}</span>
          </h3>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button
              class="btn-icon"
              style="background:#0284C7; color:#fff; border:none; padding:4px 10px; border-radius:10px; font-size:0.75rem; font-weight:800;"
              @click="${() => this.openCreateCardModal(this.selectedCardSlot || 'morning')}"
            >
              ➕ ${isDe ? 'Neue Karte' : 'New Card'}
            </button>
            <a
              class="btn-icon"
              style="background:#059669; color:#fff; text-decoration:none; padding:4px 10px; border-radius:10px; font-size:0.75rem; font-weight:800; display:inline-flex; align-items:center; gap:4px;"
              href="${encodedData}"
              download="${filename}"
              @click="${() => audio.playSparkle()}"
              title="${isDe ? 'Routine-Karten als JSON-Datei herunterladen' : 'Download routine cards as JSON file'}"
            >
              📥 ${isDe ? 'Download' : 'Download'}
            </a>
            ${typeof navigator !== 'undefined' && navigator.share ? html`
              <button
                class="btn-icon"
                style="background:#0D9488; color:#fff; border:none; padding:4px 8px; border-radius:10px; font-size:0.75rem; font-weight:800;"
                @click="${() => this.shareData()}"
                title="${isDe ? 'Über Android-Menü teilen oder speichern' : 'Share or save via system'}"
              >
                📲 ${isDe ? 'Teilen' : 'Share'}
              </button>
            ` : ''}
            <button
              class="btn-icon"
              style="background:#D97706; color:#fff; border:none; padding:4px 10px; border-radius:10px; font-size:0.75rem; font-weight:800;"
              @click="${() => this.triggerFileInput()}"
              title="${isDe ? 'JSON-Datei importieren' : 'Import JSON file'}"
            >
              📂 ${isDe ? 'Import' : 'Import'}
            </button>
            <button
              class="btn-icon"
              style="background:#6366F1; color:#fff; border:none; padding:4px 8px; border-radius:10px; font-size:0.75rem; font-weight:800;"
              @click="${() => this.openBackupTab()}"
              title="${isDe ? 'JSON im Editor anzeigen oder einfügen' : 'View or edit JSON'}"
            >
              📋 ${isDe ? 'JSON' : 'JSON'}
            </button>
            <button
              class="btn-icon"
              style="font-size:0.75rem; padding:4px 8px;"
              @click="${() => this.restoreDefaultCards()}"
              title="${isDe ? 'Standard wiederherstellen' : 'Restore default cards'}"
            >
              🔄 Reset
            </button>
          </div>
        </div>

        <div style="display:flex; gap:6px; margin-bottom:8px; overflow-x:auto; padding:2px 0;">
          ${[
            { id: 'morning', label: isDe ? 'Morgen' : 'Morning', icon: '🌅' },
            { id: 'forenoon', label: isDe ? 'Vormittag' : 'Forenoon', icon: '🏫' },
            { id: 'midday', label: isDe ? 'Mittag' : 'Midday', icon: '☀️' },
            { id: 'afternoon', label: isDe ? 'Nachmittag' : 'Afternoon', icon: '🌤️' },
            { id: 'evening', label: isDe ? 'Abend' : 'Evening', icon: '🌙' }
          ].map(s => html`
            <button
              class="slot-tab ${this.selectedCardSlot === s.id ? 'active' : ''}"
              @click="${() => { this.selectedCardSlot = s.id; audio.playClick(); this.requestUpdate(); }}"
            >
              <span>${s.icon}</span>
              <span>${s.label}</span>
            </button>
          `)}
        </div>

        <div style="display:flex; flex-direction:column; gap:6px;">
          ${slotCards.map(card => html`
            <div style="display:flex; align-items:center; justify-content:space-between; background:#F8FAFC; border:1px solid #E2E8F0; padding:6px 10px; border-radius:12px;">
              <div style="display:flex; align-items:center; gap:8px;">
                <span style="font-size:1.6rem;">${card.emoji}</span>
                <div>
                  <div style="font-weight:800; font-size:0.85rem; color:#1E293B;">${card.title}</div>
                  <div style="font-size:0.7rem; color:#64748B;">
                    ${card.tasks && card.tasks.length > 0 ? `🧩 ${card.tasks.length} Schritte konfiguriert` : 'Keine Einzelschritte'}
                  </div>
                </div>
              </div>

              <div style="display:flex; gap:4px; align-items:center;">
                <button class="btn-icon" style="height:28px; min-width:28px; font-size:0.75rem;" @click="${() => this.moveCard(card.id, -1)}">▲</button>
                <button class="btn-icon" style="height:28px; min-width:28px; font-size:0.75rem;" @click="${() => this.moveCard(card.id, 1)}">▼</button>
                <button class="btn-icon" style="height:28px; min-width:28px; font-size:0.8rem;" @click="${() => this.openEditCardModal(card)}" title="Bearbeiten">✏️</button>
                <button class="btn-icon" style="height:28px; min-width:28px; font-size:0.8rem; color:#DC2626;" @click="${() => this.deleteCard(card.id)}" title="Löschen">🗑️</button>
              </div>
            </div>
          `)}
        </div>

        <!-- Backup & External Edit Banner -->
        <div style="background:#F0FDF4; border:1px solid #BBF7D0; border-radius:12px; padding:10px 12px; margin-top:8px; font-size:0.78rem; color:#166534; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:1.4rem;">💾</span>
            <div>
              <strong style="color:#14532D;">${isDe ? 'Außerhalb bearbeiten & Datensicherung' : 'Edit Outside & Backup'}</strong>
              <div style="color:#166534; font-size:0.72rem; margin-top:2px;">
                ${isDe
                  ? 'Karten als JSON exportieren, im Text-Editor bearbeiten und wieder importieren.'
                  : 'Export cards as JSON, edit in your preferred editor, and import back.'}
              </div>
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <a
              class="btn-icon"
              style="background:#059669; color:#fff; text-decoration:none; padding:5px 10px; border-radius:8px; font-size:0.74rem; font-weight:800; display:inline-flex; align-items:center; gap:4px;"
              href="${encodedData}"
              download="${filename}"
              @click="${() => audio.playSparkle()}"
            >
              <span>📥</span>
              <span>${isDe ? 'Datei herunterladen' : 'Download File'}</span>
            </a>
            ${typeof navigator !== 'undefined' && navigator.share ? html`
              <button
                class="btn-icon"
                style="background:#0D9488; color:#fff; border:none; padding:5px 10px; border-radius:8px; font-size:0.74rem; font-weight:800; display:flex; align-items:center; gap:4px;"
                @click="${() => this.shareData()}"
              >
                <span>📲</span>
                <span>${isDe ? 'Teilen' : 'Share'}</span>
              </button>
            ` : ''}
            <button
              class="btn-icon"
              style="background:#D97706; color:#fff; border:none; padding:5px 10px; border-radius:8px; font-size:0.74rem; font-weight:800; display:flex; align-items:center; gap:4px;"
              @click="${() => this.triggerFileInput()}"
            >
              <span>📂</span>
              <span>${isDe ? 'Datei laden' : 'Upload File'}</span>
            </button>
            <button
              class="btn-icon"
              style="background:#6366F1; color:#fff; border:none; padding:5px 10px; border-radius:8px; font-size:0.74rem; font-weight:800; display:flex; align-items:center; gap:4px;"
              @click="${() => this.openBackupTab()}"
            >
              <span>📋</span>
              <span>${isDe ? 'JSON Text-Editor' : 'JSON Text Editor'}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  renderParentBackupTab() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const jsonStr = this.jsonModalText || (kidsStore ? JSON.stringify(kidsStore.exportFullData(), null, 2) : '');
    const encodedData = 'data:application/json;charset=utf-8,' + encodeURIComponent(jsonStr);
    const dateStr = new Date().toISOString().split('T')[0];
    const filename = `tagesplaner-routine-karten-${dateStr}.json`;

    return html`
      <div class="parent-card-box">
        <h3 class="parent-section-title">
          <span>💾</span>
          <span>${isDe ? 'Datensicherung & Externer JSON-Editor' : 'Backup & JSON External Editor'}</span>
        </h3>

        <p style="font-size: 0.8rem; color: #475569; margin: 2px 0 8px 0; line-height: 1.4;">
          ${isDe
            ? 'Hier kannst du alle Routine-Karten, Einzelschritte und Einstellungen sichern, auf dein Gerät herunterladen, per Messenger/Drive teilen oder direkt im Textfeld bearbeiten.'
            : 'Backup, download, share via Messenger/Drive, or directly edit your routine cards and steps as JSON.'}
        </p>

        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px;">
          <!-- 1. Direct Anchor Download: Never blocked by Chrome Android -->
          <a
            class="btn-icon"
            style="background: #059669; color: #fff; text-decoration: none; padding: 6px 14px; border-radius: 10px; font-size: 0.8rem; font-weight: 800; display: inline-flex; align-items: center; gap: 6px;"
            href="${encodedData}"
            download="${filename}"
            @click="${() => audio.playSparkle()}"
            title="${isDe ? 'Als JSON-Datei auf dieses Gerät herunterladen' : 'Download JSON file directly'}"
          >
            <span>📥</span>
            <span>${isDe ? 'JSON herunterladen' : 'Download JSON'}</span>
          </a>

          <!-- 2. Web Share API -->
          ${typeof navigator !== 'undefined' && navigator.share ? html`
            <button
              class="btn-icon"
              style="background: #0D9488; color: #fff; border: none; padding: 6px 14px; border-radius: 10px; font-size: 0.8rem; font-weight: 800; display: flex; align-items: center; gap: 6px;"
              @click="${() => this.shareData()}"
              title="${isDe ? 'Über Android-Menü teilen oder in Google Drive / Downloads speichern' : 'Share or save via Android system'}"
            >
              <span>📲</span>
              <span>${isDe ? 'Teilen / Auf Gerät speichern' : 'Share / Save'}</span>
            </button>
          ` : ''}

          <!-- 3. Copy to Clipboard -->
          <button
            class="btn-icon"
            style="background: ${this.copySuccessFeedback ? '#10B981' : '#6366F1'}; color: #fff; border: none; padding: 6px 14px; border-radius: 10px; font-size: 0.8rem; font-weight: 800; display: flex; align-items: center; gap: 6px;"
            @click="${() => this.copyJsonToClipboard()}"
            title="${isDe ? 'In Zwischenablage kopieren' : 'Copy to clipboard'}"
          >
            <span>${this.copySuccessFeedback ? '✓' : '📋'}</span>
            <span>${this.copySuccessFeedback ? (isDe ? 'Kopiert!' : 'Copied!') : (isDe ? 'In Zwischenablage kopieren' : 'Copy to Clipboard')}</span>
          </button>

          <!-- 4. Upload File -->
          <button
            class="btn-icon"
            style="background: #D97706; color: #fff; border: none; padding: 6px 14px; border-radius: 10px; font-size: 0.8rem; font-weight: 800; display: flex; align-items: center; gap: 6px;"
            @click="${() => this.triggerFileInput()}"
            title="${isDe ? 'JSON-Datei von deinem Gerät laden' : 'Upload JSON file from your device'}"
          >
            <span>📂</span>
            <span>${isDe ? 'JSON-Datei laden' : 'Upload JSON'}</span>
          </button>

          <!-- 5. Reset to defaults -->
          <button
            class="btn-icon"
            style="border: 1px solid #CBD5E1; padding: 6px 12px; border-radius: 10px; font-size: 0.78rem; font-weight: 800; margin-left: auto;"
            @click="${() => this.restoreDefaultCards()}"
            title="${isDe ? 'Standard wiederherstellen' : 'Restore defaults'}"
          >
            🔄 ${isDe ? 'Standard' : 'Defaults'}
          </button>
        </div>

        <label style="font-size: 0.78rem; font-weight: 800; color: #475569; display: block; margin-bottom: 4px;">
          ${isDe ? 'JSON-Editor (kann direkt hier bearbeitet werden):' : 'JSON Editor (editable directly here):'}
        </label>
        <textarea
          id="backup-tab-textarea"
          style="width: 100%; height: 320px; font-family: monospace; font-size: 0.76rem; line-height: 1.4; border: 1px solid #CBD5E1; border-radius: 12px; padding: 10px; background: #0F172A; color: #38BDF8; box-sizing: border-box; user-select: text !important; -webkit-user-select: text !important; touch-action: pan-y !important;"
          .value="${jsonStr}"
          @input="${(e) => { this.jsonModalText = e.target.value; this.jsonModalError = ''; }}"
          placeholder="${isDe ? 'JSON-Text hier einfügen...' : 'Paste JSON here...'}"
        ></textarea>

        ${this.jsonModalError ? html`
          <div style="background: #FEE2E2; border: 1px solid #EF4444; color: #991B1B; padding: 8px 12px; border-radius: 10px; font-size: 0.8rem; font-weight: 800; margin-top: 8px;">
            ⚠️ ${this.jsonModalError}
          </div>
        ` : ''}

        <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px;">
          <button
            class="btn-start"
            style="background: #0284C7; padding: 8px 20px; font-size: 0.88rem; font-weight: 800; border-radius: 12px;"
            @click="${() => this.applyJsonModalImport()}"
          >
            💾 ${isDe ? 'Änderungen anwenden (JSON Importieren)' : 'Apply changes (Import JSON)'}
          </button>
        </div>
      </div>
    `;
  }

  renderParentLogTab() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const activityLog = Array.isArray(this.activityLog) ? this.activityLog : [];

    return html`
      <div class="parent-card-box">
        <h3 class="parent-section-title">
          <span>📜</span>
          <span>${isDe ? 'Aktivitäts-Verlauf (Zuletzt erledigt)' : 'Activity Log'}</span>
        </h3>
        ${activityLog.length === 0 ? html`
          <p style="color:#64748B; font-size:0.85rem;">Noch keine Aktivitäten protokolliert.</p>
        ` : html`
          <div style="display:flex; flex-direction:column; gap:6px; max-height:55vh; overflow-y:auto;">
            ${activityLog.slice(0, 40).map(entry => html`
              <div style="display:flex; justify-content:space-between; align-items:center; background:#F8FAFC; padding:6px 10px; border-radius:10px; font-size:0.8rem;">
                <div style="display:flex; align-items:center; gap:6px;">
                  <span>${entry.emoji || '⭐'}</span>
                  <span style="font-weight:800; color:#1E293B;">${entry.title || 'Aktivität'}</span>
                </div>
                <div style="color:#64748B; font-size:0.72rem;">
                  ${entry.dateStr || ''} um ${entry.timeStr || ''}
                </div>
              </div>
            `)}
          </div>
        `}
      </div>
    `;
  }

  // --- Modals: Card Editor & Sticker Picker ---
  renderCardEditorModal() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const card = this.editingCard;
    if (!card) return '';

    return html`
      <div
        class="modal-backdrop"
        @click="${(e) => {
          if (e.target !== e.currentTarget) return;
          if (Date.now() - (this._modalOpenedAt || 0) < 400) return;
          this.showCardModal = false;
          this.requestUpdate();
        }}"
      >
        <div class="modal-card" @click="${(e) => e.stopPropagation()}" style="text-align: left;">
          <h2 style="margin: 0; color: #0284C7; font-size: 1.2rem; text-align: center;">
            ✏️ ${isDe ? 'Routine-Karte bearbeiten' : 'Edit Routine Card'}
          </h2>

          <label style="font-size: 0.78rem; font-weight: 800; color: #475569;">${isDe ? 'Emoji auswählen:' : 'Choose Emoji:'}</label>
          <div style="display: flex; gap: 6px; overflow-x: auto; padding: 4px 0;">
            ${EMOJI_PALETTE.map(em => html`
              <button
                class="btn-icon"
                style="height: 34px; min-width: 34px; font-size: 1.2rem; ${card.emoji === em ? 'border: 2px solid #0284C7; background: #E0F2FE;' : ''}"
                @click="${() => { this.editingCard = { ...this.editingCard, emoji: em }; this.requestUpdate(); }}"
              >
                ${em}
              </button>
            `)}
          </div>

          <label style="font-size: 0.78rem; font-weight: 800; color: #475569; margin-top: 6px;">${isDe ? 'Name der Aktivität:' : 'Activity Name:'}</label>
          <input
            type="text"
            .value="${card.title}"
            @input="${(e) => { this.editingCard = { ...this.editingCard, title: e.target.value }; }}"
            placeholder="${isDe ? 'z.B. Zähne putzen' : 'e.g. Brush teeth'}"
            style="padding: 8px 12px; border-radius: 10px; border: 1px solid #CBD5E1; font-family: inherit; font-weight: 800;"
          />

          <label style="font-size: 0.78rem; font-weight: 800; color: #475569; margin-top: 6px;">
            ${isDe ? 'Tageszeit (Periode):' : 'Day Period:'}
          </label>
          <div style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin-top: 4px;">
            ${[
              { id: 'morning', label: isDe ? 'Morgen' : 'Morning', icon: '🌅' },
              { id: 'forenoon', label: isDe ? 'Vormittag' : 'Forenoon', icon: '🏫' },
              { id: 'midday', label: isDe ? 'Mittag' : 'Midday', icon: '☀️' },
              { id: 'afternoon', label: isDe ? 'Nachmittag' : 'Afternoon', icon: '🌤️' },
              { id: 'evening', label: isDe ? 'Abend' : 'Evening', icon: '🌙' }
            ].map(p => html`
              <button
                type="button"
                class="slot-tab ${card.slot === p.id ? 'active' : ''}"
                style="padding: 6px 2px; border: 2px solid ${card.slot === p.id ? '#0284C7' : '#CBD5E1'}; background: ${card.slot === p.id ? '#0284C7' : '#F8FAFC'}; color: ${card.slot === p.id ? '#ffffff' : '#475569'}; border-radius: 12px; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 2px;"
                @click="${() => {
                  this.editingCard = { ...this.editingCard, slot: p.id };
                  audio.playClick();
                  this.requestUpdate();
                }}"
              >
                <span style="font-size: 1.2rem;">${p.icon}</span>
                <span style="font-size: 0.68rem; font-weight: 800;">${p.label}</span>
              </button>
            `)}
          </div>

          <!-- Subtasks / Steps Builder -->
          <div style="border-top:1px solid #E2E8F0; padding-top:8px; margin-top:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <span style="font-weight:800; font-size:0.84rem; color:#6D28D9;">🧩 Einzelschritte (für Reihenfolge-Spiel):</span>
              <button class="btn-icon" style="height:24px; padding:0 6px; font-size:0.72rem;" @click="${this.addSubtaskStep}">
                + Schritt
              </button>
            </div>

            <div style="display:flex; flex-direction:column; gap:4px; max-height:25vh; overflow-y:auto;">
              ${(card.tasks || []).map((stepItem, idx) => html`
                <div style="display:flex; gap:4px; align-items:center;">
                  <span style="font-size:0.75rem; font-weight:900; width:16px;">${idx + 1}.</span>
                  <input
                    type="text"
                    .value="${stepItem.emoji}"
                    @input="${(e) => stepItem.emoji = e.target.value}"
                    style="width:36px; padding:4px; text-align:center; border-radius:6px; border:1px solid #CBD5E1;"
                  />
                  <input
                    type="text"
                    .value="${stepItem.title}"
                    @input="${(e) => stepItem.title = e.target.value}"
                    style="flex:1; padding:4px 8px; border-radius:6px; border:1px solid #CBD5E1; font-family:inherit; font-size:0.78rem;"
                  />
                  <button class="btn-icon" style="height:26px; min-width:26px; color:#DC2626;" @click="${() => this.removeSubtaskStep(idx)}">✕</button>
                </div>
              `)}
            </div>
          </div>

          <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:10px;">
            <button class="btn-start" @click="${this.saveEditingCard}">Speichern ✨</button>
            <button class="btn-icon" style="border-radius:12px; padding:0 12px;" @click="${() => this.showCardModal = false}">Abbrechen</button>
          </div>
        </div>
      </div>
    `;
  }

  renderStickerPickerModal() {
    return html`
      <div
        class="modal-backdrop"
        @click="${(e) => {
          if (e.target !== e.currentTarget) return;
          if (Date.now() - (this._modalOpenedAt || 0) < 400) return;
          this.showStickerPickerModal = false;
          this.requestUpdate();
        }}"
      >
        <div class="modal-card" @click="${(e) => e.stopPropagation()}">
          <h2 style="margin:0; color:#D97706; font-size:1.2rem;">🌟 Sticker auswählen & schenken</h2>
          <p style="margin:4px 0 8px 0; color:#64748B; font-size:0.8rem; font-weight:700;">
            Wähle einen Sticker als Belohnung für dein Kind:
          </p>

          <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; max-height:50vh; overflow-y:auto; padding:4px;">
            ${STICKER_CATALOG.map(stk => html`
              <button
                class="btn-icon"
                style="height:56px; border-radius:12px; display:flex; flex-direction:column; gap:2px; padding:4px;"
                @click="${() => this.awardCustomSticker(stk)}"
              >
                <span style="font-size:1.6rem;">${stk.emoji}</span>
                <span style="font-size:0.6rem; font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; width:100%; text-align:center;">
                  ${stk.deName}
                </span>
              </button>
            `)}
          </div>

          <button class="btn-icon" style="margin:0 auto; width:100%; border-radius:12px; height:36px;" @click="${() => this.showStickerPickerModal = false}">
            Schließen
          </button>
        </div>
      </div>
    `;
  }

  renderJsonModal() {
    const isDe = (getAppLanguage() || 'de').startsWith('de');
    const jsonStr = this.jsonModalText || (kidsStore ? JSON.stringify(kidsStore.exportFullData(), null, 2) : '');
    const encodedData = 'data:application/json;charset=utf-8,' + encodeURIComponent(jsonStr);
    const dateStr = new Date().toISOString().split('T')[0];
    const filename = `tagesplaner-routine-karten-${dateStr}.json`;

    return html`
      <div
        class="modal-backdrop"
        @click="${(e) => {
          if (e.target !== e.currentTarget) return;
          if (Date.now() - (this._modalOpenedAt || 0) < 400) return;
          this.showJsonModal = false;
          this.requestUpdate();
        }}"
      >
        <div class="modal-card" @click="${(e) => e.stopPropagation()}" style="text-align: left; max-width: 580px; width: 96%; max-height: 90vh;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #E2E8F0; padding-bottom: 8px;">
            <h2 style="margin: 0; color: #0284C7; font-size: 1.15rem; display: flex; align-items: center; gap: 6px;">
              <span>📋</span>
              <span>${isDe ? 'JSON Export & Import (Extern bearbeiten)' : 'JSON Export & Import (Edit outside)'}</span>
            </h2>
            <button
              class="btn-icon"
              style="font-size: 1rem; padding: 2px 8px; border-radius: 8px;"
              @click="${() => { this.showJsonModal = false; this.requestUpdate(); }}"
            >
              ✕
            </button>
          </div>

          <p style="margin: 6px 0; font-size: 0.78rem; color: #64748B; line-height: 1.35;">
            ${isDe
              ? 'Hier kannst du das JSON kopieren, auf dein Gerät herunterladen oder anpassen und anschließend wieder importieren:'
              : 'Copy, download to your device, or edit the JSON here and import it back:'}
          </p>

          <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 6px;">
            <!-- Direct Anchor Download: Never blocked by Chrome Android -->
            <a
              class="btn-icon"
              style="background: #059669; color: #fff; text-decoration: none; padding: 6px 12px; border-radius: 8px; font-size: 0.75rem; font-weight: 800; display: inline-flex; align-items: center; gap: 4px;"
              href="${encodedData}"
              download="${filename}"
              @click="${() => audio.playSparkle()}"
              title="${isDe ? 'Als JSON-Datei auf dieses Gerät herunterladen' : 'Download JSON file'}"
            >
              <span>📥</span>
              <span>${isDe ? 'Datei herunterladen' : 'Download File'}</span>
            </a>

            <button
              class="btn-icon"
              style="background: ${this.copySuccessFeedback ? '#10B981' : '#6366F1'}; color: #fff; border: none; padding: 6px 12px; border-radius: 8px; font-size: 0.75rem; font-weight: 800; display: flex; align-items: center; gap: 4px;"
              @click="${() => this.copyJsonToClipboard()}"
              title="${isDe ? 'In Zwischenablage kopieren' : 'Copy to clipboard'}"
            >
              <span>${this.copySuccessFeedback ? '✓' : '📋'}</span>
              <span>${this.copySuccessFeedback ? (isDe ? 'Kopiert!' : 'Copied!') : (isDe ? 'Kopieren' : 'Copy')}</span>
            </button>

            ${typeof navigator !== 'undefined' && navigator.share ? html`
              <button
                class="btn-icon"
                style="background: #0D9488; color: #fff; border: none; padding: 6px 12px; border-radius: 8px; font-size: 0.75rem; font-weight: 800; display: flex; align-items: center; gap: 4px;"
                @click="${() => this.shareData()}"
                title="${isDe ? 'Über Android-Menü teilen oder in Google Drive / Downloads speichern' : 'Share or save via Android system'}"
              >
                <span>📲</span>
                <span>${isDe ? 'Teilen' : 'Share'}</span>
              </button>
            ` : ''}

            <button
              class="btn-icon"
              style="background: #D97706; color: #fff; border: none; padding: 6px 12px; border-radius: 8px; font-size: 0.75rem; font-weight: 800; display: flex; align-items: center; gap: 4px;"
              @click="${() => this.triggerFileInput()}"
              title="${isDe ? 'JSON-Datei von deinem Gerät laden' : 'Upload JSON file from device'}"
            >
              <span>📂</span>
              <span>${isDe ? 'Datei laden' : 'Upload File'}</span>
            </button>
          </div>

          <textarea
            id="json-editor-textarea"
            style="width: 100%; height: 260px; font-family: monospace; font-size: 0.74rem; line-height: 1.4; border: 1px solid #CBD5E1; border-radius: 10px; padding: 8px 10px; resize: vertical; background: #0F172A; color: #38BDF8; box-sizing: border-box; user-select: text !important; -webkit-user-select: text !important; touch-action: pan-y !important;"
            .value="${jsonStr}"
            @input="${(e) => { this.jsonModalText = e.target.value; this.jsonModalError = ''; }}"
            placeholder="${isDe ? 'JSON hier einfügen...' : 'Paste JSON here...'}"
          ></textarea>

          ${this.jsonModalError ? html`
            <div style="background: #FEE2E2; border: 1px solid #EF4444; color: #991B1B; padding: 6px 10px; border-radius: 8px; font-size: 0.76rem; font-weight: 800; margin-top: 4px;">
              ⚠️ ${this.jsonModalError}
            </div>
          ` : ''}

          <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; border-top: 1px solid #E2E8F0; padding-top: 8px;">
            <button
              class="btn-icon"
              style="padding: 6px 12px; font-size: 0.8rem; font-weight: 800; border-radius: 10px;"
              @click="${() => { this.showJsonModal = false; this.requestUpdate(); }}"
            >
              ${isDe ? 'Schließen' : 'Close'}
            </button>
            <button
              class="btn-start"
              style="background: #0284C7; padding: 6px 16px; font-size: 0.82rem; font-weight: 800; border-radius: 10px;"
              @click="${() => this.applyJsonModalImport()}"
            >
              💾 ${isDe ? 'Änderungen anwenden (Importieren)' : 'Apply changes (Import)'}
            </button>
          </div>
        </div>
      </div>
    `;
  }
}

customElements.define('tc-kids-planner', TcKidsPlanner);
