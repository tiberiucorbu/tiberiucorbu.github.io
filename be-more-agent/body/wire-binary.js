/**
 * Compact Binary Wire Protocol (v2) with COBS Framing + CRC-16/CCITT-FALSE
 * and optional CRSF (ELRS 0x16 RC_CHANNELS_PACKED) encoder.
 *
 * Byte-for-byte matched with `be-more-body-fw/shared/wire_protocol.h` so Chrome
 * Web Serial (direct USB or USB ESP-NOW dongle) and Web Bluetooth (GATT NUS)
 * speak one zero-drop binary protocol without JSON overhead or delimiter bugs.
 *
 * Packet layout (before COBS encoding; 0x00 is the frame delimiter):
 *   CMD_FRAME (0x01) — 25 bytes:
 *     [0]     uint8  type = 0x01
 *     [1..2]  uint16 seq (LE)
 *     [3..18] 8 x int16 axes scaled * 10000 (LE):
 *             headPan, headTilt, headRoll, leftArm, rightArm, bodyBounce, bodySpin, ledIntensity
 *     [19]    uint8  emotionId
 *     [20]    uint8  trickId
 *     [21..22] uint16 durationMs (LE)
 *     [23..24] uint16 crc16 (LE, CCITT-FALSE over bytes [0..22])
 *
 *   TELEM_FRAME (0x02) — 22 bytes:
 *     [0]     uint8  type = 0x02
 *     [1]     uint8  activeSource (0=none, 1=crsf, 2=usb, 3=espnow, 4=ble)
 *     [2]     int8   rssiDbm (e.g. -52; 0 if wired)
 *     [3]     uint8  linkQualityPct (0..100)
 *     [4..5]  uint16 rxSeqAck (LE)
 *     [6..7]  uint16 drops (LE)
 *     [8..9]  uint16 vbatMv (LE, e.g. 5120 = 5.12V)
 *     [10]    uint8  touchMask (bit0=head, bit1=torso, bit2=left-hand, bit3=right-hand)
 *     [11]    uint8  buttonMask (bit0=chest, bit1=aux)
 *     [12]    uint8  imuGesture (0=none, 1=lift, 2=shake, 3=tap)
 *     [13]    uint8  flags (bit0=armed, bit1=failsafe)
 *     [14..15] int16 ax (milli-g, LE)
 *     [16..17] int16 ay (milli-g, LE)
 *     [18..19] int16 az (milli-g, LE)
 *     [20..21] uint16 crc16 (LE, over bytes [0..19])
 *
 *   MIXER_SET (0x03) — 20 bytes:
 *     [0]     uint8  type = 0x03
 *     [1]     uint8  outputIdx (0..7)
 *     [2]     uint8  flags (bit0=enabled, bit1=invert)
 *     [3]     uint8  inputChannelIdx (0..7)
 *     [4..5]  int16  weight (x1000, LE)
 *     [6..7]  int16  trim (x1000, LE)
 *     [8..9]  uint16 minUs (LE)
 *     [10..11] uint16 maxUs (LE)
 *     [12..13] uint16 slewRate (x100, LE)
 *     [14..15] uint16 expo (x1000, LE)
 *     [16..17] uint16 deadband (x1000, LE)
 *     [18..19] uint16 crc16 (LE, over bytes [0..17])
 *
 *   MIXER_SAVE (0x04) — 4 bytes:
 *     [0]     uint8  type = 0x04
 *     [1]     uint8  magic = 0x5A
 *     [2..3]  uint16 crc16 (LE, over bytes [0..1])
 */

import { AXIS_CHANNELS, DEFAULT_AXES, clampAxis } from './protocol.js';

export const PKT_CMD        = 0x01;
export const PKT_TELEM      = 0x02;
export const PKT_MIXER_SET  = 0x03;
export const PKT_MIXER_SAVE = 0x04;
export const PKT_PING       = 0x05;

export const CMD_FRAME_LEN   = 25;
export const TELEM_FRAME_LEN = 22;
export const MIXER_SET_LEN   = 20;
export const MIXER_SAVE_LEN  = 4;

export const SOURCE_NAMES = Object.freeze(['none', 'crsf', 'usb', 'espnow', 'ble']);

export const EMOTION_IDS = Object.freeze([
  'idle', 'listening', 'thinking', 'speaking', 'loading', 'error', 'sleeping',
  'hungry', 'happy', 'hearts', 'love', 'stars', 'wide', 'squint', 'dizzy',
  'wink-left', 'wink-right', 'look-left', 'look-right', 'look-up', 'look-down', 'rolling',
]);

export const TRICK_IDS = Object.freeze([
  '', 'flip', 'spin', 'bounce', 'wiggle', 'sleep',
]);

export const TOUCH_ZONES = Object.freeze(['head', 'torso', 'left-hand', 'right-hand']);
export const IMU_GESTURES = Object.freeze(['', 'lift', 'shake', 'tap']);

/**
 * CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, no final XOR).
 */
export function crc16Ccitt(bytes, length = bytes.length) {
  let crc = 0xffff;
  for (let i = 0; i < length; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xffff) : ((crc << 1) & 0xffff);
    }
  }
  return crc;
}

/**
 * Consistent Overhead Byte Stuffing (COBS) encode + trailing 0x00 frame delimiter.
 */
export function cobsEncode(src) {
  const out = new Uint8Array(src.length + Math.ceil(src.length / 254) + 2);
  let readIdx = 0;
  let writeIdx = 1;
  let codeIdx = 0;
  let code = 1;

  while (readIdx < src.length) {
    const b = src[readIdx++];
    if (b === 0) {
      out[codeIdx] = code;
      codeIdx = writeIdx++;
      code = 1;
    } else {
      out[writeIdx++] = b;
      code++;
      if (code === 0xff) {
        out[codeIdx] = code;
        codeIdx = writeIdx++;
        code = 1;
      }
    }
  }
  out[codeIdx] = code;
  out[writeIdx++] = 0x00; // frame delimiter
  return out.subarray(0, writeIdx);
}

/**
 * COBS decode (input WITHOUT the trailing 0x00 delimiter). Returns null if malformed.
 */
export function cobsDecode(src) {
  if (!src || src.length === 0) return null;
  const out = new Uint8Array(src.length);
  let readIdx = 0;
  let writeIdx = 0;

  while (readIdx < src.length) {
    const code = src[readIdx++];
    if (code === 0) return null;
    const copyLen = code - 1;
    if (readIdx + copyLen > src.length) return null;
    for (let i = 0; i < copyLen; i++) {
      const b = src[readIdx++];
      if (b === 0) return null;
      out[writeIdx++] = b;
    }
    if (code < 0xff && readIdx < src.length) {
      out[writeIdx++] = 0;
    }
  }
  return out.subarray(0, writeIdx);
}

/**
 * Streaming COBS frame extractor: feed arbitrary Uint8Array chunks from Serial/BLE
 * and receive decoded raw packets (with verified length).
 */
export class CobsStreamDecoder {
  constructor(maxFrameBytes = 256) {
    this._buf = new Uint8Array(maxFrameBytes);
    this._len = 0;
    this.badFrames = 0;
  }

  reset() {
    this._len = 0;
  }

  push(chunk, onPacket) {
    for (let i = 0; i < chunk.length; i++) {
      const b = chunk[i];
      if (b === 0x00) {
        if (this._len > 0) {
          const decoded = cobsDecode(this._buf.subarray(0, this._len));
          this._len = 0;
          if (decoded && decoded.length >= 4) {
            onPacket(decoded);
          } else {
            this.badFrames++;
          }
        }
      } else if (this._len < this._buf.length) {
        this._buf[this._len++] = b;
      } else {
        // Overflow: drop corrupt run until next 0x00 delimiter
        this._len = 0;
        this.badFrames++;
      }
    }
  }
}

/**
 * Encode a normalized ChannelFrame into a COBS-delimited binary CMD_FRAME (0x01).
 */
export function encodeBinaryCmdFrame(frame) {
  const raw = new Uint8Array(CMD_FRAME_LEN);
  const view = new DataView(raw.buffer);
  const ch = frame.channels || DEFAULT_AXES;

  view.setUint8(0, PKT_CMD);
  view.setUint16(1, (frame.seq ?? 0) & 0xffff, true);

  for (let i = 0; i < AXIS_CHANNELS.length; i++) {
    const key = AXIS_CHANNELS[i];
    const v = clampAxis(ch[key] ?? 0, -1, 1);
    view.setInt16(3 + i * 2, Math.round(v * 10000), true);
  }

  const emIdx = Math.max(0, EMOTION_IDS.indexOf(frame.emotion || 'idle'));
  const trIdx = Math.max(0, TRICK_IDS.indexOf(frame.trick || ''));
  view.setUint8(19, emIdx);
  view.setUint8(20, trIdx);
  view.setUint16(21, Math.max(40, Math.min(5000, Math.round(frame.durationMs ?? 320))), true);

  const crc = crc16Ccitt(raw, 23);
  view.setUint16(23, crc, true);
  return cobsEncode(raw);
}

/**
 * Decode a raw (COBS-decoded) CMD_FRAME (0x01) — useful for unit tests & loopback diagnostics.
 */
export function decodeBinaryCmdFrame(raw) {
  if (!raw || raw.length !== CMD_FRAME_LEN || raw[0] !== PKT_CMD) return null;
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const expected = crc16Ccitt(raw, 23);
  if (view.getUint16(23, true) !== expected) return null;

  const channels = {};
  for (let i = 0; i < AXIS_CHANNELS.length; i++) {
    channels[AXIS_CHANNELS[i]] = view.getInt16(3 + i * 2, true) / 10000;
  }
  return {
    type: PKT_CMD,
    seq: view.getUint16(1, true),
    channels,
    emotion: EMOTION_IDS[view.getUint8(19)] || 'idle',
    trick: TRICK_IDS[view.getUint8(20)] || null,
    durationMs: view.getUint16(21, true),
  };
}

/**
 * Decode a raw (COBS-decoded) TELEM_FRAME (0x02) from the ESP32 into structured telemetry.
 */
export function decodeBinaryTelemetryFrame(raw) {
  if (!raw || raw.length !== TELEM_FRAME_LEN || raw[0] !== PKT_TELEM) return null;
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const expected = crc16Ccitt(raw, 20);
  if (view.getUint16(20, true) !== expected) return null;

  const sourceIdx = view.getUint8(1);
  const flags = view.getUint8(13);
  const touchMask = view.getUint8(10);
  const buttonMask = view.getUint8(11);
  const gestureIdx = view.getUint8(12);
  const vbatMv = view.getUint16(8, true);

  return {
    type: PKT_TELEM,
    activeSource: SOURCE_NAMES[sourceIdx] || 'none',
    rssiDbm: view.getInt8(2),
    linkQualityPct: view.getUint8(3),
    rxSeqAck: view.getUint16(4, true),
    drops: view.getUint16(6, true),
    vbatMv,
    batteryPct: vbatMv > 0 ? Math.max(0, Math.min(100, Math.round(((vbatMv - 6400) / (8400 - 6400)) * 100))) : null,
    touchMask,
    touchedZones: TOUCH_ZONES.filter((_, idx) => (touchMask & (1 << idx)) !== 0),
    buttonMask,
    imuGesture: IMU_GESTURES[gestureIdx] || null,
    armed: (flags & 0x01) !== 0,
    failsafe: (flags & 0x02) !== 0,
    imu: {
      ax: view.getInt16(14, true) / 1000,
      ay: view.getInt16(16, true) / 1000,
      az: view.getInt16(18, true) / 1000,
    },
    ts: Date.now(),
  };
}

/**
 * Encode a single mixer output config entry into COBS binary MIXER_SET (0x03).
 */
export function encodeMixerSetFrame(outputIdx, cfg) {
  const raw = new Uint8Array(MIXER_SET_LEN);
  const view = new DataView(raw.buffer);

  const primary = cfg.inputs?.[0] || { channel: 'headPan', weight: 1.0 };
  const chIdx = Math.max(0, AXIS_CHANNELS.indexOf(primary.channel));
  const flags = (cfg.enabled !== false ? 0x01 : 0x00) | (cfg.invert ? 0x02 : 0x00);

  view.setUint8(0, PKT_MIXER_SET);
  view.setUint8(1, outputIdx & 0xff);
  view.setUint8(2, flags);
  view.setUint8(3, chIdx);
  view.setInt16(4, Math.round(clampAxis(primary.weight ?? 1, -2, 2) * 1000), true);
  view.setInt16(6, Math.round(clampAxis(cfg.trim ?? 0, -1, 1) * 1000), true);
  view.setUint16(8, Math.max(500, Math.min(2500, Math.round(cfg.minUs ?? 1000))), true);
  view.setUint16(10, Math.max(500, Math.min(2500, Math.round(cfg.maxUs ?? 2000))), true);
  view.setUint16(12, Math.max(10, Math.min(2000, Math.round((cfg.slewRate ?? 4.5) * 100))), true);
  view.setUint16(14, Math.max(0, Math.min(1000, Math.round((cfg.expo ?? 0) * 1000))), true);
  view.setUint16(16, Math.max(0, Math.min(500, Math.round((cfg.deadband ?? 0.01) * 1000))), true);
  view.setUint16(18, crc16Ccitt(raw, 18), true);
  return cobsEncode(raw);
}

/**
 * Encode a MIXER_SAVE (0x04) command to persist current mixer config into ESP32 NVS flash.
 */
export function encodeMixerSaveFrame() {
  const raw = new Uint8Array(MIXER_SAVE_LEN);
  const view = new DataView(raw.buffer);
  view.setUint8(0, PKT_MIXER_SAVE);
  view.setUint8(1, 0x5a);
  view.setUint16(2, crc16Ccitt(raw, 2), true);
  return cobsEncode(raw);
}

// ============================================================================
//  Optional Raw CRSF (ELRS 0x16 RC_CHANNELS_PACKED) Encoder — 26 bytes
// ============================================================================

function crc8DvbS2(bytes, start, end) {
  let crc = 0;
  for (let i = start; i < end; i++) {
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x80) ? (((crc << 1) ^ 0xd5) & 0xff) : ((crc << 1) & 0xff);
    }
  }
  return crc;
}

/**
 * Encode a ChannelFrame into a standard 26-byte CRSF RC_CHANNELS_PACKED (0x16) frame
 * (16 x 11-bit channels: 172..1811, center 992) for driving an ELRS TX module directly over UART.
 */
export function encodeCrsfRcFrame(frame) {
  const ch = frame.channels || DEFAULT_AXES;
  const vals = new Uint16Array(16).fill(992);

  for (let i = 0; i < AXIS_CHANNELS.length; i++) {
    const key = AXIS_CHANNELS[i];
    const norm = key === 'ledIntensity'
      ? clampAxis(ch[key] ?? 0, 0, 1) * 2 - 1
      : clampAxis(ch[key] ?? 0, -1, 1);
    vals[i] = Math.round(992 + norm * 819); // 173..1811
  }
  // CH9 = emotionId, CH10 = trickId
  vals[8] = 172 + Math.min(25, Math.max(0, EMOTION_IDS.indexOf(frame.emotion || 'idle'))) * 64;
  vals[9] = 172 + Math.min(10, Math.max(0, TRICK_IDS.indexOf(frame.trick || ''))) * 160;

  const pkt = new Uint8Array(26);
  pkt[0] = 0xc8; // CRSF sync (FC/Flight controller address)
  pkt[1] = 24;   // Length (type + 22 payload + crc)
  pkt[2] = 0x16; // CRSF_FRAMETYPE_RC_CHANNELS_PACKED

  let bitPos = 0;
  for (let c = 0; c < 16; c++) {
    let v = vals[c] & 0x7ff;
    for (let b = 0; b < 11; b++) {
      if (v & (1 << b)) {
        pkt[3 + (bitPos >> 3)] |= 1 << (bitPos & 7);
      }
      bitPos++;
    }
  }
  pkt[25] = crc8DvbS2(pkt, 2, 25);
  return pkt;
}
