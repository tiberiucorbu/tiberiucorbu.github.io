import {css, html, LitElement} from "lit";
const buttonStyle = css`
  :host {
    display: inline-block;
    box-sizing: border-box;
    vertical-align: middle;
  }

  .button {
    font-family: var(--tc-font-body, system-ui, sans-serif);
    font-size: var(--tc-fsize-sm, 0.875rem);
    font-weight: 500;
    letter-spacing: 0.01em;
    padding: 0 1rem;
    height: 100%;
    min-height: var(--tc-button-height, 2.25rem);
    width: 100%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--tc-border, #333);
    border-radius: var(--tc-radius, 8px);
    background: var(--tc-bg-surface, #1e1e1e);
    color: var(--tc-text, #e0e0e0);
    cursor: pointer;
    transition: all 0.15s ease-out;
    white-space: nowrap;
    position: relative;
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
    touch-action: manipulation;
  }

  .button:hover {
    background: var(--tc-bg-elevated, #2a2a2a);
    border-color: var(--tc-accent, #cc52ff);
    box-shadow: var(--tc-neon-glow-sm);
    transform: translateY(-1px);
    animation: pulsate 2s infinite alternate;
  }

  .button:active {
    background: var(--tc-accent, #cc52ff);
    color: white;
    transform: translateY(0);
    filter: var(--tc-bliz-filter);
  }

  .button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    animation: none;
    transform: none;
    box-shadow: none;
  }

  @keyframes pulsate {
    0% {
      text-shadow: var(--tc-neon-glow-sm);
    }
    100% {
      text-shadow: var(--tc-neon-glow-md);
      box-shadow: 0 0 8px rgba(204, 82, 255, 0.2);
    }
  }
`;

export class CustomButton extends LitElement {
    static properties = {
        variant: { type: String },
        disabled: { type: Boolean, reflect: true },
        title: { type: String }
    };

    static get styles() {
        return [
            buttonStyle,
            css`
                :host([variant="primary"]) .button {
                    background: var(--tc-accent, #cc52ff);
                    color: white;
                    border-color: var(--tc-accent, #cc52ff);
                }
                :host([variant="primary"]) .button:hover {
                    filter: brightness(1.1);
                    box-shadow: var(--tc-neon-glow-md);
                }

                :host([variant="danger"]) .button {
                    background: var(--tc-danger, #ff4d6a);
                    color: white;
                    border-color: var(--tc-danger, #ff4d6a);
                }
                :host([variant="danger"]) .button:hover {
                    filter: brightness(1.1);
                    box-shadow: 0 0 15px var(--tc-danger);
                }

                :host([variant="secondary"]) .button {
                    background: var(--tc-bg-surface, #1e1e1e);
                    border-color: var(--tc-border, #333);
                }

                :host([variant="icon"]) .button {
                    padding: 0;
                    width: var(--tc-button-height, 2.25rem);
                    font-size: 1.2rem;
                }

                :host([variant="ghost"]) .button {
                    background: transparent;
                    border-color: transparent;
                    box-shadow: none;
                    color: inherit; /* Allow it to inherit from parent for better contrast */
                    text-shadow: 0 0 1px rgba(0,0,0,0.1); /* Very subtle shadow to help on light bgs */
                }
                :host([variant="ghost"]) .button:hover {
                    background: rgba(128, 128, 128, 0.1);
                }
            `
        ];
    }

    render() {
        return html`
            <svg style="display: none"
                    xmlns="http://www.w3.org/2000/svg">
                <filter id="displacementFilter">
                    <feTurbulence
                            type="turbulence"
                            baseFrequency="0.04"
                            numOctaves="2"
                            result="turbulence" />
                    <feDisplacementMap
                            in2="turbulence"
                            in="SourceGraphic"
                            scale="5"
                            xChannelSelector="R"
                            yChannelSelector="G" />
                </filter>
            </svg>
            <button class="button neonText" ?disabled=${this.disabled} title=${this.title || ''}>
                <slot></slot>
            </button>
        `
    }
}

if (!customElements.get('tc-button')) {
    customElements.define('tc-button', CustomButton);
}
