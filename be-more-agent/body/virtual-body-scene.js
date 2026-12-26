/**
 * Three.js 3D Virtualized Body Scene for BeMore Agent.
 *
 * Driven exclusively by physical actuator outputs from BodyMixer (via MockBodyAdapter):
 * - Articulated pedestal/torso chassis (lift, yaw spin, chest status LED, chest button)
 * - Articulated 3-DOF neck + head (yaw, pitch, roll) with a live mini face visor canvas
 * - Articulated left & right shoulder/arm actuators with rounded hands
 * - Trick animation overlays (flip, spin, bounce, wiggle)
 * - Raycasted clickable 3D touch zones (head, torso, left-hand, right-hand) that emit
 *   virtual telemetry back through MockBodyAdapter -> BodyController -> BeMoreAgent.
 */

import * as THREE from 'three';

const EMOTION_COLORS = {
  idle:        '#00C9A7',
  listening:   '#00FFEF',
  thinking:    '#FFC107',
  speaking:    '#6C63FF',
  loading:     '#00C9A7',
  error:       '#FF4444',
  sleeping:    '#6C63FF',
  hungry:      '#FF9800',
  happy:       '#00C9A7',
  hearts:      '#FF4081',
  love:        '#FF4081',
  stars:       '#FFD700',
  wide:        '#00FFEF',
  squint:      '#FFC107',
  dizzy:       '#BA68C8',
  rolling:     '#00C9A7',
  'look-left': '#00C9A7',
  'look-right':'#00C9A7',
  'look-up':   '#00C9A7',
  'look-down': '#00C9A7',
  'wink-left': '#00C9A7',
  'wink-right':'#00C9A7',
};

function makeRoundedChassisMat(color, roughness = 0.42, metalness = 0.22) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export class VirtualBodyScene {
  constructor(container) {
    this.container = container;
    this._touchListeners = new Set();
    this._emotion = 'idle';
    this._trick = null;
    this._trickTime = 0;
    this._clockSec = 0;
    this._feedbackFlash = 0;
    this._feedbackColor = new THREE.Color('#00C9A7');
    this._disposed = false;

    // Subtle pointer drag yaw inspection
    this._orbitYaw = 0;
    this._targetOrbitYaw = 0;
    this._dragging = false;
    this._dragStartX = 0;
    this._dragMoved = false;

    this._initRenderer();
    this._initLightsAndStage();
    this._initFaceVisorCanvas();
    this._initRobotRig();
    this._bindEvents();
    this.resize();
    this._renderFrame();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.cursor = 'pointer';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090915);

    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 40);
    this.camera.position.set(0, 1.55, 4.35);
    this.camera.lookAt(0, 1.05, 0);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
  }

  _initLightsAndStage() {
    this.scene.add(new THREE.HemisphereLight(0xd8ecff, 0x16162a, 1.25));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
    keyLight.position.set(2.5, 5.2, 4.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    Object.assign(keyLight.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 14 });
    this.scene.add(keyLight);

    const rimLight = new THREE.PointLight(0x00c9a7, 1.2, 8);
    rimLight.position.set(-2.2, 2.2, -1.8);
    this.scene.add(rimLight);
    this._rimLight = rimLight;

    // Ground platform & subtle glow ring
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(1.45, 1.55, 0.08, 40),
      new THREE.MeshStandardMaterial({ color: 0x141428, roughness: 0.75, metalness: 0.25 })
    );
    floor.position.y = -0.04;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const ringGeo = new THREE.TorusGeometry(1.18, 0.022, 12, 64);
    this._stageRingMat = new THREE.MeshStandardMaterial({
      color: 0x00c9a7,
      emissive: 0x00c9a7,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    });
    const ring = new THREE.Mesh(ringGeo, this._stageRingMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.01;
    this.scene.add(ring);
  }

  _initFaceVisorCanvas() {
    this._visorCanvas = document.createElement('canvas');
    this._visorCanvas.width = 256;
    this._visorCanvas.height = 160;
    this._visorCtx = this._visorCanvas.getContext('2d');
    this._visorTexture = new THREE.CanvasTexture(this._visorCanvas);
    this._visorTexture.colorSpace = THREE.SRGBColorSpace;
    this._drawVisor('idle', 0);
  }

  _drawVisor(emotion, tSec) {
    const ctx = this._visorCtx;
    const w = this._visorCanvas.width;
    const h = this._visorCanvas.height;
    const color = EMOTION_COLORS[emotion] || '#00C9A7';

    ctx.fillStyle = '#060812';
    ctx.fillRect(0, 0, w, h);

    // Subtle scanline glow
    ctx.strokeStyle = 'rgba(0, 201, 167, 0.08)';
    ctx.lineWidth = 1;
    for (let y = 8; y < h; y += 12) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const lx = 78;
    const rx = 178;
    const ey = 66;

    if (emotion === 'sleeping') {
      ctx.lineWidth = 8;
      for (const cx of [lx, rx]) {
        ctx.beginPath();
        ctx.moveTo(cx - 22, ey);
        ctx.quadraticCurveTo(cx, ey + 18, cx + 22, ey);
        ctx.stroke();
      }
      ctx.font = 'bold 24px monospace';
      ctx.fillText('Zzz', 194, 34);
    } else if (emotion === 'hearts' || emotion === 'love') {
      for (const cx of [lx, rx]) {
        ctx.beginPath();
        ctx.moveTo(cx, ey + 18);
        ctx.bezierCurveTo(cx - 24, ey - 8, cx - 22, ey - 26, cx, ey - 10);
        ctx.bezierCurveTo(cx + 22, ey - 26, cx + 24, ey - 8, cx, ey + 18);
        ctx.fill();
      }
    } else if (emotion === 'stars') {
      for (const cx of [lx, rx]) {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? 22 : 8;
          const a = (i * Math.PI) / 4;
          const px = cx + Math.cos(a) * r;
          const py = ey + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    } else if (emotion === 'dizzy' || emotion === 'error') {
      ctx.lineWidth = 8;
      for (const cx of [lx, rx]) {
        ctx.beginPath();
        ctx.moveTo(cx - 16, ey - 16); ctx.lineTo(cx + 16, ey + 16);
        ctx.moveTo(cx + 16, ey - 16); ctx.lineTo(cx - 16, ey + 16);
        ctx.stroke();
      }
    } else if (emotion === 'happy') {
      ctx.lineWidth = 9;
      for (const cx of [lx, rx]) {
        ctx.beginPath();
        ctx.moveTo(cx - 20, ey + 8);
        ctx.quadraticCurveTo(cx, ey - 20, cx + 20, ey + 8);
        ctx.stroke();
      }
    } else {
      const lookDx = emotion === 'look-left' ? -10 : emotion === 'look-right' ? 10 : emotion === 'thinking' ? Math.sin(tSec * 3) * 10 : 0;
      const lookDy = emotion === 'look-up' ? -9 : emotion === 'look-down' ? 9 : 0;
      const blink = emotion === 'idle' && (Math.floor(tSec * 2) % 11 === 0);
      const r = emotion === 'wide' ? 23 : 19;

      for (const [idx, cx] of [[0, lx], [1, rx]]) {
        const isWink = (emotion === 'wink-left' && idx === 0) || (emotion === 'wink-right' && idx === 1);
        if (isWink || blink) {
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.moveTo(cx - 20, ey);
          ctx.quadraticCurveTo(cx, ey + 14, cx + 20, ey);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(cx + lookDx, ey + lookDy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx + lookDx - 6, ey + lookDy - 6, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = color;
        }
      }
    }

    // Mouth
    ctx.lineWidth = 7;
    ctx.beginPath();
    if (emotion === 'speaking') {
      const mh = 8 + Math.abs(Math.sin(tSec * 14)) * 14;
      ctx.ellipse(128, 118, 24, mh, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (emotion === 'error' || emotion === 'hungry' || emotion === 'look-down') {
      ctx.moveTo(98, 126);
      ctx.quadraticCurveTo(128, 106, 158, 126);
      ctx.stroke();
    } else {
      ctx.moveTo(96, 112);
      ctx.quadraticCurveTo(128, 136, 160, 112);
      ctx.stroke();
    }

    this._visorTexture.needsUpdate = true;
  }

  _initRobotRig() {
    this._touchables = [];

    // Root container (orbit + base yaw + lift + tricks)
    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    this.bodyPivot = new THREE.Group();
    this.rootGroup.add(this.bodyPivot);

    const chassisMat = makeRoundedChassisMat(0x23263d, 0.38, 0.28);
    const darkJointMat = makeRoundedChassisMat(0x161828, 0.5, 0.45);
    const accentTrimMat = makeRoundedChassisMat(0x2f3454, 0.35, 0.3);

    this._ledMat = new THREE.MeshStandardMaterial({
      color: 0x00c9a7,
      emissive: 0x00c9a7,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });

    // Base foot / pedestal
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.52, 0.16, 28),
      darkJointMat
    );
    pedestal.position.y = 0.08;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    this.bodyPivot.add(pedestal);

    // Waist / lift piston column
    const piston = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.19, 0.32, 20),
      makeRoundedChassisMat(0x3a3f62, 0.3, 0.6)
    );
    piston.position.y = 0.26;
    piston.castShadow = true;
    this.bodyPivot.add(piston);

    // Upper body assembly (moves vertically with servo_base_lift)
    this.torsoGroup = new THREE.Group();
    this.torsoGroup.position.y = 0.72;
    this.bodyPivot.add(this.torsoGroup);

    // Torso box (touch zone: torso)
    const torsoMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.76, 0.58),
      chassisMat
    );
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    torsoMesh.userData.touchZone = 'torso';
    this.torsoGroup.add(torsoMesh);
    this._touchables.push(torsoMesh);

    // Chest bezel + LED bar + interactive chest button
    const chestPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.44, 0.05),
      accentTrimMat
    );
    chestPlate.position.set(0, 0.02, 0.29);
    chestPlate.userData.touchZone = 'torso';
    this.torsoGroup.add(chestPlate);
    this._touchables.push(chestPlate);

    const chestLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.07, 0.04),
      this._ledMat
    );
    chestLed.position.set(0, 0.12, 0.31);
    this.torsoGroup.add(chestLed);

    const chestBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.05, 20),
      new THREE.MeshStandardMaterial({
        color: 0xffd700,
        emissive: 0xffb300,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      })
    );
    chestBtn.rotation.x = Math.PI / 2;
    chestBtn.position.set(0, -0.07, 0.31);
    chestBtn.userData.touchZone = 'chest-button';
    this.torsoGroup.add(chestBtn);
    this._touchables.push(chestBtn);

    // ── Left Arm Actuator ──
    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.52, 0.2, 0);
    this.torsoGroup.add(this.leftArmPivot);

    const shoulderL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 16), darkJointMat);
    shoulderL.castShadow = true;
    this.leftArmPivot.add(shoulderL);

    const armBarL = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.46, 16), accentTrimMat);
    armBarL.position.set(-0.04, -0.24, 0);
    armBarL.castShadow = true;
    armBarL.userData.touchZone = 'left-hand';
    this.leftArmPivot.add(armBarL);
    this._touchables.push(armBarL);

    const handL = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 16), this._ledMat);
    handL.position.set(-0.04, -0.48, 0);
    handL.castShadow = true;
    handL.userData.touchZone = 'left-hand';
    this.leftArmPivot.add(handL);
    this._touchables.push(handL);

    // ── Right Arm Actuator ──
    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.52, 0.2, 0);
    this.torsoGroup.add(this.rightArmPivot);

    const shoulderR = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 16), darkJointMat);
    shoulderR.castShadow = true;
    this.rightArmPivot.add(shoulderR);

    const armBarR = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.46, 16), accentTrimMat);
    armBarR.position.set(0.04, -0.24, 0);
    armBarR.castShadow = true;
    armBarR.userData.touchZone = 'right-hand';
    this.rightArmPivot.add(armBarR);
    this._touchables.push(armBarR);

    const handR = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 16), this._ledMat);
    handR.position.set(0.04, -0.48, 0);
    handR.castShadow = true;
    handR.userData.touchZone = 'right-hand';
    this.rightArmPivot.add(handR);
    this._touchables.push(handR);

    // ── Neck & Articulated Head (3-DOF: yaw, pitch, roll) ──
    const neckCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.17, 0.14, 20),
      darkJointMat
    );
    neckCollar.position.y = 0.44;
    this.torsoGroup.add(neckCollar);

    this.headYawGroup = new THREE.Group();
    this.headYawGroup.position.y = 0.56;
    this.torsoGroup.add(this.headYawGroup);

    this.headPitchGroup = new THREE.Group();
    this.headYawGroup.add(this.headPitchGroup);

    this.headRollGroup = new THREE.Group();
    this.headPitchGroup.add(this.headRollGroup);

    // Head shell (phone-holder / companion head silhouette)
    const headMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.16, 0.78, 0.56),
      chassisMat
    );
    headMesh.position.y = 0.38;
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headMesh.userData.touchZone = 'head';
    this.headRollGroup.add(headMesh);
    this._touchables.push(headMesh);

    // Glowing front face screen/visor (mounted phone screen)
    const screenBezel = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 0.64, 0.04),
      darkJointMat
    );
    screenBezel.position.set(0, 0.38, 0.27);
    screenBezel.userData.touchZone = 'head';
    this.headRollGroup.add(screenBezel);
    this._touchables.push(screenBezel);

    const visorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.94, 0.56),
      new THREE.MeshBasicMaterial({ map: this._visorTexture })
    );
    visorMesh.position.set(0, 0.38, 0.295);
    visorMesh.userData.touchZone = 'head';
    this.headRollGroup.add(visorMesh);
    this._touchables.push(visorMesh);

    // Ear pods & antennae
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.1, 18),
        accentTrimMat
      );
      ear.rotation.z = Math.PI / 2;
      ear.position.set(side * 0.62, 0.38, 0);
      ear.userData.touchZone = 'head';
      this.headRollGroup.add(ear);
      this._touchables.push(ear);

      const stalk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.025, 0.22, 10),
        darkJointMat
      );
      stalk.position.set(side * 0.32, 0.86, 0);
      stalk.rotation.z = -side * 0.18;
      this.headRollGroup.add(stalk);

      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 14), this._ledMat);
      tip.position.set(side * 0.36, 0.98, 0);
      tip.userData.touchZone = 'head';
      this.headRollGroup.add(tip);
      this._touchables.push(tip);
    }
  }

  _bindEvents() {
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.container);

    const dom = this.renderer.domElement;

    this._onPointerDown = (e) => {
      this._dragging = true;
      this._dragMoved = false;
      this._dragStartX = e.clientX;
    };

    this._onPointerMove = (e) => {
      if (!this._dragging) return;
      const dx = e.clientX - this._dragStartX;
      if (Math.abs(dx) > 5) {
        this._dragMoved = true;
        this._targetOrbitYaw = Math.max(-0.9, Math.min(0.9, this._targetOrbitYaw + dx * 0.008));
        this._dragStartX = e.clientX;
      }
    };

    this._onPointerUp = (e) => {
      const wasClick = this._dragging && !this._dragMoved;
      this._dragging = false;
      if (!wasClick) return;

      const rect = dom.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this._touchables, false);
      if (hits.length > 0) {
        const zone = hits[0].object.userData?.touchZone;
        if (zone) {
          for (const fn of this._touchListeners) {
            try { fn(zone); } catch (err) { console.error('[VirtualBodyScene] touch listener:', err); }
          }
        }
      }
    };

    dom.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
  }

  onTouchZone(listener) {
    this._touchListeners.add(listener);
    return () => this._touchListeners.delete(listener);
  }

  setExpression(emotion = 'idle', trick = null) {
    this._emotion = emotion || 'idle';
    if (trick && trick !== this._trick) {
      this._trick = trick;
      this._trickTime = 0;
    } else if (!trick) {
      this._trick = null;
    }
  }

  pulseTelemetryFeedback(event) {
    this._feedbackFlash = 1.0;
    if (event?.type === 'imu') {
      this._feedbackColor.set('#FF4081');
    } else if (event?.type === 'battery') {
      this._feedbackColor.set('#FFC107');
    } else if (event?.type === 'button') {
      this._feedbackColor.set('#FFD700');
    } else {
      this._feedbackColor.set('#00FFEF');
    }
  }

  /**
   * Apply a live BodyMixer physical output snapshot to the 3D robot rig and render.
   */
  applyMixerSnapshot(snapshot, dtSec = 1 / 60) {
    if (this._disposed || !snapshot) return;
    this._clockSec += dtSec;

    const out = snapshot.outputsById || {};

    // Neck 3-DOF (direct from mixer radians)
    const neckYaw = out.servo_neck_yaw?.rad ?? 0;
    const neckPitch = out.servo_neck_pitch?.rad ?? 0;
    const neckRoll = out.servo_neck_roll?.rad ?? 0;

    this.headYawGroup.rotation.y = neckYaw;
    this.headPitchGroup.rotation.x = -neckPitch; // +headTilt looks up
    this.headRollGroup.rotation.z = -neckRoll;

    // Left & Right Arms (raise forward & slightly outward with mixer angle)
    const armL = out.servo_arm_l?.rad ?? 0;
    const armR = out.servo_arm_r?.rad ?? 0;

    this.leftArmPivot.rotation.x = -armL;
    this.leftArmPivot.rotation.z = -0.18 - Math.max(0, armL) * 0.22;

    this.rightArmPivot.rotation.x = -armR;
    this.rightArmPivot.rotation.z = 0.18 + Math.max(0, armR) * 0.22;

    // Base lift (mm -> Three.js units) & base yaw spin
    const liftMm = out.servo_base_lift?.physical ?? 0;
    const baseYaw = out.servo_base_yaw?.rad ?? 0;
    this.torsoGroup.position.y = 0.72 + liftMm * 0.0055;

    // Smooth user camera-orbit drag & trick animation overlays
    this._orbitYaw += (this._targetOrbitYaw - this._orbitYaw) * Math.min(1, dtSec * 10);
    let trickPitch = 0;
    let trickSpin = 0;
    let trickBounce = 0;
    let trickRoll = 0;

    if (this._trick) {
      this._trickTime += dtSec;
      const t = this._trickTime;
      if (this._trick === 'flip') {
        const p = Math.min(1, t / 0.9);
        trickPitch = -p * Math.PI * 2;
        trickBounce = Math.sin(p * Math.PI) * 0.45;
      } else if (this._trick === 'spin') {
        trickSpin = t * Math.PI * 3.2;
      } else if (this._trick === 'bounce') {
        trickBounce = Math.abs(Math.sin(t * Math.PI * 3.5)) * 0.26;
      } else if (this._trick === 'wiggle') {
        trickRoll = Math.sin(t * Math.PI * 7) * 0.24;
      }
    }

    this.rootGroup.rotation.y = this._orbitYaw;
    this.bodyPivot.position.y = trickBounce;
    this.bodyPivot.rotation.set(trickPitch, baseYaw + trickSpin, trickRoll);

    // Status LED color & intensity driven by mixer led_ring_pwm + emotion
    const ledPct = (out.led_ring_pwm?.physical ?? 65) / 100;
    const baseColor = new THREE.Color(EMOTION_COLORS[this._emotion] || '#00C9A7');
    if (this._feedbackFlash > 0) {
      this._feedbackFlash = Math.max(0, this._feedbackFlash - dtSec * 2.4);
      baseColor.lerp(this._feedbackColor, this._feedbackFlash);
    }

    this._ledMat.color.copy(baseColor);
    this._ledMat.emissive.copy(baseColor);
    this._ledMat.emissiveIntensity = 0.25 + ledPct * 1.1 + this._feedbackFlash * 0.8;

    this._stageRingMat.color.copy(baseColor);
    this._stageRingMat.emissive.copy(baseColor);
    this._stageRingMat.emissiveIntensity = 0.25 + ledPct * 0.55 + this._feedbackFlash * 0.7;
    this._rimLight.color.copy(baseColor);

    // Redraw mini face visor at ~15fps to keep CPU light
    if (Math.floor(this._clockSec * 15) !== this._lastVisorTick) {
      this._lastVisorTick = Math.floor(this._clockSec * 15);
      this._drawVisor(this._emotion, this._clockSec);
    }

    this._renderFrame();
  }

  _renderFrame() {
    if (this._disposed) return;
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    if (this._disposed || !this.container) return;
    const w = this.container.clientWidth || 320;
    const h = this.container.clientHeight || 200;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._renderFrame();
  }

  dispose() {
    this._disposed = true;
    this._touchListeners.clear();
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    const dom = this.renderer?.domElement;
    if (dom) {
      dom.removeEventListener('pointerdown', this._onPointerDown);
      if (dom.parentNode) dom.parentNode.removeChild(dom);
    }
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);

    this._visorTexture?.dispose();
    this.scene?.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
    });
    this.renderer?.dispose();
  }
}
