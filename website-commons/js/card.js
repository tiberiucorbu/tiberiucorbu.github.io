import { LitElement, html, css } from 'lit';

export class Card extends LitElement {


}
if (!customElements.get('tc-card')) {
    customElements.define('tc-card', Card);
}
