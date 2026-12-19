import * as THREE from 'three';
import { Sfx } from './audio.js';

/**
 * Botley 2.0 — program a two-wheeled robot like a toy remote.
 * Top-down board, real 3D robot and blocks. The robot has fixed arms on its
 * front, so it cannot grab anything: driving forward shoves a block one cell.
 * Each remote press queues one command; SEND replays the whole program from
 * the start position, and the program stays put so it can be edited and re-run.
 *
 *   ↑ / ↓      drive one cell forward / back
 *   ↺ / ↻      rotate 90° on the spot (wheels counter-rotate)
 *   ↖ ↗ ↙ ↘    one wheel slower: a quarter-circle arc to the diagonal cell,
 *              turning the robot 90° as it goes (reversing arcs turn the other way)
 */

const N = 7;                       // board is N x N cells
const OFFSET = (N - 1) / 2;
const TC = { bg: 0x151515, accent: 0x00c9a7, purple: 0xcc52ff };
const TRACK = 0.3;                 // half the distance between the wheels

const COLORS = {
  red:   { hex: 0xff4d6a, emoji: '🟥' },
  green: { hex: 0x4ade80, emoji: '🟩' },
  blue:  { hex: 0x4da3ff, emoji: '🟦' },
  gold:  { hex: 0xffc107, emoji: '🟨' },
};

const ARROWS = { FL: '↖', F: '↑', FR: '↗', L: '↺', R: '↻', BL: '↙', B: '↓', BR: '↘' };
const NAMES = { FL: 'forward-left arc', F: 'forward', FR: 'forward-right arc', L: 'rotate left', R: 'rotate right', BL: 'back-left arc', B: 'back', BR: 'back-right arc' };

const KEYMAP = {
  q: 'FL', w: 'F', e: 'FR', a: 'L', s: 'B', d: 'R', z: 'BL', x: 'B', c: 'BR',
  7: 'FL', 8: 'F', 9: 'FR', 4: 'L', 6: 'R', 1: 'BL', 2: 'B', 3: 'BR',
  ArrowUp: 'F', ArrowDown: 'B', ArrowLeft: 'L', ArrowRight: 'R',
};

const $ = id => document.getElementById(id);
const rand = n => Math.floor(Math.random() * n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const key = (c, r) => `${c},${r}`;
const inside = (c, r) => c >= 0 && r >= 0 && c < N && r < N;
const toWorld = (c, r) => new THREE.Vector3(c - OFFSET, 0, r - OFFSET);
const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const leftOf = f => ({ x: f.y, y: -f.x });     // grid y points down the screen
const rightOf = f => ({ x: -f.y, y: f.x });
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// ── Scene ───────────────────────────────────────────────────────────────────
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(TC.bg);

const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);

scene.add(new THREE.HemisphereLight(0xdde8ff, 0x202030, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-4, 12, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
scene.add(sun);

function fit() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const half = N / 2 + 0.8;
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = Math.max(half / t, half / (t * camera.aspect));
  // Exactly overhead; perspective and shadows keep the 3D parts reading as 3D.
  camera.up.set(0, 0, -1);
  camera.position.set(0, dist, 0);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}
new ResizeObserver(fit).observe(stage);

// ── Board ───────────────────────────────────────────────────────────────────
const tileMats = [new THREE.MeshStandardMaterial({ color: 0x262a2d, roughness: .9 }),
                  new THREE.MeshStandardMaterial({ color: 0x2d3236, roughness: .9 })];
const tileGeo = new THREE.BoxGeometry(0.96, 0.12, 0.96);
for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
  const t = new THREE.Mesh(tileGeo, tileMats[(r + c) % 2]);
  t.position.copy(toWorld(c, r)).setY(-0.06);
  t.receiveShadow = true;
  scene.add(t);
}
const frame = new THREE.Mesh(
  new THREE.BoxGeometry(N + 0.5, 0.1, N + 0.5),
  new THREE.MeshStandardMaterial({ color: TC.purple, roughness: .5, metalness: .3, emissive: TC.purple, emissiveIntensity: .25 }));
frame.position.y = -0.17;
scene.add(frame);

const startPad = new THREE.Mesh(
  new THREE.CylinderGeometry(0.42, 0.42, 0.03, 40),
  new THREE.MeshStandardMaterial({ color: TC.accent, emissive: TC.accent, emissiveIntensity: .35, transparent: true, opacity: .55 }));
startPad.receiveShadow = true;
scene.add(startPad);

// ── Robot ───────────────────────────────────────────────────────────────────
// Faces local +z. Local +x is therefore the robot's left, so wheels[1] is the left wheel.
function buildRobot(ghost = false) {
  const g = new THREE.Group();
  // The ghost is the same body with no arms: it can only mark a spot, never shove a block.
  const ghostly = m => { if (ghost) Object.assign(m, { transparent: true, opacity: .38, depthWrite: false }); return m; };
  const white = ghostly(new THREE.MeshStandardMaterial({ color: ghost ? TC.accent : 0xe8ecef, roughness: .4, metalness: .1 }));
  const dark = ghostly(new THREE.MeshStandardMaterial({ color: ghost ? TC.accent : 0x1c1c1c, roughness: .8 }));
  const steel = new THREE.MeshStandardMaterial({ color: 0xffa726, roughness: .45, metalness: .35 });
  const glow = ghostly(new THREE.MeshStandardMaterial({ color: TC.accent, emissive: TC.accent, emissiveIntensity: 1.2 }));

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 0.6), white);
  body.position.y = 0.3;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), white);
  head.position.set(0, 0.45, 0.04);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.1), glow);
  visor.position.set(0, 0.5, 0.2);
  const caster = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), dark);
  caster.position.set(0, 0.06, -0.24);
  const aerial = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 6), dark);
  aerial.position.set(-0.1, 0.62, -0.05);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), glow);
  tip.position.set(-0.1, 0.73, -0.05);

  // Fixed pusher arms: two rails and a cross bar. Tips sit 0.77 ahead of the
  // centre, so a block one cell ahead is exactly in contact.
  const arms = [];
  if (!ghost) {
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.5), steel);
      rail.position.set(side * 0.19, 0.2, 0.52);
      arms.push(rail);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.05), steel);
    bar.position.set(0, 0.2, 0.745);
    arms.push(bar);
  }

  [body, head, visor, caster, aerial, tip, ...arms].forEach(m => { m.castShadow = !ghost; g.add(m); });

  const wheels = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * TRACK, 0.17, 0.02);
    const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 20), dark);
    tyre.rotation.z = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.115, 8), glow);
    hub.rotation.z = Math.PI / 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.2), white);  // makes the spin visible from above
    spoke.position.x = side * 0.04;
    tyre.castShadow = true;
    pivot.add(tyre, hub, spoke);
    g.add(pivot);
    wheels.push(pivot);
  }
  return { group: g, wheels };
}

const robot = buildRobot();
scene.add(robot.group);

const ghostBot = buildRobot(true);
ghostBot.group.visible = false;
scene.add(ghostBot.group);

// ── Task ────────────────────────────────────────────────────────────────────
const DIRS = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];

function reachable(from, blocked) {
  const seen = new Set([key(from.c, from.r)]);
  const q = [from];
  while (q.length) {
    const { c, r } = q.shift();
    for (const d of DIRS) {
      const nc = c + d.x, nr = r + d.y, k = key(nc, nr);
      if (!inside(nc, nr) || seen.has(k) || blocked.has(k)) continue;
      seen.add(k);
      q.push({ c: nc, r: nr });
    }
  }
  return seen;
}

/**
 * Every block is built backwards from its pad: one or two straight legs of
 * pushes, so each task is solvable by construction. Cells used by a block's
 * path (and the spot the robot has to stand on to push) are never shared.
 */
function makeTask() {
  for (;;) {
    const used = new Set();
    const names = shuffle(Object.keys(COLORS));
    const count = 2 + rand(2);
    const blocks = [];
    const standCells = [];
    const corners = [];

    for (let i = 0; i < count; i++) {
      let placed = null;
      for (let tries = 0; tries < 80 && !placed; tries++) {
        const pad = { c: rand(N), r: rand(N) };
        const p1 = DIRS[rand(4)];
        const l1 = 1 + rand(3);
        const twoLegs = Math.random() < 0.55;
        const corner = { c: pad.c - p1.x * l1, r: pad.r - p1.y * l1 };
        let start = corner, p2 = null, stands = [];
        if (twoLegs) {
          const perp = DIRS.filter(d => d.x * p1.x + d.y * p1.y === 0);
          p2 = perp[rand(2)];
          const l2 = 1 + rand(2);
          start = { c: corner.c - p2.x * l2, r: corner.r - p2.y * l2 };
          stands.push({ c: start.c - p2.x, r: start.r - p2.y });
        }
        stands.push({ c: corner.c - p1.x, r: corner.r - p1.y });

        const cells = [pad];
        for (let s = 1; s <= l1; s++) cells.push({ c: pad.c - p1.x * s, r: pad.r - p1.y * s });
        if (p2) for (let s = 1; s <= Math.abs(start.c - corner.c) + Math.abs(start.r - corner.r); s++) cells.push({ c: corner.c - p2.x * s, r: corner.r - p2.y * s });
        const all = [...cells, ...stands];
        if (!all.every(p => inside(p.c, p.r) && !used.has(key(p.c, p.r)))) continue;
        all.forEach(p => used.add(key(p.c, p.r)));
        placed = { color: names[i], pad, start, corner, stands };
      }
      if (!placed) break;
      blocks.push(placed);
      standCells.push(...placed.stands);
      corners.push(placed.corner);
    }
    if (blocks.length < count) continue;

    const free = shuffle(Array.from({ length: N * N }, (_, i) => ({ c: i % N, r: Math.floor(i / N) })).filter(p => !used.has(key(p.c, p.r))));
    const rocks = free.splice(0, 3 + rand(4));
    const home = free.pop();
    if (!home) continue;

    const blocked = new Set([...rocks, ...blocks.map(b => b.start), ...corners].map(p => key(p.c, p.r)));
    const seen = reachable(home, blocked);
    if (standCells.every(p => seen.has(key(p.c, p.r)))) return { home, blocks, rocks };
  }
}

// ── Game state ──────────────────────────────────────────────────────────────
let task = null;
let objects = [];                  // meshes owned by the current task
let bot = null;                    // { c, r, f:{x,y}, yaw }
let program = [];
let running = false;
let ghostOn = false;
let ghostBad = -1;                 // first step the ghost cannot take (edge or rock)
const ghostTarget = { pos: new THREE.Vector3(), yaw: Math.PI };

function disposeObjects() {
  for (const o of objects) scene.remove(o);
  objects = [];
}

function buildTask(t) {
  disposeObjects();
  task = t;
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6b7178, roughness: .95, flatShading: true });
  for (const rock of t.rocks) {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), rockMat);
    m.position.copy(toWorld(rock.c, rock.r)).setY(0.25);
    m.rotation.set(Math.random(), Math.random() * 6, Math.random());
    m.scale.y = 0.85 + Math.random() * 0.5;
    m.castShadow = m.receiveShadow = true;
    scene.add(m); objects.push(m);
  }
  for (const b of t.blocks) {
    const hex = COLORS[b.color].hex;
    const padMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.03, 0.86),
      new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: .35, transparent: true, opacity: .55 }));
    padMesh.position.copy(toWorld(b.pad.c, b.pad.r)).setY(0.02);
    padMesh.receiveShadow = true;
    const hole = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.035, 0.62), new THREE.MeshStandardMaterial({ color: 0x15181a }));
    hole.position.copy(padMesh.position).setY(0.025);
    scene.add(padMesh, hole); objects.push(padMesh, hole);

    b.mat = new THREE.MeshStandardMaterial({ color: hex, roughness: .35, metalness: .1, emissive: hex, emissiveIntensity: 0 });
    b.mesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), b.mat);
    b.mesh.castShadow = true;
    b.yawJitter = Math.random() * 0.6 - 0.3;
    scene.add(b.mesh); objects.push(b.mesh);
  }
  startPad.position.copy(toWorld(t.home.c, t.home.r)).setY(0.015);
  program = [];
  resetState();
}

/** Back to the start: robot home, blocks where they began. The program is untouched. */
function resetState() {
  for (const b of task.blocks) {
    b.c = b.start.c; b.r = b.start.r;
    b.mesh.position.copy(toWorld(b.c, b.r)).setY(0.25);
    b.mesh.rotation.y = b.yawJitter;
  }
  bot = { c: task.home.c, r: task.home.r, f: { x: 0, y: -1 }, yaw: Math.PI };
  robot.group.position.copy(toWorld(bot.c, bot.r));
  robot.group.rotation.y = bot.yaw;
  refresh();
  syncGhost();
  renderProgram();
  setMsg(program.length ? 'Ready. Press SEND to run the program again.' : 'Build a program with the remote, then press SEND.');
}

const rockAt = (c, r) => task.rocks.some(p => p.c === c && p.r === r);
const blockAt = (c, r) => task.blocks.find(b => b.c === c && b.r === r);
const placed = b => b.c === b.pad.c && b.r === b.pad.r;
const solved = () => task.blocks.every(placed);

function refresh() {
  for (const b of task.blocks) b.mat.emissiveIntensity = placed(b) ? 0.7 : 0;
  const n = task.blocks.filter(placed).length;
  $('goal').innerHTML = `Push each block onto its pad ${task.blocks.map(b => COLORS[b.color].emoji).join(' ')} · <b>${n}/${task.blocks.length}</b>`;
}

// ── UI ──────────────────────────────────────────────────────────────────────
function setMsg(text, cls = '') { const m = $('msg'); m.textContent = text; m.className = cls; }

function renderProgram(active = -1, bad = -1) {
  if (bad < 0 && ghostOn && !running) bad = ghostBad;
  const box = $('seq');
  box.replaceChildren();
  if (!program.length) {
    const e = document.createElement('span');
    e.className = 'empty';
    e.textContent = 'Press the remote to add steps…';
    box.append(e);
  }
  program.forEach((cmd, i) => {
    const s = document.createElement('span');
    s.className = 'step' + (i === active ? ' now' : '') + (i === bad ? ' bad' : '') + (i < active ? ' done' : '');
    s.textContent = ARROWS[cmd];
    s.title = `${i + 1}. ${NAMES[cmd]}`;
    box.append(s);
    if (i === active || i === bad) s.scrollIntoView({ block: 'nearest' });
  });
  $('count').textContent = program.length ? `· ${program.length}` : '';
  lock(running);
}

function lock(on) {
  document.querySelectorAll('#dpad [data-cmd], .act').forEach(b => { b.disabled = on; });
  if (!on) { $('send').disabled = !program.length; $('remove').disabled = !program.length; $('clear').disabled = !program.length; }
}

function edit(fn, sound) {
  if (running || !task) return;
  fn();
  sound?.();
  syncGhost();
  renderProgram();
  setMsg(program.length ? '' : 'Build a program with the remote, then press SEND.');
  if (ghostOn && ghostBad >= 0) setMsg(`The ghost stops at step ${ghostBad + 1}: it would leave the board or hit a rock.`, 'bad');
}

/**
 * Ghost mode: replay the program as pure kinematics — no arms, so blocks are
 * ignored — and let the ghost glide straight to where it ends up.
 */
function syncGhost() {
  ghostBot.group.visible = ghostOn;
  if (!ghostOn || !task) return;
  let pose = { c: task.home.c, r: task.home.r, f: { x: 0, y: -1 }, yaw: Math.PI };
  ghostBad = -1;
  for (let i = 0; i < program.length; i++) {
    const { dest, next } = advance(pose, program[i]);
    if (!inside(dest.c, dest.r) || rockAt(dest.c, dest.r)) { ghostBad = i; break; }
    pose = next;
  }
  ghostTarget.pos.copy(toWorld(pose.c, pose.r));
  ghostTarget.yaw = pose.yaw;
}

// ── Motion ──────────────────────────────────────────────────────────────────
function tween(ms, fn) {
  return new Promise(resolve => {
    const t0 = performance.now();
    (function frame(now) {
      const t = Math.min(1, (now - t0) / ms);
      fn(t);
      t < 1 ? requestAnimationFrame(frame) : resolve();
    })(t0);
  });
}

/** Spin wheels by travelled distance; positive is forward for that wheel. */
function spin(left, right) {
  robot.wheels[1].rotation.x += left / 0.17;
  robot.wheels[0].rotation.x += right / 0.17;
}

/** Pure kinematics: where one command leads from pose `s` ({c, r, f, yaw}). */
function advance(s, cmd) {
  const f = s.f;
  if (cmd === 'F' || cmd === 'B') {
    const k = cmd === 'F' ? 1 : -1;
    const dest = { c: s.c + f.x * k, r: s.r + f.y * k };
    return { dest, next: { ...dest, f, yaw: s.yaw } };
  }
  if (cmd === 'L' || cmd === 'R') {
    const sgn = cmd === 'L' ? 1 : -1;                    // +yaw turns left seen from above
    return { dest: { c: s.c, r: s.r }, next: { c: s.c, r: s.r, f: sgn > 0 ? leftOf(f) : rightOf(f), yaw: s.yaw + sgn * Math.PI / 2 } };
  }
  // Arc: rigid quarter turn about the centre one cell to the side.
  const fw = cmd[0] === 'F' ? 1 : -1;
  const sideLeft = cmd[1] === 'L';
  const side = sideLeft ? leftOf(f) : rightOf(f);
  const delta = (sideLeft ? 1 : -1) * fw * Math.PI / 2;
  const dest = { c: s.c + f.x * fw + side.x, r: s.r + f.y * fw + side.y };
  return { dest, next: { ...dest, f: delta > 0 ? leftOf(f) : rightOf(f), yaw: s.yaw + delta } };
}

/**
 * Describe one command as a motion the robot can play back and forth.
 * apply(u) places the robot at progress u in [0,1]; the end state is `next`.
 */
function plan(cmd) {
  const f = bot.f;
  const p0 = toWorld(bot.c, bot.r);
  const yaw0 = bot.yaw;
  const { dest, next } = advance(bot, cmd);
  const base = { cmd, f, dest, next };

  if (cmd === 'F' || cmd === 'B') {
    const s = cmd === 'F' ? 1 : -1;
    const dir = new THREE.Vector3(f.x, 0, f.y);
    return {
      ...base, kind: 'line',
      apply: u => { robot.group.position.copy(p0).addScaledVector(dir, s * u); },
      wheels: du => [s * du, s * du],
      ms: 420,
    };
  }

  if (cmd === 'L' || cmd === 'R') {
    const sgn = cmd === 'L' ? 1 : -1;
    return {
      ...base, kind: 'spin',
      apply: u => { robot.group.rotation.y = yaw0 + sgn * u * Math.PI / 2; },
      wheels: du => [-sgn * du * TRACK * Math.PI / 2, sgn * du * TRACK * Math.PI / 2],
      ms: 380,
    };
  }

  const fw = cmd[0] === 'F' ? 1 : -1;
  const sideLeft = cmd[1] === 'L';
  const side = sideLeft ? leftOf(f) : rightOf(f);
  const delta = next.yaw - yaw0;
  const centre = p0.clone().add(new THREE.Vector3(side.x, 0, side.y));
  const rel = p0.clone().sub(centre);
  return {
    ...base, kind: 'arc',
    apply: u => {
      robot.group.position.copy(centre).add(rel.clone().applyAxisAngle(Y_AXIS, delta * u));
      robot.group.rotation.y = yaw0 + delta * u;
    },
    // the wheel nearest the centre travels the shorter arc
    wheels: du => {
      const a = Math.abs(delta) * du;
      const k = sideLeft ? 1 : -1;
      return [fw * a * (1 - k * TRACK), fw * a * (1 + k * TRACK)];
    },
    ms: 700,
  };
}

/** Play the motion from progress `from` to `to`, optionally dragging a block along. */
async function play(m, from, to, pushed) {
  let last = from;
  const f = m.f;
  await tween(m.ms * Math.abs(to - from) + 40, t => {
    const u = from + (to - from) * ease(t);
    m.apply(u);
    const [l, r] = m.wheels(u - last);
    spin(l, r);
    last = u;
    if (pushed) pushed.mesh.position.copy(toWorld(pushed.c, pushed.r)).add(new THREE.Vector3(f.x * u, 0.25, f.y * u));
  });
}

function check(m) {
  const { c, r } = m.dest;
  if (!inside(c, r)) return { bump: 'That is the edge of the board.' };
  if (rockAt(c, r)) return { bump: 'A rock is in the way.' };
  const b = blockAt(c, r);
  if (!b) return {};
  if (m.cmd !== 'F') return { bump: 'The arms cannot push sideways or backwards — only drive forward into a block.' };
  const nc = c + m.f.x, nr = r + m.f.y;
  if (!inside(nc, nr)) return { bump: 'The block is against the edge.' };
  if (rockAt(nc, nr) || blockAt(nc, nr)) return { bump: 'The block is stuck against something.' };
  return { push: b };
}

async function celebrate() {
  const g = robot.group;
  const y0 = g.rotation.y;
  await tween(900, t => {
    g.rotation.y = y0 + ease(t) * Math.PI * 4;
    g.position.y = Math.sin(t * Math.PI) * 0.5;
  });
  g.position.y = 0;
  g.rotation.y = y0;
}

async function run() {
  if (running || !program.length) return;
  running = true;
  lock(true);
  resetState();
  Sfx.send();
  await new Promise(r => setTimeout(r, 200));

  let bad = -1, why = '';
  for (let i = 0; i < program.length; i++) {
    renderProgram(i);
    const m = plan(program[i]);
    const res = check(m);
    Sfx.move(program[i]);

    if (res.bump) {
      // lunge a little, then back off; the program stops here
      Sfx.bump();
      await play(m, 0, m.kind === 'spin' ? 0 : 0.3, null);
      await play(m, m.kind === 'spin' ? 0 : 0.3, 0, null);
      bad = i; why = res.bump;
      break;
    }

    if (res.push) Sfx.push();
    await play(m, 0, 1, res.push);
    bot = m.next;
    robot.group.rotation.y = bot.yaw;
    if (res.push) {
      res.push.c += m.f.x; res.push.r += m.f.y;
      refresh();
      if (placed(res.push)) Sfx.place();
    }
  }

  running = false;
  if (bad >= 0) {
    renderProgram(-1, bad);
    setMsg(`Bonk on step ${bad + 1}. ${why} Program stopped.`, 'bad');
  } else {
    renderProgram();
    if (solved()) {
      setMsg('Task complete! 🎉 Edit the program to make it shorter, or roll a new task.', 'win');
      lock(false);
      Sfx.win();
      await celebrate();
      return;
    }
    const n = task.blocks.filter(placed).length;
    setMsg(`${n}/${task.blocks.length} blocks on their pads. Edit the program and press SEND again.`);
  }
  lock(false);
}

// ── Wiring ──────────────────────────────────────────────────────────────────
const add = cmd => edit(() => program.push(cmd), () => { Sfx.key(cmd); if (ghostOn) Sfx.ghostMove(); });
const undo = () => edit(() => program.pop(), Sfx.undo);
document.querySelectorAll('#dpad [data-cmd]').forEach(b => b.addEventListener('click', () => add(b.dataset.cmd)));
$('remove').addEventListener('click', undo);
$('clear').addEventListener('click', () => edit(() => { program = []; }, Sfx.undo));
$('ghost').addEventListener('click', () => {
  ghostOn = !ghostOn;
  $('ghost').setAttribute('aria-pressed', ghostOn);
  if (ghostOn) {   // appear at the start, then glide to the end of the program
    ghostBot.group.position.copy(toWorld(task.home.c, task.home.r));
    ghostBot.group.rotation.y = Math.PI;
  }
  Sfx.ghost(ghostOn);
  syncGhost();
  renderProgram();
});
$('sound').addEventListener('click', () => {
  Sfx.setMuted(!Sfx.muted);
  $('sound').setAttribute('aria-pressed', !Sfx.muted);
  $('sound').textContent = Sfx.muted ? '🔇 Sound' : '🔊 Sound';
});
$('sound').setAttribute('aria-pressed', !Sfx.muted);
$('sound').textContent = Sfx.muted ? '🔇 Sound' : '🔊 Sound';
$('send').addEventListener('click', run);
$('reset').addEventListener('click', () => { if (!running) resetState(); });
$('new').addEventListener('click', () => { if (!running) buildTask(makeTask()); });

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || running) return;
  const cmd = KEYMAP[e.key] || KEYMAP[e.key.toLowerCase()];
  if (cmd) { e.preventDefault(); add(cmd); }
  else if (e.key === 'Backspace') { e.preventDefault(); undo(); }
  else if (e.key === 'Enter') { e.preventDefault(); run(); }
  else if (e.key === 'Escape') edit(() => { program = []; }, Sfx.undo);
  else if (e.key === 'g' || e.key === 'G') $('ghost').click();
});

// ── Loop ────────────────────────────────────────────────────────────────────
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (ghostOn) {
    const k = 1 - Math.exp(-dt * 16);
    const g = ghostBot.group;
    g.position.lerp(ghostTarget.pos, k);
    g.rotation.y += (ghostTarget.yaw - g.rotation.y) * k;
    g.position.y = 0.04 + Math.sin(clock.elapsedTime * 3) * 0.03;   // hover
  }
  startPad.material.emissiveIntensity = 0.3 + Math.sin(clock.elapsedTime * 3) * 0.12;
  renderer.render(scene, camera);
});

fit();
buildTask(makeTask());
