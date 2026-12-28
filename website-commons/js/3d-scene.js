import {css, html, LitElement} from "lit";
import * as THREE from 'three'

/**
 * Full-bleed animated background, one screen-space fragment shader per effect (no card, plane
 * or edge: the effect is the whole surface). Effects share a wandering virtual light and are
 * pure functions of time (uTime). Pick one with the demo selector, the `effect` attribute, or
 * `?bg=<name>`; register new ones (seasons) in EFFECTS below.
 */
const VERTEX = `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

// Shared GLSL: uniforms, helpers, and the tilt/light model every effect can use.
const COMMON = `
precision highp float;
uniform vec2  uRes;     // drawing-buffer size in device px
uniform float uPx;      // device px per CSS px
uniform float uTime;

const float TAU = 6.28318530718;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
vec3 hsv(float h, float s, float v) {
  vec3 k = clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}

// Virtual tilt of the sheet: slow, non-repeating wander.
vec2 tilt(float t) {
  return vec2(0.8 * sin(t * 0.21) + 0.3 * sin(t * 0.47 + 1.3),   // y
              0.8 * sin(t * 0.17 + 2.0) + 0.3 * sin(t * 0.39));  // x
}

// Wandering light, in aspect-corrected centred coordinates. May drift past the screen edge.
vec2 lightPos(float t, vec2 aspect) {
  vec2 tl = tilt(t);
  return vec2(-tl.x * 0.5 * aspect.x, tl.y * 0.5 * aspect.y) * 0.95;
}

vec3 shade(vec2 frag);

void main() {
  vec3 col = shade(gl_FragCoord.xy);
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;   // dither banding
  gl_FragColor = vec4(col, 1.0);
}`

const FOIL = `
vec3 shade(vec2 frag) {
  float minSide = min(uRes.x, uRes.y);
  vec2 uv = frag / uRes;
  vec2 p  = (frag - 0.5 * uRes) / minSide;
  float t = uTime;

  vec2 tl = tilt(t);
  float tiltY = tl.x, tiltX = tl.y;
  vec2 light = lightPos(t, uRes / minSide);
  vec2 d = p - light;
  float r = length(d);

  float pool   = exp(-r * r / (2.0 * 0.8 * 0.8));    // light as wide as the page
  float core   = exp(-r * r / (2.0 * 0.45 * 0.45));
  float weight = 0.12 + 0.88 * pool;

  // Rainbow bands slide against the tilt and bend around the light.
  float hue = fract(0.55 * (uv.x + uv.y) + 1.6 * (0.8 * tiltY + 0.6 * tiltX) + 0.6 * r);

  // Diffraction grain: 45 deg lines, 3 css px pitch, +-12%.
  float pitch = 3.0 * uPx;
  float line  = sin(TAU * (frag.x + frag.y) / (pitch * 1.41421));
  float grain = 1.0 + 0.12 * line;

  // Glitter: 6 css px seeded grid, ~0.45s per glint, brighter near the light.
  vec2 cell = floor(frag / (6.0 * uPx));
  float h1 = hash(cell);
  float h2 = hash(cell + 17.0);
  float tw = sin(t * 2.0 + h1 * TAU + dot(vec2(tiltY, tiltX), vec2(h2, 1.0 - h2)) * 3.0);
  float glint = smoothstep(0.93, 1.0, tw) * step(0.975, h2) * pool;

  vec3 base = mix(vec3(0.020, 0.024, 0.045), vec3(0.030, 0.040, 0.075), uv.y);
  vec3 foil = hsv(hue, 0.55, 1.0) * weight * 0.55 * grain;
  float sheen = 0.5 + 0.5 * line;
  foil += hsv(fract(hue + 0.5), 0.35, 1.0) * 0.035 * sheen * (1.0 - pool);

  vec3 col = base + foil;
  col += vec3(1.0, 0.98, 0.95) * (0.22 * core * (0.8 + 0.2 * line));
  col += vec3(1.0) * glint * 0.75;
  return col;
}`

// Fractal ice: lit crystal facets (Voronoi), 6-fold kaleidoscopic frost veins (kali fractal),
// prismatic dispersion on facet edges, and rare glints. Same wandering light as the foil.
const ICE = `
vec3 voro(vec2 x) {
  vec2 n = floor(x), f = fract(x);
  float F1 = 8.0, F2 = 8.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = hash22(n + g);
    o = 0.5 + 0.5 * sin(uTime * 0.12 + TAU * o);        // facets creep very slowly
    vec2 r = g + o - f;
    float dd = dot(r, r);
    if (dd < F1) { F2 = F1; F1 = dd; id = hash(n + g); }
    else if (dd < F2) { F2 = dd; }
  }
  return vec3(sqrt(F1), sqrt(F2), id);
}

vec2 fold6(vec2 p) {
  float a = atan(p.y, p.x);
  float w = TAU / 6.0;
  a = abs(mod(a, w) - 0.5 * w);
  return length(p) * vec2(cos(a), sin(a));
}

float veins(vec2 p, float t) {
  vec2 q = fold6(p);
  vec2 c = vec2(0.92 + 0.08 * sin(t * 0.07), 0.62 + 0.06 * cos(t * 0.05));
  float trap = 1e3;
  for (int i = 0; i < 7; i++) {
    q = abs(q) / max(dot(q, q), 0.28) - c;
    trap = min(trap, abs(q.x * 0.9 + q.y * 0.4));
  }
  return exp(-trap * 14.0);
}

vec3 shade(vec2 frag) {
  float minSide = min(uRes.x, uRes.y);
  vec2 uv = frag / uRes;
  vec2 p  = (frag - 0.5 * uRes) / minSide;
  float t = uTime;

  vec2 light = lightPos(t, uRes / minSide);
  vec2 d = p - light;
  float r = length(d);
  float pool = exp(-r * r / (2.0 * 0.8 * 0.8));
  float core = exp(-r * r / (2.0 * 0.45 * 0.45));
  float lightAng = atan(-d.y, -d.x);

  // Deep polar-night base with a cold vertical gradient.
  vec3 col = mix(vec3(0.010, 0.030, 0.060), vec3(0.020, 0.075, 0.120), uv.y);

  // Crystal facets: each cell is a pane with its own normal; panes facing the light flare.
  vec3 v = voro(p * 5.0 + vec2(0.0, 0.0));
  float facing = pow(max(cos(v.z * TAU - lightAng), 0.0), 3.0);
  vec3 ice = mix(vec3(0.30, 0.62, 0.85), vec3(0.85, 0.97, 1.0), facing);
  col += ice * (0.05 + 0.30 * facing * (0.25 + 0.75 * pool)) * (0.6 + 0.4 * v.z);

  // Facet seams: thin bright cracks, with a hint of prismatic dispersion.
  float seam = smoothstep(0.07, 0.0, v.y - v.x);
  float disp = fract(0.55 * (uv.x + uv.y) + 0.8 * r + t * 0.01);
  col += mix(vec3(0.55, 0.85, 1.0), hsv(disp, 0.45, 1.0), 0.35) * seam * (0.12 + 0.55 * pool);

  // Fractal frost veins, 6-fold symmetric around a slowly drifting centre.
  vec2 centre = 0.15 * vec2(sin(t * 0.05), cos(t * 0.04));
  float vn = veins((p - centre) * 1.7, t);
  col += vec3(0.65, 0.92, 1.0) * vn * (0.10 + 0.55 * pool);

  // Glints on the panes: rare, ~0.45s, only where the light reaches.
  vec2 cell = floor(frag / (6.0 * uPx));
  float h1 = hash(cell), h2 = hash(cell + 17.0);
  float tw = sin(t * 2.0 + h1 * TAU);
  float glint = smoothstep(0.93, 1.0, tw) * step(0.975, h2) * (0.3 + 0.7 * pool);
  col += vec3(0.9, 0.98, 1.0) * glint * 0.8;

  col += vec3(0.85, 0.95, 1.0) * 0.12 * core;   // soft cold glare
  return col;
}`

// Effect registry. Add a season by adding an entry (label + GLSL defining shade()).
export const EFFECTS = {
    foil: {label: 'Holographic foil', glsl: FOIL},
    ice: {label: 'Fractal ice', glsl: ICE},
}
const STORAGE_KEY = 'tc-bg-effect'

export class TheeScene extends LitElement {
    static properties = {
        effect: {type: String, reflect: true},
        selector: {type: Boolean},   // show the demo effect picker
    }

    static get styles() {
        return css`
        :host {
            position: relative;
            isolation: isolate;
            background: #05060b;
        }
        .scene {
            position: absolute;
            inset: 0;
            z-index: -1;
            width: 100%;
            height: 100%;
            display: block;
            pointer-events: none;
        }
        .picker {
            position: absolute;
            top: 12px;
            left: 12px;
            z-index: 1000;
            max-width: calc(100% - 76px);
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font: 13px system-ui, sans-serif;
            color: #e8f6ff;
            background: rgba(8, 10, 20, .6);
            border: 1px solid rgba(255, 255, 255, .25);
            border-radius: 8px;
            padding: 6px 8px;
            backdrop-filter: blur(6px);
        }
        .picker select {
            font: inherit;
            color: inherit;
            background: transparent;
            border: 0;
            outline: 0;
            cursor: pointer;
        }
        .picker option { color: #111; }`
    }

    constructor() {
        super()
        this.selector = true
        this.effect = new URLSearchParams(location.search).get('bg') || localStorage.getItem(STORAGE_KEY) || 'foil'
        this.materials = {}
    }

    render() {
        return html`
            <canvas class="scene"></canvas>
            ${this.selector ? html`
                <label class="picker">Background
                    <select @change=${e => this.setEffect(e.target.value)}>
                        ${Object.entries(EFFECTS).map(([key, fx]) => html`
                            <option value=${key} ?selected=${key === this.effect}>${fx.label}</option>`)}
                    </select>
                </label>` : ''}
            <slot></slot>
        `
    }

    setEffect(name) {
        this.effect = name
        try { localStorage.setItem(STORAGE_KEY, name) } catch (e) { /* private mode */ }
    }

    materialFor(name) {
        const key = EFFECTS[name] ? name : 'foil'
        return this.materials[key] ??= new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            vertexShader: VERTEX,
            fragmentShader: COMMON + EFFECTS[key].glsl,
            depthTest: false,
            depthWrite: false,
        })
    }

    updated(changed) {
        if (changed.has('effect') && this.quad) this.quad.material = this.materialFor(this.effect)
    }

    firstUpdated(changed) {
        super.firstUpdated(changed)
        const canvas = this.shadowRoot.querySelector('canvas')
        this.renderer = new THREE.WebGLRenderer({canvas, alpha: false, antialias: false})
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))

        this.uniforms = {
            uRes: {value: new THREE.Vector2(1, 1)},
            uPx: {value: this.renderer.getPixelRatio()},
            uTime: {value: 0},
        }
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.materialFor(this.effect))
        this.quad.frustumCulled = false
        this.scene = new THREE.Scene()
        this.scene.add(this.quad)
        this.camera = new THREE.Camera()

        const resize = () => {
            const w = Math.max(1, this.clientWidth)
            const h = Math.max(1, this.clientHeight)
            this.renderer.setSize(w, h, false)
            this.renderer.getDrawingBufferSize(this.uniforms.uRes.value)
            this.uniforms.uPx.value = this.renderer.getPixelRatio()
        }
        this.resizeObserver = new ResizeObserver(resize)
        this.resizeObserver.observe(this)
        resize()

        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const start = performance.now()
        const frame = () => {
            this.raf = requestAnimationFrame(frame)
            // Start mid-path so the light is on screen from the first frame.
            this.uniforms.uTime.value = reduced ? 6 : 6 + (performance.now() - start) / 1000
            this.renderer.render(this.scene, this.camera)
        }
        frame()
    }

    disconnectedCallback() {
        super.disconnectedCallback()
        cancelAnimationFrame(this.raf)
        this.resizeObserver?.disconnect()
        Object.values(this.materials).forEach(m => m.dispose())
        this.renderer?.dispose()
    }
}

if (!customElements.get('tc-3d-scene')) {
    customElements.define('tc-3d-scene', TheeScene);
}
