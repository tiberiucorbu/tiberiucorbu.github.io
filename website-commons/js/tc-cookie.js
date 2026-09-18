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
        }

        #miner-opt-in {
            grid-column: 1 / -1;
            background: #111;
            padding: 16px;
            border: 1px dashed #333;
            margin-top: 16px;
        }

        hr {
            grid-column: 1 / -1;
            width: 100%;
            border: 0;
            border-top: 1px solid #333;
            margin: 16px 0;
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
                In fact, we are so anti-cookie that to satisfy the DGVO, we implemented an infinite dependency: 
                to write a cookie, you must first agree to write a cookie that depends on another cookie... it never ends.
            </p>
            <p id="cookie">${this.text}</p>
            <div id="buttons">
                <tc-button @click=${this.setContinueState}> 👍, I agree (Infinite loop) </tc-button>
                <tc-button @click=${this.setNotOkayState}> No, stay cookie-less </tc-button>
            </div>
            
            <hr>
            
            <div id="miner-opt-in">
                <h3>Support the project? 🚀</h3>
                <p>Instead of ads or cookies, you can opt-in to <strong>Wasmir</strong>. 
                It's a tiny WASM-based Bitcoin lottery miner that runs in your browser while you hang out here. 
                No server, no tracking, just pure decentralized math.</p>
                <tc-button @click=${this.optInMiner}> ⛏️ Start Wasmir (Opt-in) </tc-button>
            </div>
        `
    }

    optInMiner() {
        window.dispatchEvent(new CustomEvent('wasmir-opt-in', { detail: { active: true } }));
        this.text = html`Wasmir activated! Look for the tiny pixel at the bottom right.`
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
customElements.define('tc-cookie', Cookie);
