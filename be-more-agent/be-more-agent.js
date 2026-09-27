import {LitElement, html, css} from 'lit';
import '/website-commons/js/button.js';
import {brain, onBrainStatus, isBrainReady} from '/components/brain/brain.js';
import '/components/brain/brain-selector.js';

// =========================================================================
//  States
// =========================================================================
const State = Object.freeze({
  IDLE: 'idle',
  LISTENING: 'listening',
  THINKING: 'thinking',
  SPEAKING: 'speaking',
  ERROR: 'error',
  LOADING: 'loading',
});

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
  };

  // ── lifecycle ──────────────────────────────────────────────────────────

  constructor() {
    super();
    this._state = State.IDLE;
    this._status = 'Ready';
    this._log = [];
    this._volume = 0;
    this._textInput = '';
    this._loadProgress = -1;
    this._micOn = false;
    this._modelId = null;

    this._recognition = null;
    this._synth = window.speechSynthesis ?? null;
    this._sttSupported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    this._ttsSupported = !!this._synth;

    this._animFrame = 0;
    this._animTimer = null;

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
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._animTimer);
    this._stopListening();
  }

  _onModelChange(e) {
    this._modelId = e.detail.modelId;
    this._modelPreset = e.detail.preset;
    this._hasLocal = e.detail.hasLocal;
  }

  async _onLoadModel(e) {
    this._setState(State.LOADING, 'Initializing brain...');
    try {
      await brain('Warm up', e.detail.modelId);
      this._setState(State.IDLE, 'Brain is ready!');
    } catch (err) {
      console.error(err);
      this._setState(State.ERROR, err.message);
    }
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

    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.05;
    utter.pitch = 1.1;

    utter.onend = () => {
      this._volume = 0;
      this._restartAnimLoop();
      this._resumeListening();
    };
    utter.onerror = () => {
      this._volume = 0;
      this._setState(State.ERROR, 'TTS error');
    };

    const pulseId = setInterval(() => {
      if (this._state !== State.SPEAKING) { clearInterval(pulseId); this._volume = 0; return; }
      this._volume = 0.3 + Math.random() * 0.7;
    }, 100);

    this._synth.speak(utter);
  }

  // ── core loop ──────────────────────────────────────────────────────────

  async _handleUserInput(text) {
    console.log('[BeMoreAgent] User input:', text);
    if (!text || !text.trim()) return;
    if (!this._modelId) {
      console.warn('[BeMoreAgent] No model selected');
      this._setState(State.ERROR, 'Pick a model first');
      return;
    }
    this._stopListening();
    this._appendLog('user', text);

    if (!isBrainReady()) {
      this._setState(State.LOADING, 'Loading model...');
    } else {
      this._setState(State.THINKING, 'Thinking...');
    }

    try {
      console.log('[BeMoreAgent] Calling brain...');
      const response = await brain(text, this._modelId);
      console.log('[BeMoreAgent] Bot response:', response);
      this._appendLog('bot', response);
      this._speak(response);
    } catch (err) {
      console.error('[BeMoreAgent] Brain error:', err);
      this._setState(State.ERROR, 'Brain freeze!');
    }
  }

  _handleTextSubmit(e) {
    e.preventDefault();
    const text = this._textInput.trim();
    if (!text) return;
    this._textInput = '';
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
  }

  _appendLog(role, text) {
    console.log(`[BeMoreAgent] Appending log: ${role}`, text);
    this._log = [...(this._log || []), {role, text, ts: Date.now()}];
    this.requestUpdate();
  }

  // ── face SVG ───────────────────────────────────────────────────────────

  _renderFace() {
    const s = this._state;
    const f = this._animFrame;
    const v = this._volume || 0;
    let leftEye, rightEye;
    const eyeY = 38;
    const sp = 18;

    switch (s) {
      case State.LISTENING: {
        const r = 8 + Math.sin(f * 0.3);
        leftEye = html`<circle cx="${50 - sp}" cy="${eyeY}" r="${r}" fill="#00C9A7"/>`;
        rightEye = html`<circle cx="${50 + sp}" cy="${eyeY}" r="${r}" fill="#00C9A7"/>`;
        break;
      }
      case State.THINKING: {
        const dx = Math.sin(f * 0.5) * 4;
        leftEye = html`
          <circle cx="${50 - sp}" cy="${eyeY}" r="7" fill="none" stroke="#FFC107" stroke-width="2"/>
          <circle cx="${50 - sp + dx}" cy="${eyeY}" r="3" fill="#FFC107"/>`;
        rightEye = html`
          <circle cx="${50 + sp}" cy="${eyeY}" r="7" fill="none" stroke="#FFC107" stroke-width="2"/>
          <circle cx="${50 + sp + dx}" cy="${eyeY}" r="3" fill="#FFC107"/>`;
        break;
      }
      case State.SPEAKING: {
        const r = 5 + v * 4;
        leftEye = html`<circle cx="${50 - sp}" cy="${eyeY}" r="${r}" fill="#6C63FF"/>`;
        rightEye = html`<circle cx="${50 + sp}" cy="${eyeY}" r="${r}" fill="#6C63FF"/>`;
        break;
      }
      case State.LOADING: {
        const pulse = 0.5 + Math.sin(f * 0.2) * 0.5;
        const col = `rgba(0,201,167,${0.3 + pulse * 0.7})`;
        leftEye = html`<ellipse cx="${50 - sp}" cy="${eyeY}" rx="6" ry="3" fill="${col}"/>`;
        rightEye = html`<ellipse cx="${50 + sp}" cy="${eyeY}" rx="6" ry="3" fill="${col}"/>`;
        break;
      }
      case State.ERROR: {
        leftEye = html`
          <line x1="${50-sp-5}" y1="${eyeY-5}" x2="${50-sp+5}" y2="${eyeY+5}" stroke="#FF4444" stroke-width="3" stroke-linecap="round"/>
          <line x1="${50-sp+5}" y1="${eyeY-5}" x2="${50-sp-5}" y2="${eyeY+5}" stroke="#FF4444" stroke-width="3" stroke-linecap="round"/>`;
        rightEye = html`
          <line x1="${50+sp-5}" y1="${eyeY-5}" x2="${50+sp+5}" y2="${eyeY+5}" stroke="#FF4444" stroke-width="3" stroke-linecap="round"/>
          <line x1="${50+sp+5}" y1="${eyeY-5}" x2="${50+sp-5}" y2="${eyeY+5}" stroke="#FF4444" stroke-width="3" stroke-linecap="round"/>`;
        break;
      }
      default: {
        const blink = f % 30 === 0;
        const ry = blink ? 1 : 6;
        leftEye = html`<ellipse cx="${50 - sp}" cy="${eyeY}" rx="6" ry="${ry}" fill="#00C9A7"/>`;
        rightEye = html`<ellipse cx="${50 + sp}" cy="${eyeY}" rx="6" ry="${ry}" fill="#00C9A7"/>`;
      }
    }

    let mouth;
    switch (s) {
      case State.SPEAKING: {
        const h = 4 + v * 8;
        mouth = html`<ellipse cx="50" cy="62" rx="10" ry="${h}" fill="#6C63FF"/>`;
        break;
      }
      case State.LISTENING:
        mouth = html`<circle cx="50" cy="62" r="4" fill="none" stroke="#00C9A7" stroke-width="2"/>`;
        break;
      case State.THINKING:
        mouth = html`<line x1="42" y1="62" x2="58" y2="62" stroke="#FFC107" stroke-width="2" stroke-linecap="round" stroke-dasharray="3,3"/>`;
        break;
      case State.LOADING:
        mouth = html`<line x1="42" y1="62" x2="58" y2="62" stroke="#00C9A7" stroke-width="2" stroke-linecap="round" opacity="0.5"/>`;
        break;
      case State.ERROR:
        mouth = html`<path d="M 40 66 Q 50 58 60 66" fill="none" stroke="#FF4444" stroke-width="2.5" stroke-linecap="round"/>`;
        break;
      default:
        mouth = html`<path d="M 40 60 Q 50 68 60 60" fill="none" stroke="#00C9A7" stroke-width="2.5" stroke-linecap="round"/>`;
    }

    return html`
      <svg class="face" viewBox="0 0 100 80" xmlns="http://www.w3.org/2000/svg">
        ${leftEye}${rightEye}${mouth}
      </svg>`;
  }

  // ── render ─────────────────────────────────────────────────────────────

  render() {
    return html`
      <div class="agent" data-state="${this._state}">

        <!-- face -->
        <div class="face-container">
          ${this._renderFace()}
          <div class="state-badge">${this._state}</div>
          ${this._loadProgress >= 0 ? html`
            <div class="progress-bar">
              <div class="progress-fill" style="width:${this._loadProgress}%"></div>
            </div>` : ''}
        </div>

        <!-- model selector -->
        <tc-brain-selector
          ?disabled="${this._busy}"
          @model-change="${this._onModelChange}"
          @load-model="${this._onLoadModel}"
          @download-start="${() => this._setState(State.LOADING, 'Downloading model...')}"
          @download-end="${() => this._setState(State.IDLE, 'Download finished')}"></tc-brain-selector>

        <!-- controls -->
        <div class="controls">
          ${this._sttSupported ? html`
            <tc-button
              variant="${this._micOn ? 'danger' : 'primary'}"
              class="mic-btn"
              @click="${this._toggleMic}">
              ${this._micOn ? '🎤 Mic On' : '🔇 Mic Off'}
            </tc-button>` : ''}
          ${this._state === State.SPEAKING ? html`
            <tc-button variant="danger" class="interrupt-btn" @click="${this._handleInterrupt}">⏹ Stop</tc-button>` : ''}
        </div>

        <!-- text input -->
        <form class="text-form" @submit="${this._handleTextSubmit}">
          <input
            type="text"
            placeholder="Or type here..."
            .value="${this._textInput}"
            @input="${e => this._textInput = e.target.value}"
            ?disabled="${this._busy}">
          <tc-button variant="primary" type="submit" ?disabled="${this._busy}">Send</tc-button>
        </form>

        <!-- status -->
        <div class="status">
          ${this._status}
          ${this._loadProgress >= 0 ? html`<div class="progress-bar" style="height:4px; background:#444; border-radius:2px; margin-top:4px; overflow:hidden;"><div style="height:100%; background:#00ffef; width:${this._loadProgress}%"></div></div>` : ''}
        </div>

        <!-- chat log -->
        <div class="chat-log">
          <div style="flex: 1;"></div>
          ${this._log.map(m => html`
            <div class="msg ${m.role}">
              ${m.role === 'system' ? html`<span class="text" style="color: #00ffef; font-family: monospace;">${m.text}</span>` : html`
                <span class="role">${m.role === 'user' ? 'YOU' : 'BOT'}:</span>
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
      max-width: 480px;
      margin: 0 auto;
      font-family: system-ui, sans-serif;
    }

    .agent {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    /* ── face ── */
    .face-container {
      position: relative;
      background: #1a1a2e;
      border-radius: 24px;
      padding: 24px 16px 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      min-height: 180px;
      transition: background 0.4s;
    }

    [data-state="listening"] .face-container { background: #0a2a2a; }
    [data-state="thinking"] .face-container  { background: #2a2a0a; }
    [data-state="speaking"] .face-container  { background: #1a1a3e; }
    [data-state="loading"] .face-container   { background: #1a2a1a; }
    [data-state="error"] .face-container     { background: #2e1a1a; }

    .face { width: 200px; height: auto; }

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

    /* ── controls ── */
    .controls {
      display: flex;
      gap: 8px;
      justify-content: center;
      flex-wrap: wrap;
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

    /* ── status ── */
    .status {
      text-align: center;
      font-size: 13px;
      color: #888;
      min-height: 1.4em;
    }

    /* ── chat log ── */
    .chat-log {
      height: 300px;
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
