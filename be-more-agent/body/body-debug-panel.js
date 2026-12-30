/**
 * Minimal, collapsible Lit debug panel for the BeMore Agent Body HAL.
 *
 * Displays:
 * - Active transport selector (Mock 3D, BLE Stub, Serial Stub)
 * - Live normalized RX input channels (with optional manual override sliders)
 * - Live MCU Mixer outputs (pin, physical deg/mm/%, PWM µs, invert, easing curve)
 * - Outgoing serialized RX packets log
 * - Simulated Body Input triggers (MCU -> Face telemetry events)
 */

import { LitElement, html, css } from 'lit';
import { AXIS_CHANNELS } from './protocol.js';
import { EASING_CURVES } from './mixer.js';

const CHANNEL_LABELS = {
  headPan:      'Head Pan',
  headTilt:     'Head Tilt',
  headRoll:     'Head Roll',
  leftArm:      'Left Arm',
  rightArm:     'Right Arm',
  bodyBounce:   'Body Bounce',
  bodySpin:     'Body Spin',
  ledIntensity: 'LED Level',
};

const SIM_INPUTS = [
  { icon: '🤚', label: 'Pet Head',     type: 'touch',   payload: { zone: 'head', label: 'Head Pat' } },
  { icon: '👉', label: 'Poke Belly',   type: 'touch',   payload: { zone: 'torso', label: 'Belly Tickle' } },
  { icon: '🙌', label: 'High Five',    type: 'touch',   payload: { zone: 'left-hand', label: 'High Five' } },
  { icon: '📦', label: 'Lift Body',    type: 'imu',     payload: { gesture: 'lift', imu: { ax: 0, ay: 1.8, az: 0.2 }, label: 'IMU Lift' } },
  { icon: '🫨', label: 'Shake Body',   type: 'imu',     payload: { gesture: 'shake', imu: { ax: 2.4, ay: -2.1, az: 1.5 }, label: 'IMU Shake' } },
  { icon: '🔘', label: 'Chest Button', type: 'button',  payload: { buttonId: 'chest', label: 'Chest Button Press' } },
  { icon: '🔋', label: 'Low Battery',  type: 'battery', payload: { batteryPct: 15, label: 'Low Body Battery' } },
];

export class BodyDebugPanel extends LitElement {
  static properties = {
    controller: { attribute: false },
    _open: { state: true },
    _tab: { state: true },
    _state: { state: true },
    _transportError: { state: true },
  };

  constructor() {
    super();
    this.controller = null;
    this._open = false;
    this._tab = 'mixer'; // 'mixer' | 'packets' | 'inputs'
    this._state = null;
    this._transportError = null;
    this._unsub = null;
    this._pollId = null;
  }

  updated(changed) {
    if (changed.has('controller')) {
      this._bindController();
    }
  }

  connectedCallback() {
    super.connectedCallback();
    this._bindController();
    // Refresh mixer live physical outputs at ~8Hz only while panel is open
    this._pollId = setInterval(() => {
      if (this._open && this.controller) {
        this._state = this.controller.getState();
      }
    }, 125);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._unsub) {
      this._unsub();
      this._unsub = null;
    }
    clearInterval(this._pollId);
  }

  _bindController() {
    if (this._unsub) {
      this._unsub();
      this._unsub = null;
    }
    if (!this.controller) return;
    this._state = this.controller.getState();
    this._unsub = this.controller.onUpdate(() => {
      this._state = this.controller.getState();
    });
  }

  async _selectTransport(key) {
    if (!this.controller) return;
    this._transportError = null;
    try {
      await this.controller.connect(key);
    } catch (err) {
      this._transportError = err?.message || String(err);
    }
    this._state = this.controller.getState();
  }

  _onChannelSlide(ch, e) {
    if (!this.controller) return;
    this.controller.setManualOverride(ch, parseFloat(e.target.value));
  }

  _clearOverrides() {
    this.controller?.clearManualOverrides();
  }

  _toggleInvert(output) {
    this.controller?.updateMixerOutput(output.id, { invert: !output.invert });
  }

  _changeEasing(output, e) {
    this.controller?.updateMixerOutput(output.id, { easing: e.target.value });
  }

  _triggerSim(item) {
    this.controller?.triggerSimulatedInput(item.type, {
      ...item.payload,
      source: 'debug-panel',
    });
  }

  render() {
    const st = this._state || this.controller?.getState();
    if (!st) return html``;

    const activeAdapter = st.adapters.find(a => a.key === st.activeKey) || st.adapters[0];
    const lastSeq = st.lastFrame?.seq || 0;
    const overrideCount = Object.keys(st.manualOverrides || {}).length;

    return html`
      <div class="debug-shell">
        <div class="debug-header" @click="${() => { this._open = !this._open; if (this._open && this.controller) this._state = this.controller.getState(); }}">
          <div class="header-left">
            <span class="dot ${activeAdapter?.connected ? 'on' : 'off'}"></span>
            <span class="title">Body HAL</span>
            <span class="transport-badge">${(st.activeKey || 'mock').toUpperCase()}</span>
            <span class="seq-badge">RX #${lastSeq}</span>
            ${overrideCount > 0 ? html`<span class="override-badge">OVR ${overrideCount}</span>` : ''}
          </div>
          <button type="button" class="toggle-btn">
            ${this._open ? '▲ Hide' : '▼ Inspect'}
          </button>
        </div>

        ${this._open ? html`
          <div class="debug-body">
            <!-- Transport Bar -->
            <div class="transport-row">
              ${st.adapters.map(a => html`
                <button
                  type="button"
                  class="transport-btn ${a.key === st.activeKey ? 'active' : ''}"
                  @click="${() => this._selectTransport(a.key)}"
                  title="${a.status}">
                  <span class="dot-sm ${a.connected ? 'on' : 'off'}"></span>
                  ${a.key === 'mock' ? 'Mock 3D' : a.key === 'ble' ? 'BLE NUS' : 'Serial / ESP-NOW'}
                </button>
              `)}
            </div>
            <div class="hw-bar">
              <label class="hw-opt" title="Serial wire framing (Binary COBS for direct USB or ESP-NOW dongle, CRSF for raw ELRS TX)">
                <span>Wire:</span>
                <select class="curve-sel"
                        .value="${st.adapters.find(a => a.key === 'serial')?.framing || 'binary'}"
                        @change="${(e) => this.controller?.configureSerial({ framing: e.target.value })}">
                  <option value="binary">COBS Binary (921.6k)</option>
                  <option value="crsf">ELRS CRSF (420k)</option>
                  <option value="json">JSON Debug (115.2k)</option>
                </select>
              </label>
              <label class="hw-opt" title="Keep the 3D virtual body animating in sync while driving real ESP32 hardware">
                <input type="checkbox" ?checked="${st.mirrorVirtual !== false}"
                       @change="${(e) => this.controller?.setMirrorVirtual(e.target.checked)}">
                <span>Mirror 3D</span>
              </label>
            </div>
            <div class="transport-status">
              ${activeAdapter?.status || ''}
              ${activeAdapter?.linkStats ? html`
                <div class="link-stats">
                  <span>SRC: <strong>${activeAdapter.linkStats.activeSource.toUpperCase()}</strong></span>
                  <span>RSSI: <strong>${activeAdapter.linkStats.rssiDbm} dBm</strong></span>
                  <span>LQ: <strong>${activeAdapter.linkStats.linkQualityPct}%</strong></span>
                  <span>Drops: <strong>${activeAdapter.linkStats.drops}</strong></span>
                  ${activeAdapter.linkStats.vbatMv > 0 ? html`<span>Rail: <strong>${(activeAdapter.linkStats.vbatMv / 1000).toFixed(2)}V</strong></span>` : ''}
                  <span>${activeAdapter.linkStats.failsafe ? '⚠ FAILSAFE' : activeAdapter.linkStats.armed ? '🟢 ARMED' : '🔒 SAFE'}</span>
                </div>
              ` : ''}
              ${this._transportError ? html`<div class="transport-err">⚠ ${this._transportError}</div>` : ''}
            </div>

            <!-- Tabs -->
            <div class="tabs">
              <button type="button" class="tab ${this._tab === 'mixer' ? 'active' : ''}" @click="${() => this._tab = 'mixer'}">
                Channels & Mixer
              </button>
              <button type="button" class="tab ${this._tab === 'packets' ? 'active' : ''}" @click="${() => this._tab = 'packets'}">
                RX Packets (${st.packetHistory.length})
              </button>
              <button type="button" class="tab ${this._tab === 'inputs' ? 'active' : ''}" @click="${() => this._tab = 'inputs'}">
                Sim Inputs (${st.telemetryHistory.length})
              </button>
            </div>

            ${this._tab === 'mixer' ? this._renderMixerTab(st, overrideCount) : ''}
            ${this._tab === 'packets' ? this._renderPacketsTab(st) : ''}
            ${this._tab === 'inputs' ? this._renderInputsTab(st) : ''}
          </div>
        ` : ''}
      </div>
    `;
  }

  _renderMixerTab(st, overrideCount) {
    const ch = st.lastFrame?.channels || {};
    const outputs = st.mixerSnapshot?.outputsList || [];

    return html`
      <div class="section">
        <div class="section-head">
          <span>Normalized RX Channels (Face → Body)</span>
          ${overrideCount > 0 ? html`
            <button type="button" class="mini-btn warn" @click="${this._clearOverrides}">Release Overrides</button>
          ` : html`<span class="hint">Drag to test axis</span>`}
        </div>
        <div class="channel-grid">
          ${AXIS_CHANNELS.map(name => {
            const unipolar = name === 'ledIntensity';
            const val = Number(ch[name] ?? 0);
            const isOverridden = name in (st.manualOverrides || {});
            return html`
              <div class="ch-row ${isOverridden ? 'overridden' : ''}">
                <span class="ch-name">${CHANNEL_LABELS[name] || name}</span>
                <input
                  type="range"
                  min="${unipolar ? 0 : -1}"
                  max="1"
                  step="0.05"
                  .value="${String(val)}"
                  @input="${(e) => this._onChannelSlide(name, e)}">
                <span class="ch-val">${val >= 0 && !unipolar ? '+' : ''}${val.toFixed(2)}</span>
              </div>
            `;
          })}
        </div>
      </div>

      <div class="section">
        <div class="section-head">
          <span>MCU Mixer Outputs (Virtual → Physical)</span>
          <div style="display:flex;gap:4px;">
            ${st.activeKey !== 'mock' ? html`
              <button type="button" class="mini-btn" title="Send current mixer parameters live to ESP32 RAM"
                      @click="${() => this.controller?.pushMixerToHardware()}">Push ESP</button>
              <button type="button" class="mini-btn warn" title="Commit ESP32 mixer parameters to NVS flash"
                      @click="${() => { this.controller?.pushMixerToHardware(); this.controller?.saveMixerToFlash(); }}">Save NVS</button>
            ` : ''}
            <button type="button" class="mini-btn" @click="${() => this.controller?.resetMixer()}">Reset</button>
          </div>
        </div>
        <div class="mixer-list">
          ${outputs.map(o => html`
            <div class="mix-row">
              <div class="mix-id">
                <span class="mix-label">${o.label}</span>
                <span class="mix-pin">${o.pin}</span>
              </div>
              <div class="mix-readout">
                <span class="mix-phys">${o.physical.toFixed(0)}${o.unit}</span>
                <span class="mix-us">${o.unipolar ? `PWM ${o.pulseUs}` : `${o.pulseUs}µs`}</span>
              </div>
              <div class="mix-ctrls">
                <button
                  type="button"
                  class="inv-btn ${o.invert ? 'on' : ''}"
                  @click="${() => this._toggleInvert(o)}"
                  title="Invert servo direction">INV</button>
                <select class="curve-sel" .value="${o.easing}" @change="${(e) => this._changeEasing(o, e)}" title="Response / easing curve">
                  ${EASING_CURVES.map(c => html`<option value="${c}" ?selected="${c === o.easing}">${c}</option>`)}
                </select>
              </div>
            </div>
          `)}
        </div>
      </div>
    `;
  }

  _renderPacketsTab(st) {
    return html`
      <div class="section">
        <div class="section-head">
          <span>Outgoing RX Wire Packets (JSON / Line)</span>
          <button type="button" class="mini-btn" @click="${() => this.controller?.clearPacketHistory()}">Clear</button>
        </div>
        <div class="packet-list">
          ${st.packetHistory.length === 0
            ? html`<div class="empty">No RX packets sent yet.</div>`
            : st.packetHistory.slice(0, 14).map(p => html`
              <div class="pkt-item">
                <div class="pkt-meta">
                  <span class="pkt-seq">#${p.seq}</span>
                  <span class="pkt-src">${p.source}</span>
                  <span class="pkt-bytes">${p.bytes}B · ${p.transport}</span>
                </div>
                <code class="pkt-wire">${p.wire.trim()}</code>
              </div>
            `)}
        </div>
      </div>
    `;
  }

  _renderInputsTab(st) {
    return html`
      <div class="section">
        <div class="section-head">
          <span>Simulated Body Inputs (MCU → Face)</span>
          <span class="hint">Or tap 3D body</span>
        </div>
        <div class="sim-grid">
          ${SIM_INPUTS.map(item => html`
            <button type="button" class="sim-btn" @click="${() => this._triggerSim(item)}">
              <span>${item.icon}</span>
              <span>${item.label}</span>
            </button>
          `)}
        </div>
      </div>

      <div class="section">
        <div class="section-head">
          <span>Recent Telemetry Events</span>
        </div>
        <div class="telem-list">
          ${st.telemetryHistory.length === 0
            ? html`<div class="empty">No body telemetry received yet. Tap a trigger above or click the 3D robot.</div>`
            : st.telemetryHistory.slice(0, 8).map(ev => html`
              <div class="telem-row">
                <span class="telem-type">${ev.type}</span>
                <span class="telem-detail">${ev.label || ev.zone || ev.gesture || ev.buttonId || (ev.batteryPct != null ? `${ev.batteryPct}%` : '')}</span>
                <span class="telem-src">${ev.source}</span>
                <span class="telem-ts">${new Date(ev.ts).toLocaleTimeString()}</span>
              </div>
            `)}
        </div>
      </div>
    `;
  }

  static styles = css`
    :host {
      display: block;
      font-family: system-ui, sans-serif;
    }

    .debug-shell {
      background: #141424;
      border: 1px solid #2a2a40;
      border-radius: 14px;
      overflow: hidden;
    }

    .debug-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 12px;
      cursor: pointer;
      user-select: none;
      background: #141424;
    }

    .debug-header:hover {
      background: #1a1a32;
    }

    .header-left {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }

    .dot, .dot-sm {
      border-radius: 50%;
      display: inline-block;
      flex-shrink: 0;
    }
    .dot { width: 8px; height: 8px; }
    .dot-sm { width: 6px; height: 6px; }
    .dot.on, .dot-sm.on { background: #00C9A7; box-shadow: 0 0 6px #00C9A7; }
    .dot.off, .dot-sm.off { background: #666; }

    .title {
      font-size: 12.5px;
      font-weight: 700;
      color: #eee;
    }

    .transport-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 8px;
      background: rgba(0, 201, 167, 0.16);
      color: #00C9A7;
      letter-spacing: 0.04em;
    }

    .seq-badge {
      font-size: 10.5px;
      font-family: monospace;
      color: #8c8caa;
    }

    .override-badge {
      font-size: 9.5px;
      font-weight: 700;
      padding: 1px 5px;
      border-radius: 6px;
      background: rgba(255, 193, 7, 0.2);
      color: #FFC107;
    }

    .toggle-btn {
      background: transparent;
      border: 1px solid #33334d;
      color: #8c8caa;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 8px;
      cursor: pointer;
    }
    .toggle-btn:hover { border-color: #00C9A7; color: #00C9A7; }

    .debug-body {
      padding: 10px 12px 12px;
      border-top: 1px solid #232338;
      background: #0e0e1b;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .transport-row {
      display: flex;
      gap: 6px;
    }

    .transport-btn {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 5px 8px;
      border-radius: 8px;
      border: 1px solid #2c2c46;
      background: #17172b;
      color: #bbb;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s;
    }
    .transport-btn:hover { border-color: #00C9A7; color: #fff; }
    .transport-btn.active {
      border-color: #00C9A7;
      background: rgba(0, 201, 167, 0.14);
      color: #00C9A7;
    }

    .transport-status {
      font-size: 11px;
      color: #8a8aa8;
    }
    .hw-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 10.5px;
      color: #9a9ab8;
    }
    .hw-opt {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
    }
    .link-stats {
      margin-top: 5px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 5px 8px;
      border-radius: 7px;
      background: #0d0d1a;
      border: 1px solid #242440;
      font-family: monospace;
      font-size: 10px;
      color: #9a9ab8;
    }
    .link-stats strong { color: #00C9A7; }
    .transport-err {
      margin-top: 4px;
      color: #FFC107;
      font-size: 11px;
    }

    .tabs {
      display: flex;
      gap: 4px;
      border-bottom: 1px solid #222238;
      padding-bottom: 6px;
    }

    .tab {
      flex: 1;
      background: transparent;
      border: 1px solid transparent;
      color: #8c8caa;
      font-size: 11px;
      font-weight: 600;
      padding: 5px 6px;
      border-radius: 8px;
      cursor: pointer;
    }
    .tab:hover { color: #eee; background: #17172b; }
    .tab.active {
      color: #00C9A7;
      background: rgba(0, 201, 167, 0.12);
      border-color: rgba(0, 201, 167, 0.35);
    }

    .section {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .section-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #8c8caa;
    }

    .hint {
      font-size: 10px;
      font-weight: 500;
      text-transform: none;
      color: #666680;
    }

    .mini-btn {
      background: #1a1a30;
      border: 1px solid #323250;
      color: #ccc;
      font-size: 10px;
      padding: 2px 7px;
      border-radius: 6px;
      cursor: pointer;
    }
    .mini-btn:hover { border-color: #00C9A7; color: #00C9A7; }
    .mini-btn.warn { border-color: #FFC107; color: #FFC107; }

    .channel-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 5px 10px;
    }

    @media (max-width: 440px) {
      .channel-grid { grid-template-columns: 1fr; }
    }

    .ch-row {
      display: grid;
      grid-template-columns: 72px 1fr 38px;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      background: #141426;
      padding: 4px 6px;
      border-radius: 6px;
      border: 1px solid #222238;
    }
    .ch-row.overridden {
      border-color: rgba(255, 193, 7, 0.55);
    }

    .ch-name { color: #bbb; font-size: 10.5px; white-space: nowrap; }
    .ch-row input[type="range"] { width: 100%; accent-color: #00C9A7; margin: 0; }
    .ch-val { font-family: monospace; font-size: 10.5px; color: #00ffef; text-align: right; }

    .mixer-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .mix-row {
      display: grid;
      grid-template-columns: 1fr auto auto;
      align-items: center;
      gap: 8px;
      background: #141426;
      border: 1px solid #222238;
      border-radius: 7px;
      padding: 5px 8px;
    }

    .mix-id { display: flex; flex-direction: column; min-width: 0; }
    .mix-label { font-size: 11px; font-weight: 600; color: #eee; }
    .mix-pin { font-size: 9.5px; font-family: monospace; color: #757596; }

    .mix-readout {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      font-family: monospace;
    }
    .mix-phys { font-size: 11px; font-weight: 700; color: #00C9A7; }
    .mix-us { font-size: 9.5px; color: #8c8caa; }

    .mix-ctrls {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .inv-btn {
      background: #1b1b32;
      border: 1px solid #333352;
      color: #888;
      font-size: 9.5px;
      font-weight: 700;
      padding: 2px 5px;
      border-radius: 5px;
      cursor: pointer;
    }
    .inv-btn.on {
      background: rgba(255, 193, 7, 0.2);
      border-color: #FFC107;
      color: #FFC107;
    }

    .curve-sel {
      background: #0d0d1a;
      border: 1px solid #2f2f4c;
      color: #ccc;
      font-size: 10px;
      padding: 2px 4px;
      border-radius: 5px;
      outline: none;
    }

    .packet-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-height: 200px;
      overflow-y: auto;
    }

    .pkt-item {
      background: #0a0a14;
      border: 1px solid #1e1e34;
      border-radius: 6px;
      padding: 5px 7px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .pkt-meta {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      font-family: monospace;
      color: #8888a8;
    }
    .pkt-seq { color: #00C9A7; font-weight: 700; }
    .pkt-src { color: #b388ff; }

    .pkt-wire {
      font-family: monospace;
      font-size: 10px;
      color: #cdd6f4;
      white-space: nowrap;
      overflow-x: auto;
      display: block;
    }

    .sim-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 6px;
    }

    .sim-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      background: #181830;
      border: 1px solid #2f2f4e;
      color: #eee;
      font-size: 11.5px;
      font-weight: 600;
      padding: 7px 10px;
      border-radius: 9px;
      cursor: pointer;
      transition: all 0.15s;
    }
    .sim-btn:hover {
      background: #232345;
      border-color: #00C9A7;
      color: #00ffef;
      transform: translateY(-1px);
    }

    .telem-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-height: 140px;
      overflow-y: auto;
    }

    .telem-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 10.5px;
      background: #0b0b16;
      border: 1px solid #1e1e32;
      border-radius: 6px;
      padding: 4px 7px;
    }
    .telem-type {
      text-transform: uppercase;
      font-size: 9.5px;
      font-weight: 700;
      padding: 1px 5px;
      border-radius: 4px;
      background: rgba(108, 99, 255, 0.2);
      color: #b388ff;
    }
    .telem-detail { flex: 1; color: #eee; font-weight: 500; }
    .telem-src { font-family: monospace; font-size: 9.5px; color: #757596; }
    .telem-ts { font-family: monospace; font-size: 9.5px; color: #666; }

    .empty {
      font-size: 11px;
      color: #666680;
      text-align: center;
      padding: 10px;
    }
  `;
}

if (!customElements.get('tc-body-debug')) {
  customElements.define('tc-body-debug', BodyDebugPanel);
}
