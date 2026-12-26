/**
 * Hardware Abstraction Layer (HAL) for BeMore Agent's Body.
 *
 * Transport-agnostic BodyAdapter interface decoupling the AI / face state machine
 * from the physical transport:
 *  - MockBodyAdapter   : Active virtualized body driving the Three.js scene via BodyMixer.
 *  - BleBodyAdapter    : Clean stub for future ESP32 Web Bluetooth (GATT NUS) transport.
 *  - SerialBodyAdapter : Clean stub for future ESP32 Web Serial (USB-UART) transport.
 *  - BodyController    : High-level RX link manager that owns the active adapter,
 *                        channel sequencing, manual debug overrides, and telemetry routing.
 */

import {
  createChannelFrame,
  encodeRxPacket,
  decodeTelemetryPacket,
  DEFAULT_AXES,
} from './protocol.js';
import { BodyMixer } from './mixer.js';

const MAX_PACKET_HISTORY = 24;

// ============================================================================
//  Base Transport-Agnostic HAL Interface
// ============================================================================

export class BodyAdapter {
  constructor({ id = 'base', name = 'Base Adapter', transportType = 'base' } = {}) {
    this.id = id;
    this.name = name;
    this.transportType = transportType;
    this._connected = false;
    this._status = 'Disconnected';
    this._telemetryListeners = new Set();
    this._stateListeners = new Set();
    this._packetsSent = 0;
    this._bytesSent = 0;
    this._lastPacket = null;
  }

  static isSupported() {
    return true;
  }

  isConnected() {
    return this._connected;
  }

  getStatus() {
    return this._status;
  }

  async connect() {
    throw new Error(`${this.constructor.name}.connect() must be implemented`);
  }

  async disconnect() {
    this._connected = false;
    this._status = 'Disconnected';
    this._notifyState();
  }

  /**
   * Transmit a normalized ChannelFrame from Face (RX) -> Body (MCU).
   * Subclasses override _transmit(packet, frame).
   */
  sendChannels(frame) {
    const packet = encodeRxPacket(frame);
    if (!this._connected) {
      return { sent: false, packet, reason: 'Adapter not connected' };
    }
    this._packetsSent++;
    this._bytesSent += packet.bytes;
    this._lastPacket = packet;
    this._transmit(packet, frame);
    return { sent: true, packet };
  }

  // eslint-disable-next-line no-unused-vars
  _transmit(packet, frame) {
    throw new Error(`${this.constructor.name}._transmit() must be implemented`);
  }

  /**
   * Subscribe to Body (MCU) -> Face telemetry events (touch, IMU, button, battery).
   * Returns an unsubscribe function.
   */
  onTelemetry(listener) {
    if (typeof listener !== 'function') return () => {};
    this._telemetryListeners.add(listener);
    return () => this._telemetryListeners.delete(listener);
  }

  /**
   * Subscribe to adapter connection / status changes.
   */
  onStateChange(listener) {
    if (typeof listener !== 'function') return () => {};
    this._stateListeners.add(listener);
    return () => this._stateListeners.delete(listener);
  }

  emitTelemetry(rawEvent) {
    const event = decodeTelemetryPacket(rawEvent);
    if (!event) return null;
    for (const listener of this._telemetryListeners) {
      try {
        listener(event);
      } catch (err) {
        console.error(`[${this.name}] Telemetry listener error:`, err);
      }
    }
    return event;
  }

  _notifyState() {
    const info = this.getDiagnostics();
    for (const listener of this._stateListeners) {
      try {
        listener(info);
      } catch (err) {
        console.error(`[${this.name}] State listener error:`, err);
      }
    }
  }

  getDiagnostics() {
    return {
      id: this.id,
      name: this.name,
      transportType: this.transportType,
      connected: this._connected,
      status: this._status,
      packetsSent: this._packetsSent,
      bytesSent: this._bytesSent,
      lastPacket: this._lastPacket,
    };
  }

  dispose() {
    this._telemetryListeners.clear();
    this._stateListeners.clear();
  }
}

// ============================================================================
//  MockBodyAdapter — Virtual MCU + Configurable Mixer + Three.js 3D Scene
// ============================================================================

export class MockBodyAdapter extends BodyAdapter {
  constructor({ mixer = null, scene = null } = {}) {
    super({
      id: 'mock',
      name: 'Mock 3D Body (Virtual MCU)',
      transportType: 'mock',
    });
    this.mixer = mixer || new BodyMixer();
    this._scene = null;
    this._sceneUnsubTouch = null;
    this._rafId = null;
    this._lastTime = 0;
    this._latestFrame = createChannelFrame({}, 0);
    this._batteryPct = 92;

    if (scene) {
      this.attachScene(scene);
    }
  }

  attachScene(scene) {
    if (this._sceneUnsubTouch) {
      this._sceneUnsubTouch();
      this._sceneUnsubTouch = null;
    }
    this._scene = scene;
    if (this._scene && typeof this._scene.onTouchZone === 'function') {
      this._sceneUnsubTouch = this._scene.onTouchZone((zone) => {
        this.triggerSimulatedInput('touch', {
          zone,
          label: `3D Touch (${zone})`,
          source: 'virtual-3d-mesh',
        });
      });
    }
    if (this._connected && this._scene && !this._rafId) {
      this._startLoop();
    }
  }

  async connect() {
    this._connected = true;
    this._status = 'Virtual MCU Online (60Hz Mixer)';
    this._startLoop();
    this._notifyState();
    return true;
  }

  async disconnect() {
    this._stopLoop();
    await super.disconnect();
  }

  _transmit(packet, frame) {
    this._latestFrame = frame;
    this.mixer.mix(frame);
    if (this._scene && typeof this._scene.setExpression === 'function') {
      this._scene.setExpression(frame.emotion, frame.trick);
    }
  }

  _startLoop() {
    if (this._rafId !== null) return;
    this._lastTime = performance.now();
    const tick = (now) => {
      if (!this._connected) {
        this._rafId = null;
        return;
      }
      const dtSec = Math.min(0.1, Math.max(0.001, (now - this._lastTime) / 1000));
      this._lastTime = now;

      const snapshot = this.mixer.step(dtSec);
      if (this._scene && typeof this._scene.applyMixerSnapshot === 'function') {
        this._scene.applyMixerSnapshot(snapshot, dtSec);
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _stopLoop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  /**
   * Simulate an ESP32 body sensor input (touch zone, IMU gesture, button, battery).
   */
  triggerSimulatedInput(type, payload = {}) {
    const event = {
      type,
      source: payload.source || 'mock-mcu',
      ts: Date.now(),
      ...payload,
    };

    if (type === 'battery' && typeof payload.batteryPct === 'number') {
      this._batteryPct = payload.batteryPct;
    }

    // Visual highlight feedback in the 3D scene if available
    if (this._scene && typeof this._scene.pulseTelemetryFeedback === 'function') {
      this._scene.pulseTelemetryFeedback(event);
    }

    return this.emitTelemetry(event);
  }

  getMixerSnapshot() {
    return this.mixer.getSnapshot();
  }

  getDiagnostics() {
    return {
      ...super.getDiagnostics(),
      batteryPct: this._batteryPct,
      mixerConfig: this.mixer.getConfig(),
      mixerSnapshot: this.mixer.getSnapshot(),
    };
  }

  dispose() {
    this._stopLoop();
    if (this._sceneUnsubTouch) {
      this._sceneUnsubTouch();
      this._sceneUnsubTouch = null;
    }
    this._scene = null;
    super.dispose();
  }
}

// ============================================================================
//  BleBodyAdapter — Future Web Bluetooth (BLE GATT) Transport Stub
// ============================================================================

export class BleBodyAdapter extends BodyAdapter {
  static SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'; // Nordic UART Service (NUS)
  static RX_CHAR_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // Write: Browser RX -> ESP32
  static TX_CHAR_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // Notify: ESP32 Telemetry -> Browser

  constructor({ serviceUuid = BleBodyAdapter.SERVICE_UUID } = {}) {
    super({
      id: 'ble',
      name: 'BLE Body (ESP32 GATT Stub)',
      transportType: 'ble',
    });
    this.serviceUuid = serviceUuid;
    this._device = null;
    this._rxCharacteristic = null;
    this._txCharacteristic = null;
    this._encoder = new TextEncoder();
    this._decoder = new TextDecoder();
    this._status = BleBodyAdapter.isSupported()
      ? 'Ready to pair (stub — ESP32 firmware pending)'
      : 'Web Bluetooth unavailable in this browser';
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  async connect() {
    if (!BleBodyAdapter.isSupported()) {
      this._status = 'Web Bluetooth not supported in this browser';
      this._notifyState();
      throw new Error(this._status);
    }

    // Future implementation sketch:
    //   this._device = await navigator.bluetooth.requestDevice({
    //     filters: [{ services: [this.serviceUuid] }],
    //   });
    //   const server = await this._device.gatt.connect();
    //   const service = await server.getPrimaryService(this.serviceUuid);
    //   this._rxCharacteristic = await service.getCharacteristic(BleBodyAdapter.RX_CHAR_UUID);
    //   this._txCharacteristic = await service.getCharacteristic(BleBodyAdapter.TX_CHAR_UUID);
    //   await this._txCharacteristic.startNotifications();
    //   this._txCharacteristic.addEventListener('characteristicvaluechanged', (ev) => {
    //     this.emitTelemetry(this._decoder.decode(ev.target.value));
    //   });

    this._connected = false;
    this._status = 'BLE Stub: Pair with ESP32 NUS GATT firmware once hardware is built';
    this._notifyState();
    throw new Error('BleBodyAdapter is a stub — no physical ESP32 BLE firmware paired yet.');
  }

  async disconnect() {
    if (this._device?.gatt?.connected) {
      try { this._device.gatt.disconnect(); } catch { /* noop */ }
    }
    this._device = null;
    this._rxCharacteristic = null;
    this._txCharacteristic = null;
    await super.disconnect();
  }

  _transmit(packet) {
    if (!this._rxCharacteristic) return;
    // Future: writeWithoutResponse(this._encoder.encode(packet.wire))
    void this._encoder.encode(packet.wire);
  }
}

// ============================================================================
//  SerialBodyAdapter — Future Web Serial (USB-UART) Transport Stub
// ============================================================================

export class SerialBodyAdapter extends BodyAdapter {
  constructor({ baudRate = 115200 } = {}) {
    super({
      id: 'serial',
      name: 'Web Serial Body (ESP32 UART Stub)',
      transportType: 'serial',
    });
    this.baudRate = baudRate;
    this._port = null;
    this._writer = null;
    this._reader = null;
    this._encoder = new TextEncoder();
    this._status = SerialBodyAdapter.isSupported()
      ? `Ready @ ${baudRate} baud (stub — ESP32 firmware pending)`
      : 'Web Serial unavailable in this browser';
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  async connect() {
    if (!SerialBodyAdapter.isSupported()) {
      this._status = 'Web Serial not supported in this browser';
      this._notifyState();
      throw new Error(this._status);
    }

    // Future implementation sketch:
    //   this._port = await navigator.serial.requestPort();
    //   await this._port.open({ baudRate: this.baudRate });
    //   this._writer = this._port.writable.getWriter();
    //   // Spawn read loop decoding newline-delimited JSON telemetry into this.emitTelemetry(line)

    this._connected = false;
    this._status = `Serial Stub (${this.baudRate} baud): Connect ESP32 USB-UART once hardware is built`;
    this._notifyState();
    throw new Error('SerialBodyAdapter is a stub — no physical ESP32 Serial firmware attached yet.');
  }

  async disconnect() {
    try { this._writer?.releaseLock(); } catch { /* noop */ }
    try { await this._reader?.cancel(); } catch { /* noop */ }
    try { await this._port?.close(); } catch { /* noop */ }
    this._writer = null;
    this._reader = null;
    this._port = null;
    await super.disconnect();
  }

  _transmit(packet) {
    if (!this._writer) return;
    // Future: this._writer.write(this._encoder.encode(packet.wire))
    void this._encoder.encode(packet.wire);
  }
}

// ============================================================================
//  BodyController — RX Link Coordinator
// ============================================================================

export class BodyController {
  constructor({ adapters = null } = {}) {
    this.mixer = new BodyMixer();
    this.adapters = adapters || {
      mock: new MockBodyAdapter({ mixer: this.mixer }),
      ble: new BleBodyAdapter(),
      serial: new SerialBodyAdapter(),
    };

    this._activeKey = 'mock';
    this._seq = 0;
    this._packetHistory = [];
    this._telemetryHistory = [];
    this._manualOverrides = {}; // channelName -> number when debug sliders override
    this._lastAgentPose = { ...DEFAULT_AXES, emotion: 'idle', trick: null, durationMs: 320 };
    this._lastFrame = createChannelFrame(this._lastAgentPose, 0);

    this._telemetryListeners = new Set();
    this._updateListeners = new Set();
    this._adapterUnsubs = [];

    this._bindAdapter(this.adapters[this._activeKey]);
  }

  get activeAdapter() {
    return this.adapters[this._activeKey];
  }

  get activeKey() {
    return this._activeKey;
  }

  attachVirtualScene(scene) {
    if (this.adapters.mock) {
      this.adapters.mock.attachScene(scene);
    }
  }

  async connect(key = this._activeKey) {
    const target = this.adapters[key];
    if (!target) throw new Error(`Unknown body adapter: ${key}`);

    if (key !== this._activeKey) {
      const prev = this.adapters[this._activeKey];
      try {
        await target.connect();
      } catch (err) {
        this._notifyUpdate();
        throw err;
      }
      if (prev && prev.isConnected()) {
        await prev.disconnect();
      }
      this._activeKey = key;
      this._bindAdapter(target);
      this.sendPose(this._lastAgentPose, 'transport-switch');
    } else if (!target.isConnected()) {
      await target.connect();
    }

    this._notifyUpdate();
    return target;
  }

  async disconnect() {
    const adapter = this.activeAdapter;
    if (adapter && adapter.isConnected()) {
      await adapter.disconnect();
    }
    this._notifyUpdate();
  }

  _bindAdapter(adapter) {
    for (const unsub of this._adapterUnsubs) unsub();
    this._adapterUnsubs = [];
    if (!adapter) return;

    this._adapterUnsubs.push(
      adapter.onTelemetry((event) => {
        this._telemetryHistory = [event, ...this._telemetryHistory].slice(0, 16);
        for (const fn of this._telemetryListeners) {
          try { fn(event); } catch (err) { console.error('[BodyController] telemetry listener:', err); }
        }
        this._notifyUpdate();
      }),
      adapter.onStateChange(() => this._notifyUpdate())
    );
  }

  /**
   * Send a high-level normalized pose from the Face/Agent into the active BodyAdapter.
   * Any active manual debug overrides take precedence per-axis so developers can
   * test individual axes cleanly in the debug panel.
   */
  sendPose(pose = {}, source = 'agent') {
    this._lastAgentPose = { ...this._lastAgentPose, ...pose };
    const merged = {
      ...this._lastAgentPose,
      ...this._manualOverrides,
      source,
    };

    const frame = createChannelFrame(merged, ++this._seq);
    this._lastFrame = frame;

    const result = this.activeAdapter.sendChannels(frame);
    if (result?.packet) {
      this._packetHistory = [
        { ...result.packet, sent: result.sent, transport: this._activeKey },
        ...this._packetHistory,
      ].slice(0, MAX_PACKET_HISTORY);
    }

    this._notifyUpdate();
    return result;
  }

  setManualOverride(channel, value) {
    if (value === null || value === undefined) {
      delete this._manualOverrides[channel];
    } else {
      this._manualOverrides[channel] = Number(value);
    }
    return this.sendPose({}, 'debug-override');
  }

  clearManualOverrides() {
    this._manualOverrides = {};
    return this.sendPose({}, 'debug-clear');
  }

  updateMixerOutput(id, patch) {
    const ok = this.mixer.updateOutput(id, patch);
    if (ok) this._notifyUpdate();
    return ok;
  }

  resetMixer() {
    this.mixer.resetDefaults();
    this._notifyUpdate();
  }

  triggerSimulatedInput(type, payload = {}) {
    if (this.adapters.mock && typeof this.adapters.mock.triggerSimulatedInput === 'function') {
      return this.adapters.mock.triggerSimulatedInput(type, payload);
    }
    return this.activeAdapter.emitTelemetry({ type, source: 'debug-sim', ...payload });
  }

  clearPacketHistory() {
    this._packetHistory = [];
    this._notifyUpdate();
  }

  onTelemetry(listener) {
    this._telemetryListeners.add(listener);
    return () => this._telemetryListeners.delete(listener);
  }

  onUpdate(listener) {
    this._updateListeners.add(listener);
    return () => this._updateListeners.delete(listener);
  }

  _notifyUpdate() {
    for (const fn of this._updateListeners) {
      try { fn(this); } catch { /* noop */ }
    }
  }

  getState() {
    return {
      activeKey: this._activeKey,
      adapters: Object.entries(this.adapters).map(([key, adapter]) => ({
        key,
        ...adapter.getDiagnostics(),
        supported: adapter.constructor.isSupported(),
      })),
      lastFrame: this._lastFrame,
      manualOverrides: { ...this._manualOverrides },
      mixerSnapshot: this.mixer.getSnapshot(),
      packetHistory: this._packetHistory,
      telemetryHistory: this._telemetryHistory,
    };
  }

  dispose() {
    for (const unsub of this._adapterUnsubs) unsub();
    this._adapterUnsubs = [];
    this._telemetryListeners.clear();
    this._updateListeners.clear();
    for (const adapter of Object.values(this.adapters)) {
      adapter.dispose();
    }
  }
}
