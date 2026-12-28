import {css, html, LitElement} from 'lit';
import '/website-commons/js/button.js';

export class TCVibePicker extends LitElement {
    static properties = {
        _rolling: { type: Boolean, state: true },
        _winner: { type: Object, state: true },
        _items: { type: Array, state: true }
    };

    static styles = css`
        :host {
            display: block;
            margin: 16px 0;
            text-align: center;
        }

        .vibe-button {
            --tc-button-height: 50px;
            font-size: 1.2rem;
            padding: 0 24px;
        }

        .film-row {
            display: flex;
            justify-content: center;
            gap: 15px;
            padding: 20px 8px;
            perspective: 1000px;
            --reel-size: 140px;
        }

        .reel {
            position: relative;
            width: var(--reel-size);
            height: var(--reel-size);
            overflow: hidden;
            background: rgba(255, 255, 255, 0.1);
            /* Film Strip Edges */
            border-left: 12px solid #111;
            border-right: 12px solid #111;
            box-shadow: 0 10px 30px rgba(0,0,0,0.2);
            flex-shrink: 0;
        }

        @media (max-width: 560px) {
            .film-row {
                gap: 8px;
                --reel-size: 92px;
            }
            .reel {
                border-left-width: 8px;
                border-right-width: 8px;
            }
        }

        /* Film Perforations (Holes) */
        .reel::before, .reel::after {
            content: "";
            position: absolute;
            top: 0;
            bottom: 0;
            width: 8px;
            background-image: radial-gradient(circle, #ffc107 40%, transparent 45%);
            background-size: 8px 12px;
            z-index: 10;
        }
        .reel::before { left: -10px; }
        .reel::after { right: -10px; }

        .strip {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            display: flex;
            flex-direction: column;
            will-change: transform;
        }

        .frame {
            height: var(--reel-size);
            width: 100%;
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            background: white;
            border-bottom: 1px solid #eee;
            box-sizing: border-box;
        }

        .frame tc-tool-item {
            transform: scale(0.6);
            width: 140px;
            height: 140px;
            pointer-events: none;
        }

        @media (max-width: 560px) {
            .frame tc-tool-item {
                transform: scale(0.5);
            }
        }

        .spinning {
            animation: film-spin 0.2s infinite linear;
        }

        @keyframes film-spin {
            from { transform: translateY(0); }
            to { transform: translateY(-280px); } 
        }

        .winner-text {
            margin-top: 15px;
            color: #cc52ff;
            font-weight: bold;
            font-size: 1.2rem;
            text-transform: uppercase;
            letter-spacing: 2px;
        }
    `;

    constructor() {
        super();
        this._rolling = false;
        this._winner = null;
        this._items = [];
    }

    async _pick() {
        const vibesSection = document.querySelector('#music-section');
        const marquee = vibesSection?.querySelector('marquee');
        if (!vibesSection) return;

        const tools = Array.from(vibesSection.querySelectorAll('tc-tool-item'));
        this._items = tools.map(t => ({
            title: t.getAttribute('title'),
            image: t.getAttribute('image') || '',
            color: t.getAttribute('color') || '#333',
            action: t.getAttribute('action') || '#',
            badges: t.getAttribute('badges') || '[]'
        }));

        if (marquee) marquee.style.display = 'none';
        this._rolling = true;
        this._winner = null;

        await this.updateComplete;

        const strips = this.shadowRoot.querySelectorAll('.strip');
        const winnerIndex = Math.floor(Math.random() * this._items.length);
        const winner = this._items[winnerIndex];

        const frameHeight = strips[0]?.querySelector('.frame')?.offsetHeight || 140;
        strips.forEach((strip, i) => {
            strip.classList.add('spinning');
            
            setTimeout(() => {
                strip.classList.remove('spinning');
                const finalPos = -(winnerIndex * frameHeight);
                
                strip.style.transition = `transform ${0.8 + i * 0.4}s cubic-bezier(0.15, 0.85, 0.35, 1)`;
                strip.style.transform = `translateY(${finalPos}px)`;

                if (i === strips.length - 1) {
                    this._winner = winner;
                    setTimeout(() => {
                        window.location.href = winner.action;
                    }, 2000);
                }
            }, 1500 + i * 500);
        });
    }

    render() {
        if (!this._rolling) {
            return html`<tc-button variant="primary" class="vibe-button" @click=${this._pick}>🎰 Roll for Vibe</tc-button>`;
        }

        // Loop items for the spin effect
        const displayItems = [...this._items, ...this._items, ...this._items];

        return html`
            <div class="film-row">
                ${[0, 1, 2].map(i => html`
                    <div class="reel">
                        <div class="strip">
                            ${displayItems.map(t => html`
                                <div class="frame">
                                    <tc-tool-item title="${t.title}" image="${t.image}" color="${t.color}" badges='${t.badges}'></tc-tool-item>
                                </div>
                            `)}
                        </div>
                    </div>
                `)}
            </div>
            ${this._winner ? html`<div class="winner-text">Luck is with: ${this._winner.title}</div>` : ''}
        `;
    }
}

if (!customElements.get('tc-vibe-picker')) {
    customElements.define('tc-vibe-picker', TCVibePicker);
}
