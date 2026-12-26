/**
 * Configurable I/O & Mixer Layer (MCU-side mental model).
 *
 * Inspired by Betaflight's mixer & servo configuration:
 * - Maps normalized RX input channels ([-1, 1] or [0, 1]) to named physical outputs.
 * - Supports weighted multi-channel mixing (e.g. neck roll coupling or differential arms),
 *   inversions, trims, deadband, physical degree/PWM µs limits, and easing/slew curves.
 * - Decouples physical pinout, servo mounting orientation, and mechanical travel limits
 *   completely from the face/AI state machine.
 */

import { clampAxis, DEFAULT_AXES } from './protocol.js';

export const EASING_CURVES = Object.freeze([
  'linear',
  'easeOutCubic',
  'easeInOutQuad',
  'expo',
  'spring',
]);

/**
 * Default ESP32-ready actuator & mixer profile.
 * Each entry models one physical output channel on the future body MCU.
 */
export function createDefaultMixerConfig() {
  return [
    {
      id: 'servo_neck_yaw',
      label: 'Neck Yaw',
      pin: 'GPIO12 / PWM0',
      unit: 'deg',
      inputs: [{ channel: 'headPan', weight: 1.0 }],
      invert: false,
      trim: 0,
      deadband: 0.01,
      minPhysical: -55,
      maxPhysical: 55,
      minUs: 1050,
      maxUs: 1950,
      easing: 'easeOutCubic',
      expo: 0.25,
      slewRate: 4.5,
      enabled: true,
    },
    {
      id: 'servo_neck_pitch',
      label: 'Neck Pitch',
      pin: 'GPIO13 / PWM1',
      unit: 'deg',
      inputs: [{ channel: 'headTilt', weight: 1.0 }],
      invert: false,
      trim: 0,
      deadband: 0.01,
      minPhysical: -35,
      maxPhysical: 40,
      minUs: 1100,
      maxUs: 1900,
      easing: 'easeOutCubic',
      expo: 0.2,
      slewRate: 4.2,
      enabled: true,
    },
    {
      id: 'servo_neck_roll',
      label: 'Neck Roll',
      pin: 'GPIO14 / PWM2',
      unit: 'deg',
      inputs: [
        { channel: 'headRoll', weight: 1.0 },
        { channel: 'headPan', weight: 0.12 },
      ],
      invert: false,
      trim: 0,
      deadband: 0.01,
      minPhysical: -28,
      maxPhysical: 28,
      minUs: 1150,
      maxUs: 1850,
      easing: 'spring',
      expo: 0.15,
      slewRate: 5.0,
      enabled: true,
    },
    {
      id: 'servo_arm_l',
      label: 'Left Arm',
      pin: 'GPIO25 / PWM3',
      unit: 'deg',
      inputs: [
        { channel: 'leftArm', weight: 1.0 },
        { channel: 'bodyBounce', weight: 0.15 },
      ],
      invert: false,
      trim: 0,
      deadband: 0.01,
      minPhysical: -20,
      maxPhysical: 135,
      minUs: 1000,
      maxUs: 2000,
      easing: 'spring',
      expo: 0.2,
      slewRate: 5.5,
      enabled: true,
    },
    {
      id: 'servo_arm_r',
      label: 'Right Arm',
      pin: 'GPIO26 / PWM4',
      unit: 'deg',
      inputs: [
        { channel: 'rightArm', weight: 1.0 },
        { channel: 'bodyBounce', weight: 0.15 },
      ],
      invert: false,
      trim: 0,
      deadband: 0.01,
      minPhysical: -20,
      maxPhysical: 135,
      minUs: 1000,
      maxUs: 2000,
      easing: 'spring',
      expo: 0.2,
      slewRate: 5.5,
      enabled: true,
    },
    {
      id: 'servo_base_lift',
      label: 'Body Lift',
      pin: 'GPIO27 / PWM5',
      unit: 'mm',
      inputs: [{ channel: 'bodyBounce', weight: 1.0 }],
      invert: false,
      trim: 0,
      deadband: 0.01,
      minPhysical: -18,
      maxPhysical: 32,
      minUs: 1100,
      maxUs: 1900,
      easing: 'spring',
      expo: 0.1,
      slewRate: 6.0,
      enabled: true,
    },
    {
      id: 'servo_base_yaw',
      label: 'Base Yaw',
      pin: 'GPIO32 / PWM6',
      unit: 'deg',
      inputs: [{ channel: 'bodySpin', weight: 1.0 }],
      invert: false,
      trim: 0,
      deadband: 0.01,
      minPhysical: -90,
      maxPhysical: 90,
      minUs: 1000,
      maxUs: 2000,
      easing: 'easeInOutQuad',
      expo: 0.2,
      slewRate: 4.5,
      enabled: true,
    },
    {
      id: 'led_ring_pwm',
      label: 'Status LED',
      pin: 'GPIO33 / LEDC',
      unit: '%',
      unipolar: true,
      inputs: [{ channel: 'ledIntensity', weight: 1.0 }],
      invert: false,
      trim: 0,
      deadband: 0,
      minPhysical: 0,
      maxPhysical: 100,
      minUs: 0,
      maxUs: 255,
      easing: 'easeOutCubic',
      expo: 0,
      slewRate: 4.0,
      enabled: true,
    },
  ];
}

/**
 * Shape a normalized axis value using the configured curve.
 * Preserves sign for bipolar [-1, 1] channels.
 */
export function applyResponseCurve(value, curve = 'linear', expo = 0.2) {
  const sign = value < 0 ? -1 : 1;
  const mag = Math.min(1, Math.abs(value));

  switch (curve) {
    case 'easeOutCubic':
      return sign * (1 - Math.pow(1 - mag, 3));
    case 'easeInOutQuad':
      return sign * (mag < 0.5 ? 2 * mag * mag : 1 - Math.pow(-2 * mag + 2, 2) / 2);
    case 'expo': {
      const e = clampAxis(expo, 0, 1, 0.2);
      return sign * ((1 - e) * mag + e * mag * mag * mag);
    }
    case 'spring':
    case 'linear':
    default:
      return sign * mag;
  }
}

function mapNormalizedToRange(norm, minVal, maxVal, unipolar = false) {
  const t = unipolar ? clampAxis(norm, 0, 1, 0) : (clampAxis(norm, -1, 1, 0) + 1) * 0.5;
  return minVal + t * (maxVal - minVal);
}

/**
 * Stateful MCU-side mixer & servo dynamics simulator.
 */
export class BodyMixer {
  constructor(initialConfig = null) {
    this._config = [];
    this._runtime = new Map();
    this._lastChannels = { ...DEFAULT_AXES };
    this._lastEmotion = 'idle';
    this._lastTrick = null;
    this.setConfig(initialConfig || createDefaultMixerConfig());
  }

  setConfig(configList) {
    this._config = (configList || []).map(item => ({
      ...item,
      inputs: (item.inputs || []).map(inp => ({ ...inp })),
    }));
    const validIds = new Set(this._config.map(c => c.id));
    for (const key of this._runtime.keys()) {
      if (!validIds.has(key)) this._runtime.delete(key);
    }
    for (const cfg of this._config) {
      if (!this._runtime.has(cfg.id)) {
        const rest = cfg.unipolar ? 0.5 : 0;
        this._runtime.set(cfg.id, {
          raw: rest,
          targetNorm: rest,
          currentNorm: rest,
          velocity: 0,
          physical: mapNormalizedToRange(rest, cfg.minPhysical, cfg.maxPhysical, cfg.unipolar),
          pulseUs: Math.round(mapNormalizedToRange(rest, cfg.minUs, cfg.maxUs, cfg.unipolar)),
          rad: 0,
        });
      }
    }
    // Re-evaluate targets with latest channels
    this.mix({ channels: this._lastChannels, emotion: this._lastEmotion, trick: this._lastTrick });
  }

  getConfig() {
    return this._config.map(item => ({
      ...item,
      inputs: item.inputs.map(inp => ({ ...inp })),
    }));
  }

  resetDefaults() {
    this.setConfig(createDefaultMixerConfig());
  }

  updateOutput(id, patch) {
    const idx = this._config.findIndex(c => c.id === id);
    if (idx === -1) return false;
    const prev = this._config[idx];
    const next = { ...prev, ...patch };
    if (next.minPhysical > next.maxPhysical) {
      const tmp = next.minPhysical;
      next.minPhysical = next.maxPhysical;
      next.maxPhysical = tmp;
    }
    this._config[idx] = next;
    this.mix({ channels: this._lastChannels, emotion: this._lastEmotion, trick: this._lastTrick });
    return true;
  }

  /**
   * Compute target physical outputs from a normalized ChannelFrame.
   */
  mix(frame) {
    const ch = frame?.channels || DEFAULT_AXES;
    this._lastChannels = { ...DEFAULT_AXES, ...ch };
    if (frame?.emotion) this._lastEmotion = frame.emotion;
    if (frame?.trick !== undefined) this._lastTrick = frame.trick;

    for (const cfg of this._config) {
      const st = this._runtime.get(cfg.id);
      if (!st) continue;

      if (!cfg.enabled) {
        st.raw = 0;
        st.targetNorm = cfg.unipolar ? 0 : 0;
        continue;
      }

      // Weighted sum of mapped virtual input channels
      let sum = 0;
      for (const inp of cfg.inputs) {
        const val = Number(this._lastChannels[inp.channel]) || 0;
        sum += val * (Number(inp.weight) || 0);
      }

      // Deadband around neutral
      const db = Math.max(0, Number(cfg.deadband) || 0);
      if (!cfg.unipolar && Math.abs(sum) < db) sum = 0;

      st.raw = clampAxis(sum, cfg.unipolar ? 0 : -1, 1, 0);

      // Curve + inversion + trim
      let shaped = cfg.unipolar
        ? clampAxis(st.raw, 0, 1, 0)
        : applyResponseCurve(st.raw, cfg.easing, cfg.expo);

      if (cfg.invert) {
        shaped = cfg.unipolar ? 1 - shaped : -shaped;
      }

      shaped += Number(cfg.trim) || 0;
      st.targetNorm = clampAxis(shaped, cfg.unipolar ? 0 : -1, 1, 0);
    }

    return this.getSnapshot();
  }

  /**
   * Advance physical actuator simulation by dtSec seconds.
   * Uses spring-damper for 'spring' outputs and slew-limited smoothing for others.
   */
  step(dtSec = 1 / 60) {
    const dt = Math.min(0.1, Math.max(0.001, dtSec));

    for (const cfg of this._config) {
      const st = this._runtime.get(cfg.id);
      if (!st) continue;

      const rate = Math.max(0.5, Number(cfg.slewRate) || 4.0);

      if (cfg.easing === 'spring') {
        const stiffness = rate * 18;
        const damping = Math.sqrt(stiffness) * 1.45; // lightly damped lively feel
        const force = (st.targetNorm - st.currentNorm) * stiffness;
        st.velocity += (force - st.velocity * damping) * dt;
        st.currentNorm += st.velocity * dt;
        const minClamp = cfg.unipolar ? 0 : -1.15;
        st.currentNorm = clampAxis(st.currentNorm, minClamp, 1.15, st.targetNorm);
      } else {
        const alpha = 1 - Math.exp(-rate * 2.2 * dt);
        const delta = (st.targetNorm - st.currentNorm) * alpha;
        const maxStep = rate * dt;
        const clampedDelta = Math.max(-maxStep, Math.min(maxStep, delta));
        st.currentNorm += clampedDelta;
        st.velocity = clampedDelta / dt;
      }

      // Snap tiny residual jitter
      if (Math.abs(st.targetNorm - st.currentNorm) < 0.0005 && Math.abs(st.velocity) < 0.005) {
        st.currentNorm = st.targetNorm;
        st.velocity = 0;
      }

      const clampedOut = clampAxis(st.currentNorm, cfg.unipolar ? 0 : -1, 1, 0);
      st.physical = mapNormalizedToRange(clampedOut, cfg.minPhysical, cfg.maxPhysical, cfg.unipolar);
      st.pulseUs = Math.round(mapNormalizedToRange(clampedOut, cfg.minUs, cfg.maxUs, cfg.unipolar));
      st.rad = cfg.unit === 'deg' ? (st.physical * Math.PI) / 180 : 0;
    }

    return this.getSnapshot();
  }

  getSnapshot() {
    const outputsById = {};
    const outputsList = [];

    for (const cfg of this._config) {
      const st = this._runtime.get(cfg.id);
      if (!st) continue;
      const entry = {
        id: cfg.id,
        label: cfg.label,
        pin: cfg.pin,
        unit: cfg.unit,
        unipolar: !!cfg.unipolar,
        enabled: !!cfg.enabled,
        invert: !!cfg.invert,
        easing: cfg.easing,
        minPhysical: cfg.minPhysical,
        maxPhysical: cfg.maxPhysical,
        trim: cfg.trim,
        inputs: cfg.inputs.map(i => ({ ...i })),
        raw: st.raw,
        targetNorm: st.targetNorm,
        currentNorm: st.currentNorm,
        physical: st.physical,
        pulseUs: st.pulseUs,
        rad: st.rad,
      };
      outputsById[cfg.id] = entry;
      outputsList.push(entry);
    }

    return {
      channels: { ...this._lastChannels },
      emotion: this._lastEmotion,
      trick: this._lastTrick,
      outputsById,
      outputsList,
    };
  }
}
