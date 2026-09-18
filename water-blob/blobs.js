import * as THREE from 'three';

/**
 * Everything that looks like a blob: the player, the fires, the droplets and
 * the particle bursts. Meshes wobble on the GPU so we can keep a lot of them
 * on screen without touching vertex data on the CPU.
 */

const WOBBLE_PARS = /* glsl */`
uniform float uTime;
uniform float uAmp;
uniform float uFreq;

float blobNoise(vec3 p, float t) {
  return sin(p.x * uFreq + t) * 0.34
       + sin(p.y * uFreq * 1.23 + t * 1.31) * 0.33
       + sin(p.z * uFreq * 0.87 - t * 0.77) * 0.33;
}
`;

/** Displace the surface along its normal with a cheap sine-sum noise. */
export function wobbly(material, { amp = 0.1, freq = 3 } = {}) {
  const uniforms = {
    uTime: { value: Math.random() * 100 },
    uAmp: { value: amp },
    uFreq: { value: freq },
  };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = WOBBLE_PARS + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */`
      #include <begin_vertex>
      vec3 dir = normalize(position);
      transformed += dir * blobNoise(dir * 2.0, uTime) * uAmp;
      `,
    );
  };
  // Keeps the wobbly variant from colliding with the plain program cache.
  material.customProgramCacheKey = () => 'blob-wobble';
  material.userData.uniforms = uniforms;
  return material;
}

/** Advance every wobble uniform registered on a mesh tree. */
export function tickWobble(object, dt, rate = 1) {
  const u = object.material?.userData?.uniforms;
  if (u) u.uTime.value += dt * rate;
  for (const child of object.children) tickWobble(child, dt, rate);
}

const ico = (detail) => new THREE.IcosahedronGeometry(1, detail);

const PLAYER_GEO = ico(4);
const FIRE_GEO = ico(3);
const DROP_GEO = ico(2);

/** The hero: a translucent blue drop with a glowing core and a soft halo. */
export function createPlayerBlob() {
  const group = new THREE.Group();

  const skin = new THREE.Mesh(PLAYER_GEO, wobbly(new THREE.MeshPhysicalMaterial({
    color: 0x25c9dd,
    roughness: 0.06,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.72,
    envMapIntensity: 1.4,
  }), { amp: 0.09, freq: 3.2 }));
  group.add(skin);

  const core = new THREE.Mesh(DROP_GEO, wobbly(new THREE.MeshBasicMaterial({
    color: 0x9dfff8,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }), { amp: 0.16, freq: 4.5 }));
  core.scale.setScalar(0.55);
  group.add(core);

  const halo = new THREE.Mesh(DROP_GEO, new THREE.MeshBasicMaterial({
    color: 0x00b7c7,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide,
  }));
  halo.scale.setScalar(1.45);
  group.add(halo);

  // Eyes, because a blob without eyes is just water.
  const eyeGeo = new THREE.SphereGeometry(0.13, 12, 12);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x04121d });
  for (const x of [-0.3, 0.3]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(x, 0.22, 0.86);
    group.add(eye);
  }

  group.userData.skin = skin;
  group.userData.core = core;
  return group;
}

/** One rolling ball of fire. `hp` scales with its size. */
export function createFireBlob(radius) {
  const group = new THREE.Group();

  const body = new THREE.Mesh(FIRE_GEO, wobbly(new THREE.MeshStandardMaterial({
    color: 0x300602,
    emissive: 0xff6a1a,
    emissiveIntensity: 1.6,
    roughness: 0.85,
    metalness: 0,
  }), { amp: 0.22, freq: 3.6 }));
  group.add(body);

  const glow = new THREE.Mesh(FIRE_GEO, wobbly(new THREE.MeshBasicMaterial({
    color: 0xff9a3c,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }), { amp: 0.34, freq: 2.4 }));
  glow.scale.setScalar(1.35);
  group.add(glow);

  group.scale.setScalar(radius);
  group.userData.body = body;
  group.userData.glow = glow;
  return group;
}

/** Used both for the pickups lying on the flanks and for what you shoot. */
export function createDroplet(color = 0x63e6ff, emissive = 0x1188ff) {
  const mesh = new THREE.Mesh(DROP_GEO, wobbly(new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: 1.1,
    roughness: 0.1,
    metalness: 0,
    envMapIntensity: 1.2,
  }), { amp: 0.14, freq: 5 }));

  const halo = new THREE.Mesh(DROP_GEO, new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.25,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  halo.scale.setScalar(1.7);
  mesh.add(halo);
  return mesh;
}

/**
 * One additive point cloud recycled for splashes, steam and embers.
 * Particles are simulated on the CPU; only the buffers travel to the GPU.
 */
export class Particles {
  constructor(scene, max = 900) {
    this.max = max;
    this.cursor = 0;
    this.position = new Float32Array(max * 3);
    this.velocity = new Float32Array(max * 3);
    this.color = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.gravity = new Float32Array(max);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.color, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    geometry.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    geometry.setDrawRange(0, max);
    this.geometry = geometry;

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute float size;
        attribute float alpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (260.0 / max(0.001, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      // three already prepends the tone mapping / color space *_pars_ chunks
      // to every ShaderMaterial, so only the call sites belong here.
      fragmentShader: /* glsl */`
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float mask = smoothstep(0.5, 0.08, d);
          if (mask * vAlpha <= 0.003) discard;
          gl_FragColor = vec4(vColor, mask * vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      vertexColors: true,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    scene.add(this.points);

    this._color = new THREE.Color();
  }

  /**
   * Spawn a burst.
   * @param {THREE.Vector3} origin
   * @param {object} o burst shape: count, color, speed, spread, size, life, gravity, drag, bias
   */
  burst(origin, o = {}) {
    const count = o.count ?? 18;
    const speed = o.speed ?? 5;
    const spread = o.spread ?? 1;
    const size = o.size ?? 0.35;
    const life = o.life ?? 0.6;
    const bias = o.bias ?? null;
    this._color.set(o.color ?? 0x7fe9ff);

    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const i3 = i * 3;

      // Random point on a sphere, optionally pushed toward a direction.
      const theta = Math.random() * Math.PI * 2;
      const z = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - z * z);
      let vx = Math.cos(theta) * r;
      let vy = z;
      let vz = Math.sin(theta) * r;
      if (bias) {
        vx += bias.x * spread;
        vy += bias.y * spread;
        vz += bias.z * spread;
      }
      const jitter = 0.45 + Math.random() * 0.75;

      this.position[i3] = origin.x + vx * 0.15;
      this.position[i3 + 1] = origin.y + vy * 0.15;
      this.position[i3 + 2] = origin.z + vz * 0.15;
      this.velocity[i3] = vx * speed * jitter;
      this.velocity[i3 + 1] = vy * speed * jitter;
      this.velocity[i3 + 2] = vz * speed * jitter;
      this.color[i3] = this._color.r;
      this.color[i3 + 1] = this._color.g;
      this.color[i3 + 2] = this._color.b;
      this.size[i] = size * (0.6 + Math.random() * 0.8);
      this.alpha[i] = 1;
      this.maxLife[i] = life * (0.7 + Math.random() * 0.6);
      this.life[i] = this.maxLife[i];
      this.gravity[i] = o.gravity ?? -9;
      this.drag[i] = o.drag ?? 1.6;
    }
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        if (this.alpha[i] !== 0) this.alpha[i] = 0;
        continue;
      }
      const i3 = i * 3;
      this.life[i] -= dt;
      const damp = Math.max(0, 1 - this.drag[i] * dt);
      this.velocity[i3] *= damp;
      this.velocity[i3 + 1] = this.velocity[i3 + 1] * damp + this.gravity[i] * dt;
      this.velocity[i3 + 2] *= damp;
      this.position[i3] += this.velocity[i3] * dt;
      this.position[i3 + 1] += this.velocity[i3 + 1] * dt;
      this.position[i3 + 2] += this.velocity[i3 + 2] * dt;
      if (this.position[i3 + 1] < 0.05) {
        this.position[i3 + 1] = 0.05;
        this.velocity[i3 + 1] *= -0.3;
      }
      this.alpha[i] = Math.max(0, this.life[i] / this.maxLife[i]);
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
    this.geometry.attributes.alpha.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    this.alpha.fill(0);
    this.geometry.attributes.alpha.needsUpdate = true;
  }
}
