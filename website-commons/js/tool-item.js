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
            display: grid;
            color: white;
            border-radius: 12px;
            overflow: hidden;
            grid-template-areas: "badges"
                                  "title"
                                  "summary"
                                  "info"
                                  "footer";
            grid-template-rows: auto auto auto 1fr auto;
            grid-gap: 6px;
            padding: 12px 14px;
            box-sizing: border-box;
            background-color: var(--item-background-color);
            background-image: var(--item-background-image);
            background-position: center bottom;
            background-repeat: no-repeat;
            background-size: cover;
            transition: all 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);
            box-shadow: 0 4px 10px rgba(0,0,0,0.3);
            min-height: 120px;
        }

        :host([has-image])::before {
            content: "";
            position: absolute;
            inset: 0;
            background: linear-gradient(180deg, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.36) 55%, rgba(0,0,0,0.68) 100%);
            pointer-events: none;
            z-index: 0;
        }

        :host(:hover) {
            transform: translateY(-8px) scale(1.02);
            box-shadow: 0 12px 25px rgba(0,0,0,0.4);
            z-index: 10;
        }

        h2 {
            grid-area: title;
            position: relative;
            z-index: 1;
            margin: 0;
            font-size: 1.05em;
            text-shadow: 0 2px 4px rgba(0,0,0,0.7);
            line-height: 1.2;
            overflow-wrap: break-word;
        }

        .summary {
            grid-area: summary;
            position: relative;
            z-index: 1;
            font-size: 0.78em;
            opacity: 0.95;
            font-style: italic;
            text-shadow: 0 1px 3px rgba(0,0,0,0.85);
            display: -webkit-box;
            -webkit-line-clamp: 3;
            -webkit-box-orient: vertical;
            overflow: hidden;
            line-height: 1.3;
        }

        #info {
            grid-area: info;
            position: relative;
            z-index: 1;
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
            grid-area: badges;
            justify-self: end;
            position: relative;
            z-index: 1;
            display: inline-flex;
            flex-wrap: wrap;
            gap: 4px;
            background: rgba(0,0,0,0.55);
            padding: 3px 6px;
            border-radius: 8px;
            backdrop-filter: blur(4px);
            border: 1px solid rgba(255,255,255,0.12);
        }

        .rating-area {
            grid-area: footer;
            justify-self: start;
            align-self: end;
            position: relative;
            z-index: 1;
            background: rgba(0,0,0,0.65);
            padding: 4px 8px;
            border-radius: 6px;
            font-size: 0.8em;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            border-left: 3px solid var(--tc-accent, #ff4b2b);
            backdrop-filter: blur(2px);
            max-width: 100%;
            box-sizing: border-box;
        }

        .badge-icon {
            font-size: 0.85em;
            cursor: help;
            line-height: 1;
        }

        .award-icon {
            font-size: 1em;
            flex-shrink: 0;
        }
    `

    async update(changedProperties) {
        if (changedProperties.has('color'))
            this.style.setProperty('--item-background-color', this.color);
        if (changedProperties.has('image')) {
            if (this.image) {
                this.style.setProperty('--item-background-image', `url(${this.image})`);
                this.setAttribute('has-image', '');
            } else {
                this.style.removeProperty('--item-background-image');
                this.removeAttribute('has-image');
            }
        }
        super.update(changedProperties);
    }

    render() {
        const award = awards[this.rating];
        const validBadges = Array.isArray(this.badges)
            ? this.badges.filter(badge => badge && technicalBadges[badge.keyword])
            : [];
        return html`
            <a href="${this.action}">
                ${validBadges.length ? html`
                    <div id="badges">
                        ${validBadges.map(badge => {
                            const def = technicalBadges[badge.keyword];
                            return html`
                                <span class="badge-icon" title="${def.label}${badge.info ? ': ' + badge.info : ''}">${def.icon}</span>
                            `;
                        })}
                    </div>
                ` : nothing}
                
                <h2>${this.title}</h2>
                ${this.summary ? html`<div class="summary">${this.summary}</div>` : nothing}
                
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

if (!customElements.get('tc-tool-item')) {
    customElements.define('tc-tool-item', ToolItem);
}
