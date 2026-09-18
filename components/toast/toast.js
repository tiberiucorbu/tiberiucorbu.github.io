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
            bottom: 0px;
            left: 50%;
            transform: translate(-50%, 0px);
            max-width: 480px;
            width: 100%;
            grid-gap: 6px;
        }
     `
    }

    async firstUpdated() {
       TOAST_BROADCAST_CHANNEL.addEventListener('message', (e) => {
            this.show(e.data.title, e.data.text);
        })

    }

    show(title, text) {
        let toast = document.createElement('tc-toast');
        toast.title = title;
        toast.text = text;
        this.shadowRoot.appendChild(toast);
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
    }
  };
  static get styles() {
    return css`
        :host {
            --timer-percentage-progress: 100%; /* Start at full width */
            display: grid;
            position: relative;
            grid-template-areas:
              "title"
              "text"
              "expire";
            background: black;
            width: 100%;
            padding: 0 6px;
            color: white;
            box-shadow: 0px 2px 6px rgba(0, 0, 0, 0.4);
        }
        #close {
            grid-area: title;
            position: absolute;
            right: 3px;
            top: 3px;
            cursor: pointer;
        }

        #title {
            grid-area: title;
            font-size: 16px;
            font-weight: bold;
        }

        #text {
            grid-area: text;
            font-size: 14px;
        }

        #timer {
            height: 3px;
            grid-area: expire;
            position: relative;
            background: orange;
            width: var(--timer-percentage-progress); /* Width dynamically set */
            transition: width 0.1s linear; /* Smooth update for timer bar */
        }
        `
  }
  async firstUpdated() {
    // Create Timer instance to manage timeout behavior and user interaction
    this.timer = new Timer(() => {
      this.close(); // Remove toast when timer ends
    }, 5000); // 5 seconds timeout

    // Pause timer and animation on hover or touch interactions
    this.addEventListener('mouseover', this.pauseTimer.bind(this));
    this.addEventListener('mouseout', this.resumeTimer.bind(this));
    this.addEventListener('touchstart', this.pauseTimer.bind(this), {passive: true});
    this.addEventListener('touchend', this.resumeTimer.bind(this));

    // Start UI updates for the timeout bar
    this.updateTimerUi();
  }

  render() {
    return html`
            <span id="close" @click="${this.close}">✖</span>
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
