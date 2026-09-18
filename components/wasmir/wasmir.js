import { LitElement, html, css } from 'lit';

export class Wasmir extends LitElement {
    static properties = {
        active: { type: Boolean },
        expanded: { type: Boolean },
        hashrate: { type: Number },
        bestDiff: { type: Number },
        shares: { type: Number },
        walletId: { type: String },
        proxy: { type: String },
        status: { type: String }
    };

    static styles = css`
        :host {
            position: fixed;
            bottom: 0;
            right: 0;
            z-index: 10000;
            font-family: 'Courier New', Courier, monospace;
        }

        #pixel-dot {
            width: 4px;
            height: 4px;
            background: rgba(0, 255, 0, 0.5);
            cursor: pointer;
            transition: all 0.2s;
            position: absolute;
            bottom: 0;
            right: 0;
        }

        #pixel-dot:hover {
            width: 20px;
            height: 20px;
            background: #0f0;
            box-shadow: 0 0 15px #0f0;
        }

        #widget {
            position: absolute;
            bottom: 10px;
            right: 10px;
            width: 280px;
            background: #0a0a0a;
            color: #00ff00;
            border: 2px solid #222;
            padding: 12px;
            display: none;
            flex-direction: column;
            gap: 10px;
            box-shadow: -10px -10px 30px rgba(0,0,0,0.8);
            border-radius: 4px;
            font-size: 14px;
        }

        #widget.expanded {
            display: flex;
        }

        .nerd-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid #0f0;
            padding-bottom: 5px;
            font-weight: bold;
            letter-spacing: 2px;
        }

        .stat-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
        }

        .stat-box {
            background: #111;
            padding: 5px;
            border: 1px solid #333;
        }

        .label { color: #008800; font-size: 10px; text-transform: uppercase; }
        .value { display: block; font-size: 16px; margin-top: 2px; }

        .controls {
            display: flex;
            flex-direction: column;
            gap: 5px;
            background: #111;
            padding: 8px;
            border: 1px solid #333;
        }

        input {
            background: #000;
            color: #0f0;
            border: 1px solid #333;
            padding: 4px;
            font-family: monospace;
            font-size: 12px;
            width: calc(100% - 10px);
        }

        button {
            background: #222;
            color: #0f0;
            border: 1px solid #444;
            padding: 6px;
            cursor: pointer;
            font-family: monospace;
            font-size: 11px;
            text-transform: uppercase;
        }

        button:hover { background: #333; border-color: #0f0; }

        .close-btn { cursor: pointer; color: #f00; font-family: sans-serif; }
        
        .footer {
            font-size: 9px;
            color: #444;
            text-align: center;
            margin-top: 5px;
        }
    `;

    constructor() {
        super();
        this.active = false;
        this.expanded = false;
        this.hashrate = 0;
        this.bestDiff = 0;
        this.shares = 0;
        this.status = 'OFF';
        this.walletId = '1NerdMiner...';
        this.proxy = 'wss://ws.public-pool.io';
        this.worker = null;
        
        this.initStorage();
        
        window.addEventListener('wasmir-opt-in', (e) => {
            this.active = true;
            this.saveSettings({ active: true });
            this.startMining();
        });
    }

    async initStorage() {
        const settings = await this.getSettings();
        if (settings) {
            this.active = settings.active || false;
            this.walletId = settings.walletId || '1NerdMiner...';
            this.proxy = settings.proxy || 'wss://ws.public-pool.io';
            if (this.active) this.startMining();
        }
    }

    // Simplified IndexedDB for Wasmir
    async openDB() {
        return new Promise((resolve) => {
            const request = indexedDB.open("wasmir-db", 1);
            request.onupgradeneeded = (e) => {
                e.target.result.createObjectStore("settings");
            };
            request.onsuccess = (e) => resolve(e.target.result);
        });
    }

    async getSettings() {
        const db = await this.openDB();
        return new Promise((resolve) => {
            const tx = db.transaction("settings", "readonly");
            const request = tx.objectStore("settings").get("current");
            request.onsuccess = () => resolve(request.result);
        });
    }

    async saveSettings(data) {
        const db = await this.openDB();
        const settings = (await this.getSettings()) || {};
        const newSettings = { ...settings, ...data };
        return new Promise((resolve) => {
            const tx = db.transaction("settings", "readwrite");
            tx.objectStore("settings").put(newSettings, "current");
            tx.oncomplete = () => resolve();
        });
    }

    render() {
        if (!this.active && !this.expanded) {
            // Even if not active, listen for the global opt-in event
            return html``;
        }

        return html`
            <div id="pixel-dot" @click=${this.toggleWidget}></div>
            
            <div id="widget" class="${this.expanded ? 'expanded' : ''}">
                <div class="nerd-header">
                    <span>WASMir 1.0</span>
                    <span class="close-btn" @click=${this.toggleWidget}>[X]</span>
                </div>
                
                <div class="stat-grid">
                    <div class="stat-box">
                        <span class="label">Status</span>
                        <span class="value">${this.status}</span>
                    </div>
                    <div class="stat-box">
                        <span class="label">Hashrate</span>
                        <span class="value">${(this.hashrate / 1000).toFixed(1)}MH/s</span>
                    </div>
                    <div class="stat-box">
                        <span class="label">Best Diff</span>
                        <span class="value">${this.formatDiff(this.bestDiff)}</span>
                    </div>
                    <div class="stat-box">
                        <span class="label">Shares</span>
                        <span class="value">${this.shares}</span>
                    </div>
                </div>
                
                <div class="controls">
                    <span class="label">Wallet Address</span>
                    <input type="text" .value="${this.walletId}" @input=${(e) => this.walletId = e.target.value}>
                    <div style="display:flex; gap:5px;">
                        <button style="flex:1" @click=${this.loadWalletFromFile}>📂 Load</button>
                        <button style="flex:1" @click=${this.saveWalletToFile}>💾 Save</button>
                    </div>
                    
                    <span class="label">Stratum Proxy</span>
                    <input type="text" .value="${this.proxy}" @input=${(e) => this.proxy = e.target.value}>
                    
                    <button @click=${this.restartMining} style="background:#040; border-color:#0f0; margin-top:5px;">
                        ⚡ Apply & Restart
                    </button>
                    <button @click=${this.stopMining} style="background:#400; border-color:#f00;">
                        🛑 Stop Miner
                    </button>
                </div>
                
                <div class="footer">NO COOKIES • NO SERVERS • JUST WASM</div>
            </div>
        `;
    }

    toggleWidget() {
        this.expanded = !this.expanded;
    }

    formatDiff(diff) {
        if (diff > 1000000) return (diff / 1000000).toFixed(1) + 'M';
        if (diff > 1000) return (diff / 1000).toFixed(1) + 'K';
        return Math.floor(diff);
    }

    async saveWalletToFile() {
        try {
            const handle = await window.showSaveFilePicker({
                suggestedName: 'bitcoin-identity.txt',
                types: [{ description: 'Bitcoin Identity', accept: { 'text/plain': ['.txt'] } }]
            });
            const writable = await handle.createWritable();
            await writable.write(this.walletId);
            await writable.close();
            this.saveSettings({ walletId: this.walletId });
        } catch (err) { console.warn('File save cancelled or failed'); }
    }

    async loadWalletFromFile() {
        try {
            const [handle] = await window.showOpenFilePicker();
            const file = await handle.getFile();
            this.walletId = (await file.text()).trim();
            this.saveSettings({ walletId: this.walletId });
        } catch (err) { console.warn('File load cancelled or failed'); }
    }

    startMining() {
        if (this.worker) this.worker.terminate();
        
        this.status = 'BOOTING';
        this.worker = new Worker(new URL('./miner-worker.js', import.meta.url), { type: 'module' });
        
        this.worker.onmessage = (e) => {
            const { type, data } = e.data;
            if (type === 'stats') {
                this.hashrate = data.hashrate;
                this.status = 'MINING';
            } else if (type === 'share') {
                this.shares++;
                if (data.diff > this.bestDiff) this.bestDiff = data.diff;
            } else if (type === 'status') {
                this.status = data.toUpperCase();
            } else if (type === 'error') {
                this.status = 'ERROR';
            }
        };

        this.worker.postMessage({
            type: 'start',
            config: { walletId: this.walletId, proxy: this.proxy }
        });
    }

    stopMining() {
        if (this.worker) {
            this.worker.terminate();
            this.worker = null;
        }
        this.active = false;
        this.status = 'OFF';
        this.hashrate = 0;
        this.saveSettings({ active: false });
    }

    restartMining() {
        this.active = true;
        this.saveSettings({ active: true, walletId: this.walletId, proxy: this.proxy });
        this.startMining();
    }
}

customElements.define('tc-wasmir', Wasmir);
