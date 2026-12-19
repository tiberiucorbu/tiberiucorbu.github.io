import {LitElement, html, css} from 'lit';
import * as THREE from 'three';

export class TcDino3d extends LitElement {
  static properties = {
    score: { type: Number },
  };

  static styles = css`
    :host {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
      height: 100dvh;
      max-height: 100dvh;
      overflow: hidden;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background-color: #87ceeb;
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    #canvas-container {
      width: 100%;
      height: 100%;
      display: block;
      overflow: hidden;
    }

    canvas {
      display: block;
      width: 100% !important;
      height: 100% !important;
    }

    #ui {
      position: absolute;
      top: 12px;
      left: 12px;
      color: white;
      text-shadow: 1px 1px 3px rgba(0, 0, 0, 0.8);
      z-index: 10;
      pointer-events: none;
    }

    #score {
      font-size: clamp(20px, 5vw, 32px);
      font-weight: 800;
    }

    #instructions {
      font-size: clamp(12px, 3vw, 15px);
      margin-top: 4px;
      opacity: 0.9;
    }

    .nav-bar {
      position: absolute;
      top: 12px;
      right: 12px;
      z-index: 20;
      display: flex;
      gap: 8px;
    }

    .home-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(255, 255, 255, 0.9);
      color: #333;
      padding: 6px 14px;
      border-radius: 999px;
      text-decoration: none;
      font-weight: bold;
      font-size: 13px;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
      backdrop-filter: blur(4px);
    }
  `;

  constructor() {
    super();
    this.score = 0;
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onResize = this._onResize.bind(this);
    this._animate = this._animate.bind(this);
    this._spawnObstacle = this._spawnObstacle.bind(this);

    this.obstacles = [];
    this.velocityY = 0;
    this.gravity = -0.024;
    this.jumpStrength = 0.52;
    this.isGrounded = true;
    this.speed = 0.2;
    this.time = 0;
    this.spawnTimer = null;
    this.animId = null;
  }

  render() {
    return html`
      <div id="ui">
        <div id="score">Score: ${this.score}</div>
        <div id="instructions">Press Space, Tap, or Click to Jump!</div>
      </div>

      <div class="nav-bar">
        <a href="/" class="home-btn">🐻 Home</a>
      </div>

      <div id="canvas-container"></div>
    `;
  }

  firstUpdated() {
    this.container = this.renderRoot.querySelector('#canvas-container');
    this._initThree();

    window.addEventListener('keydown', this._onKeyDown);
    this.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('resize', this._onResize);

    this._spawnObstacle();
    this._animate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this._onKeyDown);
    this.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('resize', this._onResize);

    if (this.animId) cancelAnimationFrame(this.animId);
    if (this.spawnTimer) clearTimeout(this.spawnTimer);

    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.domElement && this.renderer.domElement.parentNode) {
        this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
      }
    }
  }

  _initThree() {
    const width = this.clientWidth || window.innerWidth;
    const height = this.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb);

    this.camera = new THREE.PerspectiveCamera(65, width / height, 0.1, 1000);
    this._updateCameraPosition(width, height);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.container.appendChild(this.renderer.domElement);

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    this.scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(10, 20, 10);
    this.scene.add(dirLight);

    // Ground
    const groundGeo = new THREE.BoxGeometry(100, 2, 20);
    const groundMat = new THREE.MeshLambertMaterial({ color: 0x3d2817 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.y = -1;
    this.scene.add(ground);

    // Brachiosaurus (Player)
    this.dinoGroup = new THREE.Group();
    this.dinoMat = new THREE.MeshLambertMaterial({ color: 0x32cd32 });

    // Body
    const bodyGeo = new THREE.BoxGeometry(2.0, 1.2, 1.2);
    const body = new THREE.Mesh(bodyGeo, this.dinoMat);
    body.position.set(0, 1.4, 0);
    this.dinoGroup.add(body);

    // Long Neck
    const neckGeo = new THREE.BoxGeometry(0.5, 2.5, 0.5);
    const neck = new THREE.Mesh(neckGeo, this.dinoMat);
    neck.position.set(0.8, 2.8, 0);
    this.dinoGroup.add(neck);

    // Head
    const headGeo = new THREE.BoxGeometry(0.8, 0.5, 0.6);
    const head = new THREE.Mesh(headGeo, this.dinoMat);
    head.position.set(1.0, 4.0, 0);
    this.dinoGroup.add(head);

    // Tail
    const tailGeo = new THREE.BoxGeometry(1.5, 0.5, 0.5);
    const tail = new THREE.Mesh(tailGeo, this.dinoMat);
    tail.position.set(-1.5, 1.4, 0);
    tail.rotation.z = 0.2;
    this.dinoGroup.add(tail);

    // Legs
    const legGeo = new THREE.BoxGeometry(0.4, 1.0, 0.4);
    this.legs = [];
    const legPositions = [
      [0.6, 0.5, 0.4],
      [0.6, 0.5, -0.4],
      [-0.6, 0.5, 0.4],
      [-0.6, 0.5, -0.4],
    ];
    legPositions.forEach((pos) => {
      const leg = new THREE.Mesh(legGeo, this.dinoMat);
      leg.position.set(...pos);
      this.dinoGroup.add(leg);
      this.legs.push(leg);
    });

    this.dinoGroup.position.set(-6, 0, 0);
    this.scene.add(this.dinoGroup);
  }

  jump() {
    if (this.isGrounded) {
      this.velocityY = this.jumpStrength;
      this.isGrounded = false;

      const hue = Math.random();
      this.scene.background.setHSL(hue, 0.6, 0.7);
    }
  }

  _onKeyDown(e) {
    if (e.code === 'Space' || e.code === 'ArrowUp') {
      e.preventDefault();
      this.jump();
    }
  }

  _onPointerDown(e) {
    this.jump();
  }

  _updateCameraPosition(width, height) {
    if (!this.camera) return;
    const aspect = width / height;
    if (aspect < 1) {
      // Mobile portrait: move further back for full horizontal field of view
      this.camera.position.set(0, 9, 36);
    } else {
      // Desktop / landscape: comfortable distant perspective
      this.camera.position.set(0, 8, 28);
    }
    this.camera.lookAt(0, 2.5, 0);
  }

  _onResize() {
    if (!this.camera || !this.renderer) return;
    const width = this.clientWidth || window.innerWidth;
    const height = this.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this._updateCameraPosition(width, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  _spawnObstacle() {
    // Ensure last obstacle is at a safe distance before spawning another
    if (this.obstacles.length > 0) {
      const lastObs = this.obstacles[this.obstacles.length - 1];
      // Dino needs at least ~22 units of clearance to jump and land cleanly
      if (24 - lastObs.position.x < Math.max(22, this.speed * 48)) {
        this.spawnTimer = setTimeout(this._spawnObstacle, 100);
        return;
      }
    }

    const cactusGroup = new THREE.Group();
    const cactusMat = new THREE.MeshLambertMaterial({ color: 0x006400 });

    const height = 2.0 + Math.random() * 2.2;
    const trunkGeo = new THREE.BoxGeometry(0.8, height, 0.8);
    const trunk = new THREE.Mesh(trunkGeo, cactusMat);
    trunk.position.y = height / 2;
    cactusGroup.add(trunk);

    if (Math.random() > 0.3) {
      const armGeo = new THREE.BoxGeometry(0.6, 1.2, 0.6);
      const arm = new THREE.Mesh(armGeo, cactusMat);
      arm.position.set(-0.7, height * 0.5, 0);
      const nubGeo = new THREE.BoxGeometry(0.6, 0.6, 0.6);
      const nub = new THREE.Mesh(nubGeo, cactusMat);
      nub.position.set(0, 0.6, 0);
      arm.add(nub);
      cactusGroup.add(arm);
    }

    if (Math.random() > 0.3) {
      const armGeo2 = new THREE.BoxGeometry(0.6, 1.4, 0.6);
      const arm2 = new THREE.Mesh(armGeo2, cactusMat);
      arm2.position.set(0.7, height * 0.7, 0);
      const nubGeo2 = new THREE.BoxGeometry(0.6, 0.6, 0.6);
      const nub2 = new THREE.Mesh(nubGeo2, cactusMat);
      nub2.position.set(0, 0.6, 0);
      arm2.add(nub2);
      cactusGroup.add(arm2);
    }

    cactusGroup.position.set(24, 0, 0);
    cactusGroup.userData = {
      wobbleSpeed: Math.random() * 0.08 + 0.03,
      wobblePhase: Math.random() * Math.PI * 2,
      hitHeight: height,
      mat: cactusMat,
    };

    this.scene.add(cactusGroup);
    this.obstacles.push(cactusGroup);

    // Keep distance between obstacles consistent and jumpable regardless of speed
    const desiredDistance = 24 + Math.random() * 12;
    const nextSpawnDelay = Math.max(900, (desiredDistance / this.speed) * 16.66);
    this.spawnTimer = setTimeout(this._spawnObstacle, nextSpawnDelay);
  }

  _animate() {
    this.animId = requestAnimationFrame(this._animate);
    this.time++;

    this.speed = Math.min(0.55, 0.2 + this.score * 0.005);

    if (!this.isGrounded) {
      this.velocityY += this.gravity;
      this.dinoGroup.position.y += this.velocityY;

      if (this.dinoGroup.position.y <= 0) {
        this.dinoGroup.position.y = 0;
        this.isGrounded = true;
        this.velocityY = 0;
      }
    }

    if (this.isGrounded) {
      const legSpeed = this.time * this.speed * 2;
      this.legs[0].rotation.x = Math.sin(legSpeed) * 0.5;
      this.legs[1].rotation.x = Math.sin(legSpeed + Math.PI) * 0.5;
      this.legs[2].rotation.x = Math.sin(legSpeed + Math.PI) * 0.5;
      this.legs[3].rotation.x = Math.sin(legSpeed) * 0.5;
    } else {
      this.legs.forEach((leg) => (leg.rotation.x = 0));
    }

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.position.x -= this.speed;

      obs.rotation.z = Math.sin(this.time * obs.userData.wobbleSpeed + obs.userData.wobblePhase) * 0.05;
      const scale = 1 + Math.sin(this.time * 0.05 + obs.userData.wobblePhase) * 0.05;
      obs.scale.set(scale, scale, scale);

      const dx = Math.abs(this.dinoGroup.position.x - obs.position.x);
      const dy = this.dinoGroup.position.y;

      // Realistic visual boundary check (dino body ~1.6 wide, cactus ~0.8 wide)
      if (dx < 1.25 && dy < (obs.userData.hitHeight - 0.2)) {
        this.dinoMat.color.setHex(0xff4444);
        this.dinoGroup.rotation.z = Math.sin(this.time * 0.5) * 0.2;
      } else {
        if (dx > 1.35) {
          this.dinoMat.color.setHex(0x32cd32);
          this.dinoGroup.rotation.z = 0;
        }
      }

      if (obs.position.x < -15) {
        this.scene.remove(obs);
        this.obstacles.splice(i, 1);
        this.score += 1;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}

customElements.define('tc-dino3d', TcDino3d);
