import {css, html, LitElement} from 'lit';
import * as THREE from 'three';
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader';

let scadWorker = null;
const pendingRenders = new Map();

export function getWorker() {
    if (!scadWorker) {
        scadWorker = new Worker('/website-commons/js/scad-worker.js', { type: 'module' });
        scadWorker.onmessage = (e) => {
            const { id, stlData, error } = e.data;
            const callback = pendingRenders.get(id);
            if (callback) {
                pendingRenders.delete(id);
                if (error) callback.reject(new Error(error));
                else callback.resolve(stlData);
            }
        };
    }
    return scadWorker;
}

export async function renderInWorker(code, src) {
    const worker = getWorker();
    const id = Math.random().toString(36).substring(7);
    return new Promise((resolve, reject) => {
        pendingRenders.set(id, { resolve, reject });
        worker.postMessage({ id, code, src });
    });
}

export class TCScadModel extends LitElement {
    static properties = {
        src: { type: String },
        title: { type: String },
        color: { type: String },
        _loading: { type: Boolean, state: true },
        _error: { type: String, state: true }
    };

    static styles = css`
        :host {
            display: block;
            position: relative;
            background: var(--scad-color, #333);
            border-radius: 8px;
            overflow: hidden;
            aspect-ratio: 1;
            color: white;
            cursor: pointer;
            transition: transform 0.2s;
        }
        
        :host(:hover) {
            transform: scale(1.02);
        }

        canvas {
            width: 100%;
            height: 100%;
            display: block;
        }

        .overlay {
            position: absolute;
            bottom: 0;
            left: 0;
            right: 0;
            padding: 8px;
            background: rgba(0,0,0,0.5);
            font-size: 0.8rem;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .status {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(0,0,0,0.2);
        }

        button {
            background: rgba(255,255,255,0.2);
            border: 1px solid white;
            color: white;
            border-radius: 4px;
            padding: 2px 6px;
            cursor: pointer;
            font-size: 0.7rem;
        }
        
        button:hover {
            background: rgba(255,255,255,0.4);
        }
    `;

    constructor() {
        super();
        this._loading = true;
        this.color = '#cc52ff';
    }

    firstUpdated() {
        this.initThree();
        this.loadAndRender();
        this.style.setProperty('--scad-color', this.color);
    }

    initThree() {
        const canvas = this.shadowRoot.querySelector('canvas');
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
        this.camera.position.z = 50;

        this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
        this.renderer.setClearColor(0x000000, 0);
        
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
        this.scene.add(ambientLight);
        
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
        hemiLight.position.set(0, 20, 0);
        this.scene.add(hemiLight);

        const pointLight = new THREE.PointLight(0xffffff, 0.8);
        pointLight.position.set(10, 10, 10);
        this.scene.add(pointLight);

        const animate = () => {
            if (this.mesh) {
                this.mesh.rotation.y += 0.01;
            }
            this.renderer.render(this.scene, this.camera);
            this._animationId = requestAnimationFrame(animate);
        };
        animate();

        const ro = new ResizeObserver(() => {
            const rect = this.getBoundingClientRect();
            this.renderer.setSize(rect.width, rect.height);
            this.camera.aspect = rect.width / rect.height;
            this.camera.updateProjectionMatrix();
        });
        ro.observe(this);
    }

    async loadAndRender() {
        try {
            const response = await fetch(this.src);
            const code = await response.text();
            
            this._loading = true;
            const stlData = await renderInWorker(code, this.src);

            this._stlBlob = new Blob([stlData], { type: 'application/sla' });
            const url = URL.createObjectURL(this._stlBlob);
            
            const loader = new STLLoader();
            loader.load(url, (geometry) => {
                geometry.center();
                
                const material = new THREE.ShaderMaterial({
                    uniforms: {
                        baseColor: { value: new THREE.Color(0xcccccc) },
                        viewDir: { value: new THREE.Vector3() }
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

                if (this.mesh) this.scene.remove(this.mesh);
                this.mesh = new THREE.Mesh(geometry, material);
                
                // Auto-scale
                geometry.computeBoundingSphere();
                const radius = geometry.boundingSphere.radius;
                const scale = 30 / radius;
                this.mesh.scale.set(scale, scale, scale);
                
                this.scene.add(this.mesh);
                this._loading = false;
            });
        } catch (e) {
            console.error(e);
            this._error = "Failed to render";
            this._loading = false;
        }
    }

    _download(e) {
        e.stopPropagation();
        if (!this._stlBlob) return;
        const url = URL.createObjectURL(this._stlBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = this.title + ".stl";
        a.click();
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        cancelAnimationFrame(this._animationId);
    }

    render() {
        return html`
            <canvas></canvas>
            ${this._loading ? html`<div class="status">Compiling...</div>` : ''}
            ${this._error ? html`<div class="status">${this._error}</div>` : ''}
            <div class="overlay">
                <span>${this.title}</span>
                <button @click=${this._download}>STL</button>
            </div>
        `;
    }
}

customElements.define('tc-scad-model', TCScadModel);
