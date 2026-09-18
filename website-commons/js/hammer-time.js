import {css, html, LitElement} from 'lit';

export class TCHammerTime extends LitElement {
    static properties = {
        _active: { type: Boolean, state: true }
    };

    static styles = css`
        :host {
            position: fixed;
            bottom: 10px;
            left: 10px;
            z-index: 9999;
        }

        .hammer-trigger {
            font-size: 24px;
            cursor: pointer;
            opacity: 0.8;
            transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
            user-select: none;
            background: rgba(128, 128, 128, 0.2);
            backdrop-filter: blur(4px);
            border-radius: 50%;
            width: 40px;
            height: 40px;
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 4px 15px rgba(0,0,0,0.2);
            border: 1px solid rgba(128, 128, 128, 0.4);
        }

        .hammer-trigger:hover {
            opacity: 1;
            transform: scale(1.2) rotate(-15deg);
            background: rgba(128, 128, 128, 0.4);
            box-shadow: 0 6px 20px rgba(0,0,0,0.3);
            border-color: rgba(128, 128, 128, 0.6);
        }

        .overlay {
            position: fixed;
            top: 0;
            left: 0;
            width: 100vw;
            height: 100vh;
            background: transparent;
            z-index: 10000;
            cursor: none;
            overflow: hidden;
        }

        .cursor-hammer {
            position: fixed;
            pointer-events: none;
            font-size: 50px;
            z-index: 10001;
            transform: translate(-50%, -50%);
            transition: transform 0.1s;
        }

        .cursor-hammer.hitting {
            transform: translate(-50%, -50%) rotate(-45deg) scale(1.2);
        }

        .controls {
            position: fixed;
            top: 20px;
            right: 20px;
            z-index: 10002;
        }

        .debris {
            position: fixed;
            pointer-events: none;
            z-index: 10003;
        }
    `;

    constructor() {
        super();
        this._active = false;
        this._damageMap = new WeakMap();
        this._bgEl = null;
        this._debris = [];
        this._animateDebris = this._animateDebris.bind(this);
    }

    _activate() {
        // Capture and format source code
        const rawHtml = document.documentElement.outerHTML;
        const formattedCode = rawHtml
            .replace(/>/g, '>\n')
            .replace(/</g, '\n<')
            .split('\n')
            .filter(line => line.trim())
            .join('\n');

        // Create bedrock background element
        this._bgEl = document.createElement('pre');
        this._bgEl.id = 'hammer-time-bedrock';
        this._bgEl.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100vw;
            height: 100vh;
            margin: 0;
            padding: 20px;
            color: rgba(0, 255, 65, 0.2);
            font-family: 'Courier New', monospace;
            font-size: 11px;
            line-height: 1.2;
            white-space: pre-wrap;
            word-break: break-all;
            pointer-events: none;
            z-index: -1;
            overflow: hidden;
            user-select: none;
            background: #000;
            box-shadow: inset 0 0 100px rgba(0, 255, 65, 0.1);
        `;
        this._bgEl.innerText = formattedCode;
        
        // Ensure some code is visible at edges by adding a glow/padding effect
        this._bgEl.style.border = '10px solid rgba(0, 255, 65, 0.05)';
        
        document.body.appendChild(this._bgEl);
        
        // Make body background transparent so bedrock shows through when elements move
        this._originalBodyBg = document.body.style.background;
        document.body.style.background = 'transparent';

        this._active = true;
    }

    _setupHammer() {
        const overlay = this.shadowRoot.querySelector('.overlay');
        const hammer = this.shadowRoot.querySelector('.cursor-hammer');

        if (!overlay) return;

        overlay.addEventListener('mousemove', (e) => {
            hammer.style.left = `${e.clientX}px`;
            hammer.style.top = `${e.clientY}px`;
        });

        overlay.addEventListener('mousedown', (e) => {
            hammer.classList.add('hitting');
            this._hit(e);
            setTimeout(() => hammer.classList.remove('hitting'), 100);
        });
    }

    _hit(e) {
        const overlay = this.shadowRoot.querySelector('.overlay');
        overlay.style.pointerEvents = 'none';
        const target = document.elementFromPoint(e.clientX, e.clientY);
        overlay.style.pointerEvents = 'auto';

        // Don't hit the bedrock or nulls
        if (!target || target === document.body || target === document.documentElement || target.id === 'hammer-time-bedrock') return;

        let damageTarget = target;
        const breakableSelectors = ['tc-tool-item', 'section', 'h1', 'h2', 'p', 'tc-card', 'header', 'footer', 'img', 'tc-3d-scene', 'tc-grid'];
        
        const foundBreakable = target.closest(breakableSelectors.join(','));
        if (foundBreakable) {
            damageTarget = foundBreakable;
        }

        this._applyDamage(damageTarget);
        this._spawnDebris(e.clientX, e.clientY);
    }

    _applyDamage(el) {
        let state = this._damageMap.get(el) || {
            hits: 0,
            rotateX: 0,
            rotateY: 0,
            rotateZ: 0,
            translateY: 0,
            translateX: 0
        };

        state.hits++;
        
        const intensity = state.hits;
        state.rotateZ += (Math.random() - 0.5) * 5 * intensity;
        state.rotateX += (Math.random() - 0.5) * 10 * intensity;
        state.rotateY += (Math.random() - 0.5) * 10 * intensity;
        state.translateY += 20 + Math.random() * 30 * intensity;
        state.translateX += (Math.random() - 0.5) * 20 * intensity;

        this._damageMap.set(el, state);

        el.style.transition = 'transform 0.3s cubic-bezier(0.18, 0.89, 0.32, 1.28)';
        el.style.transformOrigin = 'center';
        el.style.transform = `
            perspective(1200px) 
            translate3d(${state.translateX}px, ${state.translateY}px, 0) 
            rotateX(${state.rotateX}deg) 
            rotateY(${state.rotateY}deg) 
            rotateZ(${state.rotateZ}deg)
        `;
    }

    _animateDebris() {
        if (!this._debris.length) {
            this._animationFrameId = null;
            return;
        }

        const nextDebris = [];
        const height = window.innerHeight;

        for (const d of this._debris) {
            d.vx *= 0.96;
            d.vy += 1.0; // gravity
            d.curX += d.vx;
            d.curY += d.vy;
            d.rotation += d.vRotation;

            d.el.style.transform = `translate(${d.curX - d.originX}px, ${d.curY - d.originY}px) rotate(${d.rotation}deg)`;

            if (d.curY < height + 100) {
                nextDebris.push(d);
            } else {
                d.el.remove();
            }
        }

        this._debris = nextDebris;

        if (this._debris.length) {
            this._animationFrameId = requestAnimationFrame(this._animateDebris);
        } else {
            this._animationFrameId = null;
        }
    }

    _spawnDebris(x, y) {
        const chars = ['<', '>', '/', '{', '}', ';', '[', ']', '0', '1'];
        const colors = ['#00ff41', '#003b00', '#008f11', '#d1ffd1'];
        
        for (let i = 0; i < 12; i++) {
            const el = document.createElement('div');
            el.className = 'debris';
            el.innerText = chars[Math.floor(Math.random() * chars.length)];
            el.style.left = `${x}px`;
            el.style.top = `${y}px`;
            el.style.color = colors[Math.floor(Math.random() * colors.length)];
            el.style.fontFamily = 'monospace';
            el.style.fontSize = `${10 + Math.random() * 12}px`;
            el.style.fontWeight = 'bold';
            
            this.shadowRoot.appendChild(el);

            const angle = Math.random() * Math.PI * 2;
            const force = 10 + Math.random() * 20;
            
            this._debris.push({
                el,
                originX: x,
                originY: y,
                curX: x,
                curY: y,
                vx: Math.cos(angle) * force,
                vy: Math.sin(angle) * force - 15,
                rotation: 0,
                vRotation: (Math.random() - 0.5) * 30
            });
        }

        if (!this._animationFrameId) {
            this._animationFrameId = requestAnimationFrame(this._animateDebris);
        }
    }

    _deactivate() {
        this._active = false;
        if (this._bgEl) {
            this._bgEl.remove();
            this._bgEl = null;
        }
        if (this._animationFrameId) {
            cancelAnimationFrame(this._animationFrameId);
            this._animationFrameId = null;
        }
        this._debris.forEach(d => d.el.remove());
        this._debris = [];
        document.body.style.background = this._originalBodyBg || '';
    }

    updated(changedProperties) {
        if (changedProperties.has('_active') && this._active) {
            this._setupHammer();
        }
    }

    render() {
        return html`
            <div class="hammer-trigger" @click=${this._activate} title="Hammer Time!">
                🔨
            </div>

            ${this._active ? html`
                <div class="overlay">
                    <div class="cursor-hammer">🔨</div>
                    <div class="controls">
                        <tc-button variant="primary" @click=${this._deactivate}>Done</tc-button>
                    </div>
                </div>
            ` : ''}
        `;
    }
}

if (!customElements.get('tc-hammer-time')) {
    customElements.define('tc-hammer-time', TCHammerTime);
}
