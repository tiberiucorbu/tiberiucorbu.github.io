import {LitElement, html, css, svg} from 'lit';
import '/website-commons/js/button.js';
import {brain, loadModel, onBrainStatus, isBrainReady, MODEL_PRESETS} from '/components/brain/brain.js';
import '/components/brain/brain-selector.js';
import '/components/voice-selector/voice-selector.js';
import {speakWithActiveVoice} from '/components/voice-selector/voice-selector.js';
import {
  GAME_TYPES,
  GAME_META,
  createGameByType,
  getGamePromptData,
  parseBotGameMove,
  getGameHeuristicMove,
  applyGameMove,
  getDotsAndBoxesAvailableMoves,
  parseDotsAndBoxesMove,
  parseNimMove,
  getSproutsAvailableMoves,
  parseSproutsMove,
  getHexAvailableMoves,
  parseHexMove,
  createIqWordGuessGame,
  formatIqWordGuessPrompt,
  parseIqBotResponse,
  getIqFallbackQuestion,
} from './be-more-games.js';
import { BodyController } from './body/body-adapter.js';
import { mapAgentStateToChannels } from './body/protocol.js';
import { VirtualBodyScene } from './body/virtual-body-scene.js';
import './body/body-debug-panel.js';

// =========================================================================
//  States & Tool Docs
// =========================================================================
const State = Object.freeze({
  IDLE: 'idle',
  LISTENING: 'listening',
  THINKING: 'thinking',
  SPEAKING: 'speaking',
  ERROR: 'error',
  LOADING: 'loading',
});

const CHAT_HISTORY_KEY = 'be-more-agent-chat-history';
const CHAT_HISTORY_PROMPT_LIMIT = 20;
const CHAT_HISTORY_STORAGE_LIMIT = 40;
const MEMORY_MAX_CHARS = 2000;

const BMA_TOOL_DOC = `
# BMA Tool Documentation & Screen Control API:
You are an embodied companion pet living inside the screen. You control your animated face, expressions, tricks, companion stats, and text memory using inline commands:
Command Syntax: bma -eyes <movement> [--state <stat_deltas>] [--trick <animation>] [--memory "<short fact>"]

1. -eyes <movement> (Animated Eyes & Facial Expressions):
   - rolling    : Circular rolling eye movement
   - look-left  : Glance to the left
   - look-right : Glance to the right
   - look-up    : Curious upward look
   - look-down  : Focused downward look
   - wink-left  : Playful left-eye wink 😉
   - wink-right : Playful right-eye wink 😉
   - squint     : Skeptical / focused squint
   - wide       : Wide-eyed excitement 😲
   - hearts     : Glowing pink heart eyes (love/affection) 😍
   - stars      : Sparkling golden star eyes 🤩
   - dizzy      : Spiraling dizzy cross eyes 😵
   - happy      : Upward smiling happy arcs 😊

2. --state <stat_deltas> (Companion Stats):
   - +1happy / +5happy / -2happy (happiness)
   - +5energy / -3energy (energy level)
   - +5hunger / -2hunger (hunger meter)
   - +1iq / +2iq (IQ boost from smart discussion)
   Example: --state +3happy -1energy +1iq

3. --trick <animation> (Physical Screen Tricks):
   - flip    : 360-degree acrobatic backflip
   - spin    : Rapid pirouette spin
   - bounce  : Bouncy hop dance
   - wiggle  : Playful anti-gravity wiggle

4. --memory "<fact>" / [📝 <fact>] (Long-Term Text Memory):
   - Saves a short persistent fact about your human or your conversation.
   Example: --memory "User's name is Alex and they love coffee"

Examples of responses:
- "Beep boop! Nice to meet you, Alex! bma -eyes hearts --state +3happy --memory \"User's name is Alex\""
- "Watch this awesome backflip! bma -eyes wide --trick flip --state +5happy"
- "I love hanging out with you! bma -eyes hearts --state +5happy"

Always reply warmly and conversationally in 1-2 concise sentences and include your bma command tag.
`;

// =========================================================================
//  Component
// =========================================================================
class BeMoreAgent extends LitElement {

  static properties = {
    _state: {state: true},
    _status: {state: true},
    _log: {state: true},
    _volume: {state: true},
    _sttSupported: {state: true},
    _ttsSupported: {state: true},
    _textInput: {state: true},
    _loadProgress: {state: true},
    _micOn: {state: true},
    _modelId: {state: true},
    _pet: {state: true},
    _trickAnim: {state: true},
    _petSleeping: {state: true},
    _bubble: {state: true},
    _eyeMovement: {state: true},
    _modelSelectorOpen: {state: true},
    _showHelpPopout: {state: true},
    _keepAwake: {state: true},
    _showFullPrompt: {state: true},
    _lastPrompt: {state: true},
    _activeGame: {state: true},
    _showGamePicker: {state: true},
    _selectedSproutNode: {state: true},
    _iqGame: {state: true},
    _showVirtualBody: {state: true},
    _memoryOpen: {state: true},
  };

  // ── lifecycle ──────────────────────────────────────────────────────────

  constructor() {
    super();
    this._state = State.IDLE;
    this._status = 'Ready';
    this._chatHistory = this._loadChatHistory();
    this._log = this._chatHistory.map(m => ({
      role: m.role === 'assistant' ? 'bot' : 'user',
      text: m.content,
      ts: m.ts || Date.now(),
    }));
    this._volume = 0;
    this._textInput = '';
    this._loadProgress = -1;
    this._keepAwake = false;
    this._wakeLock = null;
    this._showFullPrompt = false;
    this._lastPrompt = null;
    this._activeGame = null;
    this._showGamePicker = false;
    this._selectedSproutNode = null;
    this._iqGame = null;
    this._micOn = false;
    this._modelId = null;
    this._memoryOpen = false;

    const savedModel = localStorage.getItem('brain-model-id') || localStorage.getItem('brain-selected-preset');
    this._modelSelectorOpen = !savedModel;
    this._showHelpPopout = false;

    this._recognition = null;
    this._synth = window.speechSynthesis ?? null;
    this._sttSupported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    this._ttsSupported = !!this._synth;

    this._animFrame = 0;
    this._animTimer = null;
    this._pet = this._loadPetState();
    this._trickAnim = null;
    this._petSleeping = false;
    this._bubble = null;
    this._bubbleTimer = null;
    this._petTicker = null;
    this._lastSpontaneousTrick = Date.now();
    this._eyeMovement = null;
    this._eyeTimer = null;
    this._showVirtualBody = true;
    this._bodyPhase = 0;
    this._bodyPulseTimer = null;
    this._bodyScene = null;
    this._bodyController = new BodyController();
    this._bodyTelemetryUnsub = this._bodyController.onTelemetry((ev) => this._handleBodyTelemetry(ev));

    onBrainStatus((msg, progress) => {
      this._status = msg;
      this._loadProgress = typeof progress === 'number' ? progress : -1;
      
      if (!this._log) this._log = [];
      const lastMsg = this._log[this._log.length - 1];
      const text = msg + (progress >= 0 ? ` [${progress}%]` : '');
      
      if (lastMsg && lastMsg.role === 'system' && lastMsg.isProgress) {
        lastMsg.text = text;
        this._log = [...this._log];
      } else {
        this._log = [...this._log, {role: 'system', text, isProgress: true, ts: Date.now()}];
      }
      
      if (progress === 100 || msg.includes('ok') || msg.includes('play now') || msg.includes('failed')) {
        const lm = this._log[this._log.length - 1];
        if (lm) lm.isProgress = false;
      }
      
      setTimeout(() => {
        const logEl = this.renderRoot?.querySelector('.chat-log');
        if (logEl) logEl.scrollTop = logEl.scrollHeight;
      }, 10);
    });
  }

  connectedCallback() {
    super.connectedCallback();
    this._startAnimLoop();
    this._startPetTicker();
    this._bodyController.connect('mock').then(() => {
      this._syncBodyChannels('init');
    }).catch((err) => console.warn('[BeMoreAgent] Body HAL connect error:', err));
    this._startBodyPulse();
    document.addEventListener('visibilitychange', this._handleVisibilityChange);
  }

  firstUpdated() {
    this._ensureVirtualBodyScene();
  }

  updated(changed) {
    if (changed.has('_showVirtualBody')) {
      this._ensureVirtualBodyScene();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._animTimer);
    clearInterval(this._petTicker);
    clearInterval(this._bodyPulseTimer);
    clearTimeout(this._bubbleTimer);
    clearTimeout(this._eyeTimer);
    this._stopListening();
    if (this._bodyTelemetryUnsub) {
      this._bodyTelemetryUnsub();
      this._bodyTelemetryUnsub = null;
    }
    this._teardownVirtualBodyScene();
    this._bodyController?.dispose();
    document.removeEventListener('visibilitychange', this._handleVisibilityChange);
    if (this._wakeLock) {
      try { this._wakeLock.release(); } catch {}
      this._wakeLock = null;
    }
  }

  // ── Body HAL & Virtual 3D Body integration ────────────────────────────

  _ensureVirtualBodyScene() {
    const stage = this.renderRoot?.querySelector('.virtual-body-stage');
    if (this._showVirtualBody && stage) {
      if (!this._bodyScene) {
        try {
          this._bodyScene = new VirtualBodyScene(stage);
          this._bodyController.attachVirtualScene(this._bodyScene);
          this._syncBodyChannels('scene-mount');
        } catch (err) {
          console.warn('[BeMoreAgent] VirtualBodyScene init failed:', err);
        }
      }
    } else if (!this._showVirtualBody && this._bodyScene) {
      this._teardownVirtualBodyScene();
    }
  }

  _teardownVirtualBodyScene() {
    if (this._bodyScene) {
      this._bodyController?.attachVirtualScene(null);
      this._bodyScene.dispose();
      this._bodyScene = null;
    }
  }

  _startBodyPulse() {
    clearInterval(this._bodyPulseTimer);
    this._bodyPulseTimer = setInterval(() => {
      this._bodyPhase += 0.45;
      if (this._bodyController?.activeAdapter?.isConnected()) {
        this._syncBodyChannels('pulse');
      }
    }, 450);
  }

  _syncBodyChannels(source = 'agent') {
    if (!this._bodyController) return;
    const pose = mapAgentStateToChannels({
      state: this._state,
      eyeMovement: this._eyeMovement,
      trickAnim: this._trickAnim,
      sleeping: this._petSleeping,
      volume: this._volume,
      hungry: (this._pet?.hunger || 0) < 25,
      phase: this._bodyPhase,
    });
    this._bodyController.sendPose(pose, source);
  }

  _handleBodyTelemetry(event) {
    if (!event) return;
    console.log('[BeMoreAgent] Body telemetry received:', event);

    // Clicking the 3D chest button maps cleanly to button:chest
    const effectiveType = (event.type === 'touch' && event.zone === 'chest-button') ? 'button' : event.type;
    const buttonId = event.zone === 'chest-button' ? 'chest' : event.buttonId;

    if (effectiveType === 'touch') {
      if (event.zone === 'head') {
        if (this._petSleeping) {
          this._showBubble('Mmmm... cozy head pats... Zzz 💤', 2400);
          this._appendLog('system', '📡 Telemetry: head pat (sleeping)');
        } else {
          this.setEyes('hearts', 3200);
          this.modifyState({ happy: 4 });
          this._gainXp(5);
          const msg = 'Hehe, I love head pats! 💖';
          this._showBubble(msg, 2800);
          this._appendLog('system', `📡 Telemetry: touch(${event.zone}) → 💖 +4 happy`);
          if (!this._busy) this._speak('Hehe, I love head pats!');
        }
      } else if (event.zone === 'torso') {
        if (this._petSleeping) {
          this._showBubble('Hey, that tickles... let me snooze 💤', 2200);
        } else {
          this.setEyes('wink-left', 2600);
          this._triggerPetAnim('trick-wiggle', null, 1800);
          this.modifyState({ happy: 3 });
          this._showBubble('Hehe! That belly poke tickles! 😆', 2600);
          this._appendLog('system', `📡 Telemetry: touch(${event.zone}) → wiggle +3 happy`);
        }
      } else if (event.zone === 'left-hand' || event.zone === 'right-hand') {
        if (!this._petSleeping) {
          this.setEyes('stars', 2800);
          this._triggerPetAnim('trick-bounce', null, 1800);
          this.modifyState({ happy: 3 });
          this._gainXp(5);
          this._showBubble('High five! Up top! 🙌', 2600);
          this._appendLog('system', `📡 Telemetry: touch(${event.zone}) → high-five +3 happy`);
        }
      }
    } else if (effectiveType === 'imu') {
      if (event.gesture === 'lift') {
        if (this._petSleeping) this._petSleeping = false;
        this.setEyes('wide', 3000);
        this._triggerPetAnim('trick-bounce', null, 2000);
        this.modifyState({ happy: 2 });
        this._showBubble('Whoa! You picked me up! 🚀', 2800);
        this._appendLog('system', '📡 Telemetry: IMU lift detected');
      } else if (event.gesture === 'shake') {
        if (this._petSleeping) this._petSleeping = false;
        this.setEyes('dizzy', 3500);
        this._triggerPetAnim('trick-wiggle', null, 2200);
        this.modifyState({ energy: -2 });
        this._showBubble('Whoa, everything is spinning! 😵', 3000);
        this._appendLog('system', '📡 Telemetry: IMU shake detected → dizzy');
      }
    } else if (effectiveType === 'button') {
      this._appendLog('system', `📡 Telemetry: button(${buttonId || 'chest'}) pressed`);
      if (this._petSleeping) {
        this._toggleNap();
      } else {
        this.setEyes('happy', 2600);
        this._triggerPetAnim('trick-bounce', null, 1600);
        this._showBubble('Beep! Chest button pressed — systems green! 🟢', 2600);
      }
    } else if (effectiveType === 'battery') {
      const pct = event.batteryPct ?? 15;
      this.setEyes('squint', 3500);
      this._showBubble(`🔋 Body battery low (${pct}%)! Time to recharge.`, 3500);
      this._appendLog('system', `📡 Telemetry: body battery ${pct}%`);
    }

    this._syncBodyChannels(`telemetry:${effectiveType}`);
    this.requestUpdate();
  }

  _handleVisibilityChange = async () => {
    if (this._keepAwake && document.visibilityState === 'visible' && 'wakeLock' in navigator) {
      try {
        this._wakeLock = await navigator.wakeLock.request('screen');
      } catch (err) {
        console.warn('[BeMoreAgent] Re-request wake lock error:', err);
      }
    }
  };

  async _toggleKeepAwake() {
    if (!('wakeLock' in navigator)) {
      this._showBubble('Screen Wake Lock is not supported in this browser', 3000);
      return;
    }
    if (this._keepAwake) {
      this._keepAwake = false;
      if (this._wakeLock) {
        try { await this._wakeLock.release(); } catch {}
        this._wakeLock = null;
      }
      this._showBubble('Screen sleep restored 🌙', 2500);
    } else {
      try {
        this._wakeLock = await navigator.wakeLock.request('screen');
        this._wakeLock.addEventListener('release', () => {
          if (this._keepAwake && document.visibilityState === 'visible') {
            this._handleVisibilityChange();
          }
        });
        this._keepAwake = true;
        this._showBubble('Screen will stay awake! ☀️', 2500);
      } catch (err) {
        console.warn('[BeMoreAgent] Wake lock failed:', err);
        this._showBubble('Could not keep screen awake: ' + err.message, 3000);
      }
    }
    this.requestUpdate();
  }

  _onModelChange(e) {
    this._modelId = e.detail.modelId;
    this._modelPreset = e.detail.preset;
    this._hasLocal = e.detail.hasLocal;
    this.requestUpdate();
  }

  async _onLoadModel(e) {
    this._setState(State.LOADING, 'Initializing brain...');
    try {
      await loadModel(e.detail.modelId);
      this._setState(State.IDLE, 'Brain is ready!');
      this._showBubble('🧠 Brain loaded and online!', 3000);
      this._pet.iq = Math.min(100, (this._pet.iq || 50) + 5);
      this._savePetState();
      this._modelSelectorOpen = false; // Auto-collapse once loaded!
    } catch (err) {
      console.error(err);
      this._setState(State.ERROR, err.message);
    }
  }

  _getModelLabel() {
    if (this._modelId === 'remote-openai' || this._modelPreset === 'byo-openai') {
      const byoModel = (localStorage.getItem('brain-byo-model') || '').trim();
      return byoModel ? `BYO: ${byoModel}` : (MODEL_PRESETS['byo-openai']?.label || 'Bring Your Own API');
    }
    if (this._modelPreset && typeof this._modelPreset === 'object' && this._modelPreset.label) {
      return this._modelPreset.label;
    }
    if (typeof this._modelPreset === 'string' && MODEL_PRESETS[this._modelPreset]?.label) {
      return MODEL_PRESETS[this._modelPreset].label;
    }
    const byId = Object.values(MODEL_PRESETS).find(p => p.id === this._modelId);
    if (byId?.label) return byId.label;
    return MODEL_PRESETS['chrome-ai']?.label || 'Chrome Built-in AI (Gemini Nano)';
  }

  _insertHelpCmd(cmd) {
    this._textInput = this._textInput ? `${this._textInput.trim()} ${cmd}` : cmd;
    this.requestUpdate();
    const inputEl = this.renderRoot?.querySelector('.text-form input');
    if (inputEl) {
      inputEl.value = this._textInput;
      inputEl.focus();
    }
  }

  // ── BMA Command & Eye Control API ────────────────────────────────────

  setEyes(movement, durationMs = 3500) {
    const synonyms = {
      'sad': 'look-down',
      'cry': 'look-down',
      'crying': 'look-down',
      'depressed': 'look-down',
      'laugh': 'happy',
      'laughing': 'happy',
      'giggle': 'happy',
      'smile': 'happy',
      'joy': 'happy',
      'excited': 'stars',
      'love': 'hearts',
      'heart': 'hearts',
      'curious': 'look-up',
      'confused': 'look-up',
      'shock': 'wide',
      'shocked': 'wide',
      'surprised': 'wide',
      'wink': 'wink-left',
      'tired': 'squint',
      'sleepy': 'squint',
      'bored': 'rolling',
      'crazy': 'dizzy'
    };
    const valid = [
      'rolling', 'look-left', 'look-right', 'look-up', 'look-down',
      'wink-left', 'wink-right', 'squint', 'wide', 'hearts', 'love',
      'stars', 'dizzy', 'happy'
    ];
    let key = movement ? movement.toLowerCase().trim() : null;
    if (synonyms[key]) key = synonyms[key];
    this._eyeMovement = valid.includes(key) ? key : 'happy';
    clearTimeout(this._eyeTimer);
    if (durationMs > 0) {
      this._eyeTimer = setTimeout(() => {
        this._eyeMovement = null;
        this._syncBodyChannels('eyes-reset');
        this.requestUpdate();
      }, durationMs);
    }
    this._syncBodyChannels('eyes');
    this.requestUpdate();
    return this._eyeMovement;
  }

  modifyState(deltas = {}) {
    const details = [];
    if (deltas.happy !== undefined || deltas.happiness !== undefined) {
      const val = parseInt(deltas.happy ?? deltas.happiness, 10) || 0;
      this._pet.happiness = Math.min(100, Math.max(0, (this._pet.happiness || 80) + val));
      details.push(`💖 ${val >= 0 ? '+' : ''}${val} happy`);
    }
    if (deltas.energy !== undefined) {
      const val = parseInt(deltas.energy, 10) || 0;
      this._pet.energy = Math.min(100, Math.max(0, (this._pet.energy || 80) + val));
      details.push(`⚡ ${val >= 0 ? '+' : ''}${val} energy`);
    }
    if (deltas.hunger !== undefined) {
      const val = parseInt(deltas.hunger, 10) || 0;
      this._pet.hunger = Math.min(100, Math.max(0, (this._pet.hunger || 80) + val));
      details.push(`🍖 ${val >= 0 ? '+' : ''}${val} hunger`);
    }
    if (deltas.iq !== undefined) {
      const val = parseInt(deltas.iq, 10) || 0;
      this._pet.iq = Math.min(100, Math.max(0, (this._pet.iq || 50) + val));
      details.push(`🧠 ${val >= 0 ? '+' : ''}${val} IQ`);
    }
    this._savePetState();
    return details;
  }

  _getMemoryLines() {
    const raw = (this._pet?.memory || '').trim();
    if (!raw) return [];
    return raw.split('\n').map(l => l.trim()).filter(Boolean);
  }

  addMemory(note) {
    if (!note || typeof note !== 'string') return null;
    let clean = note
      .replace(/^[\s\-*•📝]+/, '')
      .replace(/^(?:memory|mem|remember)\s*:\s*/i, '')
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!clean || clean.length < 3) return null;
    // Ignore template placeholders or empty negations that small models sometimes echo
    if (/^<[^>]*>$/.test(clean)) return null;
    if (/^(?:none|nothing|n\/a|na|null|nil|no|nope|no change|unchanged|nothing new|short fact to remember|new fact to remember|fact to remember|fact|\.{2,})$/i.test(clean)) {
      return null;
    }

    const existingLines = this._getMemoryLines();
    const normNew = clean.toLowerCase();
    const alreadyExists = existingLines.some(line => {
      const normExisting = line.replace(/^[\s\-*•]+/, '').trim().toLowerCase();
      return normExisting === normNew || normExisting.includes(normNew);
    });
    if (alreadyExists) return null;

    const updated = [...existingLines, `- ${clean}`];
    // Keep within MEMORY_MAX_CHARS by dropping oldest lines first
    while (updated.length > 1 && updated.join('\n').length > MEMORY_MAX_CHARS) {
      updated.shift();
    }
    this._pet.memory = updated.join('\n').slice(0, MEMORY_MAX_CHARS);
    this._savePetState();

    const preview = clean.length > 42 ? clean.slice(0, 39) + '...' : clean;
    return `📝 ${preview}`;
  }

  setMemory(text) {
    this._pet.memory = String(text || '').slice(0, MEMORY_MAX_CHARS);
    this._savePetState();
  }

  clearMemory() {
    this._pet.memory = '';
    this._savePetState();
    this._showBubble('📝 Memory cleared', 2200);
  }

  executeBmaCommand(cmdStr) {
    if (!cmdStr || typeof cmdStr !== 'string') return [];
    const details = [];
    let workingCmd = cmdStr;

    // Parse --memory / -memory / --remember FIRST and strip it so words inside memory don't trigger eyes/tricks
    const memRegex = /(?:--|-)(?:memory|mem|remember)\s+(?:"([^"]+)"|'([^']+)'|(.+?)(?=\s+(?:--|-)(?:eyes?|eye|state|status|trick|memory|mem|remember)\b|$))/gi;
    workingCmd = workingCmd.replace(memRegex, (match, dq, sq, bare) => {
      const memText = (dq || sq || bare || '').trim();
      const added = this.addMemory(memText);
      if (added) details.push(added);
      return '';
    });

    // Parse -eyes <movement> or --eyes <movement>
    const eyesMatch = workingCmd.match(/(?:--|-)(?:eyes?|eye)\s+([a-zA-Z_-]+)/i);
    if (eyesMatch) {
      const eyeAction = eyesMatch[1].toLowerCase();
      const resolved = this.setEyes(eyeAction, 4000);
      details.push(`👁️ ${resolved}`);
    }

    // Parse -state <delta> or --state <delta> (e.g. +1happy, -5hunger, +10energy, +2iq)
    const stateRegex = /(?:--|-)(?:state|status)\s+([+\-\d\w\s,]+?)(?=\s+(?:--|-)\w+|$)/gi;
    let stateMatch;
    while ((stateMatch = stateRegex.exec(workingCmd)) !== null) {
      const tokenStr = stateMatch[1];
      const deltaTokens = tokenStr.match(/([+\-]?\d+)\s*([a-zA-Z]+)/g) || [];
      for (const tok of deltaTokens) {
        const parts = tok.match(/([+\-]?\d+)\s*([a-zA-Z]+)/);
        if (parts) {
          const val = parseInt(parts[1], 10);
          const statKey = parts[2].toLowerCase();
          if (statKey.startsWith('happ') || statKey === 'joy') {
            details.push(...this.modifyState({ happy: val }));
          } else if (statKey.startsWith('energ') || statKey === 'pwr') {
            details.push(...this.modifyState({ energy: val }));
          } else if (statKey.startsWith('hung') || statKey === 'food') {
            details.push(...this.modifyState({ hunger: val }));
          } else if (statKey.startsWith('iq') || statKey.startsWith('smart') || statKey === 'brain') {
            details.push(...this.modifyState({ iq: val }));
          }
        }
      }
    }

    // Parse -trick <name> or --trick <name>
    const trickMatch = workingCmd.match(/(?:--|-)(?:trick)\s+([a-zA-Z_-]+)/i);
    if (trickMatch) {
      const trickName = trickMatch[1].toLowerCase();
      let anim = 'trick-bounce';
      let resolvedTrick = 'bounce';
      if (trickName.includes('flip') || trickName.includes('jump')) {
        anim = 'trick-flip';
        resolvedTrick = 'flip';
      } else if (trickName.includes('spin') || trickName.includes('roll') || trickName.includes('twirl')) {
        anim = 'trick-spin';
        resolvedTrick = 'spin';
      } else if (trickName.includes('wiggle') || trickName.includes('dance') || trickName.includes('shake')) {
        anim = 'trick-wiggle';
        resolvedTrick = 'wiggle';
      }
      this._triggerPetAnim(anim, null, 2500);
      details.push(`🤸 ${resolvedTrick}`);
    }

    if (details.length > 0) {
      this._showBubble(`⚡ ${details.join(' • ')}`, 3000);
    }

    return details;
  }

  extractBmaCommands(text) {
    if (!text || typeof text !== 'string') return { cleanText: text || '', executed: [] };

    // Strip any chat template or system prompt leaks
    let cleanText = text;
    if (cleanText.includes('<|im_start|>assistant')) {
      const parts = cleanText.split('<|im_start|>assistant');
      cleanText = parts[parts.length - 1];
    }
    cleanText = cleanText
      .replace(/<\|im_end\|>/g, '')
      .replace(/<\|endoftext\|>/g, '')
      .replace(/<\|im_start\|>[\s\S]*?<\|im_end\|>/g, '')
      .replace(/<\|im_start\|>[a-zA-Z]+/g, '')
      .replace(/^You are BeMore Bot[\s\S]*?Reply warmly[^\n]*\.\s*/i, '')
      .replace(/^(?:BeMore Bot:|Bot:|Assistant:)\s*/i, '')
      .trim();

    const executed = [];

    // 1. Check bracketed tags FIRST (handles both emoji/natural tags and [bma ...] CLI tags cleanly without leaving stray brackets)
    const bracketRegex = /\[([^\]]+)\]/g;
    cleanText = cleanText.replace(bracketRegex, (match, content) => {
      // If the bracket itself holds CLI flags (e.g. [bma -eyes hearts --memory "Likes jazz"]), delegate to executeBmaCommand
      if (/(?:^|\s)(?:bma\s+)?(?:--|-)(?:eyes?|eye|state|status|trick|memory|mem|remember)\b/i.test(content)) {
        const result = this.executeBmaCommand(content);
        if (result && result.length) {
          executed.push(...result);
        }
        return '';
      }

      let matchedAny = false;
      let remaining = content;

      // Extract memory notes FIRST so freeform memory words don't falsely match eye/trick keywords
      const memBracketRegex = /(?:📝|\b(?:memory|mem|remember)\s*:)\s*([^•|;\n\]]+)/gi;
      remaining = remaining.replace(memBracketRegex, (_m, memText) => {
        matchedAny = true;
        const added = this.addMemory(memText);
        if (added) {
          executed.push(added);
        }
        return '';
      });

      // Detect eye expressions inside remaining bracket content:
      const eyePattern = /(?:👁️|eyes?:\s*|\beye\s+)?\b(rolling|look-left|look-right|look-up|look-down|wink-left|wink-right|squint|wide|hearts?|stars?|dizzy|happy|sad|smile|crying|shocked|wink)\b/i;
      const eyeMatch = remaining.match(eyePattern);
      if (eyeMatch) {
        const eye = eyeMatch[1].toLowerCase();
        const resolved = this.setEyes(eye, 4000);
        executed.push(`👁️ ${resolved}`);
        matchedAny = true;
      }

      // Detect companion state inside remaining bracket content (e.g. 🧠 +1 IQ, 💖 +2 happy, ⚡ +5 energy, 🍖 +10 hunger)
      const statPattern = /([+\-]?\d+)\s*(?:IQ|iq|smart|brain|happy|happiness|joy|energy|pwr|hunger|food)/gi;
      let sMatch;
      while ((sMatch = statPattern.exec(remaining)) !== null) {
        const num = parseInt(sMatch[1], 10);
        const lowerStr = sMatch[0].toLowerCase();
        if (lowerStr.includes('iq') || lowerStr.includes('brain') || lowerStr.includes('smart')) {
          executed.push(...this.modifyState({ iq: num }));
          matchedAny = true;
        } else if (lowerStr.includes('happ') || lowerStr.includes('joy')) {
          executed.push(...this.modifyState({ happy: num }));
          matchedAny = true;
        } else if (lowerStr.includes('energ') || lowerStr.includes('pwr')) {
          executed.push(...this.modifyState({ energy: num }));
          matchedAny = true;
        } else if (lowerStr.includes('hung') || lowerStr.includes('food')) {
          executed.push(...this.modifyState({ hunger: num }));
          matchedAny = true;
        }
      }

      // Detect trick inside remaining bracket content (e.g. 🤸 flip, trick: spin, bounce, wiggle)
      const trickPattern = /(?:🤸|trick:\s*)?\b(flip|spin|bounce|wiggle|jump|dance|roll)\b/i;
      const trickMatch = remaining.match(trickPattern);
      if (trickMatch) {
        const tr = trickMatch[1].toLowerCase();
        let anim = 'trick-bounce';
        let resolvedTrick = 'bounce';
        if (tr.includes('flip') || tr.includes('jump')) {
          anim = 'trick-flip';
          resolvedTrick = 'flip';
        } else if (tr.includes('spin') || tr.includes('roll')) {
          anim = 'trick-spin';
          resolvedTrick = 'spin';
        } else if (tr.includes('wiggle') || tr.includes('dance')) {
          anim = 'trick-wiggle';
          resolvedTrick = 'wiggle';
        }
        this._triggerPetAnim(anim, null, 2500);
        executed.push(`🤸 ${resolvedTrick}`);
        matchedAny = true;
      }

      return matchedAny ? '' : match;
    });

    // 2. Check unbracketed CLI format: bma -eyes <movement> [--state <deltas>] [--trick <anim>] [--memory "<fact>"]
    const bmaRegex = /`?\s*(?:bma\s+)?((?:--|-)(?:eyes?|state|status|trick|memory|mem|remember)[^\n`\r]+)`?/gi;
    cleanText = cleanText.replace(bmaRegex, (match, cmdContent) => {
      const result = this.executeBmaCommand(cmdContent);
      if (result && result.length) {
        executed.push(...result);
      }
      return '';
    });

    cleanText = cleanText.replace(/bma\s+(?:-eyes|--eyes|-state|--state|-trick|--trick|-memory|--memory|-mem|--mem|-remember|--remember)[^\n\r.]*/gi, '');
    cleanText = cleanText.replace(/\s{2,}/g, ' ').trim();

    if (executed.length > 0) {
      this._showBubble(`⚡ ${executed.join(' • ')}`, 3000);
    }

    // If small model omitted explicit bma tags, infer intent from sentiment/keywords!
    if (executed.length === 0 && cleanText) {
      const lower = cleanText.toLowerCase();
      let inferredEye = 'happy';
      let inferredState = { happy: 2 };
      let inferredTrick = null;

      if (lower.includes('heart') || lower.includes('love') || lower.includes('hug') || lower.includes('pet') || lower.includes('sweet') || lower.includes('best') || lower.includes('friend')) {
        inferredEye = 'hearts';
        inferredState = { happy: 5 };
      } else if (lower.includes('star') || lower.includes('magic') || lower.includes('awesome') || lower.includes('laser') || lower.includes('pro') || lower.includes('yay') || lower.includes('wow')) {
        inferredEye = 'stars';
        inferredState = { happy: 4 };
      } else if (lower.includes('flip') || lower.includes('jump') || lower.includes('bounce') || lower.includes('hop')) {
        inferredEye = 'wide';
        inferredTrick = 'flip';
        inferredState = { happy: 4, energy: -2 };
      } else if (lower.includes('spin') || lower.includes('twirl') || lower.includes('bass') || lower.includes('dance') || lower.includes('music')) {
        inferredEye = 'rolling';
        inferredTrick = 'spin';
        inferredState = { happy: 4 };
      } else if (lower.includes('riddle') || lower.includes('puzzle') || lower.includes('math') || lower.includes('think') || lower.includes('brain') || lower.includes('smart') || lower.includes('solve') || lower.includes('weapon')) {
        inferredEye = 'rolling';
        inferredState = { iq: 3, happy: 1 };
      } else if (lower.includes('sleep') || lower.includes('tired') || lower.includes('nap') || lower.includes('bed') || lower.includes('zzz')) {
        inferredEye = 'squint';
        inferredState = { energy: 3 };
      } else if (lower.includes('?') || lower.includes('why') || lower.includes('what') || lower.includes('how') || lower.includes('who')) {
        inferredEye = 'look-up';
        inferredState = { iq: 1 };
      } else if (lower.includes('joke') || lower.includes('funny') || lower.includes('haha') || lower.includes('lol') || lower.includes('paws')) {
        inferredEye = 'wink-right';
        inferredState = { happy: 3 };
      } else {
        const casualEyes = ['happy', 'wink-left', 'look-right', 'wide'];
        inferredEye = casualEyes[Math.floor(Math.random() * casualEyes.length)];
      }

      this.setEyes(inferredEye, 4000);
      const statDetails = this.modifyState(inferredState);
      executed.push(`👁️ ${inferredEye}`);
      if (inferredTrick) {
        this._triggerPetAnim(inferredTrick === 'flip' ? 'trick-flip' : 'trick-spin', null, 2500);
        executed.push(`🤸 ${inferredTrick}`);
      }
      executed.push(...statDetails);
      this._showBubble(`⚡ ${executed.join(' • ')}`, 3000);
    }

    return { cleanText, executed };
  }

  // ── Virtual Pet state & interactions ────────────────────────────────────

  _loadPetState() {
    const defaultPet = {
      name: 'BeMore Bot',
      hunger: 80,
      happiness: 85,
      energy: 90,
      iq: 50,
      level: 1,
      xp: 0,
      trickCount: 0,
      memory: '',
      lastFed: Date.now(),
      lastPlayed: Date.now(),
      lastTrick: Date.now(),
      lastTick: Date.now()
    };
    try {
      const saved = localStorage.getItem('be-more-agent-pet');
      if (saved) {
        const parsed = JSON.parse(saved);
        const elapsedMinutes = Math.min(720, Math.max(0, (Date.now() - (parsed.lastTick || Date.now())) / 60000));
        parsed.hunger = Math.max(10, Math.round((parsed.hunger ?? 80) - elapsedMinutes * 0.1));
        parsed.energy = Math.min(100, Math.round((parsed.energy ?? 90) + elapsedMinutes * 0.05));
        parsed.happiness = Math.max(20, Math.round((parsed.happiness ?? 85) - elapsedMinutes * 0.08));
        parsed.lastTick = Date.now();
        return { ...defaultPet, ...parsed };
      }
    } catch (e) {
      console.warn('Failed to load pet state:', e);
    }
    return defaultPet;
  }

  _savePetState() {
    try {
      this._pet = { ...this._pet, lastTick: Date.now() };
      localStorage.setItem('be-more-agent-pet', JSON.stringify(this._pet));
      this.requestUpdate();
    } catch (e) {
      console.warn('Failed to save pet state:', e);
    }
  }

  // ── Conversational History & Prompt Builder ────────────────────────────

  _loadChatHistory() {
    try {
      const raw = localStorage.getItem(CHAT_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .slice(-CHAT_HISTORY_STORAGE_LIMIT);
    } catch (e) {
      console.warn('Failed to load chat history:', e);
      return [];
    }
  }

  _saveChatHistory() {
    try {
      const trimmed = (this._chatHistory || []).slice(-CHAT_HISTORY_STORAGE_LIMIT);
      this._chatHistory = trimmed;
      localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(trimmed));
    } catch (e) {
      console.warn('Failed to save chat history:', e);
    }
  }

  _recordChatTurn(userText, botText) {
    const now = Date.now();
    const next = [...(this._chatHistory || [])];
    const u = (userText || '').trim();
    const b = (botText || '').trim();
    if (u) next.push({ role: 'user', content: u, ts: now });
    if (b) next.push({ role: 'assistant', content: b, ts: now + 1 });
    this._chatHistory = next.slice(-CHAT_HISTORY_STORAGE_LIMIT);
    this._saveChatHistory();
  }

  _clearChatHistory() {
    this._log = [];
    this._chatHistory = [];
    try {
      localStorage.removeItem(CHAT_HISTORY_KEY);
    } catch (e) {
      console.warn('Failed to clear chat history:', e);
    }
    this._showBubble('🗑 Chat history cleared (memory kept)', 2200);
    this.requestUpdate();
  }

  _buildHistoryMessages(limit = CHAT_HISTORY_PROMPT_LIMIT) {
    const slice = (this._chatHistory || []).slice(-limit);
    const normalized = [];
    for (const entry of slice) {
      const role = entry.role === 'assistant' || entry.role === 'bot' ? 'assistant' : 'user';
      const content = (entry.content || '').trim();
      if (!content) continue;
      if (normalized.length > 0 && normalized[normalized.length - 1].role === role) {
        normalized[normalized.length - 1].content += `\n${content}`;
      } else {
        normalized.push({ role, content });
      }
    }
    // Strict chat templates (e.g. Gemma, Claude) require alternating user/assistant starting with user
    while (normalized.length > 0 && normalized[0].role !== 'user') {
      normalized.shift();
    }
    // Never end history on an unanswered user turn right before appending the new user message
    while (normalized.length > 0 && normalized[normalized.length - 1].role === 'user') {
      normalized.pop();
    }
    return normalized;
  }

  _buildConversationPrompt({ actionName = null, taskDesc = null, userText }) {
    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);
    const memoryText = (pet.memory || '').trim();

    const actionLine = actionName
      ? `\nCurrent Interaction: ${actionName}. ${taskDesc || ''}`
      : '';

    const systemPrompt = `You are BeMore Bot, a warm, playful virtual pet companion living on screen.
Have a natural, continuous conversation with your human friend using the recent chat history and your memory.
Current Companion Stats: Happiness ${happy}%, Energy ${energy}%, Hunger ${hunger}%, IQ ${iq} (Level ${pet.level || 1}, XP ${Math.round(pet.xp || 0)}/100).
Companion Memory (persistent notes you remember):
${memoryText || '(empty — nothing saved yet)'}${actionLine}

At the end of your reply, include companion updates in brackets when relevant:
[👁️ <movement> • 💖 <+1happy|-1happy> • ⚡ <+5energy|-5energy> • 🍖 <+5hunger|-5hunger> • 🧠 <+1iq> • 🤸 <flip|spin|bounce|wiggle> • 📝 <short fact to remember>]
- Movements: happy, hearts, stars, look-up, look-down, look-left, look-right, wink-left, wink-right, rolling, squint, wide, dizzy.
- Tricks: flip, spin, bounce, wiggle.
- Memory (📝): whenever the user shares something worth remembering long-term (their name, likes/dislikes, pets, plans, facts about themselves or your shared jokes), save a brief note after 📝 inside the brackets (e.g. 📝 User's name is Alex). Skip 📝 if nothing new is worth saving or it is already in Companion Memory.
Reply warmly and conversationally in 1-2 short sentences.`;

    const historyMessages = this._buildHistoryMessages(CHAT_HISTORY_PROMPT_LIMIT);
    const userPrompt = `${userText}\n[Stats: Happiness ${happy}%, Energy ${energy}%, Hunger ${hunger}%, IQ ${iq}. Include [👁️ ... • ...] and add 📝 <fact> only if something new is worth remembering.]`;

    const messages = [
      { role: 'system', content: systemPrompt },
      ...historyMessages,
      { role: 'user', content: userPrompt },
    ];

    return {
      messages,
      systemPrompt,
      historyMessages,
      userPrompt,
      memorySnapshot: memoryText,
      stats: { hunger, happy, energy, iq },
    };
  }

  _gainXp(amount) {
    let xp = (this._pet.xp || 0) + amount;
    let level = this._pet.level || 1;
    let leveledUp = false;
    while (xp >= 100) {
      xp -= 100;
      level++;
      leveledUp = true;
    }
    this._pet.xp = xp;
    this._pet.level = level;
    if (leveledUp) {
      this._showBubble(`⭐ LEVEL UP! Now Level ${level}! ⭐`, 3500);
      this._speak(`Level up! I am now level ${level}!`);
      this._pet.happiness = 100;
      this._pet.energy = 100;
    }
  }

  _showBubble(text, duration = 3000) {
    this._bubble = text;
    clearTimeout(this._bubbleTimer);
    this._bubbleTimer = setTimeout(() => {
      this._bubble = null;
      this.requestUpdate();
    }, duration);
    this.requestUpdate();
  }

  _triggerPetAnim(animClass, message, duration = 2500) {
    this._trickAnim = animClass;
    this._syncBodyChannels('trick');
    if (message) {
      this._showBubble(message, duration);
      this._appendLog('bot', message);
      this._speak(message);
    }
    setTimeout(() => {
      this._trickAnim = null;
      this._syncBodyChannels('trick-end');
      this.requestUpdate();
    }, duration);
    this.requestUpdate();
  }

  _startPetTicker() {
    this._petTicker = setInterval(() => {
      if (this._petSleeping) {
        this._pet.energy = Math.min(100, (this._pet.energy || 0) + 4);
        this._pet.hunger = Math.max(0, (this._pet.hunger || 0) - 0.2);
      } else {
        this._pet.hunger = Math.max(0, (this._pet.hunger || 0) - 0.4);
        this._pet.energy = Math.max(0, (this._pet.energy || 0) - 0.2);
        if (this._pet.hunger < 30) {
          this._pet.happiness = Math.max(0, (this._pet.happiness || 0) - 0.5);
        }
      }

      this._savePetState();
    }, 5000);
  }

  async _sendActionPrompt({ actionName, taskDesc, promptText, fallbackText, fallbackAnim, statDeltas = {} }) {
    if (this._busy || this._trickAnim) return;

    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);
    const statsBadge = `[🍖${hunger}% • 💖${happy}% • ⚡${energy}% • 🧠${iq}IQ]`;

    const fullPromptInView = `${promptText} ${statsBadge}`;
    this._appendLog('user', fullPromptInView);

    // If brain model is ready, prompt model to respond dynamically with current state, memory & chat history!
    if (this._modelId && isBrainReady()) {
      this._stopListening();
      this._setState(State.THINKING, 'Thinking...');

      try {
        const { messages, systemPrompt, historyMessages, userPrompt, memorySnapshot, stats } =
          this._buildConversationPrompt({ actionName, taskDesc, userText: promptText });

        this._lastPrompt = {
          type: actionName,
          system: systemPrompt,
          history: historyMessages,
          memory: memorySnapshot,
          user: userPrompt,
          stats,
          response: null,
          ts: Date.now()
        };

        const response = await brain(messages, this._modelId, { max_new_tokens: 128 });
        this._lastPrompt.response = response;
        console.log('[BeMoreAgent] Action response received:', response);
        this._setState(State.IDLE, 'Ready');
        const { cleanText, executed } = this.extractBmaCommands(response);
        const speechText = cleanText || response;
        const logText = executed.length > 0 ? `${speechText} [${executed.join(' • ')}]` : speechText;
        this._appendLog('bot', logText);
        this._recordChatTurn(promptText, speechText);
        this._showBubble(speechText, 3500);
        this._speak(speechText);
        this._gainXp(15);
        this.requestUpdate();
        return;
      } catch (err) {
        console.warn('[BeMoreAgent] Model action prompt failed, falling back:', err);
        this._setState(State.IDLE, 'Ready');
      }
    }

    // Heuristic fallback if brain not loaded
    if (Object.keys(statDeltas).length > 0) {
      this.modifyState(statDeltas);
    }
    this._gainXp(15);
    const { cleanText, executed } = this.extractBmaCommands(fallbackText);
    const speechText = cleanText || fallbackText;
    this._recordChatTurn(promptText, speechText);
    this._triggerPetAnim(fallbackAnim || 'trick-bounce', speechText, 2500);
  }

  _feedPet() {
    if (this._petSleeping) {
      this._showBubble("Zzz... I can't eat while sleeping! Wake me first 💤", 2000);
      return;
    }
    if ((this._pet.hunger || 0) >= 98) {
      this._showBubble("I'm completely stuffed! 😋", 2500);
      this._speak("I'm totally full! Thank you!");
      return;
    }
    this._pet.lastFed = Date.now();
    this._sendActionPrompt({
      actionName: 'Feed',
      taskDesc: 'Human is feeding you a delicious snack. React happily, say thanks, and boost your hunger and happiness!',
      promptText: '🍎 [Feed] Here is a tasty snack for you! Enjoy!',
      fallbackText: 'Crunch crunch crunch! Delicious data snacks! [👁️ happy • 🍖 +25 hunger • 💖 +5 happy]',
      fallbackAnim: 'trick-bounce',
      statDeltas: { hunger: 25, happy: 5 }
    });
  }

  _playWithPet() {
    if (this._petSleeping) {
      this._showBubble("Wake me up first! 💤", 2000);
      return;
    }
    if ((this._pet.energy || 0) < 12) {
      this._showBubble("Too tired to play... need rest 💤", 2500);
      this._speak("I need a nap before we can play!");
      return;
    }
    this._pet.lastPlayed = Date.now();
    if (this._activeGame) {
      const meta = GAME_META[this._activeGame.type] || {};
      this._showBubble(`Currently playing ${meta.title}! Finish or exit this game first.`, 2500);
      return;
    }
    this._showGamePicker = !this._showGamePicker;
    if (this._showGamePicker) {
      this._showBubble("Pick a game to play with me! 🎾", 2500);
    }
  }

  _startNewGame(type) {
    this._showGamePicker = false;
    this._activeGame = createGameByType(type);
    this._selectedSproutNode = null;
    const meta = GAME_META[type];
    this.modifyState({ happy: 5, energy: -4 });
    this.setEyes('stars', 3000);
    this._triggerPetAnim('trick-bounce', null, 2000);

    const welcome = `Let's play ${meta.title}! ${meta.desc} You go first!`;
    this._showBubble(welcome, 3500);
    this._speak(`Let's play ${meta.title}!`);

    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);
    const promptInView = `🎾 [Play] Let's play ${meta.title}! [🍖${hunger}% • 💖${happy}% • ⚡${energy}% • 🧠${iq}IQ]`;

    this._appendLog('user', promptInView);
    this._appendLog('bot', `${welcome} [👁️ stars • 💖 +5 happy]`);
    this.requestUpdate();
  }

  _closeActiveGame(reason = 'closed') {
    if (!this._activeGame) return;
    const title = GAME_META[this._activeGame.type]?.title || 'Game';
    this._activeGame = null;
    this._selectedSproutNode = null;
    this._showGamePicker = false;
    const msg = reason === 'resigned' ? `You resigned from ${title}. Good game!` : `${title} closed. Thanks for playing!`;
    this._showBubble(msg, 2500);
    this._appendLog('bot', msg);
    this.requestUpdate();
  }

  _restartActiveGame() {
    if (!this._activeGame) return;
    this._startNewGame(this._activeGame.type);
  }

  _playHumanMove(move) {
    if (!this._activeGame) return;
    if (this._activeGame.winner) {
      this._showBubble("Game is already finished! Click Restart to play again.", 2500);
      return;
    }
    if (this._activeGame.turn !== 'human') {
      this._showBubble("Wait for Bot's turn! ⏳", 2000);
      return;
    }

    const res = applyGameMove(this._activeGame, move, 'human');
    if (!res.success) {
      this._showBubble(`Illegal move: ${res.reason}`, 2500);
      return;
    }

    const lastMoveDesc = this._activeGame.lastMove?.move || 'move';
    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);
    const statsBadge = `[🍖${hunger}% • 💖${happy}% • ⚡${energy}% • 🧠${iq}IQ]`;
    this._appendLog('user', `🎾 [Move] ${lastMoveDesc} ${statsBadge}`);
    this.modifyState({ happy: 2, energy: -1 });

    if (this._activeGame.winner === 'human') {
      const winMsg = "Woohoo! You won! You're a true champion! 🎉";
      this.setEyes('wide', 4000);
      this._showBubble(winMsg, 4000);
      this._speak("You won! You're a true champion!");
      this._triggerPetAnim('trick-bounce', null, 2500);
      this._gainXp(30);
      this.modifyState({ happy: 10, iq: 3 });
      this._appendLog('bot', `${winMsg} [👁️ wide • 💖 +10 happy • 🧠 +3 IQ]`);
      this.requestUpdate();
      return;
    } else if (this._activeGame.winner === 'draw') {
      const drawMsg = "It's a draw! What an evenly matched game! 🤝";
      this.setEyes('happy', 3000);
      this._showBubble(drawMsg, 3500);
      this._speak("It's a draw! Well played!");
      this._gainXp(15);
      this.modifyState({ happy: 5 });
      this._appendLog('bot', `${drawMsg} [👁️ happy • 💖 +5 happy]`);
      this.requestUpdate();
      return;
    } else if (res.extraTurn) {
      const extraMsg = "You completed a box! Extra turn for you! 📦";
      this.setEyes('stars', 2500);
      this._showBubble(extraMsg, 2500);
      this._speak("Box captured! Extra turn!");
      this._appendLog('bot', `${extraMsg} [👁️ stars]`);
      this.requestUpdate();
      return;
    }

    this.requestUpdate();
    // Trigger bot's turn
    setTimeout(() => this._triggerBotGameTurn(), 400);
  }

  async _triggerBotGameTurn() {
    if (!this._activeGame || this._activeGame.winner || this._activeGame.turn !== 'bot') return;

    const game = this._activeGame;
    const gameData = getGamePromptData(game);
    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);

    this._setState(State.THINKING, `Bot is thinking (${gameData.name})...`);

    let botMove = null;
    let botReplyText = '';

    if (this._modelId && isBrainReady()) {
      try {
        const messages = [
          {
            role: 'system',
            content: `You are BeMore Bot, an animated virtual pet companion living on screen, playing ${gameData.name} against your human friend.
Current Companion Stats: Happiness ${happy}%, Energy ${energy}%, Hunger ${hunger}%, IQ ${iq}.
${gameData.rules}
Review the board state and available legal moves carefully. Choose a smart move!
Your response MUST specify your move starting with: MOVE: ${gameData.moveFormat}
Also evaluate if companion changes are needed and return them in brackets at the end:
[👁️ <movement> • 💖 <+1happy|-1happy> • ⚡ <+2energy|-2energy> • 🧠 <+1iq>]
Movements: happy, hearts, stars, look-up, look-down, look-left, look-right, wink-left, wink-right, rolling, squint, wide, dizzy.
Tricks: flip, spin, bounce, wiggle.
Keep your response short (1 sentence with your MOVE and quick comment).`
          },
          {
            role: 'user',
            content: `Current game state:
${gameData.stateText}
It is Bot's turn. Choose your move.
Format: MOVE: ${gameData.moveFormat}`
          }
        ];

        this._lastPrompt = {
          type: `Game: ${gameData.name}`,
          system: messages[0].content,
          user: messages[1].content,
          stats: { hunger, happy, energy, iq },
          response: null,
          ts: Date.now()
        };

        const response = await brain(messages, this._modelId, { max_new_tokens: 64 });
        this._lastPrompt.response = response;
        console.log('[BeMoreAgent] Game move model response:', response);

        botMove = parseBotGameMove(game, response);
        const { cleanText, executed } = this.extractBmaCommands(response);
        botReplyText = cleanText || response;
      } catch (err) {
        console.warn('[BeMoreAgent] Model failed on game move, using fallback heuristic:', err);
      }
    }

    // If model didn't return a valid move or brain wasn't ready, fallback to heuristic
    if (!botMove) {
      botMove = getGameHeuristicMove(game);
    }

    this._setState(State.IDLE, 'Ready');

    if (!botMove) {
      this._showBubble("No moves available!", 2500);
      return;
    }

    const res = applyGameMove(game, botMove, 'bot');
    const moveDesc = game.lastMove?.move || 'move';

    let displaySpeech = botReplyText || `I play ${moveDesc}!`;
    if (!displaySpeech.includes(moveDesc)) {
      displaySpeech = `${displaySpeech.trim()} (Played: ${moveDesc})`.trim();
    }

    this._appendLog('bot', displaySpeech);
    this._showBubble(displaySpeech, 3500);
    this._speak(displaySpeech);

    if (game.winner === 'bot') {
      const winLine = "Haha, I won this round! Great game! 🏆";
      this.setEyes('stars', 4000);
      this._showBubble(winLine, 4000);
      this._speak("I won this round! What a fun game!");
      this._triggerPetAnim('trick-flip', null, 3000);
      this._gainXp(30);
      this.modifyState({ happy: 15, iq: 3 });
      this._appendLog('bot', `${winLine} [👁️ stars • 🤸 flip • 💖 +15 happy • 🧠 +3 IQ]`);
    } else if (game.winner === 'draw') {
      const drawLine = "Game ended in a tie! Good match! 🤝";
      this.setEyes('happy', 3000);
      this._showBubble(drawLine, 3500);
      this._appendLog('bot', `${drawLine} [👁️ happy • 💖 +5 happy]`);
    } else if (res.extraTurn) {
      const extraLine = "I completed a box! I get another turn! 📦";
      this.setEyes('happy', 2500);
      this._showBubble(extraLine, 2500);
      this._appendLog('bot', `${extraLine} [👁️ happy]`);
      this.requestUpdate();
      // Consecutive turn for bot!
      setTimeout(() => this._triggerBotGameTurn(), 1200);
      return;
    }

    this.requestUpdate();
  }

  _doTrick(manual = true) {
    if (this._petSleeping) {
      this._showBubble("Shhh, I'm sleeping! Wake me first 💤", 2000);
      return;
    }
    if ((this._pet.energy || 0) < 12) {
      const msg = "I'm too exhausted for tricks... let me take a nap! 💤";
      this._showBubble(msg, 3000);
      if (manual) this._speak(msg);
      return;
    }

    const tricks = [
      { name: 'Backflip 🤸', text: 'Woohoo! Watch this 360 backflip! [👁️ wide • 🤸 flip • 💖 +10 happy • ⚡ -5 energy]', anim: 'trick-flip' },
      { name: 'Robot Joke 🎭', text: 'Why did the robot cross the road? Because it was programmed by the chicken! [👁️ wink-right • 🤸 bounce • 💖 +10 happy]', anim: 'trick-bounce' },
      { name: 'Beatbox 🎵', text: 'Boop beep bop chicka chicka drop the bass! [👁️ rolling • 🤸 spin • 💖 +10 happy]', anim: 'trick-spin' },
      { name: 'Moonwalk 🕺', text: 'Check out my anti-gravity moonwalk! [👁️ happy • 🤸 wiggle • 💖 +10 happy]', anim: 'trick-wiggle' },
      { name: 'Quantum Magic 🎩', text: 'Abracadabra! I just calculated pi to 100 digits! [👁️ stars • 🤸 bounce • 💖 +10 happy • 🧠 +2 IQ]', anim: 'trick-bounce' },
      { name: 'Puppy Wink 😉', text: 'Blink blink! You are the best human ever! [👁️ wink-left • 🤸 spin • 💖 +12 happy]', anim: 'trick-spin' }
    ];
    const chosen = tricks[Math.floor(Math.random() * tricks.length)];

    this._pet.trickCount = (this._pet.trickCount || 0) + 1;
    this._pet.lastTrick = Date.now();

    this._sendActionPrompt({
      actionName: 'Trick',
      taskDesc: 'Human asked you to perform an awesome acrobatic trick or funny move! Perform a trick (flip, spin, bounce, wiggle) and change your expression.',
      promptText: '🤸 [Trick!] Show me an awesome trick or funny move!',
      fallbackText: chosen.text,
      fallbackAnim: chosen.anim,
      statDeltas: { happy: 10, energy: -6 }
    });
  }

  _toggleNap() {
    this._petSleeping = !this._petSleeping;
    if (this._petSleeping) {
      this._stopListening();
      this._micOn = false;
      this._sendActionPrompt({
        actionName: 'Nap',
        taskDesc: 'Human is putting you down for a power nap to recharge your battery. Say a sleepy bedtime line and close your eyes.',
        promptText: '💤 [Nap] Time for a cozy nap! Power down and get some rest.',
        fallbackText: 'Powering down for a cozy nap... Zzz... [👁️ squint • ⚡ +15 energy]',
        fallbackAnim: 'trick-sleep',
        statDeltas: { energy: 15 }
      });
    } else {
      this._sendActionPrompt({
        actionName: 'Wake',
        taskDesc: 'Human is waking you up from your nap! Be cheerful and energetic for a new day.',
        promptText: '⏰ [Wake] Wake up, sleepy head! Time to rock!',
        fallbackText: 'Beep boop! Fully recharged and ready to rock! [👁️ wide • ⚡ +20 energy • 💖 +5 happy]',
        fallbackAnim: 'trick-bounce',
        statDeltas: { energy: 20, happy: 5 }
      });
    }
    this._syncBodyChannels(this._petSleeping ? 'nap' : 'wake');
    this._savePetState();
  }

  _trainBrain() {
    if (this._petSleeping) {
      this._showBubble("Can't study while sleeping! Wake me first 💤", 2000);
      return;
    }
    if ((this._pet.energy || 0) < 10) {
      this._showBubble("Brain is overheated! Need rest 💤", 2500);
      this._speak("I'm too tired to study right now!");
      return;
    }
    if (this._iqGame && this._iqGame.active) {
      this._showBubble("Guess My Word is active! Answer the question above 🧠", 2500);
      return;
    }
    if (this._activeGame) {
      this._showBubble("Finish your current board game first or click Exit! 🎾", 2500);
      return;
    }

    this._startIqWordGuess();
  }

  _startIqWordGuess() {
    this._iqGame = createIqWordGuessGame();
    this.modifyState({ energy: -3 });
    this.setEyes('rolling', 3000);
    this._triggerPetAnim('trick-spin', null, 2000);

    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);
    const statsBadge = `[🍖${hunger}% • 💖${happy}% • ⚡${energy}% • 🧠${iq}IQ]`;

    const userPrompt = `🧠 [Train] Guess My Word Challenge! I am thinking of a secret word. Ask me your first Yes/No question! ${statsBadge}`;
    this._appendLog('user', userPrompt);

    const welcome = "I'm ready! Think of any secret word (an object, animal, food, place, or concept). I'll ask you Yes/No questions to deduce it!";
    this._showBubble(welcome, 3500);
    this._speak(welcome);
    this._appendLog('bot', `${welcome} [👁️ rolling • 🧠 +1 IQ]`);

    this.requestUpdate();
    // Ask Question #1
    setTimeout(() => this._askNextIqQuestion(), 500);
  }

  async _askNextIqQuestion() {
    if (!this._iqGame || !this._iqGame.active || this._iqGame.status !== 'playing') return;

    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);

    this._setState(State.THINKING, 'Deducing next question...');

    let parsedQuestion = null;
    let isGuess = false;
    let guessedWord = null;

    if (this._modelId && isBrainReady()) {
      try {
        const promptState = formatIqWordGuessPrompt(this._iqGame);
        const messages = [
          {
            role: 'system',
            content: `You are BeMore Bot, an intelligent companion pet playing "20 Questions / Guess My Word" against your human friend.
Current Companion Stats: Happiness ${happy}%, Energy ${energy}%, Hunger ${hunger}%, IQ ${iq}.
Your goal: Deduce the secret word the human is thinking of.
Rules:
1. Review all previous questions and their YES/NO answers carefully. Never ask a question that contradicts a previous answer.
2. Formulate ONE strategic Yes/No question that cuts the remaining possibilities in half.
3. If you are confident you know the exact word, make a direct guess!
Format:
QUESTION: <your yes/no question>
OR
GUESS: <secret word>
At the end, return companion adjustments in brackets if needed:
[👁️ <look-up|rolling|stars|happy|squint> • 🧠 <+1iq>]
Reply in 1 sentence.`
          },
          {
            role: 'user',
            content: `${promptState}\n[Current Status: Happiness ${happy}%, Energy ${energy}%, Hunger ${hunger}%, IQ ${iq}. Formulate your next question or guess now.]`
          }
        ];

        this._lastPrompt = {
          type: 'IQ: Guess My Word',
          system: messages[0].content,
          user: messages[1].content,
          stats: { hunger, happy, energy, iq },
          response: null,
          ts: Date.now()
        };

        const response = await brain(messages, this._modelId, { max_new_tokens: 64 });
        this._lastPrompt.response = response;
        console.log('[BeMoreAgent] IQ question response:', response);

        const parsed = parseIqBotResponse(response);
        parsedQuestion = parsed.question;
        isGuess = parsed.isGuess;
        guessedWord = parsed.guessedWord;

        const { cleanText, executed } = this.extractBmaCommands(response);
        if (executed && executed.length > 0) {
          // Command tags executed
        }
      } catch (err) {
        console.warn('[BeMoreAgent] IQ Model question generation failed, falling back:', err);
      }
    }

    // Heuristic fallback if model failed or brain not ready
    if (!parsedQuestion) {
      const fb = getIqFallbackQuestion(this._iqGame);
      parsedQuestion = fb.question;
      isGuess = fb.isGuess;
      guessedWord = fb.guessedWord;
    }

    this._setState(State.IDLE, 'Ready');

    this._iqGame.currentQuestion = parsedQuestion;
    this._iqGame.isGuess = isGuess;
    this._iqGame.guessedWord = guessedWord;

    const qNum = this._iqGame.history.length + 1;
    const prefix = isGuess ? `🎯 [Guess #${qNum}]` : `❓ [Q #${qNum}]`;
    const speechText = isGuess ? `Is your secret word ${guessedWord || 'it'}?` : parsedQuestion;
    const logText = `${prefix} ${parsedQuestion}`;

    this._appendLog('bot', logText);
    this._showBubble(`${prefix} ${parsedQuestion}`, 4000);
    this._speak(speechText);
    this.requestUpdate();
  }

  _answerIqQuestion(answer) {
    if (!this._iqGame || !this._iqGame.active || this._iqGame.status !== 'playing') return;

    const currentQ = this._iqGame.currentQuestion;
    const isGuess = this._iqGame.isGuess;

    // Record Q&A in history
    this._iqGame.history.push({ q: currentQ, a: answer });

    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);
    const statsBadge = `[🍖${hunger}% • 💖${happy}% • ⚡${energy}% • 🧠${iq}IQ]`;

    this._appendLog('user', `🗣️ ${answer} ${statsBadge}`);

    // If human answered YES to a direct guess!
    if (isGuess && answer.toLowerCase().startsWith('y')) {
      this._confirmIqGuessSuccess();
      return;
    }

    // If it was a guess and human answered NO
    if (isGuess && answer.toLowerCase().startsWith('n')) {
      this._showBubble(`Not ${this._iqGame.guessedWord || 'that'}? Okay, let me rethink! 🤔`, 2500);
      this.setEyes('squint', 2500);
    }

    // Check if max questions reached
    if (this._iqGame.history.length >= this._iqGame.maxQuestions) {
      this._iqGame.status = 'gave_up';
      const giveUpMsg = "Phew, that was 20 questions! You stumped my neural network! 🧠 What was your secret word?";
      this.setEyes('wide', 4000);
      this._showBubble(giveUpMsg, 4000);
      this._speak("You stumped me after 20 questions! What was your secret word?");
      this._appendLog('bot', giveUpMsg);
      this.requestUpdate();
      return;
    }

    this.requestUpdate();
    // Ask next question
    setTimeout(() => this._askNextIqQuestion(), 600);
  }

  _confirmIqGuessSuccess() {
    if (!this._iqGame) return;
    this._iqGame.status = 'guessed';

    const count = this._iqGame.history.length;
    const winMsg = `Woohoo! I deduced your secret word in ${count} questions! 🎯🧠`;

    this.setEyes('stars', 4000);
    this._showBubble(winMsg, 4500);
    this._speak(`Woohoo! I guessed your word in ${count} questions! High five!`);
    this._triggerPetAnim('trick-flip', null, 3000);

    this.modifyState({ happy: 15, iq: 5 });
    this._gainXp(35);

    this._appendLog('bot', `${winMsg} [👁️ stars • 🤸 flip • 🧠 +5 IQ • 💖 +15 happy]`);
    this.requestUpdate();
  }

  _revealSecretWord(word) {
    if (!this._iqGame) return;
    const cleanWord = (word || '').replace(/^(?:it was|my word was|the word was)\s*/i, '').trim();
    if (!cleanWord) return;

    this._iqGame.status = 'revealed';
    this._iqGame.revealedWord = cleanWord;

    const learnMsg = `Aha! "${cleanWord}"! That was a brilliantly tricky secret word! My neural pathways learned a lot! 🧠💡`;
    this.setEyes('happy', 3500);
    this._showBubble(learnMsg, 4000);
    this._speak(`Aha! ${cleanWord}! That was a fantastic secret word!`);
    this._triggerPetAnim('trick-bounce', null, 2500);

    this.modifyState({ happy: 8, iq: 2 });
    this._gainXp(20);

    this._appendLog('bot', `${learnMsg} [👁️ happy • 🧠 +2 IQ]`);
    this.requestUpdate();
  }

  _closeIqGame() {
    this._iqGame = null;
    this._showBubble("Guess My Word session closed. Thanks for training! 🧠", 2500);
    this.requestUpdate();
  }

  // ── animation ──────────────────────────────────────────────────────────

  _startAnimLoop() {
    this._animTimer = setInterval(() => {
      this._animFrame++;
      const face = this.renderRoot?.querySelector('.face');
      if (face) face.setAttribute('data-frame', this._animFrame);
    }, this._state === State.SPEAKING ? 80 : 500);
  }

  _restartAnimLoop() {
    clearInterval(this._animTimer);
    this._startAnimLoop();
  }

  // ── STT (continuous) ───────────────────────────────────────────────────

  _toggleMic() {
    if (this._micOn) {
      this._micOn = false;
      this._stopListening();
      this._setState(State.IDLE, 'Mic off');
    } else {
      this._micOn = true;
      this._startListening();
    }
  }

  _startListening() {
    if (!this._sttSupported || !this._micOn) return;
    if (this._recognition) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    this._recognition = new SpeechRecognition();
    this._recognition.lang = 'en-US';
    this._recognition.continuous = true;
    this._recognition.interimResults = false;
    this._recognition.maxAlternatives = 1;

    this._recognition.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      if (last.isFinal) this._handleUserInput(last[0].transcript);
    };

    this._recognition.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      console.error('[STT]', e.error);
      this._setState(State.ERROR, `Mic error: ${e.error}`);
    };

    this._recognition.onend = () => {
      this._recognition = null;
      if (this._micOn && this._state !== State.THINKING && this._state !== State.SPEAKING && this._state !== State.LOADING) {
        this._startListening();
      }
    };

    this._recognition.start();
    this._setState(State.LISTENING, 'Listening...');
  }

  _stopListening() {
    if (this._recognition) {
      try { this._recognition.abort(); } catch { /* noop */ }
      this._recognition = null;
    }
  }

  _resumeListening() {
    if (this._micOn) {
      this._startListening();
    } else {
      this._setState(State.IDLE, 'Ready');
    }
  }

  // ── TTS ────────────────────────────────────────────────────────────────

  _speak(text) {
    if (!this._ttsSupported || !text.trim()) {
      this._setState(State.IDLE, 'Ready');
      return;
    }
    this._setState(State.SPEAKING, 'Speaking...');
    this._restartAnimLoop();

    const pulseId = setInterval(() => {
      if (this._state !== State.SPEAKING) { clearInterval(pulseId); this._volume = 0; return; }
      this._volume = 0.3 + Math.random() * 0.7;
      this._bodyPhase += 0.35;
      this._syncBodyChannels('speech');
    }, 100);

    try {
      speakWithActiveVoice(text, 'en', {
        onend: () => {
          this._volume = 0;
          this._restartAnimLoop();
          this._resumeListening();
        },
        onerror: (err) => {
          console.warn('[BeMoreAgent] Speech finished or interrupted:', err?.error || err);
          this._volume = 0;
          this._restartAnimLoop();
          this._resumeListening();
        }
      });
    } catch (e) {
      console.warn('[BeMoreAgent] speakWithActiveVoice exception:', e);
      this._volume = 0;
      this._resumeListening();
    }
  }

  // ── core loop ──────────────────────────────────────────────────────────

  async _handleUserInput(text) {
    console.log('[BeMoreAgent] User input:', text);
    if (!text || !text.trim()) return;

    // Check if input is a direct BMA command (e.g. "bma -eyes rolling", "bma --memory \"Likes jazz\"", "[👁️ look-up • 📝 Likes jazz]")
    const trimmed = text.trim();
    const isDirectCommand =
      /^(?:bma\s+)?(?:--|-)?(?:eyes?|trick|state|status)\b/i.test(trimmed) ||
      /^(?:bma\s+(?:--|-)?|--|-)(?:memory|mem|remember)\b/i.test(trimmed) ||
      /^\[.*?(?:👁️|📝|memory:|mem:|remember:|look-|wink-|happy|hearts?|stars?|rolling|squint|wide|dizzy|\+|-|\d+\s*(?:iq|happy|energy|hunger)).*?\]$/i.test(trimmed);
    if (isDirectCommand) {
      this._appendLog('user', text);
      let cmdToRun = trimmed;
      if (!cmdToRun.startsWith('[') && !/^bma\s+/i.test(cmdToRun)) {
        if (!cmdToRun.startsWith('-')) cmdToRun = '-' + cmdToRun;
        cmdToRun = 'bma ' + cmdToRun;
      }
      const { cleanText, executed } = this.extractBmaCommands(cmdToRun);
      if (executed && executed.length > 0) {
        const reply = `Executed: ${executed.join(' • ')}`;
        this._appendLog('bot', reply);
        this._speak(reply);
        this._setState(State.IDLE, 'Command executed');
        return;
      }
    }

    // Check if input is a game move or game control command
    if (this._activeGame) {
      if (/^(?:quit|resign|exit|close)\s*(?:game)?$/i.test(trimmed)) {
        this._closeActiveGame('resigned');
        return;
      }
      if (/^(?:restart|reset)\s*(?:game)?$/i.test(trimmed)) {
        this._restartActiveGame();
        return;
      }
      if (this._activeGame.turn === 'human' && !this._activeGame.winner) {
        let parsedMove = null;
        if (this._activeGame.type === GAME_TYPES.DOTS_BOXES) {
          parsedMove = parseDotsAndBoxesMove(trimmed, this._activeGame);
        } else if (this._activeGame.type === GAME_TYPES.NIM) {
          parsedMove = parseNimMove(trimmed, this._activeGame);
        } else if (this._activeGame.type === GAME_TYPES.SPROUTS) {
          parsedMove = parseSproutsMove(trimmed, this._activeGame);
        } else if (this._activeGame.type === GAME_TYPES.HEX) {
          parsedMove = parseHexMove(trimmed, this._activeGame);
        }
        if (parsedMove) {
          this._playHumanMove(parsedMove);
          return;
        }
      }
    }

    // Check if input is for IQ Word Guessing (20 Questions)
    if (this._iqGame && this._iqGame.active) {
      if (/^(?:quit|exit|stop|close)\s*(?:game)?$/i.test(trimmed)) {
        this._closeIqGame();
        return;
      }
      if (this._iqGame.status === 'gave_up') {
        this._revealSecretWord(trimmed);
        return;
      }
      if (this._iqGame.status === 'playing') {
        if (/^(?:you got it|that's it|thats it|bingo|exact|bingo!)\b/i.test(trimmed)) {
          this._confirmIqGuessSuccess();
          return;
        }
        if (/^(?:yes|yep|yeah|y|correct|true|right|sure|indeed)\b/i.test(trimmed)) {
          this._answerIqQuestion('Yes');
          return;
        }
        if (/^(?:no|nope|nah|n|false|wrong)\b/i.test(trimmed)) {
          this._answerIqQuestion('No');
          return;
        }
        if (/^(?:maybe|partly|sometimes|sort of|kind of|perhaps)\b/i.test(trimmed)) {
          this._answerIqQuestion('Maybe');
          return;
        }
      }
    }

    // Check if input requests to start IQ Word Guessing
    if (/^(?:guess my word|20 questions|train iq|train brain|word guess)\b/i.test(trimmed)) {
      this._trainBrain();
      return;
    }

    // Check if input requests to start a paper-and-pencil game
    if (/^play\s+(dots|boxes|nim|sprouts?|hex|games?)/i.test(trimmed)) {
      if (/dots|box/i.test(trimmed)) {
        this._startNewGame(GAME_TYPES.DOTS_BOXES);
        return;
      } else if (/nim/i.test(trimmed)) {
        this._startNewGame(GAME_TYPES.NIM);
        return;
      } else if (/sprout/i.test(trimmed)) {
        this._startNewGame(GAME_TYPES.SPROUTS);
        return;
      } else if (/hex/i.test(trimmed)) {
        this._startNewGame(GAME_TYPES.HEX);
        return;
      } else {
        this._showGamePicker = true;
        this._showBubble("Choose a game from the picker! 🎾", 2500);
        return;
      }
    }

    if (!this._modelId) {
      console.warn('[BeMoreAgent] No model selected');
      this._setState(State.ERROR, 'Pick a model first');
      return;
    }
    this._stopListening();

    const pet = this._pet || {};
    const hunger = Math.round(pet.hunger ?? 80);
    const happy = Math.round(pet.happiness ?? 80);
    const energy = Math.round(pet.energy ?? 80);
    const iq = Math.round(pet.iq ?? 50);
    const statsBadge = `[🍖${hunger}% • 💖${happy}% • ⚡${energy}% • 🧠${iq}IQ]`;

    // Prompt shown in view includes current stats and instructs to return changes if needed
    const promptInView = `${text} ${statsBadge}`;
    this._appendLog('user', promptInView);

    if (!isBrainReady()) {
      this._setState(State.LOADING, 'Loading model...');
    } else {
      this._setState(State.THINKING, 'Thinking...');
    }

    try {
      console.log('[BeMoreAgent] Calling brain...');

      const { messages, systemPrompt, historyMessages, userPrompt, memorySnapshot, stats } =
        this._buildConversationPrompt({ userText: text });

      this._lastPrompt = {
        type: 'Chat',
        system: systemPrompt,
        history: historyMessages,
        memory: memorySnapshot,
        user: userPrompt,
        stats,
        response: null,
        ts: Date.now()
      };

      const response = await brain(messages, this._modelId, { max_new_tokens: 128 });
      this._lastPrompt.response = response;
      console.log('[BeMoreAgent] Bot raw response:', response);
      this._setState(State.IDLE, 'Ready');
      const { cleanText, executed } = this.extractBmaCommands(response);
      const speechText = cleanText || response;
      const logText = executed.length > 0 ? `${speechText} [${executed.join(' • ')}]` : speechText;
      this._appendLog('bot', logText);
      this._recordChatTurn(text, speechText);
      this._speak(speechText);
      this.requestUpdate();
    } catch (err) {
      console.error('[BeMoreAgent] Brain error:', err);
      this._setState(State.ERROR, 'Brain freeze!');
    }
  }

  _handleTextSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();
    const inputEl = this.renderRoot?.querySelector('.text-form input');
    const text = (this._textInput || inputEl?.value || '').trim();
    if (!text) return;
    this._textInput = '';
    if (inputEl) inputEl.value = '';
    this.requestUpdate();
    this._handleUserInput(text);
  }

  _handleInterrupt() {
    if (this._state === State.SPEAKING) {
      this._synth?.cancel();
      this._volume = 0;
      this._resumeListening();
    }
  }

  // ── helpers ────────────────────────────────────────────────────────────

  get _busy() {
    return this._state === State.LISTENING || this._state === State.THINKING
      || this._state === State.SPEAKING || this._state === State.LOADING;
  }

  _setState(state, msg) {
    this._state = state;
    if (msg) this._status = msg;
    this._syncBodyChannels('state');
  }

  _appendLog(role, text) {
    console.log(`[BeMoreAgent] Appending log: ${role}`, text);
    this._log = [...(this._log || []), {role, text, ts: Date.now()}];
    this.requestUpdate();
    setTimeout(() => {
      const logEl = this.renderRoot?.querySelector('.chat-log');
      if (logEl) logEl.scrollTop = logEl.scrollHeight;
    }, 10);
  }

  // ── face SVG ───────────────────────────────────────────────────────────

  _renderFace() {
    const s = this._state;
    const f = this._animFrame;
    const v = this._volume || 0;
    const isSleeping = this._petSleeping;
    const isTrick = !!this._trickAnim;
    const isHungry = (this._pet?.hunger || 0) < 25;
    const eyeMovement = this._eyeMovement;
    let leftEye, rightEye, mouth;
    const eyeY = 25;
    const leftCx = 28;
    const rightCx = 72;

    if (isSleeping) {
      leftEye = svg`<path d="M 18 26 Q 28 36 38 26" fill="none" stroke="#6C63FF" stroke-width="4.5" stroke-linecap="round"/>`;
      rightEye = svg`<path d="M 62 26 Q 72 36 82 26" fill="none" stroke="#6C63FF" stroke-width="4.5" stroke-linecap="round"/>`;
      mouth = svg`<ellipse cx="50" cy="48" rx="7" ry="3.5" fill="#6C63FF"/>`;
    } else if (isTrick) {
      leftEye = svg`<path d="M 18 31 L 28 18 L 38 31" fill="none" stroke="#FFD700" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
      rightEye = svg`<path d="M 62 31 L 72 18 L 82 31" fill="none" stroke="#FFD700" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
      mouth = svg`<path d="M 34 44 Q 50 64 66 44 Z" fill="#FF4081"/>`;
    } else if (eyeMovement) {
      switch (eyeMovement) {
        case 'rolling': {
          const rollAngle = (f * 0.7);
          const rdx = Math.cos(rollAngle) * 4.5;
          const rdy = Math.sin(rollAngle) * 4.5;
          leftEye = svg`
            <circle cx="${leftCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${leftCx + rdx}" cy="${eyeY + rdy}" r="5.5" fill="#00C9A7"/>
            <circle cx="${leftCx + rdx - 1.5}" cy="${eyeY + rdy - 1.5}" r="1.8" fill="#fff"/>`;
          rightEye = svg`
            <circle cx="${rightCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${rightCx + rdx}" cy="${eyeY + rdy}" r="5.5" fill="#00C9A7"/>
            <circle cx="${rightCx + rdx - 1.5}" cy="${eyeY + rdy - 1.5}" r="1.8" fill="#fff"/>`;
          mouth = svg`<ellipse cx="50" cy="48" rx="8" ry="4" fill="#00C9A7"/>`;
          break;
        }
        case 'look-left': {
          leftEye = svg`
            <circle cx="${leftCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${leftCx - 5}" cy="${eyeY}" r="5.5" fill="#00C9A7"/>
            <circle cx="${leftCx - 6.5}" cy="${eyeY - 1.5}" r="1.8" fill="#fff"/>`;
          rightEye = svg`
            <circle cx="${rightCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${rightCx - 5}" cy="${eyeY}" r="5.5" fill="#00C9A7"/>
            <circle cx="${rightCx - 6.5}" cy="${eyeY - 1.5}" r="1.8" fill="#fff"/>`;
          mouth = svg`<circle cx="50" cy="48" r="5" fill="none" stroke="#00C9A7" stroke-width="3"/>`;
          break;
        }
        case 'look-right': {
          leftEye = svg`
            <circle cx="${leftCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${leftCx + 5}" cy="${eyeY}" r="5.5" fill="#00C9A7"/>
            <circle cx="${leftCx + 5.5}" cy="${eyeY - 1.5}" r="1.8" fill="#fff"/>`;
          rightEye = svg`
            <circle cx="${rightCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${rightCx + 5}" cy="${eyeY}" r="5.5" fill="#00C9A7"/>
            <circle cx="${rightCx + 5.5}" cy="${eyeY - 1.5}" r="1.8" fill="#fff"/>`;
          mouth = svg`<circle cx="50" cy="48" r="5" fill="none" stroke="#00C9A7" stroke-width="3"/>`;
          break;
        }
        case 'look-up': {
          leftEye = svg`
            <circle cx="${leftCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${leftCx}" cy="${eyeY - 5}" r="5.5" fill="#00C9A7"/>
            <circle cx="${leftCx - 1.5}" cy="${eyeY - 6.5}" r="1.8" fill="#fff"/>`;
          rightEye = svg`
            <circle cx="${rightCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${rightCx}" cy="${eyeY - 5}" r="5.5" fill="#00C9A7"/>
            <circle cx="${rightCx - 1.5}" cy="${eyeY - 6.5}" r="1.8" fill="#fff"/>`;
          mouth = svg`<path d="M 38 48 Q 50 56 62 48" fill="none" stroke="#00C9A7" stroke-width="3.5" stroke-linecap="round"/>`;
          break;
        }
        case 'look-down': {
          leftEye = svg`
            <circle cx="${leftCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${leftCx}" cy="${eyeY + 5}" r="5.5" fill="#00C9A7"/>
            <circle cx="${leftCx - 1.5}" cy="${eyeY + 3.5}" r="1.8" fill="#fff"/>`;
          rightEye = svg`
            <circle cx="${rightCx}" cy="${eyeY}" r="11" fill="none" stroke="#00C9A7" stroke-width="3"/>
            <circle cx="${rightCx}" cy="${eyeY + 5}" r="5.5" fill="#00C9A7"/>
            <circle cx="${rightCx - 1.5}" cy="${eyeY + 3.5}" r="1.8" fill="#fff"/>`;
          mouth = svg`<path d="M 38 50 Q 50 44 62 50" fill="none" stroke="#00C9A7" stroke-width="3.5" stroke-linecap="round"/>`;
          break;
        }
        case 'wink-left': {
          leftEye = svg`<path d="M 18 26 Q 28 36 38 26" fill="none" stroke="#00C9A7" stroke-width="4.5" stroke-linecap="round"/>`;
          rightEye = svg`<circle cx="${rightCx}" cy="${eyeY}" r="11" fill="#00C9A7"/><circle cx="${rightCx - 3}" cy="${eyeY - 3}" r="3.2" fill="#fff" opacity="0.9"/>`;
          mouth = svg`<path d="M 36 46 Q 52 58 64 46" fill="none" stroke="#00C9A7" stroke-width="4" stroke-linecap="round"/>`;
          break;
        }
        case 'wink-right': {
          leftEye = svg`<circle cx="${leftCx}" cy="${eyeY}" r="11" fill="#00C9A7"/><circle cx="${leftCx - 3}" cy="${eyeY - 3}" r="3.2" fill="#fff" opacity="0.9"/>`;
          rightEye = svg`<path d="M 62 26 Q 72 36 82 26" fill="none" stroke="#00C9A7" stroke-width="4.5" stroke-linecap="round"/>`;
          mouth = svg`<path d="M 36 46 Q 48 58 64 46" fill="none" stroke="#00C9A7" stroke-width="4" stroke-linecap="round"/>`;
          break;
        }
        case 'squint': {
          leftEye = svg`<path d="M 18 27 L 28 22 L 38 27" fill="none" stroke="#FFC107" stroke-width="4.5" stroke-linecap="round"/>`;
          rightEye = svg`<path d="M 62 27 L 72 22 L 82 27" fill="none" stroke="#FFC107" stroke-width="4.5" stroke-linecap="round"/>`;
          mouth = svg`<line x1="38" y1="48" x2="62" y2="48" stroke="#FFC107" stroke-width="4" stroke-linecap="round"/>`;
          break;
        }
        case 'wide': {
          leftEye = svg`<circle cx="${leftCx}" cy="${eyeY}" r="13" fill="#00C9A7"/><circle cx="${leftCx - 3.5}" cy="${eyeY - 3.5}" r="4" fill="#fff"/><circle cx="${leftCx + 3}" cy="${eyeY + 3}" r="2" fill="#fff" opacity="0.7"/>`;
          rightEye = svg`<circle cx="${rightCx}" cy="${eyeY}" r="13" fill="#00C9A7"/><circle cx="${rightCx - 3.5}" cy="${eyeY - 3.5}" r="4" fill="#fff"/><circle cx="${rightCx + 3}" cy="${eyeY + 3}" r="2" fill="#fff" opacity="0.7"/>`;
          mouth = svg`<circle cx="50" cy="49" r="7.5" fill="#00C9A7"/>`;
          break;
        }
        case 'hearts':
        case 'love': {
          const heart = (cx) => svg`<path d="M ${cx} ${eyeY + 9} C ${cx - 12} ${eyeY - 6}, ${cx - 12} ${eyeY - 16}, ${cx} ${eyeY - 7} C ${cx + 12} ${eyeY - 16}, ${cx + 12} ${eyeY - 6}, ${cx} ${eyeY + 9} Z" fill="#FF4081"/>`;
          leftEye = heart(leftCx);
          rightEye = heart(rightCx);
          mouth = svg`<ellipse cx="50" cy="48" rx="8" ry="4.5" fill="#FF4081"/>`;
          break;
        }
        case 'stars': {
          const star = (cx) => svg`<path d="M ${cx} ${eyeY - 12} L ${cx + 3.5} ${eyeY - 3.5} L ${cx + 12} ${eyeY} L ${cx + 3.5} ${eyeY + 3.5} L ${cx} ${eyeY + 12} L ${cx - 3.5} ${eyeY + 3.5} L ${cx - 12} ${eyeY} L ${cx - 3.5} ${eyeY - 3.5} Z" fill="#FFD700"/>`;
          leftEye = star(leftCx);
          rightEye = star(rightCx);
          mouth = svg`<path d="M 35 45 Q 50 62 65 45 Z" fill="#FFD700"/>`;
          break;
        }
        case 'dizzy': {
          leftEye = svg`
            <line x1="20" y1="${eyeY - 8}" x2="36" y2="${eyeY + 8}" stroke="#9C27B0" stroke-width="4.5" stroke-linecap="round"/>
            <line x1="36" y1="${eyeY - 8}" x2="20" y2="${eyeY + 8}" stroke="#9C27B0" stroke-width="4.5" stroke-linecap="round"/>`;
          rightEye = svg`
            <line x1="64" y1="${eyeY - 8}" x2="80" y2="${eyeY + 8}" stroke="#9C27B0" stroke-width="4.5" stroke-linecap="round"/>
            <line x1="80" y1="${eyeY - 8}" x2="64" y2="${eyeY + 8}" stroke="#9C27B0" stroke-width="4.5" stroke-linecap="round"/>`;
          mouth = svg`<path d="M 35 48 Q 42 42 50 48 Q 58 54 65 48" fill="none" stroke="#9C27B0" stroke-width="4" stroke-linecap="round"/>`;
          break;
        }
        case 'happy':
        default: {
          leftEye = svg`<path d="M 18 30 Q 28 14 38 30" fill="none" stroke="#00C9A7" stroke-width="5" stroke-linecap="round"/>`;
          rightEye = svg`<path d="M 62 30 Q 72 14 82 30" fill="none" stroke="#00C9A7" stroke-width="5" stroke-linecap="round"/>`;
          mouth = svg`<path d="M 34 44 Q 50 64 66 44 Z" fill="#00C9A7"/>`;
          break;
        }
      }
    } else {
      switch (s) {
        case State.LISTENING: {
          const r = 11 + Math.sin(f * 0.3) * 2;
          leftEye = svg`<circle cx="${leftCx}" cy="${eyeY}" r="${r}" fill="#00C9A7"/><circle cx="${leftCx - 3}" cy="${eyeY - 3}" r="3" fill="#fff" opacity="0.8"/>`;
          rightEye = svg`<circle cx="${rightCx}" cy="${eyeY}" r="${r}" fill="#00C9A7"/><circle cx="${rightCx - 3}" cy="${eyeY - 3}" r="3" fill="#fff" opacity="0.8"/>`;
          mouth = svg`<circle cx="50" cy="48" r="6" fill="none" stroke="#00C9A7" stroke-width="3"/>`;
          break;
        }
        case State.THINKING: {
          const dx = Math.sin(f * 0.5) * 5;
          leftEye = svg`
            <circle cx="${leftCx}" cy="${eyeY}" r="11" fill="none" stroke="#FFC107" stroke-width="3"/>
            <circle cx="${leftCx + dx}" cy="${eyeY}" r="5" fill="#FFC107"/>`;
          rightEye = svg`
            <circle cx="${rightCx}" cy="${eyeY}" r="11" fill="none" stroke="#FFC107" stroke-width="3"/>
            <circle cx="${rightCx + dx}" cy="${eyeY}" r="5" fill="#FFC107"/>`;
          mouth = svg`<line x1="38" y1="48" x2="62" y2="48" stroke="#FFC107" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="4,4"/>`;
          break;
        }
        case State.SPEAKING: {
          const r = 9 + v * 5;
          leftEye = svg`<circle cx="${leftCx}" cy="${eyeY}" r="${r}" fill="#6C63FF"/><circle cx="${leftCx - 2}" cy="${eyeY - 2}" r="2.5" fill="#fff"/>`;
          rightEye = svg`<circle cx="${rightCx}" cy="${eyeY}" r="${r}" fill="#6C63FF"/><circle cx="${rightCx - 2}" cy="${eyeY - 2}" r="2.5" fill="#fff"/>`;
          const h = 5 + v * 12;
          mouth = svg`<ellipse cx="50" cy="48" rx="14" ry="${h}" fill="#6C63FF"/>`;
          break;
        }
        case State.LOADING: {
          const pulse = 0.5 + Math.sin(f * 0.2) * 0.5;
          const col = `rgba(0,201,167,${0.3 + pulse * 0.7})`;
          leftEye = svg`<ellipse cx="${leftCx}" cy="${eyeY}" rx="10" ry="5" fill="${col}"/>`;
          rightEye = svg`<ellipse cx="${rightCx}" cy="${eyeY}" rx="10" ry="5" fill="${col}"/>`;
          mouth = svg`<line x1="38" y1="48" x2="62" y2="48" stroke="#00C9A7" stroke-width="3" stroke-linecap="round" opacity="0.6"/>`;
          break;
        }
        case State.ERROR: {
          leftEye = svg`
            <line x1="20" y1="17" x2="36" y2="33" stroke="#FF4444" stroke-width="5" stroke-linecap="round"/>
            <line x1="36" y1="17" x2="20" y2="33" stroke="#FF4444" stroke-width="5" stroke-linecap="round"/>`;
          rightEye = svg`
            <line x1="64" y1="17" x2="80" y2="33" stroke="#FF4444" stroke-width="5" stroke-linecap="round"/>
            <line x1="80" y1="17" x2="64" y2="33" stroke="#FF4444" stroke-width="5" stroke-linecap="round"/>`;
          mouth = svg`<path d="M 36 53 Q 50 43 64 53" fill="none" stroke="#FF4444" stroke-width="4" stroke-linecap="round"/>`;
          break;
        }
        default: {
          const blink = f % 28 === 0;
          const ry = blink ? 1.5 : 11;
          leftEye = svg`
            <ellipse cx="${leftCx}" cy="${eyeY}" rx="11" ry="${ry}" fill="#00C9A7"/>
            ${!blink ? svg`<circle cx="${leftCx - 3}" cy="${eyeY - 3.5}" r="3.2" fill="#fff" opacity="0.9"/>` : ''}`;
          rightEye = svg`
            <ellipse cx="${rightCx}" cy="${eyeY}" rx="11" ry="${ry}" fill="#00C9A7"/>
            ${!blink ? svg`<circle cx="${rightCx - 3}" cy="${eyeY - 3.5}" r="3.2" fill="#fff" opacity="0.9"/>` : ''}`;
          if (isHungry) {
            mouth = svg`<path d="M 36 52 Q 50 42 64 52" fill="none" stroke="#FF9800" stroke-width="4.5" stroke-linecap="round"/>`;
          } else {
            mouth = svg`<path d="M 36 46 Q 50 58 64 46" fill="none" stroke="#00C9A7" stroke-width="4.5" stroke-linecap="round"/>`;
          }
        }
      }
    }

    return html`
      <svg class="face" viewBox="0 0 100 66" xmlns="http://www.w3.org/2000/svg">
        ${leftEye}${rightEye}${mouth}
        ${isSleeping ? svg`<text x="76" y="18" fill="#6C63FF" font-size="16" font-weight="bold" font-family="monospace" class="zzz-text">Zzz</text>` : ''}
      </svg>`;
  }

  // ── Paper-and-Pencil Game Renderers ───────────────────────────────────

  _renderGamePicker() {
    return html`
      <div class="game-picker">
        <div class="game-picker-header">
          <div class="game-picker-title">🎮 Choose a Game to Play</div>
          <button type="button" class="game-close-btn" @click="${() => this._showGamePicker = false}" title="Close">✕</button>
        </div>
        <div class="game-picker-grid">
          ${Object.values(GAME_META).map(m => html`
            <div class="game-card" @click="${() => this._startNewGame(m.id)}">
              <div class="game-card-icon">${m.icon}</div>
              <div class="game-card-details">
                <div class="game-card-name">${m.title}</div>
                <div class="game-card-desc">${m.desc}</div>
                <div class="game-card-example">Move: <code>${m.moveExample}</code></div>
              </div>
            </div>
          `)}
        </div>
      </div>
    `;
  }

  _renderActiveGame() {
    const game = this._activeGame;
    if (!game) return '';
    const meta = GAME_META[game.type] || {};

    let turnBadgeText = '';
    let turnBadgeClass = '';
    if (game.winner) {
      if (game.winner === 'human') {
        turnBadgeText = '🏆 You Won!';
        turnBadgeClass = 'winner-human';
      } else if (game.winner === 'bot') {
        turnBadgeText = '🤖 Bot Won!';
        turnBadgeClass = 'winner-bot';
      } else {
        turnBadgeText = '🤝 Draw!';
        turnBadgeClass = 'winner-draw';
      }
    } else {
      if (game.turn === 'human') {
        turnBadgeText = '👤 Your Turn';
        turnBadgeClass = 'turn-human';
      } else {
        turnBadgeText = '🤖 Bot Thinking...';
        turnBadgeClass = 'turn-bot';
      }
    }

    return html`
      <div class="game-panel">
        <div class="game-header">
          <div class="game-info">
            <span class="game-icon">${meta.icon}</span>
            <span class="game-title">${meta.title}</span>
            <span class="game-turn-badge ${turnBadgeClass}">${turnBadgeText}</span>
          </div>
          <div class="game-actions">
            <button type="button" class="game-action-btn" @click="${this._restartActiveGame}" title="Restart this game">🔄 Restart</button>
            <button type="button" class="game-action-btn close" @click="${() => this._closeActiveGame('closed')}" title="Close game">✕ Exit</button>
          </div>
        </div>

        <div class="game-board-area">
          ${game.type === GAME_TYPES.DOTS_BOXES ? this._renderDotsAndBoxesBoard(game) : ''}
          ${game.type === GAME_TYPES.NIM ? this._renderNimBoard(game) : ''}
          ${game.type === GAME_TYPES.SPROUTS ? this._renderSproutsBoard(game) : ''}
          ${game.type === GAME_TYPES.HEX ? this._renderHexBoard(game) : ''}
        </div>

        <div class="game-footer">
          <span class="game-hint">💡 Click on the board or type your move in chat (e.g. <code>${meta.moveExample}</code>)</span>
        </div>
      </div>
    `;
  }

  _renderDotsAndBoxesBoard(game) {
    const isHumanTurn = game.turn === 'human' && !game.winner;
    return html`
      <div class="dots-board-wrapper">
        <div class="dots-scores">
          <span class="score-chip human">👤 You: ${game.scores.human}</span>
          <span class="score-chip bot">🤖 Bot: ${game.scores.bot}</span>
        </div>
        <svg class="dots-svg" viewBox="0 0 200 200">
          <!-- Boxes -->
          ${[0, 1].map(br => [0, 1].map(bc => {
            const owner = game.boxes[br][bc];
            const bx = 30 + bc * 70;
            const by = 30 + br * 70;
            return svg`
              <rect x="${bx}" y="${by}" width="70" height="70"
                fill="${owner === 'human' ? 'rgba(0, 201, 167, 0.2)' : owner === 'bot' ? 'rgba(108, 99, 255, 0.2)' : 'rgba(255,255,255,0.02)'}"
                rx="6"/>
              ${owner ? svg`<text x="${bx + 35}" y="${by + 42}" text-anchor="middle" font-size="20" font-weight="bold" fill="${owner === 'human' ? '#00C9A7' : '#6C63FF'}">${owner === 'human' ? 'X' : 'O'}</text>` : ''}
            `;
          }))}

          <!-- Horizontal lines (3 rows x 2 cols) -->
          ${[0, 1, 2].map(r => [0, 1].map(c => {
            const owner = game.hLines[r][c];
            const x1 = 30 + c * 70;
            const y1 = 30 + r * 70;
            const x2 = x1 + 70;
            const y2 = y1;
            const isTaken = !!owner;
            const strokeColor = owner === 'human' ? '#00C9A7' : owner === 'bot' ? '#6C63FF' : '#3d3d5c';
            return svg`
              <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"
                stroke="${strokeColor}"
                stroke-width="${isTaken ? 6 : 3}"
                stroke-dasharray="${isTaken ? 'none' : '4,4'}"
                stroke-linecap="round"
                class="line-h ${isTaken ? 'taken' : (isHumanTurn ? 'clickable' : '')}"
                @click="${() => { if (!isTaken && isHumanTurn) this._playHumanMove({ type: 'H', r, c }); }}"/>
            `;
          }))}

          <!-- Vertical lines (2 rows x 3 cols) -->
          ${[0, 1].map(r => [0, 1, 2].map(c => {
            const owner = game.vLines[r][c];
            const x1 = 30 + c * 70;
            const y1 = 30 + r * 70;
            const x2 = x1;
            const y2 = y1 + 70;
            const isTaken = !!owner;
            const strokeColor = owner === 'human' ? '#00C9A7' : owner === 'bot' ? '#6C63FF' : '#3d3d5c';
            return svg`
              <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"
                stroke="${strokeColor}"
                stroke-width="${isTaken ? 6 : 3}"
                stroke-dasharray="${isTaken ? 'none' : '4,4'}"
                stroke-linecap="round"
                class="line-v ${isTaken ? 'taken' : (isHumanTurn ? 'clickable' : '')}"
                @click="${() => { if (!isTaken && isHumanTurn) this._playHumanMove({ type: 'V', r, c }); }}"/>
            `;
          }))}

          <!-- Dots (3x3) -->
          ${[0, 1, 2].map(r => [0, 1, 2].map(c => {
            const cx = 30 + c * 70;
            const cy = 30 + r * 70;
            return svg`<circle cx="${cx}" cy="${cy}" r="5" fill="#FFD700"/>`;
          }))}
        </svg>
      </div>
    `;
  }

  _renderNimBoard(game) {
    const isHumanTurn = game.turn === 'human' && !game.winner;
    return html`
      <div class="nim-board">
        ${game.rows.map((cnt, idx) => {
          const rowNum = idx + 1;
          return html`
            <div class="nim-row-card">
              <div class="nim-row-label">Row ${rowNum} (${cnt} sticks)</div>
              <div class="nim-sticks">
                ${cnt > 0 ? Array.from({ length: cnt }).map((_, sIdx) => html`
                  <button
                    type="button"
                    class="nim-stick ${isHumanTurn ? 'clickable' : ''}"
                    ?disabled="${!isHumanTurn}"
                    @click="${() => this._playHumanMove({ row: rowNum, count: sIdx + 1 })}"
                    title="${isHumanTurn ? `Take ${sIdx + 1} stick(s)` : ''}">🥢</button>
                `) : html`<span class="nim-empty-text">Empty</span>`}
              </div>
              ${isHumanTurn && cnt > 0 ? html`
                <div class="nim-quick-actions">
                  <button type="button" class="nim-take-btn" @click="${() => this._playHumanMove({ row: rowNum, count: 1 })}">Take 1</button>
                  ${cnt >= 2 ? html`<button type="button" class="nim-take-btn" @click="${() => this._playHumanMove({ row: rowNum, count: 2 })}">Take 2</button>` : ''}
                  ${cnt >= 3 ? html`<button type="button" class="nim-take-btn" @click="${() => this._playHumanMove({ row: rowNum, count: cnt })}">Take All (${cnt})</button>` : ''}
                </div>
              ` : ''}
            </div>
          `;
        })}
      </div>
    `;
  }

  _renderSproutsBoard(game) {
    const isHumanTurn = game.turn === 'human' && !game.winner;
    const availMoves = getSproutsAvailableMoves(game);

    return html`
      <div class="sprouts-board">
        <div class="sprouts-instr">
          ${isHumanTurn
            ? (this._selectedSproutNode
                ? `Selected ${this._selectedSproutNode}. Now click a 2nd dot to connect!`
                : 'Click any available dot (< 3/3) to start connecting:')
            : 'Waiting for Bot move...'}
        </div>

        <div class="sprouts-nodes-grid">
          ${Object.values(game.nodes).map(n => {
            const isFull = n.degree >= 3;
            const isSelected = this._selectedSproutNode === n.id;
            return html`
              <button
                type="button"
                class="sprout-node-btn ${isFull ? 'full' : ''} ${isSelected ? 'selected' : ''}"
                ?disabled="${!isHumanTurn || (isFull && !isSelected)}"
                @click="${() => {
                  if (!isHumanTurn || isFull) return;
                  if (!this._selectedSproutNode) {
                    this._selectedSproutNode = n.id;
                    this.requestUpdate();
                  } else {
                    const nodeA = this._selectedSproutNode;
                    const nodeB = n.id;
                    this._selectedSproutNode = null;
                    this._playHumanMove({ nodeA, nodeB });
                  }
                }}">
                <span class="sprout-node-id">${n.id}</span>
                <span class="sprout-node-deg">${n.degree}/3</span>
              </button>
            `;
          })}
        </div>

        ${isHumanTurn && availMoves.length > 0 ? html`
          <div class="sprouts-quick-moves">
            <span class="sprouts-quick-title">Quick Connect:</span>
            <div class="sprouts-chips-list">
              ${availMoves.slice(0, 6).map(m => html`
                <button
                  type="button"
                  class="sprouts-move-chip"
                  @click="${() => {
                    this._selectedSproutNode = null;
                    this._playHumanMove({ nodeA: m.nodeA, nodeB: m.nodeB });
                  }}">
                  ${m.isLoop ? `Loop ${m.nodeA}` : `${m.nodeA} ↔ ${m.nodeB}`}
                </button>
              `)}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  _renderHexBoard(game) {
    const isHumanTurn = game.turn === 'human' && !game.winner;

    return html`
      <div class="hex-board-wrapper">
        <div class="hex-legend">
          <span class="hex-legend-item human">🔴 Human: North ↕ South</span>
          <span class="hex-legend-item bot">🔵 Bot: West ↔ East</span>
        </div>
        <div class="hex-grid">
          ${game.board.map((row, r) => html`
            <div class="hex-row" style="margin-left: ${r * 18}px;">
              ${row.map((cell, c) => {
                const isOccupied = cell !== '.';
                return html`
                  <button
                    type="button"
                    class="hex-cell ${cell === 'X' ? 'cell-x' : cell === 'O' ? 'cell-o' : 'cell-empty'} ${isHumanTurn && !isOccupied ? 'clickable' : ''}"
                    ?disabled="${!isHumanTurn || isOccupied}"
                    @click="${() => { if (!isOccupied && isHumanTurn) this._playHumanMove({ r, c }); }}"
                    title="Row ${r}, Col ${c}">
                    ${cell === 'X' ? '🔴' : cell === 'O' ? '🔵' : '·'}
                  </button>
                `;
              })}
            </div>
          `)}
        </div>
      </div>
    `;
  }

  // ── Guess My Word (IQ 20 Questions) Renderer ──────────────────────────

  _renderIqGame() {
    const game = this._iqGame;
    if (!game || !game.active) return '';

    const qNum = game.history.length + (game.status === 'playing' ? 1 : 0);

    return html`
      <div class="iq-game-panel">
        <div class="iq-header">
          <div class="iq-header-title">
            <span class="iq-icon">🧠</span>
            <span class="iq-title-text">Guess My Word</span>
            <span class="iq-q-badge">
              ${game.status === 'playing' ? `Question ${qNum} / ${game.maxQuestions}` : (game.status === 'guessed' ? '🏆 Solved!' : '🏳️ Finished')}
            </span>
          </div>
          <div class="iq-header-actions">
            ${game.status !== 'playing' ? html`
              <button type="button" class="iq-action-btn" @click="${this._startIqWordGuess}" title="Play Again">🔄 New Word</button>` : ''}
            <button type="button" class="iq-action-btn close" @click="${this._closeIqGame}" title="Exit Game">✕ Exit</button>
          </div>
        </div>

        ${game.status === 'playing' ? html`
          <div class="iq-question-box ${game.isGuess ? 'guess' : ''}">
            <div class="iq-bot-avatar">🤖</div>
            <div class="iq-q-content">
              <div class="iq-q-tag">${game.isGuess ? '🎯 Direct Guess:' : `❓ Question #${qNum}:`}</div>
              <div class="iq-q-text">${game.currentQuestion || 'Thinking of a question...'}</div>
            </div>
          </div>

          <div class="iq-answer-controls">
            ${game.isGuess ? html`
              <button type="button" class="iq-ans-btn guess-yes" @click="${() => this._answerIqQuestion('Yes')}">
                🎉 Yes, That's It!
              </button>
              <button type="button" class="iq-ans-btn guess-no" @click="${() => this._answerIqQuestion('No')}">
                ❌ Nope, Keep Trying
              </button>
            ` : html`
              <button type="button" class="iq-ans-btn yes" @click="${() => this._answerIqQuestion('Yes')}">
                👍 Yes
              </button>
              <button type="button" class="iq-ans-btn no" @click="${() => this._answerIqQuestion('No')}">
                👎 No
              </button>
              <button type="button" class="iq-ans-btn maybe" @click="${() => this._answerIqQuestion('Maybe')}">
                🤷 Maybe / Partly
              </button>
              <button type="button" class="iq-ans-btn correct" @click="${this._confirmIqGuessSuccess}" title="Confirm if this question names your secret word">
                🎯 That's It!
              </button>
            `}
          </div>
        ` : ''}

        ${game.status === 'guessed' ? html`
          <div class="iq-outcome-box win">
            <div class="iq-outcome-title">🎉 Deduced in ${game.history.length} Questions!</div>
            <div class="iq-outcome-desc">Bot's deduction was right on the mark! +5 IQ, +35 XP awarded.</div>
          </div>
        ` : ''}

        ${game.status === 'gave_up' ? html`
          <div class="iq-outcome-box giveup">
            <div class="iq-outcome-title">🏳️ 20 Questions Reached!</div>
            <div class="iq-outcome-desc">You stumped the bot! Enter what your secret word was:</div>
            <div class="iq-reveal-form">
              <input type="text" id="iq-reveal-input" placeholder="Your secret word..." @keydown="${(e) => {
                if (e.key === 'Enter') {
                  this._revealSecretWord(e.target.value);
                }
              }}"/>
              <button type="button" class="iq-reveal-btn" @click="${() => {
                const inp = this.renderRoot?.querySelector('#iq-reveal-input');
                if (inp) this._revealSecretWord(inp.value);
              }}">Reveal</button>
            </div>
          </div>
        ` : ''}

        ${game.status === 'revealed' ? html`
          <div class="iq-outcome-box revealed">
            <div class="iq-outcome-title">💡 Learned: "${game.revealedWord}"</div>
            <div class="iq-outcome-desc">Bot analyzed the clues and expanded its vocabulary! +2 IQ, +20 XP.</div>
          </div>
        ` : ''}

        ${game.history && game.history.length > 0 ? html`
          <div class="iq-history-section">
            <div class="iq-history-title">Clues & Answers (${game.history.length}):</div>
            <div class="iq-history-list">
              ${game.history.map((h, i) => html`
                <div class="iq-history-item">
                  <span class="iq-hist-idx">${i + 1}.</span>
                  <span class="iq-hist-q">${h.q}</span>
                  <span class="iq-hist-a ${h.a.toLowerCase().startsWith('y') ? 'yes' : h.a.toLowerCase().startsWith('n') ? 'no' : 'maybe'}">${h.a}</span>
                </div>
              `)}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  // ── render ─────────────────────────────────────────────────────────────

  render() {
    const pet = this._pet || {};
    const hungerPct = Math.min(100, Math.max(0, Math.round(pet.hunger || 0)));
    const happyPct = Math.min(100, Math.max(0, Math.round(pet.happiness || 0)));
    const energyPct = Math.min(100, Math.max(0, Math.round(pet.energy || 0)));
    const xpPct = Math.min(100, Math.max(0, Math.round(pet.xp || 0)));

    return html`
      <div class="agent" data-state="${this._state}">

        <!-- Brain Model Selector Top Bar (Collapsed if configured) -->
        <div class="model-top-bar">
          <div class="model-top-header" @click="${() => this._modelSelectorOpen = !this._modelSelectorOpen}">
            <div class="model-top-info">
              <span class="brain-icon">🧠</span>
              <span class="model-title">${this._getModelLabel()}</span>
              <span class="status-pill ${isBrainReady() ? 'ready' : (this._state === State.LOADING ? 'loading' : 'idle')}">
                ${isBrainReady() ? '● Ready' : (this._state === State.LOADING ? '⏳ Loading' : '○ Standby')}
              </span>
            </div>
            <button type="button" class="model-toggle-btn" title="Toggle Brain Settings">
              ${this._modelSelectorOpen ? '▲ Close' : '▼ Setup / Change'}
            </button>
          </div>
          ${this._modelSelectorOpen ? html`
            <div class="model-drawer">
              <tc-brain-selector
                ?disabled="${this._busy}"
                @model-change="${this._onModelChange}"
                @load-model="${this._onLoadModel}"
                @download-start="${() => this._setState(State.LOADING, 'Downloading model...')}"
                @download-end="${() => this._setState(State.IDLE, 'Download finished')}"></tc-brain-selector>
              <div style="display: flex; justify-content: center; margin-top: 8px;">
                <tc-voice-selector lang="en"></tc-voice-selector>
              </div>
            </div>` : ''}
        </div>

        <!-- Virtual Pet HUD -->
        <div class="tamagotchi-hud">
          <div class="hud-top">
            <div class="pet-name">🤖 ${pet.name || 'BeMore Bot'}</div>
            <div class="pet-level">⭐ Lv.${pet.level || 1} <span class="xp-sub">(${xpPct}/100 XP)</span></div>
          </div>
          
          <div class="xp-bar-container">
            <div class="xp-bar-fill" style="width: ${xpPct}%"></div>
          </div>

          <div class="hud-meters">
            <div class="meter-chip" title="Hunger: ${hungerPct}%">
              <span class="meter-icon">🍖</span>
              <div class="meter-bar"><div class="meter-fill ${hungerPct < 25 ? 'danger' : hungerPct < 50 ? 'warn' : 'ok'}" style="width: ${hungerPct}%"></div></div>
              <span class="meter-val">${hungerPct}%</span>
            </div>

            <div class="meter-chip" title="Happiness: ${happyPct}%">
              <span class="meter-icon">💖</span>
              <div class="meter-bar"><div class="meter-fill ok" style="width: ${happyPct}%"></div></div>
              <span class="meter-val">${happyPct}%</span>
            </div>

            <div class="meter-chip" title="Energy: ${energyPct}%">
              <span class="meter-icon">⚡</span>
              <div class="meter-bar"><div class="meter-fill ${energyPct < 25 ? 'danger' : 'energy'}" style="width: ${energyPct}%"></div></div>
              <span class="meter-val">${energyPct}%</span>
            </div>

            <div class="meter-chip" title="IQ Score: ${Math.round(pet.iq || 50)}">
              <span class="meter-icon">🧠</span>
              <span class="meter-val" style="color: #00ffef; font-weight: bold;">${Math.round(pet.iq || 50)} IQ</span>
            </div>
          </div>

          <div class="hud-memory">
            <div class="hud-memory-bar" @click="${() => this._memoryOpen = !this._memoryOpen}">
              <span class="hud-memory-label">📝 Memory</span>
              <span class="hud-memory-preview">
                ${this._getMemoryLines().length > 0
                  ? `${this._getMemoryLines().length} note${this._getMemoryLines().length === 1 ? '' : 's'} · ${this._getMemoryLines()[this._getMemoryLines().length - 1].replace(/^-\s*/, '')}`
                  : 'Empty (agent saves facts here)'}
              </span>
              <button type="button" class="hud-memory-toggle">
                ${this._memoryOpen ? '▲ Hide' : '▼ View / Edit'}
              </button>
            </div>
            ${this._memoryOpen ? html`
              <div class="hud-memory-drawer">
                <textarea
                  class="hud-memory-textarea"
                  rows="4"
                  placeholder="Things BeMore Bot remembers about you will appear here. You can also edit or add notes directly..."
                  .value="${pet.memory || ''}"
                  @input="${e => this.setMemory(e.target.value)}"></textarea>
                <div class="hud-memory-footer">
                  <span class="hud-memory-count">${(pet.memory || '').length} / ${MEMORY_MAX_CHARS} chars</span>
                  <button
                    type="button"
                    class="hud-memory-clear"
                    ?disabled="${!(pet.memory || '').trim()}"
                    @click="${this.clearMemory}">🗑 Clear Memory</button>
                </div>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- face container -->
        <div class="face-container ${this._trickAnim || ''} ${this._petSleeping ? 'sleeping' : ''}">
          ${this._bubble ? html`<div class="pet-bubble">${this._bubble}</div>` : ''}
          ${this._renderFace()}
          <div class="state-badge">${this._petSleeping ? 'SLEEPING' : this._state}</div>
          ${this._loadProgress >= 0 ? html`
            <div class="progress-bar">
              <div class="progress-fill" style="width:${this._loadProgress}%"></div>
            </div>` : ''}
        </div>

        <!-- Virtualized 3D Body Viewport (Three.js driven via Body HAL + Mixer) -->
        <div class="virtual-body-card">
          <div class="virtual-body-bar">
            <span class="virtual-body-title">🦾 Virtual Body · Three.js</span>
            <span class="virtual-body-hint">${this._showVirtualBody ? 'Tap body to interact · Drag to rotate' : 'Hidden (Face-only mode)'}</span>
            <button type="button" class="virtual-body-toggle" @click="${() => this._showVirtualBody = !this._showVirtualBody}">
              ${this._showVirtualBody ? '▲ Hide 3D' : '▼ Show 3D'}
            </button>
          </div>
          ${this._showVirtualBody ? html`<div class="virtual-body-stage"></div>` : ''}
        </div>

        <!-- Virtual Pet Interaction Buttons -->
        <div class="pet-actions">
          <button class="action-btn" @click="${this._feedPet}" ?disabled="${this._busy}" title="Feed your pet digital snacks">
            <span class="btn-icon">🍎</span>
            <span class="btn-label">Feed</span>
          </button>
          
          <button class="action-btn ${this._showGamePicker || this._activeGame ? 'active' : ''}" @click="${this._playWithPet}" ?disabled="${this._busy}" title="Play a paper-and-pencil game">
            <span class="btn-icon">🎾</span>
            <span class="btn-label">Play</span>
          </button>
          
          <button class="action-btn trick-btn" @click="${() => this._doTrick(true)}" ?disabled="${this._busy}" title="Perform a trick">
            <span class="btn-icon">🤸</span>
            <span class="btn-label">Trick!</span>
          </button>
          
          <button class="action-btn ${this._iqGame && this._iqGame.active ? 'active' : ''}" @click="${this._trainBrain}" ?disabled="${this._busy}" title="Train IQ with Guess My Word (20 Questions)">
            <span class="btn-icon">🧠</span>
            <span class="btn-label">Train</span>
          </button>
          
          <button class="action-btn ${this._petSleeping ? 'active' : ''}" @click="${this._toggleNap}" title="Take a power nap to recharge">
            <span class="btn-icon">${this._petSleeping ? '⏰' : '💤'}</span>
            <span class="btn-label">${this._petSleeping ? 'Wake' : 'Nap'}</span>
          </button>
        </div>

        <!-- Game Picker Drawer -->
        ${this._showGamePicker ? this._renderGamePicker() : ''}

        <!-- Active Game Board Panel -->
        ${this._activeGame ? this._renderActiveGame() : ''}

        <!-- Guess My Word (IQ Training) Panel -->
        ${this._iqGame && this._iqGame.active ? this._renderIqGame() : ''}

        <!-- controls -->
        <div class="controls">
          ${this._sttSupported ? html`
            <tc-button
              variant="${this._micOn ? 'danger' : 'primary'}"
              class="mic-btn"
              title="Uses your browser's SpeechRecognition API — in Chrome, microphone audio is sent to Google servers"
              @click="${this._toggleMic}"
              ?disabled="${this._petSleeping}">
              ${this._micOn ? '🎤 Mic On' : '🔇 Mic Off'}
            </tc-button>` : ''}
          ${this._state === State.SPEAKING ? html`
            <tc-button variant="danger" class="interrupt-btn" @click="${this._handleInterrupt}">⏹ Stop</tc-button>` : ''}
          <tc-button
            variant="${this._keepAwake ? 'primary' : 'secondary'}"
            class="wake-btn ${this._keepAwake ? 'active' : ''}"
            @click="${this._toggleKeepAwake}"
            title="${this._keepAwake ? 'Screen Keep Awake Active (Click to allow normal sleep)' : 'Keep Screen Awake (Prevent device display sleep)'}">
            ${this._keepAwake ? '☀️ Awake ON' : '☕ Keep Awake'}
          </tc-button>
        </div>

        <!-- text input -->
        <div style="font-size: 11px; color: #888; text-align: center; margin-top: 2px;">
          🤖 AI-generated companion responses may be inaccurate (EU AI Act Art. 50)${this._sttSupported ? ' · 🎤 Mic uses browser SpeechRecognition (Google servers in Chrome)' : ''}
        </div>
        <form class="text-form" @submit="${this._handleTextSubmit}">
          <input
            type="text"
            placeholder="${this._petSleeping ? 'Pet is sleeping (click Wake to chat)...' : (this._iqGame && this._iqGame.active && this._iqGame.status === 'playing' ? 'Answer Yes, No, or guess...' : 'Talk with pet or command (e.g. [👁️ look-up])...')}"
            .value="${this._textInput || ''}"
            @input="${e => this._textInput = e.target.value}"
            @keydown="${e => { if (e.key === 'Enter') { e.preventDefault(); this._handleTextSubmit(e); } }}"
            ?disabled="${this._busy || this._petSleeping}">
          <button
            type="button"
            class="help-btn ${this._showHelpPopout ? 'active' : ''}"
            @click="${() => this._showHelpPopout = !this._showHelpPopout}"
            title="Companion Commands & DSL Help">?</button>
          <tc-button variant="primary" @click="${this._handleTextSubmit}" ?disabled="${this._busy || this._petSleeping || !(this._textInput || '').trim()}">Send</tc-button>
          <button type="submit" style="display: none;"></button>
        </form>

        <!-- Help Popout -->
        ${this._showHelpPopout ? html`
          <div class="help-popout">
            <div class="help-header">
              <span>⚡ Quick Companion Commands (Tap to insert)</span>
              <button type="button" class="help-close" @click="${() => this._showHelpPopout = false}">✕</button>
            </div>
            <div class="help-section">
              <div class="help-title">👁️ Eyes & Expressions</div>
              <div class="chip-grid">
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ happy]')}">😊 happy</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ hearts]')}">💖 hearts</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ stars]')}">⭐ stars</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ rolling]')}">🙄 rolling</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ look-up]')}">👀 look-up</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ look-left]')}">👈 look-left</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ look-right]')}">👉 look-right</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ wink-left]')}">😉 wink</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ dizzy]')}">😵 dizzy</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[👁️ squint]')}">😑 squint</button>
              </div>
            </div>
            <div class="help-section">
              <div class="help-title">🤸 Tricks, Stats & Memory</div>
              <div class="chip-grid">
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[🤸 flip • 💖 +2 happy]')}">🤸 flip</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[🤸 spin • 💖 +1 happy]')}">🔄 spin</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[🤸 bounce • 💖 +1 happy]')}">⚡ bounce</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[🧠 +1 IQ]')}">🧠 +1 IQ</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[💖 +5 happy]')}">💖 +5 Happy</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[⚡ +10 energy]')}">⚡ +10 Energy</button>
                <button type="button" class="dsl-chip" @click="${() => this._insertHelpCmd('[📝 User likes coffee]')}">📝 Add Memory</button>
              </div>
            </div>
            <div class="help-footer">
              CLI Syntax: <code class="help-code">bma -eyes hearts --state +5happy --memory "Likes coffee"</code>
            </div>
          </div>` : ''}

        <!-- status -->
        <div class="status">
          ${this._status}
          ${this._loadProgress >= 0 ? html`<div class="progress-bar" style="height:4px; background:#444; border-radius:2px; margin-top:4px; overflow:hidden;"><div style="height:100%; background:#00ffef; width:${this._loadProgress}%"></div></div>` : ''}
        </div>

        <!-- Body HAL / Mixer / Telemetry Debug Panel (Collapsible) -->
        <tc-body-debug .controller="${this._bodyController}"></tc-body-debug>

        <!-- chat log header -->
        <div class="chat-header">
          <div class="chat-title-group">
            <span class="chat-title">💬 Companion Log</span>
            <span class="chat-ctx-pill" title="Recent chat turns sent to the model (up to last ${CHAT_HISTORY_PROMPT_LIMIT} entries)">
              💭 ${Math.min((this._chatHistory || []).length, CHAT_HISTORY_PROMPT_LIMIT)}/${CHAT_HISTORY_PROMPT_LIMIT} ctx
            </span>
          </div>
          <div class="chat-actions">
            <button
              type="button"
              class="prompt-inspect-btn ${this._showFullPrompt ? 'active' : ''}"
              @click="${() => this._showFullPrompt = !this._showFullPrompt}"
              title="Show exact system instructions, chat history, memory, and full model prompt">
              ${this._showFullPrompt ? '▲ Hide Prompt' : '🔍 Full Prompt'}
            </button>
            <button
              type="button"
              class="clear-log-btn"
              @click="${this._clearChatHistory}"
              title="Clear chat log and conversation history (keeps Memory)">
              🗑
            </button>
          </div>
        </div>

        <!-- Full Prompt Inspector Drawer -->
        ${this._showFullPrompt ? html`
          <div class="full-prompt-drawer">
            <div class="full-prompt-top">
              <span class="prompt-badge">${this._lastPrompt?.type || 'Last Interaction'}</span>
              <span class="full-prompt-time">${this._lastPrompt?.ts ? new Date(this._lastPrompt.ts).toLocaleTimeString() : 'No prompt sent yet'}</span>
            </div>
            ${this._lastPrompt ? html`
              <div class="prompt-section">
                <div class="prompt-section-title">System Instruction (Stats, Memory & Change Rules):</div>
                <pre class="prompt-code">${this._lastPrompt.system}</pre>
              </div>
              ${this._lastPrompt.history !== undefined ? html`
                <div class="prompt-section">
                  <div class="prompt-section-title">Chat History Sent (${this._lastPrompt.history.length} / ${CHAT_HISTORY_PROMPT_LIMIT} entries):</div>
                  <pre class="prompt-code">${this._lastPrompt.history.length > 0
                    ? this._lastPrompt.history.map(m => `${m.role === 'user' ? 'USER' : 'ASSISTANT'}: ${m.content}`).join('\n')
                    : '(none yet — first turn)'}</pre>
                </div>` : ''}
              <div class="prompt-section">
                <div class="prompt-section-title">Current User Prompt (With Live Companion Stats):</div>
                <pre class="prompt-code">${this._lastPrompt.user}</pre>
              </div>
              ${this._lastPrompt.response ? html`
                <div class="prompt-section">
                  <div class="prompt-section-title">Raw Model Response:</div>
                  <pre class="prompt-code response">${this._lastPrompt.response}</pre>
                </div>` : ''}
            ` : html`
              <div style="font-size: 11px; color: #888; padding: 6px 0;">No model prompt has been sent yet. Click any pet action button (Feed, Play, Trick, Train) or send a message to inspect the full prompt.</div>
            `}
          </div>` : ''}

        <!-- chat log -->
        <div class="chat-log">
          <div style="flex: 1;"></div>
          ${this._log.map(m => html`
            <div class="msg ${m.role}">
              ${m.role === 'system' ? html`<span class="text" style="color: #00ffef; font-family: monospace;">${m.text}</span>` : html`
                <span class="role">${m.role === 'user' ? 'YOU' : pet.name || 'PET'}:</span>
                <span class="text">${m.text}</span>
              `}
            </div>`)}
        </div>
      </div>`;
  }

  // ── styles ─────────────────────────────────────────────────────────────

  static styles = css`
    :host {
      display: block;
      width: 100%;
      max-width: 480px;
      margin: 0 auto;
      box-sizing: border-box;
      font-family: system-ui, sans-serif;
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    .agent {
      display: flex;
      flex-direction: column;
      gap: 10px;
      width: 100%;
      min-width: 0;
    }

    /* ── Brain Selector Top Bar ── */
    .model-top-bar {
      background: #141424;
      border: 1px solid #2a2a40;
      border-radius: 14px;
      overflow: hidden;
      transition: all 0.2s ease;
    }

    .model-top-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      cursor: pointer;
      user-select: none;
      background: #141424;
    }

    .model-top-header:hover {
      background: #1a1a32;
    }

    .model-top-info {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 1;
      overflow: hidden;
    }

    .brain-icon { font-size: 15px; flex-shrink: 0; }

    .model-title {
      font-size: 12.5px;
      font-weight: 600;
      color: #eee;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
      flex: 1;
    }

    .status-pill {
      font-size: 10.5px;
      padding: 2px 7px;
      border-radius: 10px;
      font-weight: 600;
    }

    .status-pill.ready { background: rgba(0, 201, 167, 0.15); color: #00C9A7; }
    .status-pill.loading { background: rgba(255, 193, 7, 0.15); color: #FFC107; }
    .status-pill.idle { background: rgba(140, 140, 160, 0.15); color: #aaa; }

    .model-toggle-btn {
      background: transparent;
      border: 1px solid #33334d;
      color: #8c8caa;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 8px;
      cursor: pointer;
      transition: all 0.15s ease;
      white-space: nowrap;
    }

    .model-toggle-btn:hover {
      border-color: #00C9A7;
      color: #00C9A7;
    }

    .model-drawer {
      padding: 10px 12px;
      border-top: 1px solid #232338;
      background: #0f0f1c;
      animation: fadeIn 0.2s ease-out;
    }

    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    /* ── Tamagotchi HUD ── */
    .tamagotchi-hud {
      background: #141424;
      border: 1px solid #2a2a40;
      border-radius: 16px;
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .hud-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .pet-name {
      font-weight: 700;
      font-size: 14px;
      color: #00C9A7;
      letter-spacing: 0.05em;
    }

    .pet-level {
      font-size: 13px;
      color: #FFD700;
      font-weight: bold;
    }

    .xp-sub {
      font-size: 11px;
      color: #888;
      font-weight: normal;
    }

    .xp-bar-container {
      width: 100%;
      height: 4px;
      background: #222;
      border-radius: 2px;
      overflow: hidden;
    }

    .xp-bar-fill {
      height: 100%;
      background: linear-gradient(90deg, #FFD700, #FFA500);
      transition: width 0.3s ease;
    }

    .hud-meters {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
    }

    @media (max-width: 420px) {
      .hud-meters {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    .meter-chip {
      background: #0d0d18;
      border: 1px solid #252538;
      border-radius: 8px;
      padding: 4px 6px;
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
    }

    .meter-icon { font-size: 12px; }

    .meter-bar {
      flex: 1;
      height: 4px;
      background: #252535;
      border-radius: 2px;
      overflow: hidden;
    }

    .meter-fill { height: 100%; transition: width 0.3s ease; }
    .meter-fill.ok { background: #00C9A7; }
    .meter-fill.warn { background: #FFC107; }
    .meter-fill.danger { background: #FF4444; }
    .meter-fill.energy { background: #6C63FF; }

    .meter-val { font-size: 10px; color: #aaa; }

    /* ── Companion Text Memory (in HUD) ── */
    .hud-memory {
      background: #0d0d18;
      border: 1px solid #252538;
      border-radius: 10px;
      overflow: hidden;
    }

    .hud-memory-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 8px;
      cursor: pointer;
      user-select: none;
    }

    .hud-memory-bar:hover {
      background: #141428;
    }

    .hud-memory-label {
      font-size: 11px;
      font-weight: 700;
      color: #00C9A7;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .hud-memory-preview {
      flex: 1;
      min-width: 0;
      font-size: 11px;
      color: #9a9ab8;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .hud-memory-toggle {
      background: transparent;
      border: 1px solid #30304d;
      color: #9a9ab8;
      font-size: 10px;
      padding: 2px 7px;
      border-radius: 6px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .hud-memory-toggle:hover {
      border-color: #00C9A7;
      color: #00C9A7;
    }

    .hud-memory-drawer {
      padding: 8px;
      border-top: 1px solid #1e1e33;
      display: flex;
      flex-direction: column;
      gap: 6px;
      background: #090913;
      animation: fadeIn 0.15s ease-out;
    }

    .hud-memory-textarea {
      width: 100%;
      min-height: 76px;
      resize: vertical;
      background: #06060c;
      border: 1px solid #262640;
      border-radius: 8px;
      color: #e6e6f0;
      font-family: inherit;
      font-size: 12px;
      line-height: 1.4;
      padding: 7px 9px;
      outline: none;
    }

    .hud-memory-textarea:focus {
      border-color: #00C9A7;
    }

    .hud-memory-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      color: #777;
    }

    .hud-memory-clear {
      background: transparent;
      border: 1px solid #333;
      color: #aaa;
      font-size: 10.5px;
      padding: 2px 8px;
      border-radius: 6px;
      cursor: pointer;
    }

    .hud-memory-clear:hover:not(:disabled) {
      border-color: #ff5252;
      color: #ff5252;
    }

    .hud-memory-clear:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    /* ── Face ── */
    .face-container {
      position: relative;
      background: #080812;
      border: none;
      border-radius: 20px;
      padding: 16px 8px 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      min-height: 200px;
      transition: background 0.4s, transform 0.3s;
      box-shadow: inset 0 0 30px rgba(0, 0, 0, 0.7);
    }

    .face-container svg {
      max-width: 100%;
      height: auto;
    }

    [data-state="listening"] .face-container { background: #061a1a; }
    [data-state="thinking"] .face-container  { background: #1a1a06; }
    [data-state="speaking"] .face-container  { background: #0f0f2a; }
    [data-state="loading"] .face-container   { background: #0c1810; }
    [data-state="error"] .face-container     { background: #1f0c0c; }
    .face-container.sleeping { background: #070714; }

    .face {
      width: 100%;
      max-width: 440px;
      height: 180px;
      display: block;
      transition: transform 0.3s;
      filter: drop-shadow(0 0 16px rgba(0, 201, 167, 0.25));
    }

    /* ── Animations ── */
    @keyframes backflip {
      0% { transform: scale(1) rotate(0deg); }
      50% { transform: scale(1.15) rotate(180deg) translateY(-20px); }
      100% { transform: scale(1) rotate(360deg); }
    }
    @keyframes pet-bounce {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-16px) scale(1.06); }
    }
    @keyframes pet-wiggle {
      0%, 100% { transform: rotate(0deg); }
      25% { transform: rotate(-10deg) scale(1.05); }
      75% { transform: rotate(10deg) scale(1.05); }
    }
    @keyframes pet-spin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    @keyframes float-zzz {
      0% { opacity: 0; transform: translate(0, 0); }
      50% { opacity: 1; }
      100% { opacity: 0; transform: translate(14px, -20px); }
    }

    .trick-flip .face { animation: backflip 0.9s cubic-bezier(0.34, 1.56, 0.64, 1); }
    .trick-bounce .face { animation: pet-bounce 0.5s ease-in-out 3; }
    .trick-wiggle .face { animation: pet-wiggle 0.35s ease-in-out 3; }
    .trick-spin .face { animation: pet-spin 0.8s ease-in-out; }
    .zzz-text { animation: float-zzz 2s infinite ease-in-out; }

    /* ── Pet Speech Bubble ── */
    .pet-bubble {
      position: absolute;
      top: -12px;
      left: 50%;
      transform: translateX(-50%);
      background: #252542;
      color: #fff;
      padding: 6px 14px;
      border-radius: 14px;
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
      max-width: 90%;
      text-overflow: ellipsis;
      overflow: hidden;
      box-shadow: 0 4px 12px rgba(0,0,0,0.4);
      border: 1px solid #4a4a75;
      z-index: 10;
      animation: pet-bounce 0.4s ease-out;
    }

    .progress-bar {
      position: absolute;
      bottom: 0; left: 0; right: 0;
      height: 4px;
      background: #333;
    }

    .progress-fill {
      height: 100%;
      background: #00C9A7;
      transition: width 0.3s ease;
    }

    .state-badge {
      position: absolute;
      top: 8px; right: 12px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: #888;
      font-weight: 600;
    }

    /* ── Virtualized 3D Body Viewport ── */
    .virtual-body-card {
      background: #0d0d1a;
      border: 1px solid #26263d;
      border-radius: 16px;
      overflow: hidden;
    }

    .virtual-body-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 10px;
      background: #131324;
      border-bottom: 1px solid #222238;
    }

    .virtual-body-title {
      font-size: 11.5px;
      font-weight: 700;
      color: #00C9A7;
      white-space: nowrap;
    }

    .virtual-body-hint {
      flex: 1;
      font-size: 10px;
      color: #777796;
      text-align: center;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .virtual-body-toggle {
      background: transparent;
      border: 1px solid #30304d;
      color: #9a9ab8;
      font-size: 10.5px;
      padding: 2px 7px;
      border-radius: 7px;
      cursor: pointer;
      white-space: nowrap;
    }

    .virtual-body-toggle:hover {
      border-color: #00C9A7;
      color: #00C9A7;
    }

    .virtual-body-stage {
      width: 100%;
      height: 210px;
      position: relative;
      background: #090915;
    }

    /* ── Pet Actions ── */
    .pet-actions {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 6px;
    }

    .action-btn {
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      background: #181828;
      border: 1px solid #333348;
      border-radius: 12px;
      padding: 8px 2px;
      color: #eee;
      cursor: pointer;
      transition: all 0.2s;
    }

    .action-btn:hover:not(:disabled) {
      background: #222238;
      border-color: #00C9A7;
      transform: translateY(-2px);
    }

    .action-btn:active:not(:disabled) {
      transform: translateY(0);
    }

    .action-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    .action-btn.active {
      border-color: #6C63FF;
      background: #201f3d;
    }

    .action-btn.trick-btn {
      border-color: #FFD700;
    }

    .btn-icon { font-size: 18px; }
    .btn-label { font-size: 11px; font-weight: 600; }

    /* ── Game Picker & Active Game Panel ── */
    .game-picker {
      background: #141426;
      border: 1px solid #2d2d48;
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.5);
      animation: fadeIn 0.2s ease-out;
    }

    .game-picker-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .game-picker-title {
      font-size: 13px;
      font-weight: 700;
      color: #00ffef;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .game-close-btn {
      background: transparent;
      border: none;
      color: #777;
      font-size: 14px;
      cursor: pointer;
      padding: 2px 6px;
    }
    .game-close-btn:hover { color: #fff; }

    .game-picker-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    @media (max-width: 480px) {
      .game-picker-grid {
        grid-template-columns: 1fr;
      }
    }

    .game-card {
      background: #1c1c30;
      border: 1px solid #2d2d4a;
      border-radius: 10px;
      padding: 10px;
      cursor: pointer;
      display: flex;
      gap: 10px;
      align-items: center;
      transition: all 0.2s ease;
    }

    .game-card:hover {
      background: #252545;
      border-color: #00C9A7;
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(0, 201, 167, 0.2);
    }

    .game-card-icon {
      font-size: 26px;
      flex-shrink: 0;
    }

    .game-card-details {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .game-card-name {
      font-size: 13px;
      font-weight: 700;
      color: #fff;
    }

    .game-card-desc {
      font-size: 11px;
      color: #aaa;
      line-height: 1.3;
    }

    .game-card-example {
      font-size: 10px;
      color: #FFD700;
      margin-top: 2px;
    }

    .game-card-example code {
      background: #090912;
      padding: 1px 4px;
      border-radius: 4px;
    }

    /* Active Game Panel */
    .game-panel {
      background: #121222;
      border: 1px solid #2d2d48;
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      animation: fadeIn 0.2s ease-out;
    }

    .game-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #1f1f33;
      padding-bottom: 8px;
    }

    .game-info {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .game-icon { font-size: 18px; }
    .game-title { font-size: 13px; font-weight: 700; color: #fff; }

    .game-turn-badge {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 10px;
    }

    .game-turn-badge.turn-human {
      background: rgba(0, 201, 167, 0.2);
      color: #00C9A7;
      border: 1px solid #00C9A7;
    }

    .game-turn-badge.turn-bot {
      background: rgba(108, 99, 255, 0.2);
      color: #6C63FF;
      border: 1px solid #6C63FF;
      animation: pulse 1s infinite alternate;
    }

    .game-turn-badge.winner-human {
      background: rgba(0, 255, 239, 0.25);
      color: #00ffef;
      border: 1px solid #00ffef;
      box-shadow: 0 0 10px rgba(0, 255, 239, 0.4);
    }

    .game-turn-badge.winner-bot {
      background: rgba(255, 64, 129, 0.25);
      color: #ff4081;
      border: 1px solid #ff4081;
    }

    .game-turn-badge.winner-draw {
      background: rgba(255, 215, 0, 0.25);
      color: #ffd700;
      border: 1px solid #ffd700;
    }

    .game-actions {
      display: flex;
      gap: 6px;
    }

    .game-action-btn {
      background: #1c1c30;
      border: 1px solid #33334d;
      color: #ccc;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.2s;
    }

    .game-action-btn:hover {
      background: #282845;
      color: #fff;
    }

    .game-action-btn.close:hover {
      color: #ff5252;
      border-color: #ff5252;
    }

    .game-board-area {
      display: flex;
      justify-content: center;
      padding: 6px 0;
    }

    .game-footer {
      font-size: 11px;
      color: #888;
      text-align: center;
      border-top: 1px solid #1c1c30;
      padding-top: 6px;
    }

    .game-hint code {
      background: #090912;
      color: #FFD700;
      padding: 1px 4px;
      border-radius: 4px;
    }

    /* Dots & Boxes */
    .dots-board-wrapper {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }

    .dots-scores {
      display: flex;
      gap: 12px;
      font-size: 12px;
      font-weight: 600;
    }

    .score-chip.human { color: #00C9A7; }
    .score-chip.bot { color: #6C63FF; }

    .dots-svg {
      width: 200px;
      height: 200px;
      background: #0a0a14;
      border-radius: 12px;
      border: 1px solid #202035;
    }

    .line-h.clickable, .line-v.clickable {
      cursor: pointer;
    }

    .line-h.clickable:hover, .line-v.clickable:hover {
      stroke: #00ffef;
      stroke-width: 5;
    }

    /* Nim Board */
    .nim-board {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
      max-width: 320px;
    }

    .nim-row-card {
      background: #18182b;
      border: 1px solid #2a2a44;
      border-radius: 10px;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .nim-row-label {
      font-size: 11px;
      font-weight: 700;
      color: #00ffef;
      text-transform: uppercase;
    }

    .nim-sticks {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
      min-height: 32px;
    }

    .nim-stick {
      background: #252540;
      border: 1px solid #3d3d60;
      border-radius: 6px;
      font-size: 18px;
      padding: 2px 6px;
      cursor: default;
      transition: all 0.15s ease;
    }

    .nim-stick.clickable {
      cursor: pointer;
    }

    .nim-stick.clickable:hover {
      background: #353560;
      border-color: #00ffef;
      transform: scale(1.1);
    }

    .nim-empty-text {
      font-size: 11px;
      color: #666;
      font-style: italic;
    }

    .nim-quick-actions {
      display: flex;
      gap: 6px;
      margin-top: 2px;
    }

    .nim-take-btn {
      background: #202038;
      border: 1px solid #333355;
      color: #ddd;
      font-size: 10.5px;
      padding: 3px 6px;
      border-radius: 5px;
      cursor: pointer;
      transition: all 0.15s;
    }

    .nim-take-btn:hover {
      background: #2d2d50;
      border-color: #00C9A7;
      color: #00C9A7;
    }

    /* Sprouts Board */
    .sprouts-board {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      width: 100%;
      max-width: 320px;
    }

    .sprouts-instr {
      font-size: 11.5px;
      color: #00ffef;
      text-align: center;
      font-weight: 500;
    }

    .sprouts-nodes-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: center;
    }

    .sprout-node-btn {
      background: #1c1c32;
      border: 2px solid #333355;
      border-radius: 12px;
      padding: 6px 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      color: #fff;
      cursor: pointer;
      transition: all 0.2s;
      min-width: 52px;
    }

    .sprout-node-btn:hover:not(:disabled) {
      border-color: #00C9A7;
      background: #262645;
      transform: translateY(-2px);
    }

    .sprout-node-btn.selected {
      border-color: #FFD700;
      background: #353018;
      box-shadow: 0 0 10px rgba(255, 215, 0, 0.4);
    }

    .sprout-node-btn.full {
      opacity: 0.4;
      cursor: not-allowed;
      border-color: #444;
    }

    .sprout-node-id {
      font-size: 13px;
      font-weight: 700;
    }

    .sprout-node-deg {
      font-size: 10px;
      color: #aaa;
    }

    .sprouts-quick-moves {
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: 100%;
      margin-top: 4px;
    }

    .sprouts-quick-title {
      font-size: 10.5px;
      color: #888;
      text-transform: uppercase;
      font-weight: 600;
    }

    .sprouts-chips-list {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }

    .sprouts-move-chip {
      background: #18182b;
      border: 1px solid #2e2e4a;
      color: #ddd;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.15s;
    }

    .sprouts-move-chip:hover {
      background: #282845;
      border-color: #00C9A7;
      color: #00C9A7;
    }

    /* Hex Board */
    .hex-board-wrapper {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .hex-legend {
      display: flex;
      gap: 12px;
      font-size: 11px;
      font-weight: 600;
    }

    .hex-legend-item.human { color: #00C9A7; }
    .hex-legend-item.bot { color: #6C63FF; }

    .hex-grid {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 6px;
      background: #0d0d18;
      border: 1px solid #202035;
      border-radius: 12px;
    }

    .hex-row {
      display: flex;
      gap: 4px;
      transition: margin-left 0.2s;
    }

    .hex-cell {
      width: 36px;
      height: 36px;
      border-radius: 8px;
      border: 1px solid #2d2d48;
      background: #18182d;
      color: #eee;
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: default;
      transition: all 0.15s ease;
    }

    .hex-cell.clickable {
      cursor: pointer;
    }

    .hex-cell.clickable:hover {
      background: #282845;
      border-color: #00ffef;
      transform: scale(1.08);
    }

    .hex-cell.cell-x {
      background: rgba(0, 201, 167, 0.2);
      border-color: #00C9A7;
    }

    .hex-cell.cell-o {
      background: rgba(108, 99, 255, 0.2);
      border-color: #6C63FF;
    }

    /* ── IQ Guess My Word Panel ── */
    .iq-game-panel {
      background: #101024;
      border: 1px solid #2e2850;
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
      animation: fadeIn 0.2s ease-out;
    }

    .iq-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #1f1a38;
      padding-bottom: 8px;
    }

    .iq-header-title {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .iq-icon { font-size: 18px; }
    .iq-title-text { font-size: 13px; font-weight: 700; color: #fff; }

    .iq-q-badge {
      font-size: 10.5px;
      font-weight: 600;
      background: rgba(108, 99, 255, 0.2);
      color: #b388ff;
      border: 1px solid #6C63FF;
      padding: 2px 8px;
      border-radius: 10px;
    }

    .iq-header-actions {
      display: flex;
      gap: 6px;
    }

    .iq-action-btn {
      background: #1c1c30;
      border: 1px solid #33334d;
      color: #ccc;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.2s;
    }

    .iq-action-btn:hover {
      background: #282845;
      color: #fff;
    }

    .iq-action-btn.close:hover {
      color: #ff5252;
      border-color: #ff5252;
    }

    .iq-question-box {
      background: #181530;
      border: 1px solid #3a3260;
      border-radius: 12px;
      padding: 10px 12px;
      display: flex;
      gap: 10px;
      align-items: flex-start;
    }

    .iq-question-box.guess {
      background: #251838;
      border-color: #ff4081;
      box-shadow: 0 0 12px rgba(255, 64, 129, 0.25);
    }

    .iq-bot-avatar {
      font-size: 22px;
      flex-shrink: 0;
    }

    .iq-q-content {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .iq-q-tag {
      font-size: 10.5px;
      font-weight: 700;
      color: #00ffef;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .iq-question-box.guess .iq-q-tag {
      color: #ff4081;
    }

    .iq-q-text {
      font-size: 14px;
      font-weight: 600;
      color: #eee;
      line-height: 1.35;
    }

    .iq-answer-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: center;
    }

    .iq-ans-btn {
      flex: 1;
      min-width: 70px;
      padding: 8px 12px;
      border-radius: 10px;
      border: 1px solid #333355;
      background: #1a1a32;
      color: #eee;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s ease;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }

    .iq-ans-btn.yes:hover {
      background: rgba(0, 201, 167, 0.25);
      border-color: #00C9A7;
      color: #00C9A7;
      transform: translateY(-2px);
    }

    .iq-ans-btn.no:hover {
      background: rgba(255, 82, 82, 0.25);
      border-color: #ff5252;
      color: #ff5252;
      transform: translateY(-2px);
    }

    .iq-ans-btn.maybe:hover {
      background: rgba(255, 193, 7, 0.25);
      border-color: #ffc107;
      color: #ffc107;
      transform: translateY(-2px);
    }

    .iq-ans-btn.correct:hover {
      background: rgba(0, 255, 239, 0.25);
      border-color: #00ffef;
      color: #00ffef;
      transform: translateY(-2px);
    }

    .iq-ans-btn.guess-yes {
      background: rgba(0, 255, 239, 0.2);
      border-color: #00ffef;
      color: #00ffef;
      font-size: 13.5px;
      font-weight: 700;
      flex: 2;
    }
    .iq-ans-btn.guess-yes:hover {
      background: #00ffef;
      color: #111;
      box-shadow: 0 0 14px rgba(0, 255, 239, 0.4);
    }

    .iq-ans-btn.guess-no {
      background: rgba(255, 64, 129, 0.2);
      border-color: #ff4081;
      color: #ff4081;
      flex: 1.5;
    }
    .iq-ans-btn.guess-no:hover {
      background: #ff4081;
      color: #fff;
    }

    .iq-outcome-box {
      border-radius: 10px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      text-align: center;
    }

    .iq-outcome-box.win {
      background: rgba(0, 255, 239, 0.15);
      border: 1px solid #00ffef;
    }

    .iq-outcome-box.giveup {
      background: rgba(255, 193, 7, 0.15);
      border: 1px solid #ffc107;
    }

    .iq-outcome-box.revealed {
      background: rgba(108, 99, 255, 0.15);
      border: 1px solid #6C63FF;
    }

    .iq-outcome-title {
      font-size: 13px;
      font-weight: 700;
      color: #fff;
    }

    .iq-outcome-desc {
      font-size: 11px;
      color: #ccc;
    }

    .iq-reveal-form {
      display: flex;
      gap: 6px;
      margin-top: 4px;
    }

    .iq-reveal-form input {
      flex: 1;
      padding: 6px 10px;
      background: #0a0a14;
      border: 1px solid #33334d;
      border-radius: 8px;
      color: #fff;
      font-size: 12px;
      outline: none;
    }

    .iq-reveal-btn {
      padding: 6px 12px;
      background: #ffc107;
      color: #111;
      font-size: 12px;
      font-weight: 700;
      border: none;
      border-radius: 8px;
      cursor: pointer;
    }

    .iq-history-section {
      border-top: 1px solid #1c1a30;
      padding-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .iq-history-title {
      font-size: 10.5px;
      font-weight: 700;
      color: #888;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .iq-history-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-height: 120px;
      overflow-y: auto;
    }

    .iq-history-item {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      background: #0b0b16;
      border-radius: 6px;
      padding: 4px 8px;
    }

    .iq-hist-idx {
      font-size: 10px;
      color: #666;
      font-weight: 700;
      width: 18px;
    }

    .iq-hist-q {
      flex: 1;
      color: #ccc;
    }

    .iq-hist-a {
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 11px;
    }

    .iq-hist-a.yes {
      background: rgba(0, 201, 167, 0.2);
      color: #00C9A7;
    }

    .iq-hist-a.no {
      background: rgba(255, 82, 82, 0.2);
      color: #ff5252;
    }

    .iq-hist-a.maybe {
      background: rgba(255, 193, 7, 0.2);
      color: #ffc107;
    }

    /* ── controls ── */
    .controls {
      display: flex;
      gap: 8px;
      justify-content: center;
      flex-wrap: wrap;
    }

    .wake-btn {
      font-size: 13px;
      font-weight: 600;
      transition: all 0.2s ease;
    }

    .wake-btn.active {
      box-shadow: 0 0 12px rgba(255, 193, 7, 0.4);
    }

    /* ── text form ── */
    .text-form { display: flex; gap: 6px; }

    .text-form input {
      flex: 1;
      padding: 10px 14px;
      border: 2px solid #333;
      border-radius: 10px;
      background: #111;
      color: #eee;
      font-size: 14px;
      outline: none;
      transition: border-color 0.2s;
    }

    .text-form input:focus { border-color: #00C9A7; }
    .text-form input:disabled { opacity: 0.4; }

    /* ── Help Button & Popout ── */
    .help-btn {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #1c1c2e;
      border: 1px solid #33334d;
      color: #00C9A7;
      font-weight: bold;
      font-size: 15px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s;
      flex-shrink: 0;
    }

    .help-btn:hover, .help-btn.active {
      background: #00C9A7;
      color: #111;
      border-color: #00C9A7;
      box-shadow: 0 0 10px rgba(0, 201, 167, 0.3);
    }

    .help-popout {
      background: #141426;
      border: 1px solid #2d2d48;
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.5);
      animation: fadeIn 0.2s ease-out;
    }

    .help-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      font-weight: 600;
      color: #00C9A7;
    }

    .help-close {
      background: transparent;
      border: none;
      color: #777;
      font-size: 14px;
      cursor: pointer;
      padding: 0 4px;
    }
    .help-close:hover { color: #fff; }

    .help-section {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .help-title {
      font-size: 11px;
      color: #888;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .chip-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }

    .dsl-chip {
      background: #1c1c30;
      border: 1px solid #2d2d4a;
      color: #ddd;
      font-size: 11.5px;
      padding: 4px 8px;
      border-radius: 8px;
      cursor: pointer;
      transition: all 0.15s ease;
      font-family: inherit;
    }

    .dsl-chip:hover {
      background: #282845;
      border-color: #00C9A7;
      color: #00C9A7;
      transform: translateY(-1px);
    }

    .dsl-chip:active {
      transform: translateY(0);
    }

    .help-footer {
      font-size: 10.5px;
      color: #777;
      padding-top: 4px;
      border-top: 1px solid #202035;
    }

    .help-code {
      background: #090912;
      color: #FFD700;
      padding: 2px 5px;
      border-radius: 4px;
      font-family: monospace;
    }

    /* ── status ── */
    .status {
      text-align: center;
      font-size: 13px;
      color: #888;
      min-height: 1.4em;
    }

    /* ── chat header & full prompt inspector ── */
    .chat-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0 4px;
      margin-top: 4px;
    }

    .chat-title-group {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .chat-title {
      font-size: 12px;
      font-weight: 700;
      color: #888;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .chat-ctx-pill {
      font-size: 10px;
      font-weight: 600;
      color: #00C9A7;
      background: rgba(0, 201, 167, 0.12);
      border: 1px solid rgba(0, 201, 167, 0.3);
      border-radius: 999px;
      padding: 1px 7px;
    }

    .chat-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .prompt-inspect-btn {
      background: #18182c;
      border: 1px solid #33334c;
      color: #00ffef;
      font-size: 11px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.2s;
    }

    .prompt-inspect-btn:hover, .prompt-inspect-btn.active {
      background: #252545;
      border-color: #00ffef;
      box-shadow: 0 0 8px rgba(0, 255, 239, 0.25);
    }

    .clear-log-btn {
      background: transparent;
      border: 1px solid #333;
      color: #888;
      font-size: 11px;
      padding: 3px 6px;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.2s;
    }

    .clear-log-btn:hover {
      color: #ff5252;
      border-color: #ff5252;
    }

    .full-prompt-drawer {
      background: #0d0d1a;
      border: 1px solid #282845;
      border-radius: 10px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      animation: fadeIn 0.2s ease-out;
    }

    .full-prompt-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      border-bottom: 1px solid #1c1c30;
      padding-bottom: 5px;
    }

    .prompt-badge {
      font-weight: 700;
      color: #00ffef;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .full-prompt-time {
      color: #666;
    }

    .prompt-section {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .prompt-section-title {
      font-size: 10.5px;
      font-weight: 600;
      color: #aaa;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .prompt-code {
      margin: 0;
      padding: 6px 8px;
      background: #06060c;
      border: 1px solid #1f1f33;
      border-radius: 6px;
      color: #ddd;
      font-family: monospace;
      font-size: 11px;
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 140px;
      overflow-y: auto;
    }

    .prompt-code.response {
      color: #8be9fd;
      border-color: #383a59;
    }

    /* ── chat log ── */
    .chat-log {
      height: 240px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 8px;
      background: #111;
      border-radius: 12px;
    }

    .msg {
      padding: 8px 12px;
      border-radius: 10px;
      font-size: 14px;
      line-height: 1.4;
      word-break: break-word;
    }

    .msg.user { background: #1a2a2a; align-self: flex-end; }
    .msg.bot  { background: #1a1a2e; align-self: flex-start; }

    .role {
      font-weight: 700;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-right: 6px;
      color: #00C9A7;
    }

    .msg.bot .role { color: #6C63FF; }
    .text { color: #ddd; }
  `;
}

if (!customElements.get('tc-be-more-agent')) {
  customElements.define('tc-be-more-agent', BeMoreAgent);
}
