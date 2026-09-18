import {css, html, LitElement} from 'lit';
import './template-editor.js';

/**
 * Expiry Scanner — thin wrapper around the template editor.
 * The template editor handles everything: OCR, annotation, template matching,
 * field extraction, and calendar export.
 */
export class ExpiryScanner extends LitElement {
    static get styles() {
        return css`
            :host { display: block; }
        `;
    }

    render() {
        return html`<tc-template-editor></tc-template-editor>`;
    }
}

if (!customElements.get('tc-expiry-scanner')) {
    customElements.define('tc-expiry-scanner', ExpiryScanner);
}
