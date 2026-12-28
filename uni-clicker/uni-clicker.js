import {LitElement, html, css} from 'lit';
import 'website-commons/js/button.js';

export class UniClicker extends LitElement {
    static properties = {
        points: { type: Number },
        pointsPerSecond: { type: Number },
        pointsPerClick: { type: Number },
        pricePointsPerClick: { type: Number },
        priceNyanCat: { type: Number },
        amountNyanCats: { type: Number },
        priceNyanCatEfficiency: { type: Number },
        nyanCatEfficiency: { type: Number },
        priceSuperNyanCat: { type: Number },
        amountSuperNyanCats: { type: Number },
        priceUltraNyanCat: { type: Number },
        amountUltraNyanCats: { type: Number },
        priceBooster: { type: Number },
        amountBooster: { type: Number },
        particles: { state: true },
        nyanCatRings: { state: true },
        mobileTab: { state: true }
    };

    static styles = css`
        :host {
            display: flex;
            flex-direction: column;
            position: relative;
            height: 100vh;
            height: 100dvh;
            max-height: 100dvh;
            width: 100%;
            overflow: hidden;
            font-family: 'Orbitron-Regular', -apple-system, sans-serif;
            color: white;
            background: linear-gradient(-45deg, #ff69b4, #7928ca, #00ffef, #4338ca);
            background-size: 400% 400%;
            animation: gradientShift 18s ease infinite;
            touch-action: manipulation;
        }

        @keyframes gradientShift {
            0% { background-position: 0% 50%; }
            50% { background-position: 100% 50%; }
            100% { background-position: 0% 50%; }
        }

        .header {
            text-align: center;
            padding: 8px 10px 4px;
            z-index: 10;
            position: relative;
            flex-shrink: 0;
        }

        h1 {
            font-family: 'Monoton-Regular', monospace, sans-serif;
            font-size: clamp(1.8rem, 4.5vw, 3.2rem);
            margin: 0;
            color: #fff;
            text-shadow: 0 0 10px #ff69b4, 0 0 20px #00ffef, 0 0 40px #ff00ff;
            letter-spacing: 2px;
            animation: neonPulse 2.5s infinite alternate;
        }

        @keyframes neonPulse {
            0% { text-shadow: 0 0 10px #ff69b4, 0 0 20px #00ffef; }
            100% { text-shadow: 0 0 15px #00ffef, 0 0 35px #ff00ff, 0 0 50px #ff69b4; }
        }

        .subtitle {
            font-size: 0.9rem;
            opacity: 0.9;
            text-shadow: 0 2px 4px rgba(0,0,0,0.6);
            margin-top: 2px;
        }

        .header-title-bar {
            display: flex;
            align-items: center;
            justify-content: center;
            position: relative;
        }

        tc-button {
            --tc-font-body: inherit;
        }

        .header-reset-btn {
            display: none;
            position: absolute;
            right: 4px;
            top: 50%;
            transform: translateY(-50%);
            --tc-button-height: 28px;
            --tc-radius: 6px;
        }

        .top-status-hud {
            display: none;
        }

        .mobile-horn-counter {
            display: none;
        }

        .mobile-tabs {
            display: none;
            justify-content: center;
            gap: 8px;
            padding: 2px 10px 6px;
            flex-shrink: 0;
            z-index: 15;
        }

        .tab-btn {
            background: rgba(0, 0, 0, 0.45);
            border: 1px solid rgba(255, 255, 255, 0.25);
            color: #fff;
            padding: 6px 16px;
            border-radius: 999px;
            font-size: 0.85rem;
            font-weight: 700;
            cursor: pointer;
            transition: all 0.15s;
            font-family: inherit;
        }

        .tab-btn.active {
            background: rgba(0, 255, 239, 0.35);
            border-color: #00ffef;
            box-shadow: 0 0 10px rgba(0, 255, 239, 0.5);
            font-weight: 900;
        }

        /* Layout Grid */
        .game-layout {
            display: grid;
            grid-template-columns: 1fr;
            gap: 12px;
            padding: 8px 16px;
            max-width: 1200px;
            width: 100%;
            margin: 0 auto;
            position: relative;
            z-index: 10;
            flex: 1;
            min-height: 0;
            overflow: hidden;
            box-sizing: border-box;
        }

        @media (min-width: 900px) {
            .mobile-horn-counter {
                display: none;
            }
            .game-layout {
                grid-template-columns: 280px 1fr 340px;
                align-items: stretch;
            }
        }

        /* Stats Panel */
        .stats-panel {
            background: rgba(0, 0, 0, 0.55);
            backdrop-filter: blur(10px);
            border-radius: 20px;
            border: 2px solid rgba(255, 255, 255, 0.15);
            padding: 14px;
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
            display: flex;
            flex-direction: column;
            gap: 10px;
            max-height: 100%;
            overflow-y: auto;
        }

        .stats-header {
            display: none;
        }

        .reset-icon-btn {
            display: none;
        }

        .stats-grid {
            display: flex;
            flex-direction: column;
            gap: 10px;
        }

        .stat-box {
            background: rgba(255, 255, 255, 0.08);
            border-radius: 12px;
            padding: 10px 14px;
            border-left: 4px solid #00ffef;
        }

        .stat-box.primary {
            border-left-color: #ff69b4;
            background: rgba(255, 105, 180, 0.15);
        }

        .stat-label {
            font-size: 0.8rem;
            text-transform: uppercase;
            letter-spacing: 1px;
            opacity: 0.8;
            margin-bottom: 2px;
        }

        .stat-value {
            font-size: 1.6rem;
            font-weight: 900;
            color: #fff;
            text-shadow: 0 0 8px rgba(255, 255, 255, 0.6);
        }

        .upgrades-list {
            margin-top: 10px;
            font-size: 0.85rem;
            display: flex;
            flex-direction: column;
            gap: 6px;
            border-top: 1px solid rgba(255, 255, 255, 0.15);
            padding-top: 10px;
        }

        .squad-title {
            font-weight: 900;
            margin-bottom: 4px;
            color: #00ffef;
        }

        .squad-grid {
            display: flex;
            flex-direction: column;
            gap: 6px;
        }

        .upgrade-tag {
            background: rgba(255, 255, 255, 0.1);
            padding: 4px 8px;
            border-radius: 6px;
            display: flex;
            justify-content: space-between;
        }

        /* Center Clicker Stage */
        .clicker-stage {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            position: relative;
            min-height: 0;
            flex: 1;
        }

        .unicorn-btn-container {
            position: relative;
            width: min(240px, 30vh);
            height: min(240px, 30vh);
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
        }

        .unicorn-glow-ring {
            position: absolute;
            width: min(220px, 28vh);
            height: min(220px, 28vh);
            border-radius: 50%;
            background: radial-gradient(circle, rgba(204, 82, 255, 0.4) 0%, rgba(0, 255, 239, 0.2) 60%, transparent 80%);
            box-shadow: 
                inset 0 0 50px rgba(255, 255, 255, 0.8),
                0 0 40px #ff00ff,
                0 0 80px #00ffff;
            animation: ringGlow 4s infinite alternate ease-in-out;
            pointer-events: none;
        }

        @keyframes ringGlow {
            0% { transform: scale(0.96); filter: hue-rotate(0deg); }
            100% { transform: scale(1.05); filter: hue-rotate(60deg); }
        }

        .unicorn-btn {
            width: min(180px, 24vh);
            height: min(180px, 24vh);
            background: transparent;
            border: none;
            cursor: pointer;
            position: relative;
            z-index: 5;
            transition: transform 0.08s cubic-bezier(0.175, 0.885, 0.32, 1.275);
            display: flex;
            align-items: center;
            justify-content: center;
            outline: none;
        }

        .unicorn-btn:active {
            transform: scale(0.9);
        }

        .unicorn-svg-mask {
            width: 100%;
            height: 100%;
            background: radial-gradient(circle, #ffffff 10%, #ff69b4 50%, #00ffef 90%);
            background-size: 200% 200%;
            -webkit-mask: url(/website-commons/media/unicorn.svg) no-repeat center;
            mask: url(/website-commons/media/unicorn.svg) no-repeat center;
            -webkit-mask-size: contain;
            mask-size: contain;
            animation: maskGradient 8s linear infinite alternate;
            filter: drop-shadow(0 4px 10px rgba(0,0,0,0.5));
        }

        @keyframes maskGradient {
            0% { background-position: 0% 0%; }
            100% { background-position: 100% 100%; }
        }

        /* Floating Click Particles */
        .click-particle {
            position: absolute;
            font-size: 1.5rem;
            font-weight: 900;
            color: #00ffef;
            text-shadow: 0 0 6px #000, 0 0 10px #ff69b4;
            pointer-events: none;
            animation: floatParticle 0.8s forwards ease-out;
            z-index: 20;
        }

        @keyframes floatParticle {
            0% { opacity: 1; transform: translate(0, 0) scale(1); }
            100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(1.6); }
        }

        /* Swarm Canvas */
        .swarm-canvas {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            pointer-events: none;
            z-index: 3;
        }

        /* Shop Panel */
        .shop-panel {
            background: rgba(0, 0, 0, 0.55);
            backdrop-filter: blur(10px);
            border-radius: 20px;
            border: 2px solid rgba(255, 255, 255, 0.15);
            padding: 20px;
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
            display: flex;
            flex-direction: column;
            gap: 10px;
            max-height: 100%;
            min-height: 0;
            overflow-y: auto;
        }

        .shop-title {
            font-size: 1.2rem;
            font-weight: 900;
            color: #00ffef;
            text-transform: uppercase;
            letter-spacing: 1px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 6px;
        }

        .shop-list {
            display: flex;
            flex-direction: column;
            gap: 10px;
        }

        tc-button.shop-btn {
            display: block;
            width: 100%;
            --tc-button-height: auto;
            --tc-radius: 12px;
            --tc-border: rgba(0, 255, 239, 0.4);
            --tc-bg-surface: rgba(10, 16, 32, 0.65);
            --tc-bg-elevated: rgba(20, 32, 60, 0.85);
            --tc-accent: #00ffef;
            --tc-neon-glow-sm: 0 0 10px rgba(0, 255, 239, 0.6);
            --tc-neon-glow-md: 0 0 18px rgba(0, 255, 239, 0.9), 0 0 28px rgba(255, 105, 180, 0.7);
            transition: transform 0.15s ease-out;
        }

        tc-button.shop-btn:hover:not([disabled]) {
            transform: translateY(-2px) scale(1.01);
        }

        tc-button.shop-btn[disabled] {
            pointer-events: none;
            opacity: 0.45;
        }

        .shop-btn-content {
            flex: 1 1 100%;
            width: 100%;
            display: flex;
            flex-direction: column;
            gap: 3px;
            padding: 8px 0;
            text-align: left;
            box-sizing: border-box;
        }

        .shop-btn-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            width: 100%;
            font-weight: 800;
            font-size: 0.95rem;
            gap: 6px;
        }

        .shop-btn-label {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            color: #fff;
        }

        .shop-btn-desc {
            font-size: 0.75rem;
            opacity: 0.85;
            color: rgba(255, 255, 255, 0.82);
            font-style: normal;
            line-height: 1.25;
            white-space: normal;
        }

        .shop-cost {
            color: #ffd700;
            text-shadow: 0 1px 4px rgba(0,0,0,0.8), 0 0 8px rgba(255, 215, 0, 0.5);
            font-size: 0.9rem;
            font-weight: 900;
            white-space: nowrap;
            flex-shrink: 0;
        }

        tc-button.reset-btn {
            align-self: center;
            margin-top: 10px;
            --tc-button-height: 32px;
            font-size: 0.75rem;
        }

        .reset-btn:hover {
            color: #ff4444;
            border-color: #ff4444;
        }

        @media (max-width: 899px) {
            .mobile-tabs {
                display: none !important;
            }
            .header {
                padding: 4px 10px 2px;
            }
            .header-reset-btn {
                display: inline-flex;
            }
            h1 {
                font-size: clamp(1.15rem, 4.2vw, 1.6rem);
                letter-spacing: 1px;
            }
            .subtitle {
                display: none;
            }
            .top-status-hud {
                display: flex;
                flex-direction: column;
                gap: 3px;
                margin: 4px auto 0;
                width: 100%;
                max-width: 460px;
                background: rgba(0, 0, 0, 0.65);
                backdrop-filter: blur(10px);
                border: 1.5px solid rgba(0, 255, 239, 0.35);
                border-radius: 12px;
                padding: 4px 10px;
                box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
                box-sizing: border-box;
            }
            .status-primary-row {
                display: flex;
                justify-content: space-around;
                align-items: center;
                gap: 8px;
            }
            .status-pill {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 1px;
            }
            .status-pill .pill-label {
                font-size: 0.56rem;
                text-transform: uppercase;
                letter-spacing: 0.5px;
                opacity: 0.75;
            }
            .status-pill .pill-val {
                font-size: 0.88rem;
                font-weight: 900;
                color: #fff;
                text-shadow: 0 0 6px rgba(255, 255, 255, 0.5);
            }
            .status-pill.horns .pill-val {
                color: #ff69b4;
                text-shadow: 0 0 8px rgba(255, 105, 180, 0.6);
            }
            .status-pill.pps .pill-val {
                color: #00ffef;
            }
            .status-squad-row {
                display: flex;
                justify-content: center;
                align-items: center;
                gap: 6px;
                flex-wrap: wrap;
                border-top: 1px solid rgba(255, 255, 255, 0.12);
                padding-top: 3px;
            }
            .squad-badge {
                font-size: 0.64rem;
                font-weight: 700;
                background: rgba(255, 255, 255, 0.12);
                border-radius: 5px;
                padding: 1px 6px;
                color: rgba(255, 255, 255, 0.95);
            }
            .squad-badge.booster {
                background: rgba(255, 105, 180, 0.4);
                color: #fff;
                animation: neonPulse 1.5s infinite alternate;
            }

            .game-layout {
                position: relative;
                flex: 1;
                display: block;
                width: 100%;
                height: 100%;
                overflow: hidden;
                padding: 0;
                margin: 0;
                box-sizing: border-box;
            }

            /* Stats are now consolidated into .top-status-hud at the top */
            .stats-panel {
                display: none !important;
            }

            /* Clicker stage takes upper-center area */
            .clicker-stage {
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: clamp(180px, 34vh, 230px);
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                z-index: 2;
                pointer-events: none;
            }
            .unicorn-btn-container {
                pointer-events: auto;
                width: min(150px, 20vh);
                height: min(150px, 20vh);
            }
            .unicorn-glow-ring {
                width: min(140px, 19vh);
                height: min(140px, 19vh);
            }
            .unicorn-btn {
                width: min(115px, 15vh);
                height: min(115px, 15vh);
            }

            /* Shop spans wide across the bottom with room for full descriptions */
            .shop-panel {
                position: absolute;
                bottom: 30px;
                left: 10px;
                right: 10px;
                max-width: 480px;
                margin: 0 auto;
                max-height: clamp(170px, 33vh, 225px);
                z-index: 10;
                display: flex;
                flex-direction: column;
                padding: 6px 10px;
                border-radius: 14px;
                gap: 4px;
                background: rgba(0, 0, 0, 0.72);
                backdrop-filter: blur(12px);
                border: 1.5px solid rgba(255, 105, 180, 0.4);
                box-shadow: 0 4px 20px rgba(0, 0, 0, 0.6);
                overflow-y: auto;
                box-sizing: border-box;
            }
            .shop-title {
                font-size: 0.78rem;
                font-weight: 900;
                color: #ff69b4;
                letter-spacing: 0.8px;
                margin-bottom: 1px;
                display: flex;
                align-items: center;
                justify-content: space-between;
            }
            .shop-list {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            tc-button.shop-btn {
                --tc-button-height: auto;
                --tc-radius: 10px;
            }
            .shop-btn-content {
                flex: 1 1 100%;
                width: 100%;
                padding: 4px 0;
                gap: 1px;
            }
            .shop-btn-row {
                font-size: 0.8rem;
                gap: 4px;
            }
            .shop-btn-label {
                display: inline-block;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .shop-cost {
                font-size: 0.8rem;
                font-weight: 900;
                color: #ffd700;
                white-space: nowrap;
                flex-shrink: 0;
            }
            .shop-btn-desc {
                display: block;
                font-size: 0.67rem;
                opacity: 0.85;
                font-style: normal;
                line-height: 1.2;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                color: rgba(255, 255, 255, 0.82);
            }
            tc-button.reset-btn {
                margin-top: 4px;
                --tc-button-height: 28px;
                font-size: 0.68rem;
            }
        }
    `;

    constructor() {
        super();
        this.points = 0;
        this.pointsPerSecond = 0;
        this.pointsPerClick = 1;
        this.pricePointsPerClick = 50;

        this.priceNyanCat = 20;
        this.amountNyanCats = 0;
        this.nyanCatEfficiency = 1;
        this.priceNyanCatEfficiency = 100;

        this.priceSuperNyanCat = 200;
        this.amountSuperNyanCats = 0;

        this.priceUltraNyanCat = 500;
        this.amountUltraNyanCats = 0;

        this.priceBooster = 100;
        this.amountBooster = 0;

        this.particles = [];
        this.swarmParticles = [];
        this.sprites = {};
        this.spritesLoaded = false;
        this.audioCtx = null;
        this.mobileTab = 'clicker';
        this._rafId = null;

        this.initSprites();
        this.loadState();
    }

    initSprites() {
        // Original inline rainbow-cat SVG sprite (MIT, no copyrighted third-party GIF)
        const catSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68 42"><rect x="0" y="9" width="28" height="4" fill="#ff3b30"/><rect x="0" y="13" width="28" height="4" fill="#ff9500"/><rect x="0" y="17" width="28" height="4" fill="#ffcc00"/><rect x="0" y="21" width="28" height="4" fill="#34c759"/><rect x="0" y="25" width="28" height="4" fill="#007aff"/><rect x="0" y="29" width="28" height="4" fill="#af52de"/><rect x="22" y="7" width="26" height="28" rx="6" fill="#ff85c0" stroke="#222" stroke-width="2"/><circle cx="30" cy="15" r="2" fill="#ff2d55"/><circle cx="38" cy="19" r="2" fill="#ffd60a"/><circle cx="32" cy="27" r="2" fill="#5ac8fa"/><polygon points="44,12 49,4 54,12" fill="#9ca3af" stroke="#222" stroke-width="1.5"/><polygon points="56,12 61,4 65,12" fill="#9ca3af" stroke="#222" stroke-width="1.5"/><rect x="43" y="11" width="23" height="20" rx="6" fill="#9ca3af" stroke="#222" stroke-width="2"/><circle cx="51" cy="19" r="2" fill="#111"/><circle cx="60" cy="19" r="2" fill="#111"/><path d="M53 24 Q55.5 27 58 24" stroke="#111" stroke-width="1.6" fill="none"/></svg>`;
        const baseImg = new Image();
        baseImg.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(catSvg)}`;
        baseImg.onload = () => {
            try {
                // Normal Nyan Cat
                const cNormal = document.createElement('canvas');
                cNormal.width = 68;
                cNormal.height = 42;
                const ctxN = cNormal.getContext('2d');
                ctxN.drawImage(baseImg, 0, 0, 68, 42);
                this.sprites.normal = cNormal;

                // Super Nyan Cat (magenta/hot pink with glow)
                const cSuper = document.createElement('canvas');
                cSuper.width = 76;
                cSuper.height = 48;
                const ctxS = cSuper.getContext('2d');
                ctxS.filter = 'hue-rotate(300deg) drop-shadow(0 0 5px #ff0055)';
                ctxS.drawImage(baseImg, 4, 3, 68, 42);
                this.sprites.super = cSuper;

                // Ultra Nyan Cat (golden neon glow)
                const cUltra = document.createElement('canvas');
                cUltra.width = 84;
                cUltra.height = 54;
                const ctxU = cUltra.getContext('2d');
                ctxU.filter = 'hue-rotate(90deg) saturate(2) drop-shadow(0 0 6px #ffd700)';
                ctxU.drawImage(baseImg, 8, 6, 68, 42);
                this.sprites.ultra = cUltra;

                // Dino sprite (extensible & ready for dinosaur sprites!)
                const cDino = document.createElement('canvas');
                cDino.width = 54;
                cDino.height = 54;
                const ctxD = cDino.getContext('2d');
                ctxD.font = '38px sans-serif';
                ctxD.textAlign = 'center';
                ctxD.textBaseline = 'middle';
                ctxD.fillText('🦖', 27, 27);
                this.sprites.dino = cDino;

                this.spritesLoaded = true;
            } catch (_) {}
        };
    }

    firstUpdated() {
        this.canvas = this.shadowRoot.querySelector('.swarm-canvas');
        if (this.canvas) {
            this.ctx = this.canvas.getContext('2d');
            this.resizeCanvas();
        }
        this.syncSwarm();
    }

    resizeCanvas() {
        if (!this.canvas) return;
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width && rect.height) {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            this.canvas.width = Math.round(rect.width * dpr);
            this.canvas.height = Math.round(rect.height * dpr);
            this.canvasScale = dpr;
        }
    }

    createSwarmParticle(type) {
        const isMobile = typeof window !== 'undefined' && window.innerWidth < 900;
        const minR = isMobile ? 65 : 105;
        const maxR = isMobile ? Math.min(window.innerWidth * 0.42, 145) : 250;
        const radius = Math.random() * (maxR - minR) + minR;
        const speed = (Math.random() * 0.7 + 0.35); // angular velocity (rad/s)
        const angle = Math.random() * Math.PI * 2;
        const phase = Math.random() * Math.PI * 2;

        let w = isMobile ? 26 : 38;
        let h = isMobile ? 16 : 24;

        if (type === 'super') {
            w = isMobile ? 30 : 44;
            h = isMobile ? 19 : 28;
        } else if (type === 'ultra') {
            w = isMobile ? 35 : 50;
            h = isMobile ? 22 : 32;
        } else if (type === 'dino') {
            w = isMobile ? 28 : 40;
            h = isMobile ? 28 : 40;
        }

        return { type, radius, speed, angle, phase, w, h };
    }

    syncSwarm() {
        // Can scale to 1,000+ visual cats easily
        const targetNormal = Math.min(this.amountNyanCats, 600);
        const targetSuper = Math.min(this.amountSuperNyanCats, 300);
        const targetUltra = Math.min(this.amountUltraNyanCats, 200);

        const particles = [];
        for (let i = 0; i < targetNormal; i++) particles.push(this.createSwarmParticle('normal'));
        for (let i = 0; i < targetSuper; i++) particles.push(this.createSwarmParticle('super'));
        for (let i = 0; i < targetUltra; i++) particles.push(this.createSwarmParticle('ultra'));

        this.swarmParticles = particles;
    }

    addSwarmCat(type) {
        // Cap total active particles at 1200 for 60fps performance
        if (this.swarmParticles.length >= 1200) return;
        this.swarmParticles.push(this.createSwarmParticle(type));
    }

    upgradeSwarmCat(fromType, toType) {
        const p = this.swarmParticles.find(c => c.type === fromType);
        if (p) {
            p.type = toType;
            const isMobile = typeof window !== 'undefined' && window.innerWidth < 900;
            if (toType === 'super') {
                p.w = isMobile ? 30 : 44;
                p.h = isMobile ? 19 : 28;
            } else if (toType === 'ultra') {
                p.w = isMobile ? 35 : 50;
                p.h = isMobile ? 22 : 32;
            }
        } else {
            this.addSwarmCat(toType);
        }
    }

    drawSwarm(dt) {
        if (!this.ctx || !this.canvas || !this.spritesLoaded) return;
        const w = this.canvas.width;
        const h = this.canvas.height;
        if (!w || !h) return;

        const scale = this.canvasScale || 1;
        this.ctx.clearRect(0, 0, w, h);

        const cx = w / 2;
        const cy = h / 2;
        const speedMultiplier = this.amountBooster > 0 ? 1.8 : 1.0;
        const len = this.swarmParticles.length;

        for (let i = 0; i < len; i++) {
            const p = this.swarmParticles[i];
            p.angle += p.speed * speedMultiplier * dt;

            // Wobble
            const wobble = Math.sin(p.angle * 3 + p.phase) * (3 * scale);
            const r = p.radius * scale + wobble;
            const x = cx + Math.cos(p.angle) * r - (p.w * scale) / 2;
            const y = cy + Math.sin(p.angle) * r - (p.h * scale) / 2;

            const sprite = this.sprites[p.type] || this.sprites.normal;
            if (sprite) {
                this.ctx.drawImage(sprite, x, y, p.w * scale, p.h * scale);
            }
        }
    }

    formatNumber(val, decimals = 1) {
        if (val === null || val === undefined || isNaN(val)) return '0';
        const num = Number(val);
        const abs = Math.abs(num);
        if (abs < 1000) {
            return Number.isInteger(num) ? String(num) : num.toFixed(decimals).replace(/\.0+$/, '');
        }
        const units = ['k', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
        const exp = Math.floor(Math.log10(abs) / 3);
        const unitIdx = Math.min(exp - 1, units.length - 1);
        const scaled = num / Math.pow(10, (unitIdx + 1) * 3);
        const formatted = Math.abs(scaled) >= 100
            ? scaled.toFixed(0)
            : Math.abs(scaled) >= 10
                ? scaled.toFixed(1)
                : scaled.toFixed(decimals);
        return `${formatted.replace(/\.0+$/, '')}${units[unitIdx]}`;
    }

    connectedCallback() {
        super.connectedCallback();
        this.initObiWan();
        this.startLoop();
        this._onResize = () => this.resizeCanvas();
        window.addEventListener('resize', this._onResize);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        if (this._rafId) cancelAnimationFrame(this._rafId);
        if (this.gameInterval) clearInterval(this.gameInterval);
        if (this.saveInterval) clearInterval(this.saveInterval);
        if (this._onResize) window.removeEventListener('resize', this._onResize);
    }

    initObiWan() {
        const css = "font-size: 32px; color: rgb(255,105,180); font-family: monospace; letter-spacing: 4px; text-shadow: 2px 2px 10px #ff99cc; padding: 12px;";
        console.log("%c🦄 WELCOME TO UNICORN CLICKER 🦄", css);
        console.log("%cThis is not the console you are looking for.", "color: #00ffef; font-size: 16px; font-family: monospace;");
    }

    initAudio() {
        if (!this.audioCtx) {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            this.audioCtx = new AudioContext();
        }
        if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume();
        }
    }

    playChime(freq = 587.33, duration = 0.25) {
        try {
            this.initAudio();
            const now = this.audioCtx.currentTime;
            const osc = this.audioCtx.createOscillator();
            const gain = this.audioCtx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now);
            osc.frequency.exponentialRampToValueAtTime(freq * 1.5, now + duration);

            gain.gain.setValueAtTime(0.2, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

            osc.connect(gain);
            gain.connect(this.audioCtx.destination);

            osc.start(now);
            osc.stop(now + duration + 0.05);
        } catch (_) {}
    }

    playBuySound() {
        try {
            this.initAudio();
            const now = this.audioCtx.currentTime;
            [523.25, 659.25, 783.99].forEach((f, i) => {
                const osc = this.audioCtx.createOscillator();
                const gain = this.audioCtx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(f, now + i * 0.06);
                gain.gain.setValueAtTime(0.15, now + i * 0.06);
                gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.3);
                osc.connect(gain);
                gain.connect(this.audioCtx.destination);
                osc.start(now + i * 0.06);
                osc.stop(now + i * 0.06 + 0.32);
            });
        } catch (_) {}
    }

    startLoop() {
        let lastTime = performance.now();
        let lastSave = lastTime;

        const loop = (now) => {
            const dt = Math.min((now - lastTime) / 1000, 0.2);
            lastTime = now;

            this.calculatePPS();
            if (this.pointsPerSecond > 0) {
                this.points = Math.round((this.points + this.pointsPerSecond * dt) * 10) / 10;
            }

            // Consume catnip booster slowly
            if (this.amountBooster > 0) {
                this.amountBooster = Math.max(0, this.amountBooster - dt);
            }

            // Draw canvas particle swarm
            this.drawSwarm(dt);

            // Autosave every 5 seconds
            if (now - lastSave >= 5000) {
                this.saveState();
                lastSave = now;
            }

            this._rafId = requestAnimationFrame(loop);
        };

        this._rafId = requestAnimationFrame(loop);
    }

    calculatePPS() {
        let basePPS = (this.amountNyanCats * 1 * this.nyanCatEfficiency) +
                      (this.amountSuperNyanCats * 5 * this.nyanCatEfficiency) +
                      (this.amountUltraNyanCats * 15 * this.nyanCatEfficiency);

        if (this.amountBooster > 0) {
            basePPS *= 1.5;
        }

        this.pointsPerSecond = Math.round(basePPS * 10) / 10;
    }

    handleClick(e) {
        this.points += this.pointsPerClick;
        this.playChime(440 + Math.random() * 200, 0.2);

        // Spawn particle (cap active particles to 5 to prevent DOM thrash)
        const rect = e.currentTarget.getBoundingClientRect();
        const clientX = e.clientX || (rect.left + rect.width / 2);
        const clientY = e.clientY || (rect.top + rect.height / 2);

        const id = Date.now() + Math.random();
        const dx = (Math.random() - 0.5) * 100 + 'px';
        const dy = (-(Math.random() * 60 + 30)) + 'px';

        const particle = {
            id,
            x: clientX - rect.left,
            y: clientY - rect.top,
            text: `+${this.formatNumber(this.pointsPerClick)} 🦄`,
            dx,
            dy
        };

        const current = this.particles.length >= 5 ? this.particles.slice(-4) : this.particles;
        this.particles = [...current, particle];
        setTimeout(() => {
            this.particles = this.particles.filter(p => p.id !== id);
        }, 700);
    }

    buyPointsPerClick() {
        if (this.points < this.pricePointsPerClick) return;
        this.points -= this.pricePointsPerClick;
        this.pointsPerClick += 1;
        this.pricePointsPerClick = Math.ceil(Math.round(this.pricePointsPerClick * 1.25) / 5) * 5;
        this.playBuySound();
        this.saveState();
    }

    buyNyanCat() {
        if (this.points < this.priceNyanCat) return;
        this.points -= this.priceNyanCat;
        this.amountNyanCats += 1;
        this.priceNyanCat = Math.ceil(Math.round(this.priceNyanCat * 1.15) / 5) * 5;
        this.addSwarmCat('normal');
        this.playBuySound();
        this.saveState();
    }

    buyNyanCatEfficiency() {
        if (this.points < this.priceNyanCatEfficiency) return;
        this.points -= this.priceNyanCatEfficiency;
        this.nyanCatEfficiency = Math.round(this.nyanCatEfficiency * 1.25 * 100) / 100;
        this.priceNyanCatEfficiency = Math.ceil(Math.round(this.priceNyanCatEfficiency * 1.3) / 5) * 5;
        this.playBuySound();
        this.saveState();
    }

    upgradeSuperNyanCat() {
        if (this.amountNyanCats <= 0 || this.points < this.priceSuperNyanCat) return;
        this.points -= this.priceSuperNyanCat;
        this.amountNyanCats -= 1;
        this.amountSuperNyanCats += 1;
        this.priceSuperNyanCat = Math.ceil(Math.round(this.priceSuperNyanCat * 1.25) / 5) * 5;
        this.upgradeSwarmCat('normal', 'super');
        this.playBuySound();
        this.saveState();
    }

    upgradeUltraNyanCat() {
        if (this.amountSuperNyanCats <= 0 || this.points < this.priceUltraNyanCat) return;
        this.points -= this.priceUltraNyanCat;
        this.amountSuperNyanCats -= 1;
        this.amountUltraNyanCats += 1;
        this.priceUltraNyanCat = Math.ceil(Math.round(this.priceUltraNyanCat * 1.25) / 5) * 5;
        this.upgradeSwarmCat('super', 'ultra');
        this.playBuySound();
        this.saveState();
    }

    buyCatnip() {
        if (this.points < this.priceBooster) return;
        this.points -= this.priceBooster;
        this.amountBooster += 100;
        this.playBuySound();
        this.saveState();
    }

    saveState() {
        const state = {
            points: this.points,
            pointsPerClick: this.pointsPerClick,
            pricePointsPerClick: this.pricePointsPerClick,
            priceNyanCat: this.priceNyanCat,
            amountNyanCats: this.amountNyanCats,
            priceNyanCatEfficiency: this.priceNyanCatEfficiency,
            nyanCatEfficiency: this.nyanCatEfficiency,
            priceSuperNyanCat: this.priceSuperNyanCat,
            amountSuperNyanCats: this.amountSuperNyanCats,
            priceUltraNyanCat: this.priceUltraNyanCat,
            amountUltraNyanCats: this.amountUltraNyanCats,
            amountBooster: this.amountBooster
        };
        try {
            localStorage.setItem('tc_uniclicker_save', JSON.stringify(state));
        } catch (_) {}
    }

    loadState() {
        try {
            const raw = localStorage.getItem('tc_uniclicker_save');
            if (raw) {
                const s = JSON.parse(raw);
                if (s.points !== undefined) this.points = s.points;
                if (s.pointsPerClick !== undefined) this.pointsPerClick = s.pointsPerClick;
                if (s.pricePointsPerClick !== undefined) this.pricePointsPerClick = s.pricePointsPerClick;
                if (s.priceNyanCat !== undefined) this.priceNyanCat = s.priceNyanCat;
                if (s.amountNyanCats !== undefined) this.amountNyanCats = s.amountNyanCats;
                if (s.priceNyanCatEfficiency !== undefined) this.priceNyanCatEfficiency = s.priceNyanCatEfficiency;
                if (s.nyanCatEfficiency !== undefined) this.nyanCatEfficiency = s.nyanCatEfficiency;
                if (s.priceSuperNyanCat !== undefined) this.priceSuperNyanCat = s.priceSuperNyanCat;
                if (s.amountSuperNyanCats !== undefined) this.amountSuperNyanCats = s.amountSuperNyanCats;
                if (s.priceUltraNyanCat !== undefined) this.priceUltraNyanCat = s.priceUltraNyanCat;
                if (s.amountUltraNyanCats !== undefined) this.amountUltraNyanCats = s.amountUltraNyanCats;
                if (s.amountBooster !== undefined) this.amountBooster = s.amountBooster;

                this.syncSwarm();
            }
        } catch (_) {}
    }

    resetGame() {
        if (!confirm('Reset your Unicorn Clicker progress? 🦄')) return;
        localStorage.removeItem('tc_uniclicker_save');
        this.points = 0;
        this.pointsPerSecond = 0;
        this.pointsPerClick = 1;
        this.pricePointsPerClick = 50;
        this.priceNyanCat = 20;
        this.amountNyanCats = 0;
        this.priceNyanCatEfficiency = 100;
        this.nyanCatEfficiency = 1;
        this.priceSuperNyanCat = 200;
        this.amountSuperNyanCats = 0;
        this.priceUltraNyanCat = 500;
        this.amountUltraNyanCats = 0;
        this.amountBooster = 0;
        this.swarmParticles = [];
    }

    render() {
        return html`
            <div class="header">
                <div class="header-title-bar">
                    <h1>🦄 UNICLICKER</h1>
                    <tc-button variant="icon" class="header-reset-btn" title="Reset progress" @click=${this.resetGame}>🔄</tc-button>
                </div>
                <div class="subtitle">Click the magical unicorn to harvest infinite 🦄!</div>

                <!-- Consolidated Status HUD on top -->
                <div class="top-status-hud">
                    <div class="status-primary-row">
                        <div class="status-pill horns">
                            <span class="pill-label">Horns Total</span>
                            <span class="pill-val">🦄 ${this.formatNumber(this.points, 2)}</span>
                        </div>
                        <div class="status-pill pps">
                            <span class="pill-label">Rate / Sec</span>
                            <span class="pill-val">⚡ ${this.formatNumber(this.pointsPerSecond)}/s</span>
                        </div>
                        <div class="status-pill ppc">
                            <span class="pill-label">Per Tap</span>
                            <span class="pill-val">👆 +${this.formatNumber(this.pointsPerClick)}</span>
                        </div>
                    </div>
                    <div class="status-squad-row">
                        <span class="squad-badge" title="Rainbow Cats">🐱 ${this.formatNumber(this.amountNyanCats)}</span>
                        <span class="squad-badge" title="Super Rainbow Cats">🔥 ${this.formatNumber(this.amountSuperNyanCats)}</span>
                        <span class="squad-badge" title="Ultra Rainbow Cats">⚡ ${this.formatNumber(this.amountUltraNyanCats)}</span>
                        <span class="squad-badge" title="Cat Efficiency">✨ ${this.nyanCatEfficiency}x</span>
                        ${this.amountBooster > 0 ? html`
                            <span class="squad-badge booster" title="Catnip Rush active!">🌿 ${Math.ceil(this.amountBooster)}s</span>
                        ` : ''}
                    </div>
                </div>
            </div>

            <div class="game-layout">
                <!-- Stats Panel (Desktop Column 1) -->
                <div class="stats-panel">
                    <div class="stats-header">
                        <span>📊 Stats</span>
                        <tc-button variant="icon" class="reset-icon-btn" title="Reset progress" @click=${this.resetGame}>🔄</tc-button>
                    </div>

                    <div class="stats-grid">
                        <div class="stat-box primary">
                            <div class="stat-label">Horns Total</div>
                            <div class="stat-value">🦄 ${this.formatNumber(this.points, 2)}</div>
                        </div>

                        <div class="stat-box">
                            <div class="stat-label">Per Second</div>
                            <div class="stat-value">⚡ ${this.formatNumber(this.pointsPerSecond)}/s</div>
                        </div>

                        <div class="stat-box">
                            <div class="stat-label">Per Click</div>
                            <div class="stat-value">👆 +${this.formatNumber(this.pointsPerClick)}</div>
                        </div>
                    </div>

                    <div class="upgrades-list">
                        <div class="squad-title">Active Squad:</div>
                        <div class="squad-grid">
                            <div class="upgrade-tag">
                                <span>🐱 Cats:</span>
                                <b>${this.formatNumber(this.amountNyanCats)}</b>
                            </div>
                            <div class="upgrade-tag">
                                <span>🔥 Super:</span>
                                <b>${this.formatNumber(this.amountSuperNyanCats)}</b>
                            </div>
                            <div class="upgrade-tag">
                                <span>⚡ Ultra:</span>
                                <b>${this.formatNumber(this.amountUltraNyanCats)}</b>
                            </div>
                            <div class="upgrade-tag">
                                <span>✨ Eff:</span>
                                <b>${this.nyanCatEfficiency}x</b>
                            </div>
                            ${this.amountBooster > 0 ? html`
                                <div class="upgrade-tag booster-tag" style="background: rgba(255, 105, 180, 0.35);">
                                    <span>🌿 Catnip:</span>
                                    <b>${Math.ceil(this.amountBooster)}s</b>
                                </div>
                            ` : ''}
                        </div>
                    </div>
                </div>

                <!-- Center Clicker -->
                <div class="clicker-stage">
                    <canvas class="swarm-canvas"></canvas>

                    <div class="unicorn-btn-container" @pointerdown=${this.handleClick}>
                        <div class="unicorn-glow-ring"></div>
                        <button class="unicorn-btn" title="Click to harvest 🦄!">
                            <div class="unicorn-svg-mask"></div>
                        </button>

                        ${this.particles.map(p => html`
                            <div class="click-particle" 
                                 style="left: ${p.x}px; top: ${p.y}px; --dx: ${p.dx}; --dy: ${p.dy};">
                                 ${p.text}
                            </div>
                        `)}
                    </div>
                </div>

                <!-- Shop Panel (Desktop Column 3 / Mobile Bottom Bar) -->
                <div class="shop-panel">
                    <div class="shop-title">
                        <span>🛒 Upgrades Shop</span>
                    </div>

                    <div class="shop-list">
                        <!-- Upgrade Points per click -->
                        <tc-button class="shop-btn" 
                                   ?disabled=${this.points < this.pricePointsPerClick}
                                   @click=${this.buyPointsPerClick}>
                            <div class="shop-btn-content">
                                <div class="shop-btn-row">
                                    <span class="shop-btn-label">👆 Click Power +1</span>
                                    <span class="shop-cost">🦄 ${this.formatNumber(this.pricePointsPerClick)}</span>
                                </div>
                                <div class="shop-btn-desc">Increases horn value per manual tap</div>
                            </div>
                        </tc-button>

                        <!-- Buy Nyan Cat -->
                        <tc-button class="shop-btn"
                                   ?disabled=${this.points < this.priceNyanCat}
                                   @click=${this.buyNyanCat}>
                            <div class="shop-btn-content">
                                <div class="shop-btn-row">
                                    <span class="shop-btn-label">🐱 Hire Rainbow Cat</span>
                                    <span class="shop-cost">🦄 ${this.formatNumber(this.priceNyanCat)}</span>
                                </div>
                                <div class="shop-btn-desc">Auto-clicks +1 🦄 / sec</div>
                            </div>
                        </tc-button>

                        <!-- Nyan Cat Efficiency -->
                        <tc-button class="shop-btn"
                                   ?disabled=${this.points < this.priceNyanCatEfficiency}
                                   @click=${this.buyNyanCatEfficiency}>
                            <div class="shop-btn-content">
                                <div class="shop-btn-row">
                                    <span class="shop-btn-label">✨ Rainbow Cat Efficiency</span>
                                    <span class="shop-cost">🦄 ${this.formatNumber(this.priceNyanCatEfficiency)}</span>
                                </div>
                                <div class="shop-btn-desc">Multiplies all cat income by 1.25x</div>
                            </div>
                        </tc-button>

                        <!-- Upgrade to Super Nyan Cat -->
                        <tc-button class="shop-btn"
                                   ?disabled=${this.amountNyanCats <= 0 || this.points < this.priceSuperNyanCat}
                                   @click=${this.upgradeSuperNyanCat}>
                            <div class="shop-btn-content">
                                <div class="shop-btn-row">
                                    <span class="shop-btn-label">🔥 Super Rainbow Cat</span>
                                    <span class="shop-cost">🦄 ${this.formatNumber(this.priceSuperNyanCat)}</span>
                                </div>
                                <div class="shop-btn-desc">Evolves 1 cat into Super (+5/s)</div>
                            </div>
                        </tc-button>

                        <!-- Upgrade to Ultra Nyan Cat -->
                        <tc-button class="shop-btn"
                                   ?disabled=${this.amountSuperNyanCats <= 0 || this.points < this.priceUltraNyanCat}
                                   @click=${this.upgradeUltraNyanCat}>
                            <div class="shop-btn-content">
                                <div class="shop-btn-row">
                                    <span class="shop-btn-label">⚡ Ultra Rainbow Cat</span>
                                    <span class="shop-cost">🦄 ${this.formatNumber(this.priceUltraNyanCat)}</span>
                                </div>
                                <div class="shop-btn-desc">Evolves Super into Ultra (+15/s)</div>
                            </div>
                        </tc-button>

                        <!-- Buy Catnip Booster -->
                        <tc-button class="shop-btn"
                                   ?disabled=${this.points < this.priceBooster}
                                   @click=${this.buyCatnip}>
                            <div class="shop-btn-content">
                                <div class="shop-btn-row">
                                    <span class="shop-btn-label">🌿 100s Catnip Rush</span>
                                    <span class="shop-cost">🦄 ${this.formatNumber(this.priceBooster)}</span>
                                </div>
                                <div class="shop-btn-desc">1.5x speed boost to all cats for 100 sec</div>
                            </div>
                        </tc-button>
                    </div>

                    <tc-button variant="danger" class="reset-btn" @click=${this.resetGame}>Reset Progress 🔄</tc-button>
                </div>
            </div>
        `;
    }
}

customElements.define('tc-uni-clicker', UniClicker);
