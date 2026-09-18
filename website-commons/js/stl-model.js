import {css, html, LitElement} from 'lit';
import * as THREE from 'three';
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader';

export class TCStlModel extends LitElement {
    static properties = {
        src: { type: String },
        title: { type: String },
        color: { type: String },
        _loading: { type: Boolean, state: true }
    };

    static styles = css`
        :host {
            display: block;
            position: relative;
            background: var(--stl-color, #444);
            border-radius: 8px;
            overflow: hidden;
            aspect-ratio: 1;
            color: white;
            cursor: pointer;
        }
        
        canvas {
            width: 100%;
            height: 100%;
            display: block;
        }

        .thumbnail-label {
            position: absolute;
            bottom: 0;
            left: 0;
            right: 0;
            background: rgba(0,0,0,0.6);
            color: white;
            font-size: 0.6rem;
            padding: 2px 4px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
    `;

    constructor() {
        super();
        this._loading = true;
        this.color = '#568203';
    }

    firstUpdated() {
        this.initThree();
        this.loadAndRender();
        this.style.setProperty('--stl-color', this.color);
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
            const loader = new STLLoader();
            loader.load(this.src, (geometry) => {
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
                this._loading = false;
            });
        } catch (e) {
            console.error(e);
            this._loading = false;
        }
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        cancelAnimationFrame(this._animationId);
    }

    render() {
        return html`
            <canvas></canvas>
            <div class="thumbnail-label">${this.title}</div>
        `;
    }
}

customElements.define('tc-stl-model', TCStlModel);
