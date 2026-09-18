import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader';
import { css, html, LitElement } from "lit";
import { parseParameters, updateCodeWithParameters } from './scad-parser.js';

// Reuse the scad worker logic via a simplified interface if needed, 
// but here we can just import the scad-model logic or similar.
import { TCScadModel, renderInWorker } from 'website-commons/js/scad-model.js';
import { TCStlModel } from 'website-commons/js/stl-model.js';

class StlViewerDetailed extends LitElement {
    static properties = {
        file: { type: Object },
        stlData: { type: Object },
        parameters: { type: Array },
        _loading: { type: Boolean, state: true }
    };

    static styles = css`
        :host {
            display: flex;
            height: 100%;
            width: 100%;
            background: #222;
            color: white;
        }
        .viewer-container {
            flex: 1;
            position: relative;
        }
        canvas {
            width: 100%;
            height: 100%;
            display: block;
        }
        .params-panel {
            width: 300px;
            background: #333;
            border-left: 1px solid #444;
            padding: 16px;
            display: flex;
            flex-direction: column;
            gap: 12px;
            overflow-y: auto;
        }
        .param-item {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .param-item label {
            font-size: 0.8rem;
            color: #ccc;
        }
        input, select {
            background: #444;
            border: 1px solid #555;
            color: white;
            padding: 4px;
            border-radius: 4px;
        }
        button.render-btn {
            background: #568203;
            color: white;
            border: none;
            padding: 8px;
            border-radius: 4px;
            cursor: pointer;
            font-weight: bold;
            margin-top: 12px;
        }
        button.render-btn:hover {
            background: #6a9e04;
        }
        .loading-overlay {
            position: absolute;
            inset: 0;
            background: rgba(0,0,0,0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 10;
        }
    `;

    constructor() {
        super();
        this.parameters = [];
        this.paramValues = {};
        this._loading = false;
    }

    updated(changedProperties) {
        if (changedProperties.has('file') && this.file) {
            this.loadFile();
        }
        if (changedProperties.has('stlData') && this.stlData) {
            this.loadStlToScene();
        }
    }

    async loadFile() {
        if (!this.file) return;
        
        if (this.file.name.endsWith('.scad')) {
            const code = await this.file.text();
            this.originalCode = code;
            this.parameters = parseParameters(code);
            this.paramValues = Object.fromEntries(this.parameters.map(p => [p.name, p.value]));
            this.requestUpdate();
            this.renderScad();
        } else if (this.file.name.endsWith('.stl')) {
            const buffer = await this.file.arrayBuffer();
            this.stlData = new Uint8Array(buffer);
        }
    }

    async renderScad() {
        this._loading = true;
        try {
            const updatedCode = updateCodeWithParameters(this.originalCode, this.paramValues);
            const stlData = await renderInWorker(updatedCode, this.file.name);
            this.stlData = stlData;
        } catch (e) {
            console.error(e);
        } finally {
            this._loading = false;
        }
    }

    firstUpdated() {
        this.initThree();
    }

    initThree() {
        const canvas = this.shadowRoot.querySelector('canvas');
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(75, canvas.clientWidth / canvas.clientHeight, 0.1, 1000);
        this.camera.position.z = 50;

        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
        this.renderer.setClearColor(0x222222, 1);
        
        const controls = new OrbitControls(this.camera, this.renderer.domElement);
        controls.enableDamping = true;

        const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
        this.scene.add(ambientLight);
        
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
        hemiLight.position.set(0, 20, 0);
        this.scene.add(hemiLight);

        const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
        directionalLight.position.set(1, 1, 1);
        this.scene.add(directionalLight);

        const animate = () => {
            requestAnimationFrame(animate);
            controls.update();
            this.renderer.render(this.scene, this.camera);
        };
        animate();

        const ro = new ResizeObserver(() => {
            const container = this.shadowRoot.querySelector('.viewer-container');
            if (container) {
                const rect = container.getBoundingClientRect();
                this.renderer.setSize(rect.width, rect.height);
                this.camera.aspect = rect.width / rect.height;
                this.camera.updateProjectionMatrix();
            }
        });
        ro.observe(this.shadowRoot.querySelector('.viewer-container'));
    }

    loadStlToScene() {
        if (!this.stlData) return;
        
        if (this.mesh) this.scene.remove(this.mesh);
        
        const loader = new STLLoader();
        const geometry = loader.parse(this.stlData.buffer);
        geometry.center();
        
        const material = new THREE.ShaderMaterial({
            uniforms: {
                baseColor: { value: new THREE.Color(0xcccccc) }
            },
            vertexShader: `
                varying vec3 vNormal;
                varying vec3 vViewPosition;
                void main() {
                    vNormal = normalize(normalMatrix * normal);
                    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                    vViewPosition = -mvPosition.xyz;
                    gl_Position = projectionMatrix * mvPosition;
                }
            `,
            fragmentShader: `
                varying vec3 vNormal;
                varying vec3 vViewPosition;
                uniform vec3 baseColor;
                void main() {
                    vec3 normal = normalize(vNormal);
                    vec3 viewDir = normalize(vViewPosition);
                    float diffuse = max(dot(normal, vec3(0.5, 0.7, 1.0)), 0.0) * 0.5 + 0.5;
                    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 3.0);
                    vec3 color = mix(baseColor * diffuse, vec3(1.0), fresnel * 0.4);
                    gl_FragColor = vec4(color, 1.0);
                }
            `
        });

        this.mesh = new THREE.Mesh(geometry, material);
        
        geometry.computeBoundingSphere();
        const radius = geometry.boundingSphere.radius;
        const scale = 30 / radius;
        this.mesh.scale.set(scale, scale, scale);
        
        this.scene.add(this.mesh);
    }

    _handleParamChange(name, value) {
        this.paramValues[name] = value;
    }

    render() {
        return html`
            <div class="viewer-container">
                <canvas></canvas>
                ${this._loading ? html`<div class="loading-overlay">Rendering...</div>` : ''}
            </div>
            ${this.parameters.length > 0 ? html`
                <div class="params-panel">
                    <h3>Parameters</h3>
                    ${this.parameters.map(p => html`
                        <div class="param-item">
                            <label>${p.name}</label>
                            ${p.type === 'boolean' ? html`
                                <input type="checkbox" ?checked=${this.paramValues[p.name]} 
                                    @change=${(e) => this._handleParamChange(p.name, e.target.checked)}>
                            ` : p.type === 'select' ? html`
                                <select @change=${(e) => this._handleParamChange(p.name, e.target.value)}>
                                    ${p.options.map(opt => html`<option ?selected=${this.paramValues[p.name] == opt}>${opt}</option>`)}
                                </select>
                            ` : html`
                                <input type="${p.type === 'number' ? 'number' : 'text'}" 
                                    .value=${this.paramValues[p.name]}
                                    step="${p.step || 'any'}"
                                    @input=${(e) => this._handleParamChange(p.name, p.type === 'number' ? parseFloat(e.target.value) : e.target.value)}>
                            `}
                        </div>
                    `)}
                    <button class="render-btn" @click=${this.renderScad}>Render Model</button>
                </div>
            ` : ''}
        `;
    }
}
customElements.define('stl-viewer-detailed', StlViewerDetailed);

export class StlLoaderComponent extends LitElement {
    static properties = {
        files: { type: Array },
        selectedFile: { type: Object }
    };

    static styles = css`
        :host {
            display: flex;
            flex-direction: column;
            height: 90vh;
            font-family: sans-serif;
        }
        .toolbar {
            padding: 16px;
            background: #333;
            color: white;
            display: flex;
            align-items: center;
            gap: 16px;
            border-bottom: 1px solid #444;
        }
        .main-content {
            flex: 1;
            display: flex;
            overflow: hidden;
        }
        .sidebar {
            width: 250px;
            background: #1a1a1a;
            border-right: 1px solid #444;
            overflow-y: auto;
            padding: 8px;
            display: grid;
            grid-template-columns: 1fr;
            grid-auto-rows: min-content;
            gap: 8px;
        }
        .thumbnail-container {
            border: 2px solid transparent;
            border-radius: 8px;
            overflow: hidden;
            cursor: pointer;
            transition: border-color 0.2s;
            background: #333;
            aspect-ratio: 1;
            position: relative;
        }
        .thumbnail-container.selected {
            border-color: #568203;
        }
        .thumbnail-container:hover {
            border-color: #74ebd5;
        }
        .detail-view {
            flex: 1;
        }
        .empty-state {
            flex: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            color: #666;
            font-size: 1.2rem;
        }
        input[type="file"] {
            display: none;
        }
        .btn {
            background: #444;
            color: white;
            border: 1px solid #555;
            padding: 8px 16px;
            border-radius: 4px;
            cursor: pointer;
        }
        .btn:hover {
            background: #555;
        }
    `;

    constructor() {
        super();
        this.files = [];
        this.selectedFile = null;
    }

    async _handleFolderSelect(e) {
        const allFiles = Array.from(e.target.files);
        this.files = allFiles.filter(f => f.name.endsWith('.scad') || f.name.endsWith('.stl'));
        if (this.files.length > 0) {
            this.selectedFile = this.files[0];
        }
    }

    _selectFile(file) {
        this.selectedFile = file;
    }

    render() {
        return html`
            <div class="toolbar">
                <button class="btn" @click=${() => this.shadowRoot.getElementById('folderInput').click()}>
                    📁 Load Folder
                </button>
                <input id="folderInput" type="file" webkitdirectory @change=${this._handleFolderSelect}>
                <span>${this.files.length} models found</span>
            </div>
            <div class="main-content">
                <div class="sidebar">
                    ${this.files.map(file => html`
                        <div class="thumbnail-container ${this.selectedFile === file ? 'selected' : ''}" 
                             @click=${() => this._selectFile(file)}>
                            ${file.name.endsWith('.scad') ? html`
                                <tc-scad-model .src=${URL.createObjectURL(file)} .title=${file.name}></tc-scad-model>
                            ` : html`
                                <tc-stl-model .src=${URL.createObjectURL(file)} .title=${file.name}></tc-stl-model>
                            `}
                        </div>
                    `)}
                </div>
                ${this.selectedFile ? html`
                    <div class="detail-view">
                        <stl-viewer-detailed .file=${this.selectedFile}></stl-viewer-detailed>
                    </div>
                ` : html`
                    <div class="empty-state">Select a folder or a model to begin</div>
                `}
            </div>
        `;
    }
}

customElements.define('tc-stl-loader', StlLoaderComponent);
