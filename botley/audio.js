/**
 * Botley sound: tiny WebAudio bip-boops, no samples. The context is created
 * lazily on the first call because browsers only allow it after a user gesture.
 */

const MUTE_KEY = 'botley:mute';
let ctx = null;
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* storage blocked: sound stays on */ }

// One pitch per remote command so a program sounds like a little tune.
const PITCH = { F: 880, B: 440, L: 587, R: 740, FL: 698, FR: 988, BL: 392, BR: 523 };

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, { type = 'square', vol = 0.06, at = 0, to = freq } = {}) {
  if (muted) return;
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + at;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export const Sfx = {
  get muted() { return muted; },
  setMuted(v) {
    muted = v;
    try { localStorage.setItem(MUTE_KEY, v ? '1' : '0'); } catch { /* ignore */ }
    if (!v) tone(660, 0.08);
  },
  key(cmd) { tone(PITCH[cmd] || 600, 0.07, { type: 'square', vol: 0.05 }); },
  undo() { tone(300, 0.09, { type: 'triangle', vol: 0.07, to: 180 }); },
  send() { [523, 659, 784].forEach((f, i) => tone(f, 0.08, { at: i * 0.07 })); },
  // while the robot moves: a short bip-boop per step, shaped by the motion
  move(cmd) {
    const base = PITCH[cmd] || 600;
    if (cmd === 'L' || cmd === 'R') tone(base, 0.28, { type: 'sawtooth', vol: 0.035, to: base * (cmd === 'L' ? 1.5 : 0.66) });
    else if (cmd.length === 2) tone(base * 0.7, 0.55, { type: 'sine', vol: 0.09, to: base * 1.1 });
    else { tone(base * 0.5, 0.09, { type: 'triangle', vol: 0.1 }); tone(base * 0.75, 0.12, { type: 'triangle', vol: 0.1, at: 0.11 }); }
  },
  push() { tone(110, 0.25, { type: 'sawtooth', vol: 0.07, to: 80 }); },
  bump() { tone(180, 0.18, { type: 'sawtooth', vol: 0.08, to: 70 }); tone(120, 0.22, { type: 'square', vol: 0.06, at: 0.12, to: 60 }); },
  place() { tone(1175, 0.07, { vol: 0.05 }); tone(1568, 0.12, { vol: 0.05, at: 0.07 }); },
  win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.12, { at: i * 0.1, type: 'triangle', vol: 0.08 })); },
  ghost(on) { tone(on ? 500 : 800, 0.1, { type: 'sine', vol: 0.08, to: on ? 1000 : 400 }); },
  ghostMove() { tone(1400, 0.05, { type: 'sine', vol: 0.025, to: 1800 }); },
};
