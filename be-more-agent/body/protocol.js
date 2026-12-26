/**
 * Normalized RX -> MCU Channel Protocol & MCU -> Face Telemetry Schema.
 *
 * Betaflight-style mental model:
 * - The browser app (face + AI brain) acts like an RC transmitter / RX link.
 * - It NEVER sends raw servo angles, GPIO pins, or mechanical geometry.
 * - Instead, it emits normalized, hardware-agnostic channels in [-1.0, 1.0]
 *   plus high-level semantic metadata (emotion, trick, durationMs).
 * - The body MCU (ESP32 in hardware, or MockBodyAdapter + BodyMixer in browser)
 *   interprets those channels through its configurable mixer & I/O layer.
 */

export const PROTOCOL_VERSION = 1;

export const AXIS_CHANNELS = Object.freeze([
  'headPan',       // -1.0 (full left)  ..  0.0 (center)  .. +1.0 (full right)
  'headTilt',      // -1.0 (look down)  ..  0.0 (level)   .. +1.0 (look up)
  'headRoll',      // -1.0 (tilt left)  ..  0.0 (level)   .. +1.0 (tilt right)
  'leftArm',       // -1.0 (down/rest)  ..  0.0 (neutral) .. +1.0 (raised/wave)
  'rightArm',      // -1.0 (down/rest)  ..  0.0 (neutral) .. +1.0 (raised/wave)
  'bodyBounce',    // -1.0 (crouch)     ..  0.0 (neutral) .. +1.0 (hop/stretch)
  'bodySpin',      // -1.0 (yaw left)   ..  0.0 (forward) .. +1.0 (yaw right)
  'ledIntensity',  //  0.0 (dim/off)    ..  1.0 (full brightness)
]);

export const DEFAULT_AXES = Object.freeze({
  headPan: 0,
  headTilt: 0,
  headRoll: 0,
  leftArm: -0.25,
  rightArm: -0.25,
  bodyBounce: 0,
  bodySpin: 0,
  ledIntensity: 0.65,
});

export const TELEMETRY_TYPES = Object.freeze({
  TOUCH: 'touch',
  IMU: 'imu',
  BUTTON: 'button',
  BATTERY: 'battery',
  LINK: 'link',
});

/**
 * Clamp a numeric value to [min, max], returning fallback if non-finite.
 */
export function clampAxis(value, min = -1, max = 1, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

/**
 * Build a validated, immutable normalized channel frame ready for any BodyAdapter.
 */
export function createChannelFrame(partial = {}, seq = 0) {
  const axes = {
    headPan:      round3(clampAxis(partial.headPan      ?? DEFAULT_AXES.headPan, -1, 1)),
    headTilt:     round3(clampAxis(partial.headTilt     ?? DEFAULT_AXES.headTilt, -1, 1)),
    headRoll:     round3(clampAxis(partial.headRoll     ?? DEFAULT_AXES.headRoll, -1, 1)),
    leftArm:      round3(clampAxis(partial.leftArm      ?? DEFAULT_AXES.leftArm, -1, 1)),
    rightArm:     round3(clampAxis(partial.rightArm     ?? DEFAULT_AXES.rightArm, -1, 1)),
    bodyBounce:   round3(clampAxis(partial.bodyBounce   ?? DEFAULT_AXES.bodyBounce, -1, 1)),
    bodySpin:     round3(clampAxis(partial.bodySpin     ?? DEFAULT_AXES.bodySpin, -1, 1)),
    ledIntensity: round3(clampAxis(partial.ledIntensity ?? DEFAULT_AXES.ledIntensity, 0, 1, 0.5)),
  };

  return Object.freeze({
    v: PROTOCOL_VERSION,
    seq,
    ts: partial.ts ?? Date.now(),
    source: partial.source || 'agent',
    emotion: String(partial.emotion || 'idle'),
    trick: partial.trick ? String(partial.trick) : null,
    durationMs: Math.max(40, Math.min(5000, Math.round(Number(partial.durationMs) || 320))),
    channels: Object.freeze(axes),
  });
}

/**
 * Serialize a ChannelFrame into a compact newline-delimited wire packet suitable
 * for Web Serial UART or BLE GATT Nordic UART / custom RX characteristic.
 *
 * Compact wire keys keep MTU usage well below 247 bytes (even BLE 5 single-packet):
 *   hp=headPan, ht=headTilt, hr=headRoll, la=leftArm, ra=rightArm,
 *   bb=bodyBounce, bs=bodySpin, led=ledIntensity, em=emotion, tr=trick, dur=durationMs
 */
export function encodeRxPacket(frame) {
  const ch = frame.channels || DEFAULT_AXES;
  const payload = {
    v: frame.v ?? PROTOCOL_VERSION,
    seq: frame.seq ?? 0,
    ch: {
      hp: round3(ch.headPan),
      ht: round3(ch.headTilt),
      hr: round3(ch.headRoll),
      la: round3(ch.leftArm),
      ra: round3(ch.rightArm),
      bb: round3(ch.bodyBounce),
      bs: round3(ch.bodySpin),
      led: round3(ch.ledIntensity),
    },
    em: frame.emotion || 'idle',
    dur: frame.durationMs ?? 320,
  };
  if (frame.trick) payload.tr = frame.trick;

  const wire = JSON.stringify(payload) + '\n';
  return {
    seq: payload.seq,
    ts: frame.ts ?? Date.now(),
    source: frame.source || 'agent',
    payload,
    wire,
    bytes: wire.length,
  };
}

/**
 * Decode an incoming telemetry object or newline-delimited JSON string from
 * the MCU (or MockBodyAdapter) into a normalized TelemetryEvent.
 */
export function decodeTelemetryPacket(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || !obj.type) return null;

  return Object.freeze({
    type: String(obj.type),
    zone: obj.zone ? String(obj.zone) : null,
    gesture: obj.gesture ? String(obj.gesture) : null,
    buttonId: obj.buttonId ? String(obj.buttonId) : null,
    intensity: obj.intensity !== undefined ? clampAxis(obj.intensity, 0, 1, 1) : 1,
    batteryPct: obj.batteryPct !== undefined ? Math.round(clampAxis(obj.batteryPct, 0, 100, 100)) : null,
    imu: obj.imu && typeof obj.imu === 'object' ? Object.freeze({
      ax: Number(obj.imu.ax) || 0,
      ay: Number(obj.imu.ay) || 0,
      az: Number(obj.imu.az) || 1,
    }) : null,
    label: obj.label ? String(obj.label) : null,
    source: obj.source ? String(obj.source) : 'mcu',
    ts: obj.ts ?? Date.now(),
  });
}

/**
 * Semantic mapping from BeMoreAgent's face/pet state into normalized body channels.
 * Keeps all mechanical details out of BeMoreAgent while giving every state,
 * eye expression, trick, and speech pulse expressive body language.
 */
export function mapAgentStateToChannels({
  state = 'idle',
  eyeMovement = null,
  trickAnim = null,
  sleeping = false,
  volume = 0,
  hungry = false,
  phase = 0,
} = {}) {
  // Start with gentle neutral pose
  let headPan = 0;
  let headTilt = 0;
  let headRoll = 0;
  let leftArm = -0.25;
  let rightArm = -0.25;
  let bodyBounce = 0;
  let bodySpin = 0;
  let ledIntensity = 0.65;
  let emotion = state;
  let trick = null;
  let durationMs = 340;

  if (sleeping) {
    return {
      headPan: 0,
      headTilt: -0.65,
      headRoll: 0.18,
      leftArm: -0.85,
      rightArm: -0.85,
      bodyBounce: -0.35 + Math.sin(phase * 0.7) * 0.08,
      bodySpin: 0,
      ledIntensity: 0.22 + (Math.sin(phase * 0.7) * 0.5 + 0.5) * 0.18,
      emotion: 'sleeping',
      trick: trickAnim === 'trick-sleep' ? 'sleep' : null,
      durationMs: 700,
    };
  }

  // Base pose from agent FSM state
  switch (state) {
    case 'listening':
      headTilt = 0.22;
      headRoll = 0.22;
      leftArm = 0.1;
      rightArm = 0.1;
      bodyBounce = 0.12;
      ledIntensity = 0.95;
      durationMs = 260;
      break;
    case 'thinking':
      headPan = Math.sin(phase * 1.4) * 0.45;
      headTilt = 0.35;
      headRoll = -0.25;
      leftArm = 0.45;
      rightArm = -0.35;
      ledIntensity = 0.75;
      durationMs = 300;
      break;
    case 'speaking': {
      const v = clampAxis(volume, 0, 1, 0.4);
      headPan = Math.sin(phase * 2.1) * 0.18;
      headTilt = 0.08 + v * 0.28;
      headRoll = Math.sin(phase * 1.6) * 0.16;
      leftArm = 0.15 + v * 0.65;
      rightArm = 0.15 + Math.cos(phase * 2.5) * 0.3 + v * 0.4;
      bodyBounce = v * 0.3;
      ledIntensity = 0.7 + v * 0.3;
      durationMs = 130;
      break;
    }
    case 'loading':
      headTilt = -0.15;
      headPan = Math.sin(phase * 1.1) * 0.3;
      leftArm = -0.45;
      rightArm = -0.45;
      ledIntensity = 0.35 + (Math.sin(phase * 2) * 0.5 + 0.5) * 0.5;
      durationMs = 400;
      break;
    case 'error':
      headTilt = -0.35;
      headRoll = -0.35;
      leftArm = -0.7;
      rightArm = -0.7;
      bodyBounce = -0.25;
      ledIntensity = 1.0;
      durationMs = 240;
      break;
    case 'idle':
    default:
      headPan = Math.sin(phase * 0.35) * 0.14;
      headTilt = (hungry ? -0.25 : 0.04) + Math.sin(phase * 0.6) * 0.06;
      headRoll = Math.sin(phase * 0.45) * 0.06;
      leftArm = -0.25 + Math.sin(phase * 0.6) * 0.06;
      rightArm = -0.25 - Math.sin(phase * 0.6) * 0.06;
      bodyBounce = Math.sin(phase * 0.9) * 0.05;
      ledIntensity = hungry ? 0.45 : 0.65;
      emotion = hungry ? 'hungry' : 'idle';
      durationMs = 480;
      break;
  }

  // Layer expressive eye movement poses on top
  if (eyeMovement) {
    emotion = eyeMovement;
    durationMs = 280;
    switch (eyeMovement) {
      case 'look-left':
        headPan = -0.82;
        headRoll = -0.15;
        break;
      case 'look-right':
        headPan = 0.82;
        headRoll = 0.15;
        break;
      case 'look-up':
        headTilt = 0.78;
        leftArm = 0.15;
        rightArm = 0.15;
        break;
      case 'look-down':
        headTilt = -0.72;
        leftArm = -0.65;
        rightArm = -0.65;
        break;
      case 'rolling':
        headPan = Math.cos(phase * 2.5) * 0.5;
        headTilt = Math.sin(phase * 2.5) * 0.45;
        headRoll = Math.sin(phase * 2.5) * 0.25;
        break;
      case 'wink-left':
        headPan = -0.25;
        headRoll = 0.32;
        rightArm = 0.75;
        break;
      case 'wink-right':
        headPan = 0.25;
        headRoll = -0.32;
        leftArm = 0.75;
        break;
      case 'squint':
        headTilt = -0.15;
        headPan = 0.15;
        leftArm = -0.4;
        rightArm = -0.4;
        break;
      case 'wide':
        headTilt = 0.32;
        leftArm = 0.88;
        rightArm = 0.88;
        bodyBounce = 0.5;
        ledIntensity = 1.0;
        break;
      case 'hearts':
      case 'love':
        headTilt = 0.25;
        headRoll = 0.28;
        leftArm = 0.82;
        rightArm = 0.82;
        bodyBounce = 0.35;
        ledIntensity = 1.0;
        break;
      case 'stars':
        headTilt = 0.35;
        leftArm = 0.95;
        rightArm = 0.95;
        bodyBounce = 0.55;
        ledIntensity = 1.0;
        break;
      case 'dizzy':
        headPan = Math.sin(phase * 5) * 0.7;
        headRoll = Math.cos(phase * 5) * 0.65;
        leftArm = 0.35;
        rightArm = -0.35;
        bodySpin = Math.sin(phase * 3) * 0.4;
        break;
      case 'happy':
        headTilt = 0.18;
        headRoll = 0.15;
        leftArm = 0.62;
        rightArm = 0.62;
        bodyBounce = 0.3;
        ledIntensity = 0.9;
        break;
      default:
        break;
    }
  }

  // Layer trick gestures on top
  if (trickAnim) {
    const cleanTrick = trickAnim.replace(/^trick-/, '');
    trick = cleanTrick;
    durationMs = 220;
    if (cleanTrick === 'flip') {
      leftArm = 1.0;
      rightArm = 1.0;
      bodyBounce = 0.95;
      headTilt = 0.5;
      ledIntensity = 1.0;
    } else if (cleanTrick === 'spin') {
      leftArm = 0.75;
      rightArm = 0.75;
      bodySpin = 1.0;
      bodyBounce = 0.35;
      ledIntensity = 1.0;
    } else if (cleanTrick === 'bounce') {
      leftArm = 0.85;
      rightArm = 0.85;
      bodyBounce = 0.85;
      ledIntensity = 0.95;
    } else if (cleanTrick === 'wiggle') {
      headRoll = 0.6;
      leftArm = 0.7;
      rightArm = -0.4;
      bodySpin = 0.45;
      ledIntensity = 0.95;
    }
  }

  return {
    headPan,
    headTilt,
    headRoll,
    leftArm,
    rightArm,
    bodyBounce,
    bodySpin,
    ledIntensity,
    emotion,
    trick,
    durationMs,
  };
}
