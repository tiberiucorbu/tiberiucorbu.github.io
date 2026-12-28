import {css, html, LitElement, nothing} from 'lit';
import './button.js';
import '/website-commons/js/sticker-manager.js';

export class OptionsDialog extends LitElement {
    static properties = {
        _isOpen: {state: true},
        _localStorageItems: {state: true},
        _sessionStorageItems: {state: true},
        _indexedDBs: {state: true},
        _cacheItems: {state: true},
        _activeTab: {state: true},
        _clearingCaches: {state: true},
        _statusMessage: {state: true},
    };

    static styles = css`
        :host {
            --tc-accent: #4285F4;
            --tc-bg: #1a1a1a;
            --tc-surface: #242424;
            --tc-border: #333;
            --tc-text: #eee;
            --tc-text-muted: #888;
        }

        .options-trigger {
            position: fixed;
            bottom: 14px;
            right: 14px;
            z-index: 1000;
            width: 44px;
            height: 44px;
            border-radius: 50%;
            background: var(--tc-accent);
            color: white;
            border: none;
            cursor: pointer;
            box-shadow: 0 4px 15px rgba(0,0,0,0.4);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 22px;
            transition: transform 0.2s;
        }

        .options-trigger:hover {
            transform: scale(1.1);
        }

        dialog {
            background: var(--tc-bg);
            color: var(--tc-text);
            border: 1px solid var(--tc-border);
            border-radius: 12px;
            padding: 0;
            width: 90%;
            max-width: 600px;
            max-height: 80vh;
            box-shadow: 0 20px 50px rgba(0,0,0,0.5);
        }

        dialog::backdrop {
            background: rgba(0,0,0,0.7);
            backdrop-filter: blur(4px);
        }

        .dialog-header {
            padding: 16px 24px;
            border-bottom: 1px solid var(--tc-border);
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .dialog-header h2 {
            margin: 0;
            font-size: 1.2em;
        }

        .close-btn {
            background: none;
            border: none;
            color: var(--tc-text-muted);
            cursor: pointer;
            font-size: 20px;
        }

        .dialog-body {
            padding: 24px;
            overflow-y: auto;
            max-height: calc(80vh - 120px);
        }

        .action-banner {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            background: #2b1f1f;
            border: 1px solid #5a2e2e;
            border-radius: 8px;
            padding: 12px 16px;
            margin-bottom: 16px;
            gap: 12px;
        }

        .action-banner-info {
            display: flex;
            flex-direction: column;
            gap: 3px;
        }

        .action-banner-title {
            font-weight: bold;
            font-size: 0.95em;
            color: #ff9999;
        }

        .action-banner-desc {
            font-size: 0.82em;
            color: #aaa;
        }

        .btn-danger {
            background: #c62828;
            color: white;
            border: 1px solid #e53935;
            padding: 8px 14px;
            border-radius: 6px;
            font-weight: bold;
            cursor: pointer;
            font-size: 0.85em;
            white-space: nowrap;
            transition: background 0.2s, transform 0.1s;
        }

        .btn-danger:hover {
            background: #b71c1c;
            transform: scale(1.02);
        }

        .btn-danger:active {
            transform: scale(0.98);
        }

        .btn-danger:disabled {
            opacity: 0.5;
            cursor: not-allowed;
            transform: none;
        }

        .status-msg {
            padding: 10px 14px;
            border-radius: 6px;
            font-size: 0.88em;
            margin-bottom: 16px;
            background: #1b3820;
            color: #7bed9f;
            border: 1px solid #2ed573;
            animation: fadeIn 0.2s ease;
        }

        @keyframes fadeIn {
            from { opacity: 0; transform: translateY(-4px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .tabs {
            display: flex;
            gap: 14px;
            margin-bottom: 20px;
            border-bottom: 1px solid var(--tc-border);
            overflow-x: auto;
            padding-bottom: 2px;
        }

        .tab {
            padding: 8px 12px;
            cursor: pointer;
            color: var(--tc-text-muted);
            border-bottom: 2px solid transparent;
            white-space: nowrap;
            font-size: 0.95em;
        }

        .tab.active {
            color: var(--tc-accent);
            border-bottom-color: var(--tc-accent);
            font-weight: bold;
        }

        .storage-section {
            display: flex;
            flex-direction: column;
            gap: 12px;
        }

        .storage-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 10px 14px;
            background: var(--tc-surface);
            border-radius: 6px;
            font-size: 0.9em;
        }

        .item-details {
            display: flex;
            flex-direction: column;
            gap: 2px;
            overflow: hidden;
            margin-right: 12px;
        }

        .item-key {
            font-family: monospace;
            word-break: break-all;
        }

        .cache-badge {
            font-size: 0.78em;
            color: var(--tc-text-muted);
        }

        .delete-btn {
            background: #442222;
            color: #ff6666;
            border: 1px solid #663333;
            padding: 5px 10px;
            border-radius: 4px;
            cursor: pointer;
            font-size: 0.8em;
            white-space: nowrap;
        }

        .delete-btn:hover {
            background: #663333;
        }

        .licenses-link {
            display: inline-block;
            margin-top: 20px;
            color: var(--tc-accent);
            text-decoration: none;
            font-weight: bold;
            padding: 12px;
            background: var(--tc-surface);
            border-radius: 8px;
            width: 100%;
            text-align: center;
            box-sizing: border-box;
        }

        .licenses-link:hover {
            filter: brightness(1.2);
        }

        .empty-state {
            color: var(--tc-text-muted);
            text-align: center;
            padding: 20px;
        }
    `;

    constructor() {
        super();
        this._isOpen = false;
        this._localStorageItems = [];
        this._sessionStorageItems = [];
        this._indexedDBs = [];
        this._cacheItems = [];
        this._activeTab = 'localStorage';
        this._clearingCaches = false;
        this._statusMessage = '';
    }

    _openDialog() {
        this._refreshStorage();
        this.shadowRoot.querySelector('dialog').showModal();
        this._isOpen = true;
    }

    _closeDialog() {
        this.shadowRoot.querySelector('dialog').close();
        this._isOpen = false;
    }

    async _refreshStorage() {
        this._localStorageItems = Object.keys(localStorage).map(key => ({
            key,
            type: 'localStorage'
        }));
        
        this._sessionStorageItems = Object.keys(sessionStorage).map(key => ({
            key,
            type: 'sessionStorage'
        }));

        if (window.indexedDB && indexedDB.databases) {
            try {
                const dbs = await indexedDB.databases();
                this._indexedDBs = dbs.map(db => ({
                    key: db.name,
                    type: 'indexedDB'
                }));
            } catch (e) {
                console.warn('Could not list IndexedDB databases', e);
            }
        }

        if ('caches' in window) {
            try {
                const keys = await caches.keys();
                const cacheDetails = await Promise.all(keys.map(async (name) => {
                    let count = 0;
                    try {
                        const cache = await caches.open(name);
                        const reqs = await cache.keys();
                        count = reqs.length;
                    } catch (err) {}
                    return {
                        key: name,
                        count,
                        type: 'caches'
                    };
                }));
                this._cacheItems = cacheDetails;
            } catch (e) {
                console.warn('Could not list CacheStorage caches', e);
            }
        }
    }

    async _deleteItem(key, type) {
        if (!confirm(`Delete ${key} from ${type}?`)) return;

        if (type === 'localStorage') {
            localStorage.removeItem(key);
        } else if (type === 'sessionStorage') {
            sessionStorage.removeItem(key);
        } else if (type === 'indexedDB') {
            indexedDB.deleteDatabase(key);
        } else if (type === 'caches') {
            if ('caches' in window) {
                await caches.delete(key);
            }
        }
        
        await this._refreshStorage();
    }

    async _clearAllCaches() {
        if (!confirm('Are you sure you want to remove all Service Worker offline caches?')) return;
        this._clearingCaches = true;
        this._statusMessage = '';
        try {
            let removedCount = 0;
            if ('caches' in window) {
                const keys = await caches.keys();
                removedCount = keys.length;
                await Promise.all(keys.map(k => caches.delete(k)));
            }
            if ('serviceWorker' in navigator) {
                if (navigator.serviceWorker.controller) {
                    navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHES' });
                }
                const regs = await navigator.serviceWorker.getRegistrations();
                for (const reg of regs) {
                    await reg.update().catch(() => {});
                }
            }
            this._statusMessage = `Successfully removed ${removedCount} Service Worker cache${removedCount === 1 ? '' : 's'}!`;
            setTimeout(() => { this._statusMessage = ''; }, 4500);
        } catch (e) {
            console.error('Error clearing caches:', e);
            this._statusMessage = 'Failed to remove SW caches: ' + e.message;
        } finally {
            this._clearingCaches = false;
            await this._refreshStorage();
        }
    }

    _renderStorageItems(items, type) {
        if (items.length === 0) {
            return html`<div class="empty-state">No items found in ${type}</div>`;
        }
        return html`
            <div class="storage-section">
                ${items.map(item => html`
                    <div class="storage-item">
                        <span class="item-key">${item.key}</span>
                        <button class="delete-btn" @click=${() => this._deleteItem(item.key, type)}>Delete</button>
                    </div>
                `)}
            </div>
        `;
    }

    render() {
        return html`
            <button class="options-trigger" @click=${this._openDialog} title="Settings & Storage">
                ⚙️
            </button>

            <dialog @close=${this._closeDialog}>
                <div class="dialog-header">
                    <h2>Settings & Storage Management</h2>
                    <button class="close-btn" @click=${this._closeDialog}>&times;</button>
                </div>
                <div class="dialog-body">
                    <div class="action-banner">
                        <div class="action-banner-info">
                            <span class="action-banner-title">⚡ Service Worker Caches</span>
                            <span class="action-banner-desc">Clear offline cached files and force fresh versions to reload.</span>
                        </div>
                        <button class="btn-danger" ?disabled=${this._clearingCaches} @click=${this._clearAllCaches}>
                            ${this._clearingCaches ? '⏳ Clearing...' : '🗑️ Remove SW Caches'}
                        </button>
                    </div>

                    ${this._statusMessage ? html`<div class="status-msg">${this._statusMessage}</div>` : nothing}

                    <div class="tabs">
                        <div class="tab ${this._activeTab === 'localStorage' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'localStorage'}>Local</div>
                        <div class="tab ${this._activeTab === 'sessionStorage' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'sessionStorage'}>Session</div>
                        <div class="tab ${this._activeTab === 'indexedDB' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'indexedDB'}>IndexedDB</div>
                        <div class="tab ${this._activeTab === 'caches' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'caches'}>SW Caches ${this._cacheItems?.length ? `(${this._cacheItems.length})` : ''}</div>
                        <div class="tab ${this._activeTab === 'stickers' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'stickers'}>Stickers</div>
                    </div>

                    ${this._activeTab === 'localStorage' ? this._renderStorageItems(this._localStorageItems, 'localStorage') : nothing}
                    ${this._activeTab === 'sessionStorage' ? this._renderStorageItems(this._sessionStorageItems, 'sessionStorage') : nothing}
                    ${this._activeTab === 'indexedDB' ? this._renderStorageItems(this._indexedDBs, 'indexedDB') : nothing}
                    ${this._activeTab === 'caches' ? html`
                        <div class="storage-section">
                            ${this._cacheItems.length === 0 ? html`
                                <div class="empty-state">No Service Worker caches found. All caches are clear!</div>
                            ` : this._cacheItems.map(item => html`
                                <div class="storage-item">
                                    <div class="item-details">
                                        <span class="item-key">${item.key}</span>
                                        <span class="cache-badge">${item.count} cached resource${item.count === 1 ? '' : 's'}</span>
                                    </div>
                                    <button class="delete-btn" @click=${() => this._deleteItem(item.key, 'caches')}>Delete</button>
                                </div>
                            `)}
                        </div>
                    ` : nothing}
                    ${this._activeTab === 'stickers' ? html`<tc-sticker-manager></tc-sticker-manager>` : nothing}

                    <a href="/licenses.html" class="licenses-link" target="_blank" rel="noopener noreferrer">
                        📄 View Third-Party Licenses
                    </a>
                </div>
            </dialog>
        `;
    }
}

if (!customElements.get('tc-options-dialog')) {
    customElements.define('tc-options-dialog', OptionsDialog);
}
