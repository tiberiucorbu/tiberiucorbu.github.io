import { LitElement, html, css } from 'lit';
import {loadData} from "../load-data.js";
import './button.js';
export class Cookie extends LitElement {
    static properties = {
        text: { state: true }

    };
    static styles = css`
        :host {
            display : grid;
            background: black;
            color: white;
            grid-template-areas: "title   title   title"
                                    "info     info     info"
                                    "cookie     cookie     cookie"
                                    "footer   footer   footer";
                                    grid-gap: 16px;
                                    padding: 16px;
        }

        h2 {
            grid-area: title;
        }

        #info {
            grid-area : info;
        }
        
        #cookie {
            grid-area : cookie;
        }

        #buttons {
            grid-area : footer;
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            align-items: center;
        }

    `
    async firstUpdated() {

        let emojisObject = await loadData('/website-commons/media/emoji-lib.json');
        this.emojis = Object.keys(emojisObject);
        this.cookieName = this.renderNextCookie(6)
        this.dependenteCookieName = this.renderNextCookie(6)
        this.text = html`Do you agree to write this <strong>${this.cookieName}</strong> cookie ?`

    }
    render() {
        return html`
            <h2><sup>USE</sup>LESS 🍪</h2>
            <p id="info">
                This website is strictly <strong>cookie-less</strong>. We believe cookies are a 20th-century relic. 
                Instead of tracking you, we use modern client-side tech like <strong>IndexedDB</strong> and the <strong>File System Access API</strong>.
                <br><br>
                In fact, we are so anti-cookie that to satisfy the DSGVO, we implemented an infinite dependency: 
                to write a cookie, you must first agree to write a cookie that depends on another cookie... it never ends.
            </p>
            <p id="cookie">${this.text}</p>
            <div id="buttons">
                <tc-button @click=${this.setContinueState}> 👍, I agree (Infinite loop) </tc-button>
                <tc-button @click=${this.setNotOkayState}> No, stay cookie-less </tc-button>
            </div>
        `
    }

    renderNextCookie(length) {
        let result = ''
        for (let i = 0; i < length; i++) {
            result += this.emojis[Math.trunc(Math.random() * this.emojis.length)]
        }
        return result
    }

    setNotOkayState() {
        this.text = html`Okay`

    }


    setContinueState() {
        this.cookieName = this.dependenteCookieName
        this.dependenteCookieName = this.renderNextCookie(6)
        this.text = html`Great, but in order to write ${this.cookieName} Cookie, you need to agree on writing this other cookie ${this.dependenteCookieName}`
    }

}
if (!customElements.get('tc-cookie')) {
    customElements.define('tc-cookie', Cookie);
}
