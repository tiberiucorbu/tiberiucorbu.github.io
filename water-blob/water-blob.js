import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment';
import { createPlayerBlob, createFireBlob, createDroplet, Particles, tickWobble } from './blobs.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';

/**
 * Water Blob — an endless lane defender.
 * The blob slides left/right at the near end of a flooded corridor, catches
 * droplets drifting in along the flanks and sprays them at the fire rolling
 * down the lane. Fire that gets past the blob hurts.
 */

const LANE = 6.5;          // half width the blob may travel
const PLAYER_Z = 4;
const PLAYER_Y = 0.95;
const SPAWN_Z = -46;
const DESPAWN_Z = 10;

const MOVE_SPEED = 12;
const SHOT_SPEED = 34;
const SHOT_COOLDOWN = 0.15;
const MAX_WATER = 20;
const PICKUP_WATER = 6;           // droplets are ammo …
const PICKUP_HEAL = 6;            // … and the only way to grow back
const MAX_HP = 100;
const DRY_SHOT_COST = 4;          // spraying on empty comes out of your own body
const FIRE_DAMAGE = 25;
const WAVE_SECONDS = 20;

const BEST_KEY = 'water-blob:best';

// Site palette (website-commons/adopt-styles.js) so the 3D scene matches the page.
const TC = {
  bg: 0x151515,
  accent: 0xcc52ff,        // neon purple — lane framing
  water: 0x00ffef,         // neon cyan — the blob and its droplets
  fire: 0xff6a1a,
};

const MOVE_SPILL = 0.85;   // droplets lost per second at full sprint

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + Math.random() * (b - a);

class WaterBlobGame {
  constructor(mount) {
    this.mount = mount;
    this.clock = new THREE.Clock();
    this.sfx = new Sfx();

    this.fires = [];
    this.drops = [];
    this.shots = [];
    this.spills = [];
    this.pools = { fire: [], drop: [], shot: [], spill: [] };   // recycled, never disposed mid-run

    this.running = false;

    this._buildScene();
    this.input = new Input(this.renderer.domElement);
    this._bindUi();
    this.reset();

    window.addEventListener('resize', () => this._resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.running = false;
      else if (!this.dead && !this.waitingToStart) this._resume();
    });

    this.renderer.setAnimationLoop(() => this._frame());
  }

  // ── Scene ──────────────────────────────────────────────────────────────
  _buildScene() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setClearColor(TC.bg, 1);
    this.mount.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(TC.bg, 14, 58);   // the lane fades into the page background

    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 200);
    this.camera.position.set(0, 5.4, 11.5);
    this.cameraLook = new THREE.Vector3(0, 1.1, -3);
    this.camera.lookAt(this.cameraLook);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(this.renderer), 0.05).texture;
    pmrem.dispose();

    this.scene.add(new THREE.HemisphereLight(0x4a3a6b, 0x0a0a0a, 0.9));

    const key = new THREE.DirectionalLight(0xd8ecff, 1.1);
    key.position.set(-6, 12, 8);
    this.scene.add(key);

    this.playerLight = new THREE.PointLight(TC.water, 5, 16, 2);
    this.scene.add(this.playerLight);

    this.fireLight = new THREE.PointLight(TC.fire, 0, 34, 2);
    this.fireLight.position.set(0, 2.5, -12);
    this.scene.add(this.fireLight);

    this._buildGround();
    this._buildHorizon();

    this.player = createPlayerBlob();
    this.player.position.set(0, PLAYER_Y, PLAYER_Z);
    this.scene.add(this.player);

    this.particles = new Particles(this.scene, 1100);
  }

  _buildGround() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d');
    g.fillStyle = '#131017';
    g.fillRect(0, 0, size, size);
    g.strokeStyle = 'rgba(204, 82, 255, 0.22)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, size, size);
    g.strokeStyle = 'rgba(0, 255, 239, 0.06)';
    g.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const p = (size / 4) * i;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 26);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.groundTexture = tex;

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 130),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.15, envMapIntensity: 0.6 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = -50;
    this.scene.add(ground);

    // Glowing kerbs that frame the lane.
    const kerbMat = new THREE.MeshStandardMaterial({
      color: 0x2a0f3a, emissive: TC.accent, emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.2,
    });
    for (const x of [-LANE - 1.2, LANE + 1.2]) {
      const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 130), kerbMat);
      kerb.position.set(x, 0.2, -50);
      this.scene.add(kerb);
    }
  }

  /** A wall of fire far down the lane — the thing that never stops coming. */
  _buildHorizon() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const g = canvas.getContext('2d');
    const grad = g.createLinearGradient(0, 128, 0, 0);
    grad.addColorStop(0, 'rgba(255, 190, 90, 0.95)');
    grad.addColorStop(0.35, 'rgba(255, 110, 30, 0.55)');
    grad.addColorStop(1, 'rgba(255, 60, 10, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.horizon = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 14),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    this.horizon.position.set(0, 3.4, -58);
    this.scene.add(this.horizon);
  }

  // ── UI wiring ──────────────────────────────────────────────────────────
  _bindUi() {
    this.ui = {
      overlay: document.getElementById('overlay'),
      play: document.getElementById('play'),
      score: document.getElementById('score'),
      level: document.getElementById('level'),
      waterFill: document.getElementById('water-fill'),
      waterCount: document.getElementById('water-count'),
      hpFill: document.getElementById('hp-fill'),
      hpCount: document.getElementById('hp-count'),
      combo: document.getElementById('combo'),
      damage: document.getElementById('damage'),
      mute: document.getElementById('mute'),
    };

    this.ui.play.addEventListener('click', () => this.start());
    this.ui.mute.addEventListener('click', () => {
      this.ui.mute.textContent = this.sfx.toggle() ? '🔊' : '🔇';
    });
    this.overlayShownAt = performance.now();
    window.addEventListener('keydown', (e) => {
      if (e.repeat || this.running || this.ui.overlay.hidden) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      // Small grace period, or the spray key still held at death restarts instantly.
      if (performance.now() - this.overlayShownAt < 700) return;
      e.preventDefault();
      this.start();
    });
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────
  reset() {
    for (const list of [this.fires, this.drops, this.shots, this.spills]) {
      while (list.length) this._release(list.pop());
    }
    this.particles?.clear();

    this.score = 0;
    this.displayScore = 0;
    this.level = 1;
    this.hp = MAX_HP;
    this.water = MAX_WATER;
    this.combo = 0;
    this.bestCombo = 0;
    this.elapsed = 0;
    this.shake = 0;
    this.shotTimer = 0;
    this.dryTimer = 0;
    this.spillAcc = 0;
    this.fireTimer = 1.2;
    this.dropTimer = 0.6;
    this.dead = false;
    this.waitingToStart = true;
    this.running = false;

    this.playerX = 0;
    this.playerVX = 0;
    this.player.position.set(0, PLAYER_Y, PLAYER_Z);
    this.player.rotation.set(0, 0, 0);
    this.player.scale.setScalar(1);

    this._syncHud(true);
  }

  start() {
    if (this.dead || this.waitingToStart) this.reset();
    this.waitingToStart = false;
    this.ui.overlay.hidden = true;
    this.sfx.pickup();          // also unlocks the audio context on this gesture
    this._resume();
  }

  _resume() {
    this.clock.getDelta();      // drop the paused span
    this.running = true;
  }

  gameOver() {
    this.running = false;
    this.dead = true;
    this.input.reset();
    this.sfx.gameOver();

    let best = 0;
    try {
      best = Number(localStorage.getItem(BEST_KEY)) || 0;
      if (this.score > best) {
        best = Math.floor(this.score);
        localStorage.setItem(BEST_KEY, String(best));
      }
    } catch { /* private mode: no highscore, no problem */ }

    this.ui.overlay.innerHTML = `
      <h1>Fire <span class="flame">Wins</span></h1>
      <p class="final">${Math.floor(this.score)} points · wave ${this.level}</p>
      <p>Best ${Math.max(best, Math.floor(this.score))} · longest streak ${this.bestCombo}</p>
      <button id="play">Again</button>
      <a class="back-link" href="/">← back to tools</a>`;
    this.ui.overlay.hidden = false;
    this.overlayShownAt = performance.now();
    this.ui.play = this.ui.overlay.querySelector('#play');
    this.ui.play.addEventListener('click', () => this.start());
  }

  // ── Frame ──────────────────────────────────────────────────────────────
  _frame() {
    // Never zero: a 0ms frame would make the velocity divide below produce NaN.
    const dt = clamp(this.clock.getDelta(), 1 / 240, 0.05);
    if (this.running) this._update(dt);
    else this._idle(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Keeps the world breathing behind the menus. */
  _idle(dt) {
    tickWobble(this.player, dt, 1.2);
    this.player.position.y = PLAYER_Y + Math.sin(this.clock.elapsedTime * 2) * 0.08;
    for (const f of this.fires) tickWobble(f.mesh, dt, 2.4);
    this.particles.update(dt);
    this._flickerHorizon(dt);
  }

  _update(dt) {
    this.elapsed += dt;

    this._updatePlayer(dt);
    this._updateSpawns(dt);
    this._updateShots(dt);
    this._updateFires(dt);
    this._updateDrops(dt);
    this._updateSpills(dt);

    this.particles.update(dt);
    this.groundTexture.offset.y -= dt * 0.35;
    this._flickerHorizon(dt);
    this._updateCamera(dt);
    this._updateWave(dt);
    this._syncHud();
  }

  _updatePlayer(dt) {
    let target = this.playerX;
    if (this.input.axis !== 0) target = this.playerX + this.input.axis * MOVE_SPEED;
    else if (this.input.aim !== null) target = this.input.aim * LANE;

    const desired = clamp(target, -LANE, LANE);
    const step = MOVE_SPEED * dt;
    const delta = clamp(desired - this.playerX, -step, step);
    this.playerX += delta;
    this.playerVX = delta / dt;

    const p = this.player;
    p.position.x = this.playerX;
    p.position.y = PLAYER_Y + Math.sin(this.elapsed * 6) * 0.06;
    p.rotation.z = -this.playerVX * 0.045;

    // A blob that has spent its body is visibly smaller.
    const body = 0.62 + 0.38 * clamp(this.hp / MAX_HP, 0, 1);
    const squash = 1 + Math.abs(this.playerVX) * 0.012;
    p.scale.set(body * squash, body * (2 - squash), body * squash);
    tickWobble(p, dt, 1.6);
    this._spill(dt);

    this.playerLight.position.set(this.playerX, PLAYER_Y + 1.2, PLAYER_Z);

    this.shotTimer -= dt;
    this.dryTimer -= dt;
    if (this.input.firing && this.shotTimer <= 0) this._shoot();
  }

  /**
   * Moving sloshes the blob: a fine spray trails behind it, and now and then a
   * whole droplet is flung off and lost. Dashing across the lane has a price.
   */
  _spill(dt) {
    const speed = Math.abs(this.playerVX);
    if (speed < 1.5) return;
    const effort = clamp(speed / MOVE_SPEED, 0, 1);
    const behind = -Math.sign(this.playerVX);

    if (Math.random() < effort * dt * 26) {
      this.particles.burst(this.player.position, {
        count: 2, color: 0x8ffff5, speed: 2.6, size: 0.22, life: 0.5,
        gravity: -11, drag: 1.4, spread: 1.3,
        bias: new THREE.Vector3(behind * 1.3, 0.5, 0.15),
      });
    }

    if (this.water < 1) return;              // nothing left to lose
    this.spillAcc += MOVE_SPILL * effort * dt;
    if (this.spillAcc < 1) return;
    this.spillAcc -= 1;
    this.water -= 1;

    const mesh = this._acquire('spill', () => createDroplet(0x6ffff2, 0x0a8f9a));
    mesh.scale.setScalar(0.3);
    mesh.position.set(this.playerX + behind * 0.45, PLAYER_Y, PLAYER_Z + rand(-0.3, 0.3));
    this.spills.push({
      kind: 'spill',
      mesh,
      vx: behind * rand(2, 4.5),
      vy: rand(2.6, 4.4),
      vz: rand(0.4, 2.4),
      life: 1.1,
      bounced: false,
    });
    this.sfx.spill();
  }

  _updateSpills(dt) {
    for (let i = this.spills.length - 1; i >= 0; i--) {
      const s = this.spills[i];
      const m = s.mesh;
      s.vy -= 17 * dt;
      m.position.x += s.vx * dt;
      m.position.y += s.vy * dt;
      m.position.z += s.vz * dt;
      s.life -= dt;
      m.scale.setScalar(0.3 * clamp(s.life, 0.25, 1));
      tickWobble(m, dt, 3.5);

      if (m.position.y < 0.2 && s.vy < 0) {
        m.position.y = 0.2;
        s.vy *= -0.4;
        s.vx *= 0.55;
        s.vz *= 0.55;
        if (!s.bounced) {
          s.bounced = true;
          this.particles.burst(m.position, {
            count: 7, color: 0xcffff9, speed: 2.4, size: 0.2, life: 0.35, gravity: -8, drag: 2.4,
          });
        }
      }

      if (s.life <= 0 || m.position.z > DESPAWN_Z) this._removeAt(this.spills, i);
    }
  }

  _shoot() {
    // Out of droplets? You can still spray, but it comes off your own body.
    const dry = this.water < 1;
    if (dry) {
      this._hurt(DRY_SHOT_COST);
      if (this.dryTimer <= 0) {
        this.sfx.dry();
        this.dryTimer = 0.6;
        this._pulseCombo('spraying yourself — grab droplets!', '#ff8a5c');
      }
      this.particles.burst(this.player.position, {
        count: 6, color: 0xff9a6a, speed: 3, size: 0.24, life: 0.35, gravity: -2, drag: 2,
      });
      if (this.dead) return;
    } else {
      this.water -= 1;
    }
    this.shotTimer = SHOT_COOLDOWN * (dry ? 1.6 : 1);

    const mesh = this._acquire('shot', () => createDroplet(0x9dfff8, 0x0aa8b8));
    mesh.scale.setScalar(0.34);
    mesh.position.set(this.playerX, PLAYER_Y, PLAYER_Z - 0.7);
    this.shots.push({ kind: 'shot', mesh, vx: this.playerVX * 0.12, vz: -SHOT_SPEED });

    this.particles.burst(mesh.position, {
      count: 8, color: 0x8ffff5, speed: 3.5, size: 0.22, life: 0.28,
      gravity: -3, bias: new THREE.Vector3(0, 0.2, -1.4), spread: 1.4,
    });
    this.sfx.shoot();
  }

  _updateSpawns(dt) {
    this.fireTimer -= dt;
    if (this.fireTimer <= 0) {
      const burstSize = this.level > 4 && Math.random() < 0.25 ? 2 : 1;
      for (let i = 0; i < burstSize; i++) this._spawnFire();
      this.fireTimer = clamp(1.75 - this.level * 0.1, 0.42, 2) * rand(0.75, 1.25);
    }

    this.dropTimer -= dt;
    if (this.dropTimer <= 0) {
      this._spawnDrop();
      this.dropTimer = rand(1.1, 2.1);
    }
  }

  _spawnFire() {
    const radius = rand(0.42, 0.55 + Math.min(0.6, this.level * 0.05));
    const mesh = this._acquire('fire', () => createFireBlob(1));
    mesh.scale.setScalar(radius);
    mesh.position.set(rand(-LANE, LANE), radius + 0.25, SPAWN_Z - rand(0, 8));
    this.fires.push({
      kind: 'fire',
      mesh,
      radius,
      hp: Math.max(1, Math.round(radius * 3.2)),
      maxHp: Math.max(1, Math.round(radius * 3.2)),
      speed: rand(2.6, 3.8) + this.level * 0.3,
      drift: rand(-0.5, 0.5),
      spin: rand(-1.5, 1.5),
    });
  }

  _spawnDrop() {
    const side = Math.random() < 0.5 ? -1 : 1;
    const mesh = this._acquire('drop', () => createDroplet(0x6ffff2, 0x0a8f9a));
    mesh.scale.setScalar(0.46);
    mesh.position.set(side * rand(LANE * 0.55, LANE), 0.9, SPAWN_Z + rand(0, 10));
    this.drops.push({ kind: 'drop', mesh, speed: rand(5, 6.5) + this.level * 0.2, phase: Math.random() * 6.28 });
  }

  _updateShots(dt) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      const fromZ = s.mesh.position.z;
      s.mesh.position.z += s.vz * dt;
      s.mesh.position.x += s.vx * dt;
      tickWobble(s.mesh, dt, 4);

      if (s.mesh.position.z < SPAWN_Z - 12) {
        this._removeAt(this.shots, i);
        continue;
      }

      // Swept along z so a fast droplet can't skip through a small fire.
      for (let f = this.fires.length - 1; f >= 0; f--) {
        const fire = this.fires[f];
        const reach = fire.radius + 0.7;
        if (Math.abs(fire.mesh.position.x - s.mesh.position.x) > reach) continue;
        if (fire.mesh.position.z > fromZ + reach) continue;
        if (fire.mesh.position.z < s.mesh.position.z - reach) continue;

        this._removeAt(this.shots, i);
        this._damageFire(fire, f);
        break;
      }
    }
  }

  _damageFire(fire, index) {
    fire.hp -= 1;
    const at = fire.mesh.position;
    this.particles.burst(at, {
      count: 16, color: 0xcffff9, speed: 4.5, size: 0.3, life: 0.45, gravity: 2.5, drag: 2.6,
    });

    if (fire.hp > 0) {
      fire.radius *= 0.86;                 // knocked down a size, still burning
      fire.mesh.scale.setScalar(fire.radius);
      this.sfx.shoot();
      return;
    }

    // Extinguished: steam, points, streak.
    this.particles.burst(at, {
      count: 34, color: 0xeafffd, speed: 3.2, size: 0.55, life: 1.1, gravity: 2.2, drag: 1.2,
    });
    this.particles.burst(at, {
      count: 12, color: 0xff9b45, speed: 5, size: 0.3, life: 0.4, gravity: -6, drag: 2,
    });
    this._removeAt(this.fires, index);

    this.combo += 1;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const multiplier = Math.min(4, 1 + Math.floor(this.combo / 5) * 0.5);
    this.score += 12 * fire.maxHp * multiplier;
    if (this.combo > 0 && this.combo % 5 === 0) {
      this._pulseCombo(`streak ×${this.combo} · ${multiplier.toFixed(1)}× points`, '#ffd76b');
    }
    this.sfx.extinguish();
  }

  _updateFires(dt) {
    let nearest = null;
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      const m = f.mesh;
      m.position.z += f.speed * dt;
      // Never let fire drift past where the blob can line up with it.
      m.position.x = clamp(m.position.x + f.drift * dt, -LANE, LANE);
      m.position.y = f.radius + 0.25 + Math.sin(this.elapsed * 5 + f.spin) * 0.08;
      m.rotation.y += f.spin * dt;
      tickWobble(m, dt, 2.6);

      const flick = 1.3 + Math.sin(this.elapsed * 18 + f.spin * 4) * 0.35;
      m.userData.body.material.emissiveIntensity = flick;
      m.userData.glow.material.opacity = 0.18 + flick * 0.06;

      if (Math.random() < dt * 8) {
        this.particles.burst(m.position, {
          count: 2, color: 0xff8a2a, speed: 1.6, size: 0.28, life: 0.7, gravity: 3.2, drag: 0.8,
        });
      }

      if (!nearest || m.position.z > nearest.mesh.position.z) nearest = f;

      if (m.position.z > PLAYER_Z + 0.6) {
        this._burn(f);
        this._removeAt(this.fires, i);
      }
    }

    // One warm light, parked on whatever fire is closest.
    if (nearest) {
      this.fireLight.position.lerp(nearest.mesh.position, 0.2);
      const proximity = clamp(1 - (PLAYER_Z - nearest.mesh.position.z) / 40, 0.15, 1);
      this.fireLight.intensity = 6 + proximity * 16 + Math.sin(this.elapsed * 20) * 2.5;
    } else {
      this.fireLight.intensity *= 0.9;
    }
  }

  _burn(fire) {
    this.combo = 0;
    this.shake = 1;
    this.sfx.hurt();

    this.particles.burst(fire.mesh.position, {
      count: 40, color: 0xff7a2f, speed: 7, size: 0.5, life: 0.8, gravity: -4, drag: 1.6,
    });
    this._flashDamage();
    this._pulseCombo('burned!', '#ff6a4a');
    this._hurt(FIRE_DAMAGE);
  }

  /** Single place where the blob loses body — fire, or spraying on empty. */
  _hurt(amount) {
    if (this.dead) return;
    this.hp -= amount;
    if (this.hp > 0) return;

    this.hp = 0;
    this.particles.burst(this.player.position, {
      count: 60, color: 0x8ffff5, speed: 8, size: 0.5, life: 1.2, gravity: -8, drag: 1.2,
    });
    this._syncHud(true);
    this.gameOver();
  }

  _updateDrops(dt) {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      const m = d.mesh;
      m.position.z += d.speed * dt;
      m.position.y = 0.9 + Math.sin(this.elapsed * 3 + d.phase) * 0.25;
      m.rotation.y += dt * 2;
      tickWobble(m, dt, 3);

      const dx = m.position.x - this.playerX;
      const dz = m.position.z - PLAYER_Z;
      if (dx * dx + dz * dz < 1.5 * 1.5) {
        this.water = Math.min(MAX_WATER, this.water + PICKUP_WATER);
        this.hp = Math.min(MAX_HP, this.hp + PICKUP_HEAL);
        this.score += 5;
        this.particles.burst(m.position, {
          count: 18, color: 0x9dfff8, speed: 4, size: 0.32, life: 0.5, gravity: -2, drag: 2,
        });
        this.sfx.pickup();
        this._removeAt(this.drops, i);
        continue;
      }

      if (m.position.z > DESPAWN_Z) this._removeAt(this.drops, i);
    }
  }

  _updateWave(dt) {
    const wave = 1 + Math.floor(this.elapsed / WAVE_SECONDS);
    if (wave === this.level) return;
    this.level = wave;
    this.hp = Math.min(MAX_HP, this.hp + 10);
    this.sfx.levelUp();
    this._pulseCombo(`wave ${wave} — it gets worse`, '#8bf1ff');
  }

  _updateCamera(dt) {
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const jitter = this.shake * this.shake * 0.5;
    this.camera.position.x += ((this.playerX * 0.28) - this.camera.position.x) * Math.min(1, dt * 4);
    this.camera.position.y = 5.4 + (Math.random() - 0.5) * jitter;
    this.camera.position.z = 11.5 + (Math.random() - 0.5) * jitter;
    this.cameraLook.x += ((this.playerX * 0.5) - this.cameraLook.x) * Math.min(1, dt * 3);
    this.camera.lookAt(this.cameraLook);
  }

  _flickerHorizon(dt) {
    const t = this.clock.elapsedTime;
    this.horizon.material.opacity = 0.55 + Math.sin(t * 3) * 0.12 + Math.sin(t * 7.3) * 0.06;
    this.horizon.position.y = 3.4 + Math.sin(t * 1.7) * 0.2;
  }

  // ── HUD ────────────────────────────────────────────────────────────────
  _syncHud(force = false) {
    this.displayScore += (this.score - this.displayScore) * 0.2;
    const score = Math.floor(force ? this.score : this.displayScore);
    if (score !== this._lastScore) {
      this.ui.score.textContent = score;
      this._lastScore = score;
    }
    if (this.level !== this._lastLevel) {
      this.ui.level.textContent = `Wave ${this.level}`;
      this._lastLevel = this.level;
    }

    const water = this.water / MAX_WATER;
    this.ui.waterFill.style.transform = `scaleX(${water.toFixed(3)})`;
    this.ui.waterFill.classList.toggle('dry', water < 0.25);
    const drops = Math.floor(this.water);
    if (drops !== this._lastDrops) {
      this.ui.waterCount.textContent = drops;
      this._lastDrops = drops;
    }

    const hp = clamp(this.hp / MAX_HP, 0, 1);
    this.ui.hpFill.style.transform = `scaleX(${hp.toFixed(3)})`;
    this.ui.hpFill.classList.toggle('low', hp <= 0.35);
    const pct = Math.round(hp * 100);
    if (pct !== this._lastHp) {
      this.ui.hpCount.textContent = `${pct}%`;
      this._lastHp = pct;
    }
  }

  _pulseCombo(text, color) {
    const el = this.ui.combo;
    el.textContent = text;
    el.style.color = color;
    el.classList.add('show');
    clearTimeout(this._comboTimer);
    this._comboTimer = setTimeout(() => el.classList.remove('show'), 1200);
  }

  _flashDamage() {
    const el = this.ui.damage;
    el.style.transition = 'none';
    el.style.opacity = '1';
    requestAnimationFrame(() => {
      el.style.transition = 'opacity .55s ease-out';
      el.style.opacity = '0';
    });
  }

  // ── Mesh recycling ─────────────────────────────────────────────────────
  _acquire(kind, factory) {
    const mesh = this.pools[kind].pop() || factory();
    this.scene.add(mesh);
    return mesh;
  }

  /** Take an entity out of the world and park its mesh for the next spawn. */
  _release(entity) {
    this.scene.remove(entity.mesh);
    this.pools[entity.kind].push(entity.mesh);
  }

  _removeAt(list, index) {
    this._release(list[index]);
    list.splice(index, 1);
  }

  _resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}

new WaterBlobGame(document.getElementById('stage'));
