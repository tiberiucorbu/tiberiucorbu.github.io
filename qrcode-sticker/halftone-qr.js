/**
 * Halftone QR Code Generator & Dithering Engine
 *
 * Implements ISO/IEC 18004 QR code generation with mask-fitting and
 * multi-algorithm halftone dithering (Floyd-Steinberg, Atkinson, Bayer 4x4, Threshold).
 */

// Minimal ISO/IEC 18004 QR Code Encoder (byte mode, versions 1-40, ECL L/M/Q/H)
export const QR = (() => {
  const ECL = { L: 0, M: 1, Q: 2, H: 3 };
  const FORMAT_BITS = [1, 0, 3, 2];
  const ECC_PER_BLOCK = [
    [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
  ];
  const NUM_BLOCKS = [
    [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
  ];

  function rawModules(ver) {
    let r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const na = Math.floor(ver / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }

  const dataCodewords = (ver, e) =>
    Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[e][ver] * NUM_BLOCKS[e][ver];

  function gmul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }

  function rsDivisor(deg) {
    const r = new Array(deg).fill(0);
    r[deg - 1] = 1;
    let root = 1;
    for (let i = 0; i < deg; i++) {
      for (let j = 0; j < deg; j++) {
        r[j] = gmul(r[j], root);
        if (j + 1 < deg) r[j] ^= r[j + 1];
      }
      root = gmul(root, 2);
    }
    return r;
  }

  function rsRemainder(data, div) {
    const r = div.map(() => 0);
    for (const b of data) {
      const f = b ^ r.shift();
      r.push(0);
      div.forEach((c, i) => (r[i] ^= gmul(c, f)));
    }
    return r;
  }

  function alignPositions(ver, size) {
    if (ver === 1) return [];
    const na = Math.floor(ver / 7) + 2;
    const step = Math.floor((ver * 8 + na * 3 + 5) / (na * 4 - 4)) * 2;
    const res = [6];
    for (let pos = size - 7; res.length < na; pos -= step) res.splice(1, 0, pos);
    return res;
  }

  const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
  ];

  function encode(bytes, eclName = 'H', minVersion = 1, maskChooser = null) {
    const e = ECL[eclName] ?? 3;
    let ver;
    for (ver = Math.max(1, minVersion); ver <= 40; ver++) {
      const ccBits = ver <= 9 ? 8 : 16;
      if (4 + ccBits + 8 * bytes.length <= dataCodewords(ver, e) * 8) break;
    }
    if (ver > 40) throw new Error('Text too long for a QR code at this error-correction level');
    const ccBits = ver <= 9 ? 8 : 16;
    const capBits = dataCodewords(ver, e) * 8;

    // Bit stream
    const bits = [];
    const put = (v, n) => {
      for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
    };
    put(4, 4); // Byte mode indicator
    put(bytes.length, ccBits);
    for (const b of bytes) put(b, 8);
    put(0, Math.min(4, capBits - bits.length)); // Terminator
    put(0, (8 - (bits.length % 8)) % 8); // Pad to byte boundary
    for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) put(pad, 8);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      data.push(v);
    }

    // Error correction + interleaving
    const nb = NUM_BLOCKS[e][ver];
    const eccLen = ECC_PER_BLOCK[e][ver];
    const rawCw = Math.floor(rawModules(ver) / 8);
    const nShort = nb - (rawCw % nb);
    const shortLen = Math.floor(rawCw / nb);
    const div = rsDivisor(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
      const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
      k += dat.length;
      const ecc = rsRemainder(dat, div);
      if (i < nShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    const cw = [];
    for (let i = 0; i < blocks[0].length; i++) {
      blocks.forEach((b, j) => {
        if (i !== shortLen - eccLen || j >= nShort) cw.push(b[i]);
      });
    }

    // Function patterns
    const size = ver * 4 + 17;
    const M = Array.from({ length: size }, () => new Array(size).fill(false));
    const F = Array.from({ length: size }, () => new Array(size).fill(false));
    const setF = (x, y, d) => {
      M[y][x] = d;
      F[y][x] = true;
    };

    // Timing lines
    for (let i = 0; i < size; i++) {
      setF(6, i, i % 2 === 0);
      setF(i, 6, i % 2 === 0);
    }

    // Finder patterns (3 corners)
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          if (x >= 0 && x < size && y >= 0 && y < size) {
            setF(x, y, d !== 2 && d !== 4);
          }
        }
      }
    }

    // Alignment patterns
    const ap = alignPositions(ver, size);
    const na = ap.length;
    for (let i = 0; i < na; i++) {
      for (let j = 0; j < na; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            setF(ap[i] + dx, ap[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          }
        }
      }
    }

    // Format information
    const drawFormat = (mask) => {
      const d = (FORMAT_BITS[e] << 3) | mask;
      let r = d;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((d << 10) | r) ^ 0x5412;
      const g = (i) => ((b >>> i) & 1) !== 0;
      for (let i = 0; i <= 5; i++) setF(8, i, g(i));
      setF(8, 7, g(6));
      setF(8, 8, g(7));
      setF(7, 8, g(8));
      for (let i = 9; i < 15; i++) setF(14 - i, 8, g(i));
      for (let i = 0; i < 8; i++) setF(size - 1 - i, 8, g(i));
      for (let i = 8; i < 15; i++) setF(8, size - 15 + i, g(i));
      setF(8, size - 8, true);
    };
    drawFormat(0);

    // Version information (version >= 7)
    if (ver >= 7) {
      let r = ver;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const b = (ver << 12) | r;
      for (let i = 0; i < 18; i++) {
        const bit = ((b >>> i) & 1) !== 0;
        const a = size - 11 + (i % 3);
        const c = Math.floor(i / 3);
        setF(a, c, bit);
        setF(c, a, bit);
      }
    }

    // Data placement (zigzag)
    let bitIdx = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < size; v++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const up = ((right + 1) & 2) === 0;
          const y = up ? size - 1 - v : v;
          if (!F[y][x] && bitIdx < cw.length * 8) {
            M[y][x] = ((cw[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
            bitIdx++;
          }
        }
      }
    }

    // Mask evaluation: maskChooser(M_masked, F, size) returns a score (lower is better)
    const score = maskChooser || defaultPenalty;
    let best = 0;
    let bestScore = Infinity;
    const apply = (m) => {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (!F[y][x] && MASKS[m](x, y)) M[y][x] = !M[y][x];
        }
      }
    };

    for (let m = 0; m < 8; m++) {
      apply(m);
      drawFormat(m);
      const s = score(M, F, size);
      if (s < bestScore) {
        bestScore = s;
        best = m;
      }
      apply(m); // unapply
    }
    apply(best);
    drawFormat(best);
    return { size, version: ver, mask: best, modules: M, isFunc: F, ecl: eclName };
  }

  function defaultPenalty(M, F, n) {
    let p = 0;
    for (let y = 0; y < n; y++) {
      let run = 1, runH = 1;
      for (let x = 1; x < n; x++) {
        if (M[y][x] === M[y][x - 1]) {
          run++;
          if (run === 5) p += 3;
          else if (run > 5) p++;
        } else run = 1;
        if (M[x][y] === M[x - 1][y]) {
          runH++;
          if (runH === 5) p += 3;
          else if (runH > 5) p++;
        } else runH = 1;
      }
    }
    for (let y = 0; y < n - 1; y++) {
      for (let x = 0; x < n - 1; x++) {
        const c = M[y][x];
        if (c === M[y][x + 1] && c === M[y + 1][x] && c === M[y + 1][x + 1]) p += 3;
      }
    }
    let dark = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (M[y][x]) dark++;
      }
    }
    p += Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
    return p;
  }

  return { encode, alignPositions };
})();

// 4x4 Bayer ordered dithering matrix
export const BAYER = [
   0,  8,  2, 10,
  12,  4, 14,  6,
   3, 11,  1,  9,
  15,  7, 13,  5
];

/**
 * Dithers a normalized grayscale Float32Array into a Uint8Array of 1s (dark) and 0s (light).
 *
 * @param {Float32Array} gray Array of size W * W, values in [0, 1]
 * @param {number} W Pixel width/height
 * @param {'fs'|'atkinson'|'bayer'|'thr'} mode Dithering algorithm
 * @returns {Uint8Array} Binary pixels (1 = dark, 0 = light)
 */
export function dither(gray, W, mode = 'fs') {
  const out = new Uint8Array(W * W);
  const e = Float32Array.from(gray);

  if (mode === 'thr' || mode === 'bayer') {
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const t = mode === 'thr' ? 0.5 : (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
        out[y * W + x] = e[y * W + x] < t ? 1 : 0;
      }
    }
    return out;
  }

  const spread = mode === 'fs'
    ? [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]
    : [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]];

  for (let y = 0; y < W; y++) {
    const rev = mode === 'fs' && (y & 1); // serpentine scan for Floyd-Steinberg
    for (let i = 0; i < W; i++) {
      const x = rev ? W - 1 - i : i;
      const p = y * W + x;
      const old = e[p];
      const nv = old < 0.5 ? 0 : 1;
      out[p] = nv ? 0 : 1;
      const err = old - nv;
      for (const [dx0, dy, w] of spread) {
        const dx = rev ? -dx0 : dx0;
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && xx < W && yy < W) {
          e[yy * W + xx] += err * w;
        }
      }
    }
  }
  return out;
}

/** Separable box blur (edge pixels repeat), radius r. Used for the local-contrast step. */
export function boxBlur(src, W, r) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const k = 2 * r + 1;
  for (let y = 0; y < W; y++) {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[y * W + Math.min(W - 1, Math.max(0, i))];
    for (let x = 0; x < W; x++) {
      tmp[y * W + x] = sum / k;
      sum += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += tmp[Math.min(W - 1, Math.max(0, i)) * W + x];
    for (let y = 0; y < W; y++) {
      out[y * W + x] = sum / k;
      sum += tmp[Math.min(W - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
  return out;
}

/**
 * The tone stage in front of the dither, for a W x W picture of values 0..1 (0 = black).
 *
 *   autoLevels   stretch the picture so its 2nd..98th percentile fill the range
 *   blackPoint / whitePoint   the levels: everything darker than blackPoint becomes black, everything lighter than whitePoint
 *                becomes white, the tones in between are stretched to fill the range. blackPoint 0.5 = "highlights only" (the shadows
 *                are given up, the light tones get the whole range), whitePoint 0.5 = "shadows only".
 *   gamma        midtones: above 1 lightens, below 1 darkens, black and white stay put
 *   detail       local contrast (unsharp mask): 0 = off, 1 = strong. Makes a 1-bit picture read much better.
 *   contrast / brightness   the original linear controls, applied last. With every other option at its default the result is
 *                exactly what the old single contrast/brightness step gave.
 */
export function toneMap(v, W, o = {}) {
  const { contrast = 1.3, brightness = 0, blackPoint = 0, whitePoint = 1, gamma = 1, detail = 0, autoLevels = false } = o;
  const n = v.length;
  const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  let src = v;
  if (autoLevels) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[Math.min(255, Math.floor(clamp(v[i]) * 255))]++;
    const cut = n * 0.02;
    let acc = 0, lo = 0, hi = 255;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > cut) { lo = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > cut) { hi = i; break; } }
    if (hi - lo > 8) {
      src = new Float32Array(n);
      for (let i = 0; i < n; i++) src[i] = clamp((v[i] - lo / 255) / ((hi - lo) / 255));
    }
  }
  const span = Math.max(0.02, whitePoint - blackPoint);
  const g = 1 / Math.max(0.05, gamma);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = clamp((src[i] - blackPoint) / span);
    out[i] = g === 1 ? t : Math.pow(t, g);
  }
  if (detail > 0) {
    const blur = boxBlur(out, W, Math.max(2, Math.round(W * 0.04)));
    for (let i = 0; i < n; i++) out[i] = clamp(out[i] + detail * (out[i] - blur[i]));
  }
  for (let i = 0; i < n; i++) out[i] = clamp((out[i] - 0.5) * contrast + 0.5 + brightness);
  return out;
}

/**
 * Extracts normalized grayscale Float32Array from an image element or canvas.
 */
export function extractGrayscale(srcImage, W, options = {}) {
  const {
    contrast = 1.3,
    brightness = 0,
    zoom = 1,
    focusX = 0.5,
    focusY = 0.5,
    invert = false,
    blackPoint = 0,
    whitePoint = 1,
    gamma = 1,
    detail = 0,
    autoLevels = false
  } = options;

  let canvas;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(W, W);
  } else {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = W;
  }
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, W);

  const iw = srcImage.naturalWidth || srcImage.width || W;
  const ih = srcImage.naturalHeight || srcImage.height || W;
  const s = Math.min(iw, ih) / Math.max(0.1, zoom); // the square crop window
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  // focusX/focusY place the window inside the picture (never outside it); 0.5 = centred, 0 = against the left/top edge.
  const sx = (iw - s) * clamp01(focusX);
  const sy = (ih - s) * clamp01(focusY);

  g.imageSmoothingQuality = 'high';
  g.drawImage(srcImage, sx, sy, s, s, 0, 0, W, W);

  const d = g.getImageData(0, 0, W, W).data;
  const out = new Float32Array(W * W);

  for (let i = 0; i < W * W; i++) {
    let v = (0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]) / 255;
    out[i] = invert ? 1 - v : v;
  }
  return toneMap(out, W, { contrast, brightness, blackPoint, whitePoint, gamma, detail, autoLevels });
}

/**
 * Estimates the fraction of mid-tone pixels to determine whether an image is a photo.
 */
export function midToneFraction(img) {
  const S = 256;
  let canvas;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(S, S);
  } else {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
  }
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const iw = img.naturalWidth || img.width || S;
  const ih = img.naturalHeight || img.height || S;
  const side = Math.min(iw, ih);
  g.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, S, S);
  let d;
  try {
    d = g.getImageData(0, 0, S, S).data;
  } catch (e) {
    return 0;
  }
  let mid = 0;
  for (let i = 0; i < S * S; i++) {
    const v = (0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]) / 255;
    if (v >= 0.18 && v <= 0.82) mid++;
  }
  return mid / (S * S);
}

/**
 * Renders human-readable text onto an offscreen canvas to be used as halftone QR artwork.
 */
export function renderTextArtCanvas(text, size = 512, options = {}) {
  const {
    fontFamily = 'Impact, -apple-system, system-ui, sans-serif',
    fontWeight = '900',
    color = '#000000',
    background = '#ffffff',
    padding = 0.12,
    lineHeight = 1.05
  } = options;

  let canvas;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(size, size);
  } else {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
  }
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, size, size);

  if (!text || !text.trim()) return canvas;

  const rawLines = text.trim().split('\n').filter(Boolean);
  const maxW = size * (1 - padding * 2);
  const maxH = size * (1 - padding * 2);

  // Auto-fit font size based on number of lines and width
  let fontSize = Math.floor(size / (rawLines.length * 1.3));
  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;

  const longest = rawLines.reduce((acc, l) => {
    const w = ctx.measureText(l).width;
    return w > acc ? w : acc;
  }, 0);

  if (longest > maxW && longest > 0) {
    fontSize = Math.floor(fontSize * (maxW / longest));
  }
  if (rawLines.length * fontSize * lineHeight > maxH) {
    fontSize = Math.floor(maxH / (rawLines.length * lineHeight));
  }
  fontSize = Math.max(16, fontSize);

  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const totalH = rawLines.length * fontSize * lineHeight;
  const startY = (size - totalH) / 2 + (fontSize * lineHeight) / 2;

  rawLines.forEach((line, i) => {
    ctx.fillText(line, size / 2, startY + i * fontSize * lineHeight);
  });

  return canvas;
}

/**
 * Main Halftone QR generation pipeline.
 */
export function generateHalftoneQR(options) {
  const {
    text = '',
    image = null,
    ecl = 'H',
    minVersion = 0,
    sub = [3, 1], // [SUB, C] e.g. [3, 1] -> 3x3 grid, 1x1 center dot
    ditherMode = 'fs',
    protect = 'finders', // 'finders' | 'all' | 'none'
    maskFit = true,
    contrast = 1.3,
    brightness = 0,
    zoom = 1,
    focusX = 0.5,
    focusY = 0.5,
    invert = false,
    blackPoint = 0,
    whitePoint = 1,
    gamma = 1,
    detail = 0,
    autoLevels = false,
    quietZone = 4,
    darkColor = '#000000',
    lightColor = '#ffffff',
    transparent = false // no paper colour at all: the light modules and the margin are see-through
  } = options;

  const bytes = new TextEncoder().encode(text || ' ');
  const [SUB, C] = sub;
  const off = (SUB - C) / 2;

  // Initial encode to know QR module dimensions
  let q = QR.encode(bytes, ecl, Math.max(1, minVersion));
  const n = q.size;
  const W = n * SUB;

  let gray;
  if (image) {
    gray = extractGrayscale(image, W, { contrast, brightness, zoom, focusX, focusY, invert, blackPoint, whitePoint, gamma, detail, autoLevels });
  } else {
    gray = new Float32Array(W * W).fill(1.0); // plain white
  }

  // Mask fitting: choose the ISO QR mask that best aligns with image brightness
  if (maskFit && image) {
    const want = [];
    for (let y = 0; y < n; y++) {
      want.push([]);
      for (let x = 0; x < n; x++) {
        let s = 0;
        for (let dy = 0; dy < SUB; dy++) {
          for (let dx = 0; dx < SUB; dx++) {
            s += gray[(y * SUB + dy) * W + x * SUB + dx];
          }
        }
        want[y].push(s / (SUB * SUB) < 0.5); // true if dark
      }
    }
    q = QR.encode(bytes, ecl, Math.max(1, minVersion), (M, F, size) => {
      let bad = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (!F[y][x] && M[y][x] !== want[y][x]) bad++;
        }
      }
      return bad;
    });
  }

  // Dither the image to 1-bit
  const pic = image ? dither(gray, W, ditherMode) : new Uint8Array(W * W).fill(0);
  const N = (n + 2 * quietZone) * SUB;
  const bits = new Uint8Array(N * N);

  const finder = (x, y) => (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dark = q.modules[y][x] ? 1 : 0;
      const solid = protect === 'all' ? q.isFunc[y][x] : protect === 'finders' ? finder(x, y) : false;
      for (let dy = 0; dy < SUB; dy++) {
        for (let dx = 0; dx < SUB; dx++) {
          const centre = dy >= off && dy < off + C && dx >= off && dx < off + C;
          const v = solid || centre ? dark : pic[(y * SUB + dy) * W + x * SUB + dx];
          bits[((y + quietZone) * SUB + dy) * N + (x + quietZone) * SUB + dx] = v;
        }
      }
    }
  }

  const hexToRgb = (h) => {
    let clean = h.replace('#', '');
    if (clean.length === 3) clean = clean.split('').map((c) => c + c).join('');
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  };

  const drawTo = (canvas, targetSize = 1024, canvasOptions = {}) => {
    const { label = '', footer = '', offsetY = 0, sticker = null, stickerSize = 0.24, stickerPlate = 'none' } = canvasOptions;
    const p = Math.max(1, Math.round(targetSize / N));
    const qrPx = N * p;

    const extraTop = label ? 100 : 0;
    const extraBottom = footer ? 80 : 0;
    canvas.width = qrPx;
    canvas.height = qrPx + extraTop + extraBottom;

    const g = canvas.getContext('2d');
    if (transparent) g.clearRect(0, 0, canvas.width, canvas.height);
    else {
      g.fillStyle = lightColor;
      g.fillRect(0, 0, canvas.width, canvas.height);
    }

    if (label) {
      g.fillStyle = darkColor;
      g.font = `bold ${Math.max(24, Math.round(qrPx * 0.055))}px sans-serif`;
      g.textAlign = 'center';
      g.fillText(label, qrPx / 2, extraTop * 0.7);
    }

    const imgData = g.createImageData(qrPx, qrPx);
    const d = imgData.data;
    const D = hexToRgb(darkColor);
    const L = hexToRgb(lightColor);

    for (let y = 0; y < qrPx; y++) {
      const row = Math.floor(y / p) * N;
      for (let x = 0; x < qrPx; x++) {
        const c = bits[row + Math.floor(x / p)] ? D : L;
        const i = 4 * (y * qrPx + x);
        d[i] = c[0];
        d[i + 1] = c[1];
        d[i + 2] = c[2];
        d[i + 3] = transparent && !bits[row + Math.floor(x / p)] ? 0 : 255;
      }
    }
    g.putImageData(imgData, 0, extraTop);

    if (sticker) {
      const stickerMaxArea = qrPx * stickerSize;
      const center = qrPx / 2;
      const iw = sticker.naturalWidth || sticker.width || 1;
      const ih = sticker.naturalHeight || sticker.height || 1;
      const aspect = iw / ih;
      const dw = aspect > 1 ? stickerMaxArea : stickerMaxArea * aspect;
      const dh = aspect > 1 ? stickerMaxArea / aspect : stickerMaxArea;
      drawStickerPlate(g, stickerPlate, center, extraTop + center, dw, dh, lightColor);
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.35)';
      g.shadowBlur = Math.round(qrPx * 0.015);
      g.drawImage(sticker, center - dw / 2, extraTop + center - dh / 2, dw, dh);
      g.restore();
    }

    if (footer) {
      g.fillStyle = darkColor;
      g.font = `${Math.max(18, Math.round(qrPx * 0.035))}px sans-serif`;
      g.textAlign = 'center';
      g.fillText(footer, qrPx / 2, extraTop + qrPx + extraBottom * 0.6);
    }
  };

  const svgString = (svgOptions = {}) => {
    const { sticker = null, stickerSize = 0.24, stickerPlate = 'none' } = svgOptions;
    let path = '';
    for (let y = 0; y < N; y++) {
      let x = 0;
      while (x < N) {
        if (!bits[y * N + x]) {
          x++;
          continue;
        }
        let x2 = x;
        while (x2 < N && bits[y * N + x2]) x2++;
        path += `M${x} ${y}h${x2 - x}v1h${x - x2}z`;
        x = x2;
      }
    }

    let stickerMarkup = '';
    if (sticker && sticker.src) {
      const qrUnits = n * SUB;
      const stickerArea = qrUnits * stickerSize;
      const iw = sticker.naturalWidth || sticker.width || 1;
      const ih = sticker.naturalHeight || sticker.height || 1;
      const aspect = iw / ih;
      const sw = aspect > 1 ? stickerArea : stickerArea * aspect;
      const sh = aspect > 1 ? stickerArea / aspect : stickerArea;
      const sx = N / 2 - sw / 2;
      const sy = N / 2 - sh / 2;
      const pad = 1.14;
      const plateMarkup = stickerPlate === 'circle'
        ? `<circle cx="${N / 2}" cy="${N / 2}" r="${(Math.max(sw, sh) / 2) * pad}" fill="${lightColor}"/>`
        : stickerPlate === 'square'
          ? `<rect x="${N / 2 - (sw * pad) / 2}" y="${N / 2 - (sh * pad) / 2}" width="${sw * pad}" height="${sh * pad}" rx="${Math.min(sw, sh) * pad * 0.18}" fill="${lightColor}"/>`
          : '';
      stickerMarkup = `${plateMarkup}<image href="${sticker.src}" x="${sx}" y="${sy}" width="${sw}" height="${sh}"/>`;
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" width="${N * 4}" height="${N * 4}" shape-rendering="crispEdges">` +
      `${transparent ? '' : `<rect width="${N}" height="${N}" fill="${lightColor}"/>`}<path fill="${darkColor}" d="${path}"/>${stickerMarkup}</svg>`;
  };

  return {
    gray, // the prepared picture that was dithered (values 0..1, grayW x grayW), for a preview
    grayW: W,
    bits,
    N,
    SUB,
    C,
    n,
    q,
    text,
    darkColor,
    lightColor,
    drawTo,
    svgString,
    stats: {
      version: q.version,
      modules: n,
      mask: q.mask,
      ecl: q.ecl,
      picturePct: Math.round(100 * (1 - (C * C) / (SUB * SUB)))
    }
  };
}


/** A rounded rectangle path (uses the native roundRect when the browser has it). */
export function roundedRect(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  if (g.roundRect) {
    g.roundRect(x, y, w, h, r);
    return;
  }
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** A backing behind a centre sticker so it stays legible: 'none' | 'circle' | 'square' (rounded). */
export function drawStickerPlate(g, kind, cx, cy, w, h, fill) {
  if (!kind || kind === 'none') return;
  const pad = 1.14;
  g.save();
  g.fillStyle = fill;
  if (kind === 'circle') {
    g.beginPath();
    g.arc(cx, cy, (Math.max(w, h) / 2) * pad, 0, Math.PI * 2);
  } else {
    roundedRect(g, cx - (w * pad) / 2, cy - (h * pad) / 2, w * pad, h * pad, Math.min(w, h) * pad * 0.18);
  }
  g.fill();
  g.restore();
}
