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
import {
  PKT_TELEM,
  CobsStreamDecoder,
  encodeBinaryCmdFrame,
  decodeBinaryTelemetryFrame,
  encodeMixerSetFrame,
  encodeMixerSaveFrame,
  encodeCrsfRcFrame,
} from './wire-binary.js';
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

  /**
   * Optional raw binary packet transmission (e.g. MIXER_SET / MIXER_SAVE).
   */
  sendRawPacket(bytes) {
    void bytes;
    return false;
  }

  /**
   * Process a decoded binary TELEM_FRAME from the robot/dongle:
   * updates link diagnostics and emits edge-triggered semantic TelemetryEvents.
   */
  _handleBinaryTelemetry(telem, prevMaskState) {
    this._linkStats = {
      activeSource: telem.activeSource,
      rssiDbm: telem.rssiDbm,
      linkQualityPct: telem.linkQualityPct,
      rxSeqAck: telem.rxSeqAck,
      drops: telem.drops,
      vbatMv: telem.vbatMv,
      batteryPct: telem.batteryPct,
      armed: telem.armed,
      failsafe: telem.failsafe,
      imu: telem.imu,
      ts: telem.ts,
    };

    // Edge-trigger touch zones so continuous telemetry doesn't spam head-pat events
    const prevTouch = prevMaskState.touchMask || 0;
    const newTouches = telem.touchMask & ~prevTouch;
    if (newTouches) {
      for (const zone of telem.touchedZones) {
        this.emitTelemetry({
          type: 'touch',
          zone,
          label: `ESP Touch (${zone})`,
          source: this.transportType,
          ts: telem.ts,
        });
      }
    }
    prevMaskState.touchMask = telem.touchMask;

    // Edge-trigger physical buttons
    const prevBtn = prevMaskState.buttonMask || 0;
    if ((telem.buttonMask & ~prevBtn) & 0x01) {
      this.emitTelemetry({
        type: 'button',
        buttonId: 'chest',
        label: 'ESP Chest Button',
        source: this.transportType,
        ts: telem.ts,
      });
    }
    prevMaskState.buttonMask = telem.buttonMask;

    // Edge-trigger IMU gestures (lift / shake / tap)
    if (telem.imuGesture && telem.imuGesture !== prevMaskState.lastGesture) {
      this.emitTelemetry({
        type: 'imu',
        gesture: telem.imuGesture,
        imu: telem.imu,
        label: `ESP IMU (${telem.imuGesture})`,
        source: this.transportType,
        ts: telem.ts,
      });
    }
    prevMaskState.lastGesture = telem.imuGesture || '';

    // Periodic low-battery warning (<= 15%, rate-limited to once per 30s)
    if (telem.batteryPct !== null && telem.batteryPct <= 15 &&
        telem.ts - (prevMaskState.lastLowBatAt || 0) > 30000) {
      prevMaskState.lastLowBatAt = telem.ts;
      this.emitTelemetry({
        type: 'battery',
        batteryPct: telem.batteryPct,
        label: `Low Battery (${(telem.vbatMv / 1000).toFixed(2)}V)`,
        source: this.transportType,
        ts: telem.ts,
      });
    }
    this._notifyState();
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
      linkStats: this._linkStats || null,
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
//  BleBodyAdapter — Real Web Bluetooth (BLE GATT NUS) Transport
// ============================================================================

export class BleBodyAdapter extends BodyAdapter {
  static SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'; // Nordic UART Service (NUS)
  static RX_CHAR_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // Write: Browser RX -> ESP32
  static TX_CHAR_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // Notify: ESP32 Telemetry -> Browser

  constructor({ serviceUuid = BleBodyAdapter.SERVICE_UUID, framing = 'binary' } = {}) {
    super({
      id: 'ble',
      name: 'BLE Body (ESP32 GATT NUS)',
      transportType: 'ble',
    });
    this.serviceUuid = serviceUuid;
    this.framing = framing; // 'binary' (COBS+CRC16) | 'json'
    this._device = null;
    this._rxCharacteristic = null;
    this._txCharacteristic = null;
    this._encoder = new TextEncoder();
    this._decoder = new TextDecoder();
    this._cobsRx = new CobsStreamDecoder();
    this._jsonRxBuf = '';
    this._telemEdgeState = {};
    this._writing = false;
    this._pendingBytes = null;
    this._priorityQueue = []; // for MIXER_SET / MIXER_SAVE control packets
    this._coalescedDrops = 0;
    this._onNotify = this._onNotify.bind(this);
    this._onDisconnected = this._onDisconnected.bind(this);
    this._status = BleBodyAdapter.isSupported()
      ? 'Ready to pair (ESP32 BLE NUS)'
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

    this._status = 'Scanning for BeMore ESP32 (BLE NUS)…';
    this._notifyState();

    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [this.serviceUuid] }],
      });
      device.addEventListener('gattserverdisconnected', this._onDisconnected);
      this._device = device;

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(this.serviceUuid);
      this._rxCharacteristic = await service.getCharacteristic(BleBodyAdapter.RX_CHAR_UUID);
      this._txCharacteristic = await service.getCharacteristic(BleBodyAdapter.TX_CHAR_UUID);

      this._cobsRx.reset();
      this._jsonRxBuf = '';
      this._telemEdgeState = {};
      this._txCharacteristic.addEventListener('characteristicvaluechanged', this._onNotify);
      await this._txCharacteristic.startNotifications();

      this._connected = true;
      this._status = `BLE Connected (${device.name || 'ESP32'}) · ${this.framing.toUpperCase()}`;
      this._notifyState();
      return true;
    } catch (err) {
      this._connected = false;
      this._status = `BLE error: ${err?.message || err}`;
      this._notifyState();
      throw err;
    }
  }

  _onDisconnected() {
    this._connected = false;
    this._rxCharacteristic = null;
    this._txCharacteristic = null;
    this._writing = false;
    this._pendingBytes = null;
    this._status = 'BLE Disconnected';
    this._notifyState();
  }

  _onNotify(ev) {
    const dv = ev.target?.value;
    if (!dv) return;
    const chunk = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    if (this.framing === 'binary') {
      this._cobsRx.push(chunk, (raw) => {
        if (raw[0] === PKT_TELEM) {
          const telem = decodeBinaryTelemetryFrame(raw);
          if (telem) this._handleBinaryTelemetry(telem, this._telemEdgeState);
        }
      });
    } else {
      this._jsonRxBuf += this._decoder.decode(chunk, { stream: true });
      const lines = this._jsonRxBuf.split('\n');
      this._jsonRxBuf = lines.pop() || '';
      for (const line of lines) {
        if (line.trim()) this.emitTelemetry(line);
      }
    }
  }

  async disconnect() {
    if (this._txCharacteristic) {
      try {
        this._txCharacteristic.removeEventListener('characteristicvaluechanged', this._onNotify);
        await this._txCharacteristic.stopNotifications();
      } catch { /* noop */ }
    }
    if (this._device) {
      this._device.removeEventListener('gattserverdisconnected', this._onDisconnected);
      if (this._device.gatt?.connected) {
        try { this._device.gatt.disconnect(); } catch { /* noop */ }
      }
    }
    this._device = null;
    this._rxCharacteristic = null;
    this._txCharacteristic = null;
    this._writing = false;
    this._pendingBytes = null;
    this._priorityQueue = [];
    await super.disconnect();
  }

  sendRawPacket(bytes) {
    if (!this._connected || !this._rxCharacteristic || !bytes) return false;
    this._priorityQueue.push(bytes);
    this._pumpWrite();
    return true;
  }

  _transmit(packet, frame) {
    if (!this._rxCharacteristic) return;
    const bytes = this.framing === 'binary'
      ? encodeBinaryCmdFrame(frame)
      : this._encoder.encode(packet.wire);

    // Latest-wins 1-slot coalescing: prevents Chrome GATT_OPERATION_IN_PROGRESS & lag buildup
    if (this._pendingBytes) this._coalescedDrops++;
    this._pendingBytes = bytes;
    this._pumpWrite();
  }

  async _pumpWrite() {
    if (this._writing || !this._rxCharacteristic || !this._connected) return;
    this._writing = true;
    try {
      while (this._connected && this._rxCharacteristic) {
        const next = this._priorityQueue.length > 0
          ? this._priorityQueue.shift()
          : this._pendingBytes;
        if (!next) break;
        if (next === this._pendingBytes) this._pendingBytes = null;

        if (typeof this._rxCharacteristic.writeValueWithoutResponse === 'function') {
          await this._rxCharacteristic.writeValueWithoutResponse(next);
        } else {
          await this._rxCharacteristic.writeValue(next);
        }
      }
    } catch (err) {
      console.warn('[BleBodyAdapter] write failed:', err?.message || err);
    } finally {
      this._writing = false;
    }
  }

  getDiagnostics() {
    return {
      ...super.getDiagnostics(),
      framing: this.framing,
      coalescedDrops: this._coalescedDrops,
      rxBadFrames: this._cobsRx.badFrames,
    };
  }
}

// ============================================================================
//  SerialBodyAdapter — Real Web Serial (USB-UART / ESP-NOW Dongle / ELRS CRSF)
// ============================================================================

export class SerialBodyAdapter extends BodyAdapter {
  constructor({ baudRate = 921600, framing = 'binary' } = {}) {
    super({
      id: 'serial',
      name: 'Web Serial (USB / ESP-NOW Dongle / CRSF)',
      transportType: 'serial',
    });
    this.baudRate = baudRate;
    this.framing = framing; // 'binary' (COBS+CRC16) | 'crsf' (420k raw CRSF) | 'json' (115.2k)
    this._port = null;
    this._writer = null;
    this._reader = null;
    this._readLoopActive = false;
    this._encoder = new TextEncoder();
    this._decoder = new TextDecoder();
    this._cobsRx = new CobsStreamDecoder();
    this._jsonRxBuf = '';
    this._telemEdgeState = {};
    this._writing = false;
    this._pendingBytes = null;
    this._priorityQueue = [];
    this._coalescedDrops = 0;
    this._status = SerialBodyAdapter.isSupported()
      ? `Ready @ ${baudRate} baud (${framing.toUpperCase()})`
      : 'Web Serial unavailable in this browser';
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  configure({ baudRate, framing } = {}) {
    if (framing) this.framing = framing;
    if (baudRate) this.baudRate = Number(baudRate);
    else if (framing === 'crsf') this.baudRate = 420000;
    else if (framing === 'json') this.baudRate = 115200;
    else if (framing === 'binary') this.baudRate = 921600;
    if (!this._connected) {
      this._status = `Ready @ ${this.baudRate} baud (${this.framing.toUpperCase()})`;
      this._notifyState();
    }
  }

  async connect() {
    if (!SerialBodyAdapter.isSupported()) {
      this._status = 'Web Serial not supported in this browser';
      this._notifyState();
      throw new Error(this._status);
    }

    this._status = `Opening Serial port @ ${this.baudRate} baud…`;
    this._notifyState();

    try {
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: this.baudRate, bufferSize: 4096 });
      this._port = port;
      this._writer = port.writable?.getWriter() || null;
      this._cobsRx.reset();
      this._jsonRxBuf = '';
      this._telemEdgeState = {};
      this._connected = true;
      this._status = `Serial Online @ ${this.baudRate} baud · ${this.framing.toUpperCase()}`;
      this._notifyState();

      this._startReadLoop();
      return true;
    } catch (err) {
      this._connected = false;
      this._status = `Serial error: ${err?.message || err}`;
      this._notifyState();
      throw err;
    }
  }

  async _startReadLoop() {
    if (!this._port?.readable || this._readLoopActive) return;
    this._readLoopActive = true;
    this._reader = this._port.readable.getReader();
    try {
      while (this._connected && this._reader) {
        const { value, done } = await this._reader.read();
        if (done) break;
        if (!value || !value.length) continue;

        if (this.framing === 'binary') {
          this._cobsRx.push(value, (raw) => {
            if (raw[0] === PKT_TELEM) {
              const telem = decodeBinaryTelemetryFrame(raw);
              if (telem) this._handleBinaryTelemetry(telem, this._telemEdgeState);
            }
          });
        } else if (this.framing === 'json') {
          this._jsonRxBuf += this._decoder.decode(value, { stream: true });
          const lines = this._jsonRxBuf.split('\n');
          this._jsonRxBuf = lines.pop() || '';
          for (const line of lines) {
            if (line.trim()) this.emitTelemetry(line);
          }
        }
      }
    } catch (err) {
      if (this._connected) {
        this._status = `Serial disconnected: ${err?.message || err}`;
        this._connected = false;
        this._notifyState();
      }
    } finally {
      this._readLoopActive = false;
      try { this._reader?.releaseLock(); } catch { /* noop */ }
      this._reader = null;
    }
  }

  async disconnect() {
    this._connected = false;
    this._writing = false;
    this._pendingBytes = null;
    this._priorityQueue = [];
    try { await this._reader?.cancel(); } catch { /* noop */ }
    try { this._reader?.releaseLock(); } catch { /* noop */ }
    try { this._writer?.releaseLock(); } catch { /* noop */ }
    try { await this._port?.close(); } catch { /* noop */ }
    this._writer = null;
    this._reader = null;
    this._port = null;
    await super.disconnect();
  }

  sendRawPacket(bytes) {
    if (!this._connected || !this._writer || !bytes) return false;
    this._priorityQueue.push(bytes);
    this._pumpWrite();
    return true;
  }

  _transmit(packet, frame) {
    if (!this._writer) return;
    let bytes;
    if (this.framing === 'binary') {
      bytes = encodeBinaryCmdFrame(frame);
    } else if (this.framing === 'crsf') {
      bytes = encodeCrsfRcFrame(frame);
    } else {
      bytes = this._encoder.encode(packet.wire);
    }

    // Latest-wins 1-slot coalescing prevents USB TX buffer lag
    if (this._pendingBytes) this._coalescedDrops++;
    this._pendingBytes = bytes;
    this._pumpWrite();
  }

  async _pumpWrite() {
    if (this._writing || !this._writer || !this._connected) return;
    this._writing = true;
    try {
      while (this._connected && this._writer) {
        const next = this._priorityQueue.length > 0
          ? this._priorityQueue.shift()
          : this._pendingBytes;
        if (!next) break;
        if (next === this._pendingBytes) this._pendingBytes = null;
        await this._writer.write(next);
      }
    } catch (err) {
      console.warn('[SerialBodyAdapter] write failed:', err?.message || err);
    } finally {
      this._writing = false;
    }
  }

  getDiagnostics() {
    return {
      ...super.getDiagnostics(),
      baudRate: this.baudRate,
      framing: this.framing,
      coalescedDrops: this._coalescedDrops,
      rxBadFrames: this._cobsRx.badFrames,
    };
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
    this._mirrorVirtual = true; // Keep 3D virtual body animating in sync while driving real ESP32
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
      // Keep mock 3D loop alive if mirrorVirtual is enabled when switching to hardware
      if (prev && prev.isConnected() && !(prev === this.adapters.mock && this._mirrorVirtual)) {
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
    // Mirror to virtual 3D scene while driving real hardware if enabled
    if (this._activeKey !== 'mock' && this._mirrorVirtual && this.adapters.mock?.isConnected()) {
      this.adapters.mock.sendChannels(frame);
    }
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

  setMirrorVirtual(enabled) {
    this._mirrorVirtual = !!enabled;
    if (this._activeKey !== 'mock' && this.adapters.mock) {
      if (this._mirrorVirtual && !this.adapters.mock.isConnected()) {
        this.adapters.mock.connect();
      } else if (!this._mirrorVirtual && this.adapters.mock.isConnected()) {
        this.adapters.mock.disconnect();
      }
    }
    this._notifyUpdate();
  }

  configureSerial(opts) {
    this.adapters.serial?.configure(opts);
    this._notifyUpdate();
  }

  /** Push all current mixer output parameters live to connected ESP32 (RAM). */
  pushMixerToHardware() {
    if (this._activeKey === 'mock' || !this.activeAdapter?.isConnected()) return false;
    const cfg = this.mixer.getConfig();
    let ok = true;
    cfg.forEach((out, idx) => {
      if (!this.activeAdapter.sendRawPacket(encodeMixerSetFrame(idx, out))) ok = false;
    });
    return ok;
  }

  /** Save current ESP32 mixer parameters into NVS flash. */
  saveMixerToFlash() {
    if (this._activeKey === 'mock' || !this.activeAdapter?.isConnected()) return false;
    return this.activeAdapter.sendRawPacket(encodeMixerSaveFrame());
  }

  getState() {
    return {
      activeKey: this._activeKey,
      mirrorVirtual: this._mirrorVirtual,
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
