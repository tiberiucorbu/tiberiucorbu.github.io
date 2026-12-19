import {css, html, LitElement, nothing} from 'lit';
import {awards, technicalBadges} from './awards.js';

export class ToolItem extends LitElement {
    static properties = {
        title: {},
        summary: {},
        action: {},
        badges: {type: Array},
        rating: {type: Number},
        image: {},
        color: {}
    };

    static styles = css`
        :host {
            position: relative;
            display : grid;
            color: white;
            border-radius: 12px;
            overflow: hidden;
            grid-template-areas: "title   title   title"
                                  "summary summary summary"
                                  "info    info    info"
                                  "footer  footer  footer";
            grid-gap: 8px;
            padding: 16px;
            background-color: var(--item-background-color);
            background-image: var(--item-background-image);
            background-position: center bottom;
            background-repeat: no-repeat;
            background-size: cover;
            transition: all 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);
            box-shadow: 0 4px 10px rgba(0,0,0,0.3);
            min-height: 120px;
        }

        :host(:hover) {
            transform: translateY(-8px) scale(1.02);
            box-shadow: 0 12px 25px rgba(0,0,0,0.4);
            z-index: 10;
        }

        h2 {
            grid-area: title;
            margin: 0;
            font-size: 1.1em;
            text-shadow: 0 2px 4px rgba(0,0,0,0.6);
            line-height: 1.2;
        }

        .summary {
            grid-area: summary;
            font-size: 0.75em;
            opacity: 0.9;
            font-style: italic;
            text-shadow: 0 1px 2px rgba(0,0,0,0.8);
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
        }

        #info {
            grid-area : info;
        }

        ::slotted(.no-js-card) {
            display: none !important;
        }
        
        a {
            text-decoration: none;
            color: white;
            display: contents;
        }
        
        #badges {
            position: absolute;
            top: 8px;
            right: 8px;
            display: flex;
            gap: 4px;
            background: rgba(0,0,0,0.5);
            padding: 4px 6px;
            border-radius: 8px;
            backdrop-filter: blur(4px);
            border: 1px solid rgba(255,255,255,0.1);
        }

        .rating-area {
            position: absolute;
            bottom: 8px;
            left: 8px;
            background: rgba(0,0,0,0.6);
            padding: 4px 8px;
            border-radius: 6px;
            font-size: 0.8em;
            display: flex;
            align-items: center;
            gap: 6px;
            border-left: 3px solid var(--tc-accent, #ff4b2b);
            backdrop-filter: blur(2px);
        }

        .badge-icon {
            font-size: 0.85em;
            cursor: help;
        }

        .award-icon {
            font-size: 1em;
        }
    `

    async update(changedProperties) {
        if (changedProperties.has('color'))
            this.style.setProperty('--item-background-color', this.color);
        if (changedProperties.has('image'))
            this.style.setProperty('--item-background-image', `url(${this.image})`);
        super.update(changedProperties);
    }

    render() {
        const award = awards[this.rating];
        return html`
            <a href="${this.action}">
                <div id="badges">
                    ${this.renderBadges()}
                </div>
                
                <h2>${this.title}</h2>
                <div class="summary">${this.summary}</div>
                
                <div id="info">
                    <slot></slot>
                </div>

                ${award ? html`
                    <div class="rating-area" title="Award: ${award.label}\nRisk: ${award.risk}">
                        <span class="award-icon">${award.icon}</span>
                        <span style="font-size: 0.7em; font-weight: bold; text-transform: uppercase;">${award.label}</span>
                    </div>
                ` : nothing}
            </a>
        `
    }


    renderBadges() {
        if (!this.badges) return html``;
        return this.badges.map(badge => {
            if (!badge || !technicalBadges[badge.keyword]) return html``;
            const def = technicalBadges[badge.keyword];
            return html`
                <span class="badge-icon" title="${def.label}${badge.info ? ': ' + badge.info : ''}">${def.icon}</span>
            `;
        });
    }
}

customElements.define('tc-tool-item', ToolItem);
