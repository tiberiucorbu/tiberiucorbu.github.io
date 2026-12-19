import {css, html, LitElement} from 'lit';

const TOAST_BROADCAST_CHANNEL =  new BroadcastChannel("toasts");
export class Timer {

    constructor(callback, delay) {
        this.timerId = null;
        this.start = null;
        this.remaining = delay;
        this.initial = delay;
        this.callback = callback;
        this.elapsed = 0;
        this.resume();
    }

    pause() {
        window.clearTimeout(this.timerId);
        this.timerId = null;
        let elapsed = Date.now() - this.start;

        this.remaining -= elapsed;

    };

    get percentageProgress() {
        let elapsed = (this.initial - this.remaining) / this.initial;
        return (this.paused ?
                elapsed :
                elapsed + -1 * (this.start - Date.now()) / this.initial)
            * 100;

    }


    get paused() {
        return !this.timerId
    }


    resume() {
        if (this.timerId) {
            return;
        }

        this.start = Date.now();
        this.timerId = window.setTimeout(() => {
            this.remaining = 0;
            this.callback();
        }, this.remaining);
    }
}

export class ToastManager extends LitElement {
    static properties = {
        value: {
            type: String
        }
    };

    static get styles() {
        return css`
        :host {
            display: grid;
            position: fixed;
            bottom: 8px;
            left: 50%;
            transform: translate(-50%, 0px);
            max-width: 480px;
            width: calc(100% - 16px);
            grid-gap: 6px;
            z-index: 9999;
            pointer-events: none;
        }
     `
    }

    async firstUpdated() {
       TOAST_BROADCAST_CHANNEL.addEventListener('message', (e) => {
            this.show(e.data.title, e.data.text, e.data.options);
        })

    }

    show(title, text, options = {}) {
        let toast = document.createElement('tc-toast');
        toast.title = title;
        toast.text = text;
        if (options.type) toast.type = options.type;
        if (options.duration) toast.duration = options.duration;
        this.shadowRoot.appendChild(toast);
        return toast;
    }

    render() {
        return html``
    }

}
export class Toast extends LitElement {
  static properties = {
    title: {
      type: String
    },
    text: {
      type: String
    },
    type: {
      type: String
    },
    duration: {
      type: Number
    },
    _copied: {
      state: true
    }
  };
  constructor() {
    super();
    this.title = '';
    this.text = '';
    this.type = 'info';
    this.duration = 5000;
    this._copied = false;
  }
  static get styles() {
    return css`
        :host {
            --timer-percentage-progress: 100%; /* Start at full width */
            display: grid;
            position: relative;
            pointer-events: auto;
            grid-template-areas:
              "title"
              "text"
              "expire";
            background: #111827;
            border: 1px solid #374151;
            border-left: 4px solid #00C9A7;
            border-radius: 6px;
            width: 100%;
            padding: 8px 10px 4px 10px;
            box-sizing: border-box;
            color: white;
            box-shadow: 0px 4px 14px rgba(0, 0, 0, 0.5);
        }
        :host([type="error"]) {
            border-left-color: #ef4444;
            background: #1f1215;
            border-color: #7f1d1d;
        }
        :host([type="warn"]) {
            border-left-color: #f59e0b;
        }
        .header-actions {
            position: absolute;
            right: 6px;
            top: 6px;
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .copy-btn {
            background: rgba(255, 255, 255, 0.12);
            color: #e5e7eb;
            border: 1px solid rgba(255, 255, 255, 0.2);
            border-radius: 4px;
            padding: 2px 6px;
            font-size: 11px;
            cursor: pointer;
            line-height: 1.3;
        }
        .copy-btn:hover {
            background: rgba(255, 255, 255, 0.22);
        }
        #close {
            cursor: pointer;
            padding: 2px 4px;
            opacity: 0.8;
        }
        #close:hover {
            opacity: 1;
        }

        #title {
            grid-area: title;
            margin: 0 90px 4px 0;
            font-size: 14px;
            font-weight: bold;
        }

        #text {
            grid-area: text;
            font-size: 13px;
            line-height: 1.35;
            color: #e5e7eb;
            user-select: text;
            -webkit-user-select: text;
            word-break: break-word;
            white-space: pre-wrap;
            max-height: 160px;
            overflow: auto;
            margin-bottom: 6px;
        }

        #timer {
            height: 3px;
            grid-area: expire;
            position: relative;
            background: #00C9A7;
            width: var(--timer-percentage-progress); /* Width dynamically set */
            transition: width 0.1s linear; /* Smooth update for timer bar */
        }
        :host([type="error"]) #timer {
            background: #ef4444;
        }
        `
  }
  async firstUpdated() {
    if (this.type) this.setAttribute('type', this.type);
    const ms = Number(this.duration) || (this.type === 'error' ? 10000 : 5000);
    // Create Timer instance to manage timeout behavior and user interaction
    this.timer = new Timer(() => {
      this.close(); // Remove toast when timer ends
    }, ms);

    // Pause timer and animation on hover or touch interactions
    this.addEventListener('mouseover', this.pauseTimer.bind(this));
    this.addEventListener('mouseout', this.resumeTimer.bind(this));
    this.addEventListener('touchstart', this.pauseTimer.bind(this), {passive: true});
    this.addEventListener('touchend', this.resumeTimer.bind(this));

    // Start UI updates for the timeout bar
    this.updateTimerUi();
  }

  async _copyText(e) {
    if (e) e.stopPropagation();
    const payload = this.title ? `${this.title}\n${this.text || ''}`.trim() : (this.text || '');
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = payload;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    }
    this._copied = true;
    setTimeout(() => { this._copied = false; }, 1800);
  }

  render() {
    return html`
            <div class="header-actions">
                <button type="button" class="copy-btn" @click="${this._copyText}" title="Copy message">
                    ${this._copied ? '✓ Copied' : '📋 Copy'}
                </button>
                <span id="close" @click="${this.close}">✖</span>
            </div>
            <h3 id="title">${this.title}</h3>
            <span id="text">${this.text}</span>
            <span id="timer"></span>
        `;
  }

  close() {
    // Remove toast from DOM
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  pauseTimer() {
    this.timer.pause(); // Pause timer
  }

  resumeTimer() {
    this.timer.resume(); // Resume timer
  }

  // Continually update the width of the timeout bar based on the timer's progress
  updateTimerUi() {
    requestAnimationFrame(() => {
      // Update the CSS variable for the progress width
      this.style.setProperty('--timer-percentage-progress', this.timer.percentageProgress + '%');

      // Continue updating if the timer is still running
      if (this.timer.remaining > 0) {
        this.updateTimerUi();
      }
    });
  }
}

customElements.get('tc-toast') || customElements.define('tc-toast', Toast);
customElements.get('tc-toast-manager') || customElements.define('tc-toast-manager', ToastManager);

export function showToast(title, text, options = {}) {
  if (typeof document === 'undefined') return null;
  let manager = document.querySelector('tc-toast-manager');
  if (!manager) {
    manager = document.createElement('tc-toast-manager');
    document.body.appendChild(manager);
  }
  if (typeof manager.show === 'function' && manager.shadowRoot) {
    return manager.show(title, text, options);
  }
  // If manager hasn't completed firstUpdated yet, wait one microtask
  Promise.resolve().then(() => manager.show?.(title, text, options));
  return null;
}
