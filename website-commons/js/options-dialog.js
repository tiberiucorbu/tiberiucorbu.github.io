import {css, html, LitElement, nothing} from 'lit';
import './button.js';
import '/website-commons/js/sticker-manager.js';

export class OptionsDialog extends LitElement {
    static properties = {
        _isOpen: {state: true},
        _localStorageItems: {state: true},
        _sessionStorageItems: {state: true},
        _indexedDBs: {state: true},
        _activeTab: {state: true},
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
            bottom: 24px;
            right: 24px;
            z-index: 1000;
            width: 48px;
            height: 48px;
            border-radius: 50%;
            background: var(--tc-accent);
            color: white;
            border: none;
            cursor: pointer;
            box-shadow: 0 4px 15px rgba(0,0,0,0.4);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 24px;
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

        .tabs {
            display: flex;
            gap: 16px;
            margin-bottom: 20px;
            border-bottom: 1px solid var(--tc-border);
        }

        .tab {
            padding: 8px 16px;
            cursor: pointer;
            color: var(--tc-text-muted);
            border-bottom: 2px solid transparent;
        }

        .tab.active {
            color: var(--tc-accent);
            border-bottom-color: var(--tc-accent);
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
            padding: 10px;
            background: var(--tc-surface);
            border-radius: 6px;
            font-size: 0.9em;
        }

        .item-key {
            font-family: monospace;
            word-break: break-all;
            margin-right: 12px;
        }

        .delete-btn {
            background: #442222;
            color: #ff6666;
            border: 1px solid #663333;
            padding: 4px 8px;
            border-radius: 4px;
            cursor: pointer;
            font-size: 0.8em;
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
        this._activeTab = 'localStorage';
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
    }

    _deleteItem(key, type) {
        if (!confirm(`Delete ${key} from ${type}?`)) return;

        if (type === 'localStorage') {
            localStorage.removeItem(key);
        } else if (type === 'sessionStorage') {
            sessionStorage.removeItem(key);
        } else if (type === 'indexedDB') {
            indexedDB.deleteDatabase(key);
        }
        
        this._refreshStorage();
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
            <button class="options-trigger" @click=${this._openDialog} title="Options & Storage">
                ⚙️
            </button>

            <dialog @close=${this._closeDialog}>
                <div class="dialog-header">
                    <h2>Options & Management</h2>
                    <button class="close-btn" @click=${this._closeDialog}>&times;</button>
                </div>
                <div class="dialog-body">
                    <div class="tabs">
                        <div class="tab ${this._activeTab === 'localStorage' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'localStorage'}>Local</div>
                        <div class="tab ${this._activeTab === 'sessionStorage' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'sessionStorage'}>Session</div>
                        <div class="tab ${this._activeTab === 'indexedDB' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'indexedDB'}>IndexedDB</div>
                        <div class="tab ${this._activeTab === 'stickers' ? 'active' : ''}" 
                             @click=${() => this._activeTab = 'stickers'}>Stickers</div>
                    </div>

                    ${this._activeTab === 'localStorage' ? this._renderStorageItems(this._localStorageItems, 'localStorage') : nothing}
                    ${this._activeTab === 'sessionStorage' ? this._renderStorageItems(this._sessionStorageItems, 'sessionStorage') : nothing}
                    ${this._activeTab === 'indexedDB' ? this._renderStorageItems(this._indexedDBs, 'indexedDB') : nothing}
                    ${this._activeTab === 'stickers' ? html`<tc-sticker-manager></tc-sticker-manager>` : nothing}

                    <a href="/licenses.html" class="licenses-link" target="_blank">
                        📄 View Third-Party Licenses
                    </a>
                </div>
            </dialog>
        `;
    }
}

customElements.define('tc-options-dialog', OptionsDialog);
