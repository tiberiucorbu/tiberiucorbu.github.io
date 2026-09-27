import {css, html, LitElement} from 'lit';
import '/components/copy-button/copy-button.js'
import '/components/share-button/share-button.js'
import '/components/save-button/save-button.js'
import '/website-commons/js/button.js'
const toBase64 = (file, progressCallback) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onprogress = progressCallback
    reader.onerror = reject;
    reader.onload = () => resolve({result: reader.result, file: file});
});


export class FileToBase64Blob extends LitElement {
    static properties = {
        results: {
            state: true,
            type: Array
        }
    };

    static get styles() {
        return css`
          :host {
            display: block;
            margin: 2em auto;
            max-width: 800px;
          }

          p {
            font-size: 1.2em;
            color: var(--tc-color, #eee);
            margin-bottom: 1em;
            text-align: center;
          }

          input[type="file"] {
            display: block;
            margin: 0 auto 1.5em auto;
            padding: 0.5em;
            font-size: 1em;
            border: 1px solid #444;
            border-radius: 4px;
            width: 100%;
            max-width: 300px;
            color: var(--tc-color, #eee);
          }

          .item {
            display: grid;
            grid-template-columns: 2fr 3fr auto;
            grid-gap: 15px;
            align-items: center;
            margin-bottom: 1em;
            padding: 1em;
            border: 1px solid #444;
            border-radius: 8px;
            background-color: rgba(255, 255, 255, 0.05);
          }

          .item span {
            font-size: 0.9em;
            color: var(--tc-color, #eee);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .item div {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
          }

          @media (min-width: 768px) {
            input[type="file"] {
              width: 50%;
            }

            .item {
              grid-template-columns: 1fr 3fr auto;
            }

            .item span {
              font-size: 1em;
            }
          }
        `;
    }


    constructor() {
        super()
        this.results = [];
        this.pasteListener = async (e) => {
            //  e.preventDefault();
            const clipboardItems = typeof navigator?.clipboard?.read === 'function' ? await navigator.clipboard.read() : e.clipboardData.files;

            for (const clipboardItem of clipboardItems) {
                let blob;
                if (clipboardItem.type?.startsWith('image/')) {
                    blob = clipboardItem
                    this.results.push(await toBase64(blob, (e) => {
                        console.log(e);
                    }))
                    this.requestUpdate('results')
                } else {
                    // For files from `navigator.clipboard.read()`.
                    const imageTypes = clipboardItem.types?.filter(type => type.startsWith('image/'))
                    for (const imageType of imageTypes) {
                        blob = await clipboardItem.getType(imageType);
                        this.results.push(await toBase64(blob, (e) => {
                            console.log(e);
                        }))
                        this.requestUpdate('results')
                    }
                }
            }
        };
    }

    connectedCallback() {
        super.connectedCallback();
        document.addEventListener('paste', this.pasteListener);

    }

    disconnectedCallback() {
        super.disconnectedCallback();
        document.removeEventListener('paste', this.pasteListener);

    }

    render() {
        return html`
            <p>Select a local file or simply paste from the clipboard</p>
            <input type=file @change=${this.computeBase64}>
            ${this.results.map(item => {
                const base64Data = item.result.split(',')[1] || item.result;
                const file = new File(
                        [new Blob([base64Data])],
                        `base64.txt`,
                        {type: 'text/plain'});
                return html`
                <div class="item">
                    <span>${item.file.name}</span>
                    <span>${base64Data.slice(0, 30)}…</span>
                    <div>
                        <tc-copy .value="${base64Data}"
                                 .toastTitle="Copied ${item.file.name} base64 string to clipboard">
                            <tc-button variant="primary" hint="Copy Base64 string">✂ Copy Base64</tc-button>
                        </tc-copy>
                        ${item.result.length <= 2000000 ? html`
                        <tc-copy .value="${item.result}"
                                 .toastTitle="Copied Data URL to clipboard">
                            <tc-button variant="primary" hint="Copy Data URL to view directly in browser">🔗 Copy Data URL</tc-button>
                        </tc-copy>` : ''}
                        <tc-save
                                .file="${file}">
                            <tc-button variant="primary" hint="Download Base64 File">👇 Save File</tc-button>
                        </tc-save>
                    </div>
                </div>
            `;
            })}
        `
    }

    async computeBase64(event) {
        this.results.push(...await Promise.all([...event.target.files].map(file => toBase64(file, (e) => {
            console.log(e)
        }))))
        this.requestUpdate('results');
    }


}

customElements.define('tc-file-to-base64', FileToBase64Blob)
