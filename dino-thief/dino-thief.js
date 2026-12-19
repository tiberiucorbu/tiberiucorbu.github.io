import {LitElement, html, css} from 'lit';
import * as THREE from 'three';

const START_COINS = 3;
const VIEW_HALF_HEIGHT = 5;
const VIEW_DISTANCE = VIEW_HALF_HEIGHT / Math.tan(THREE.MathUtils.degToRad(25));
const ATTACK_Z = 2.4;
const SKY_Y = 4;
const FOLLOW_SPEED = 3;
const IDLE_ORBIT = {radius: 2, speed: 1.2};
const CIRCLE_ORBIT = {radius: 0.9, speed: 3.5};

const SIDES = {
  top: {name: 'Player 1', key: 'A'},
  bottom: {name: 'Player 2', key: 'L'},
};

const otherSide = side => (side === 'top' ? 'bottom' : 'top');

export class TcDinoThief extends LitElement {
  static properties = {
    status: { type: String },
    coins: { type: Object },
    threat: { type: String },
    winner: { type: String },
  };

  static styles = css`
    :host {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
      height: 100dvh;
      overflow: hidden;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background-color: #87ceeb;
    }

    #scene {
      position: absolute;
      inset: 0;
    }

    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }

    .zone {
      position: absolute;
      left: 0;
      right: 0;
      height: 18%;
      z-index: 10;
      box-sizing: border-box;
      padding: 0 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
    }

    .zone.top {
      top: 0;
      transform: rotate(180deg);
    }

    .zone.bottom {
      bottom: 0;
    }

    .timer {
      width: min(70vw, 300px);
      height: 8px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.35);
      overflow: hidden;
      opacity: 0;
      transition: opacity 0.2s;
    }

    .timer.on {
      opacity: 1;
    }

    .timer span {
      display: block;
      width: 100%;
      height: 100%;
      background: #ffeb3b;
      transform-origin: left center;
    }

    .press {
      font: inherit;
      width: min(70vw, 300px);
      height: clamp(56px, 9vh, 84px);
      border: none;
      border-radius: 999px;
      color: #fff;
      font-size: clamp(18px, 4vw, 24px);
      font-weight: 800;
      letter-spacing: 0.04em;
      background: #2e7d32;
      box-shadow: 0 6px 0 #1b5e20;
      cursor: pointer;
      touch-action: manipulation;
    }

    .press:active {
      transform: translateY(4px);
      box-shadow: 0 2px 0 #1b5e20;
    }

    .press.alert {
      background: #e53935;
      box-shadow: 0 6px 0 #8e0000;
      animation: pulse 0.3s infinite alternate;
    }

    @keyframes pulse {
      to { filter: brightness(1.35); }
    }

    .coins {
      display: flex;
      gap: 10px;
    }

    .coin {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: radial-gradient(circle at 35% 35%, #fff3a0, #f5b700 60%, #b07800);
      box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.2), 0 2px 6px rgba(0, 0, 0, 0.25);
      transition: opacity 0.3s, transform 0.3s;
    }

    .coin.lost {
      opacity: 0.15;
      transform: scale(0.7);
    }

    #center {
      position: absolute;
      inset: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }

    .panel {
      pointer-events: auto;
      max-width: 84vw;
      padding: 20px 24px;
      border-radius: 18px;
      background: rgba(255, 255, 255, 0.93);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
      color: #222;
      text-align: center;
    }

    .panel h1 {
      margin: 0 0 8px;
      font-size: clamp(22px, 5vw, 30px);
    }

    .panel p {
      margin: 6px 0 14px;
      font-size: 14px;
      line-height: 1.4;
      color: #444;
    }

    .action {
      font: inherit;
      padding: 12px 28px;
      border: none;
      border-radius: 999px;
      background: #00c9a7;
      color: #042;
      font-size: 18px;
      font-weight: 800;
      cursor: pointer;
    }

    .home {
      display: inline-block;
      margin-top: 12px;
      font-size: 13px;
      color: #555;
    }
  `;

  constructor() {
    super();
    this.status = 'ready';
    this.coins = { top: START_COINS, bottom: START_COINS };
    this.threat = null;
    this.winner = null;

    this.attacks = 0;
    this.phase = 'wait';
    this.phaseLeft = 0;
    this.attackSide = null;
    this.threatTotal = 1;
    this.threatLeft = 0;
    this.halfW = 1;
    this.clock = 0;
    this.lastFrame = 0;
    this.animId = null;

    // The dino flies a circle: this is the circle's centre, radius, speed and height.
    // The target eases the current circle towards a new one, so changes are smooth.
    this.orbit = { x: 0, z: 0, radius: IDLE_ORBIT.radius, speed: IDLE_ORBIT.speed, y: 0, angle: 0 };
    this.orbitTarget = { x: 0, z: 0, radius: IDLE_ORBIT.radius, speed: IDLE_ORBIT.speed, y: 0 };

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onResize = this._onResize.bind(this);
    this._frame = this._frame.bind(this);
  }

  render() {
    return html`
      <div id="scene"></div>
      ${this._zone('top')}
      ${this._zone('bottom')}
      <div id="center">${this.status === 'playing' ? '' : this._panel()}</div>
    `;
  }

  _zone(side) {
    const alerted = this.threat === side;
    return html`
      <div class="zone ${side}">
        <div class="timer ${alerted ? 'on' : ''}" data-side=${side}><span></span></div>
        <button class="press ${alerted ? 'alert' : ''}" @pointerdown=${() => this._press(side)}>
          ${alerted ? 'PUSH IT!' : SIDES[side].name}
        </button>
        <div class="coins">
          ${Array.from({ length: START_COINS }, (_, i) => html`
            <span class="coin ${this.coins[side] > i ? '' : 'lost'}"></span>
          `)}
        </div>
      </div>
    `;
  }

  _panel() {
    if (this.status === 'over') {
      return html`
        <div class="panel">
          <h1>${this.winner} wins!</h1>
          <p>The dino took the other player's last coin.</p>
          <button class="action" @click=${() => this._start()}>Play again</button>
          <br>
          <a class="home" href="/">Back to tibi.rocks</a>
        </div>
      `;
    }
    return html`
      <div class="panel">
        <h1>Dino Thief</h1>
        <p>Each player starts with 3 coins. When the dino circles in front of you, smash your button
          before its timer runs out, or it steals a coin.</p>
        <p>Player 1: <b>${SIDES.top.key}</b> key &middot; Player 2: <b>${SIDES.bottom.key}</b> key</p>
        <button class="action" @click=${() => this._start()}>Start</button>
        <br>
        <a class="home" href="/">Back to tibi.rocks</a>
      </div>
    `;
  }

  firstUpdated() {
    this.container = this.renderRoot.querySelector('#scene');
    this._initThree();

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('resize', this._onResize);

    this.lastFrame = performance.now();
    this._frame(this.lastFrame);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('resize', this._onResize);
    if (this.animId) cancelAnimationFrame(this.animId);
  }

  _initThree() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb);

    // Looking straight down. Screen top is -z, which is Player 1's side.
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.camera.up.set(0, 0, -1);
    this.camera.position.set(0, VIEW_DISTANCE, 0);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.container.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 0.8);
    sun.position.set(-2, 8, 3);
    this.scene.add(sun);

    this._onResize();
    this.dino = this._buildDino();
    this.scene.add(this.dino);
    this.clouds = Array.from({ length: 4 }, () => this._buildCloud());
  }

  _buildDino() {
    const dino = new THREE.Group();
    const green = new THREE.MeshLambertMaterial({ color: 0x32cd32 });
    const darkGreen = new THREE.MeshLambertMaterial({ color: 0x1f8a1f });
    const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const black = new THREE.MeshLambertMaterial({ color: 0x111111 });

    const add = (geometry, material, x, y, z = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      dino.add(mesh);
      return mesh;
    };

    add(new THREE.BoxGeometry(1.6, 0.7, 0.7), green, 0, 0);
    add(new THREE.BoxGeometry(0.5, 0.9, 0.45), green, 0.85, 0.55).rotation.z = -0.5;
    add(new THREE.BoxGeometry(0.75, 0.42, 0.5), green, 1.35, 1.0);
    add(new THREE.BoxGeometry(0.3, 0.1, 0.3), white, 1.7, 0.85);
    add(new THREE.BoxGeometry(0.1, 0.1, 0.1), black, 1.5, 1.1, 0.26);
    add(new THREE.BoxGeometry(0.1, 0.1, 0.1), black, 1.5, 1.1, -0.26);
    add(new THREE.ConeGeometry(0.22, 1.1, 4), green, -1.25, 0.05).rotation.z = Math.PI / 2;

    // Wings spread sideways (z) so they show from above; they flap by rotating around the body.
    this.wings = [-1, 1].map(side => {
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.35, side * 0.3);
      pivot.userData.side = side;
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05, 1.4), darkGreen);
      wing.position.set(0.2, 0, side * 0.7);
      pivot.add(wing);
      dino.add(pivot);
      return pivot;
    });

    dino.scale.setScalar(0.75);
    return dino;
  }

  _buildCloud() {
    const cloud = new THREE.Group();
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
    [[0, 0, 0.7], [0.8, 0.5, 0.5], [-0.7, -0.4, 0.55]].forEach(([x, z, r]) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), material);
      puff.position.set(x, 0, z);
      cloud.add(puff);
    });
    cloud.position.set(
      (Math.random() * 2 - 1) * this.halfW,
      -1.5,
      (Math.random() * 2 - 1) * VIEW_HALF_HEIGHT,
    );
    cloud.userData.speed = 0.2 + Math.random() * 0.3;
    this.scene.add(cloud);
    return cloud;
  }

  _onResize() {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;

    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.halfW = VIEW_HALF_HEIGHT * this.camera.aspect;
  }

  _onKeyDown(event) {
    if (event.repeat) return;
    const key = event.key.toLowerCase();
    if (key === SIDES.top.key.toLowerCase()) this._press('top');
    if (key === SIDES.bottom.key.toLowerCase()) this._press('bottom');
    if ((key === ' ' || key === 'enter') && this.status !== 'playing') {
      event.preventDefault();
      this._start();
    }
  }

  _start() {
    this.coins = { top: START_COINS, bottom: START_COINS };
    this.attacks = 0;
    this.winner = null;
    this.threat = null;
    this.status = 'playing';
    this._startWait();
  }

  _setIdleOrbit() {
    this.orbitTarget = { x: 0, z: 0, radius: IDLE_ORBIT.radius, speed: IDLE_ORBIT.speed, y: 0 };
  }

  _startWait() {
    this.phase = 'wait';
    this._setIdleOrbit();
    // Attacks come quicker the longer the game goes on.
    this.phaseLeft = Math.max(1, 2.6 - this.attacks * 0.04) * (0.7 + Math.random() * 0.6);
  }

  _press(side) {
    if (this.status !== 'playing' || this.threat !== side) return;

    this.attacks++;
    this.threat = null;
    this.phase = 'bonk';
    this.phaseLeft = 0.7;
    // Keep the current circle but lift it up and away.
    this.orbitTarget = { ...this.orbitTarget, x: this.orbit.x, z: this.orbit.z, y: SKY_Y };
  }

  _beginDive(side) {
    this.attackSide = side;
    this.phase = 'dive';
    this.orbitTarget = {
      x: 0,
      z: side === 'top' ? -ATTACK_Z : ATTACK_Z,
      radius: CIRCLE_ORBIT.radius,
      speed: CIRCLE_ORBIT.speed,
      y: 0,
    };
  }

  _beginThreat() {
    this.phase = 'threat';
    this.threatTotal = Math.max(0.75, 1.6 - this.attacks * 0.03);
    this.threatLeft = this.threatTotal;
    this.threat = this.attackSide;
  }

  _steal() {
    const side = this.attackSide;
    this.threat = null;
    this.coins = { ...this.coins, [side]: this.coins[side] - 1 };

    if (this.coins[side] === 0) {
      this.status = 'over';
      this.winner = SIDES[otherSide(side)].name;
      this._setIdleOrbit();
      return;
    }

    this.phase = 'recover';
    this.phaseLeft = 0.8;
    this._setIdleOrbit();
  }

  _step(dt) {
    switch (this.phase) {
      case 'wait':
        this.phaseLeft -= dt;
        if (this.phaseLeft <= 0) this._beginDive(Math.random() < 0.5 ? 'top' : 'bottom');
        break;
      case 'dive': {
        const t = this.orbitTarget;
        if (Math.hypot(this.orbit.x - t.x, this.orbit.z - t.z) < 0.08) this._beginThreat();
        break;
      }
      case 'threat': {
        this.threatLeft -= dt;
        const bar = this.renderRoot.querySelector(`.timer[data-side="${this.attackSide}"] span`);
        if (bar) bar.style.transform = `scaleX(${Math.max(0, this.threatLeft / this.threatTotal)})`;
        if (this.threatLeft <= 0) this._steal();
        break;
      }
      case 'bonk':
      case 'recover':
        this.phaseLeft -= dt;
        if (this.phaseLeft <= 0) this._startWait();
        break;
    }
  }

  _animateScene(dt) {
    const o = this.orbit;
    const t = this.orbitTarget;
    const k = Math.min(1, dt * FOLLOW_SPEED);
    o.x += (t.x - o.x) * k;
    o.z += (t.z - o.z) * k;
    o.radius += (t.radius - o.radius) * k;
    o.speed += (t.speed - o.speed) * k;
    o.y += (t.y - o.y) * k;
    o.angle += o.speed * dt;

    // Always on the circle: position from the angle, heading along the tangent.
    this.dino.position.set(
      o.x + o.radius * Math.cos(o.angle),
      o.y,
      o.z + o.radius * Math.sin(o.angle),
    );
    this.dino.rotation.y = Math.atan2(-Math.cos(o.angle), -Math.sin(o.angle));

    const flap = Math.sin(this.clock * 9) * 0.9;
    this.wings.forEach(wing => { wing.rotation.x = flap * wing.userData.side; });

    const wrap = this.halfW * 1.2 + 1.5;
    this.clouds.forEach(cloud => {
      cloud.position.x += cloud.userData.speed * dt;
      if (cloud.position.x > wrap) cloud.position.x = -wrap;
    });
  }

  _frame(now) {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.clock += dt;

    if (this.status === 'playing') this._step(dt);

    this._animateScene(dt);
    this.renderer.render(this.scene, this.camera);
    this.animId = requestAnimationFrame(this._frame);
  }
}

// es-module-shims can run this module a second time after a native load failure; skip re-registering.
if (!customElements.get('tc-dino-thief')) {
  customElements.define('tc-dino-thief', TcDinoThief);
}
