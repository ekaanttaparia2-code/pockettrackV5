/*
 * Offline ISO/IEC 18004 QR Code Encoder (Byte mode, Reed-Solomon GF(256), ECC Level M)
 * Pure JS, zero network/CDN dependencies. Cached by sw.js for offline UPI QR rendering.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PocketQR = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // GF(256) with primitive polynomial 0x11d (285)
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGalois() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEC(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      res.copyWithin(0, 1);
      res[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  // Error Correction Level M parameters for Versions 1..12:
  // [version, totalDataBytes, ecBytesPerBlock, [g1Blocks, g1Data], [g2Blocks, g2Data], alignCenters]
  const ECC_M_TABLE = [
    null,
    [1,  16, 10, [1, 16], [0,  0], []],
    [2,  28, 16, [1, 28], [0,  0], [6, 18]],
    [3,  44, 26, [1, 44], [0,  0], [6, 22]],
    [4,  64, 18, [2, 32], [0,  0], [6, 26]],
    [5,  86, 24, [2, 43], [0,  0], [6, 30]],
    [6, 108, 16, [4, 27], [0,  0], [6, 34]],
    [7, 124, 18, [4, 31], [0,  0], [6, 22, 38]],
    [8, 154, 22, [2, 38], [2, 39], [6, 24, 42]],
    [9, 182, 22, [3, 36], [2, 37], [6, 26, 46]],
    [10, 216, 26, [4, 43], [1, 44], [6, 28, 50]],
    [11, 254, 30, [1, 50], [4, 51], [6, 30, 54]],
    [12, 290, 22, [6, 36], [2, 37], [6, 32, 58]]
  ];

  // 15-bit BCH format info generator for ECC Level M (indicator 00) and mask 0..7
  function computeFormatBits(maskIdx) {
    const data = maskIdx & 7; // ECC M = 00
    let d = data << 10;
    const poly = 0x537;
    for (let i = 4; i >= 0; i--) {
      if ((d >>> (i + 10)) & 1) d ^= (poly << i);
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  // 18-bit BCH version info generator for Versions >= 7
  function computeVersionBits(version) {
    let d = version << 12;
    const poly = 0x1F25;
    for (let i = 5; i >= 0; i--) {
      if ((d >>> (i + 12)) & 1) d ^= (poly << i);
    }
    return (version << 12) | d;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(String(str || ''));
    }
    const s = unescape(encodeURIComponent(String(str || '')));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function selectVersion(byteLen) {
    for (let v = 1; v < ECC_M_TABLE.length; v++) {
      const cap = ECC_M_TABLE[v][1];
      const headerBits = 4 + (v < 10 ? 8 : 16);
      const dataBitsNeeded = headerBits + byteLen * 8;
      if (dataBitsNeeded <= cap * 8) return v;
    }
    throw new Error('Payload too long for offline QR (max ~287 bytes)');
  }

  function buildCodewords(bytes, version) {
    const [, totalDataBytes, ecPerBlock, g1, g2] = ECC_M_TABLE[version];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Byte mode indicator (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, version < 10 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const totalBits = totalDataBytes * 8;
    const term = Math.min(4, totalBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
      dataBytes.push(b);
    }

    const pads = [0xEC, 0x11];
    let p = 0;
    while (dataBytes.length < totalDataBytes) {
      dataBytes.push(pads[p++ & 1]);
    }

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    const appendGroup = ([count, size]) => {
      for (let i = 0; i < count; i++) {
        const blk = dataBytes.slice(offset, offset + size);
        offset += size;
        dataBlocks.push(blk);
        ecBlocks.push(rsComputeEC(blk, ecPerBlock));
      }
    };
    appendGroup(g1);
    appendGroup(g2);

    const finalBytes = [];
    const maxDataLen = Math.max(...dataBlocks.map(b => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) finalBytes.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        finalBytes.push(ecBlocks[b][i]);
      }
    }
    return finalBytes;
  }

  function createEmptyMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  }

  function placeFinder(mat, fixed, r0, c0) {
    const size = mat.length;
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        let dark = 0;
        if (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) {
          const onOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const onInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          dark = (onOuter || onInner) ? 1 : 0;
        }
        mat[r][c] = dark;
        fixed[r][c] = 1;
      }
    }
  }

  function placeAlignment(mat, fixed, r0, c0) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (fixed[r][c]) return;
      }
    }
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const r = r0 + dr, c = c0 + dc;
        const dark = (Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0)) ? 1 : 0;
        mat[r][c] = dark;
        fixed[r][c] = 1;
      }
    }
  }

  function reserveFormatAndVersion(mat, fixed, version) {
    const size = mat.length;
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        if (!fixed[8][i]) { fixed[8][i] = 1; mat[8][i] = 0; }
        if (!fixed[i][8]) { fixed[i][8] = 1; mat[i][8] = 0; }
      }
      if (i < 8) {
        fixed[8][size - 1 - i] = 1; mat[8][size - 1 - i] = 0;
        if (i < 7) { fixed[size - 1 - i][8] = 1; mat[size - 1 - i][8] = 0; }
      }
    }
    fixed[size - 8][8] = 1;
    mat[size - 8][8] = 1; // Dark module

    if (version >= 7) {
      const vBits = computeVersionBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = (vBits >>> i) & 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        mat[a][b] = bit; fixed[a][b] = 1;
        mat[b][a] = bit; fixed[b][a] = 1;
      }
    }
  }

  function applyFormat(mat, maskIdx) {
    const size = mat.length;
    const fBits = computeFormatBits(maskIdx);
    for (let i = 0; i < 15; i++) {
      const bit = (fBits >>> i) & 1;
      // Vertical beside top-left / bottom-left
      if (i < 6) mat[i][8] = bit;
      else if (i < 8) mat[i + 1][8] = bit;
      else mat[size - 15 + i][8] = bit;

      // Horizontal beside top-left / top-right
      if (i < 8) mat[8][size - 1 - i] = bit;
      else if (i === 8) mat[8][7] = bit;
      else mat[8][14 - i] = bit;
    }
  }

  const MASK_FNS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2 + (r * c) % 3) === 0,
    (r, c) => (((r * c) % 2 + (r * c) % 3) % 2) === 0,
    (r, c) => (((r + c) % 2 + (r * c) % 3) % 2) === 0
  ];

  function scorePenalty(mat) {
    const n = mat.length;
    let penalty = 0;

    // Rule 1: Runs of >= 5 same-color modules
    for (let r = 0; r < n; r++) {
      let runC = 1, runR = 1;
      for (let c = 1; c < n; c++) {
        runC = (mat[r][c] === mat[r][c - 1]) ? runC + 1 : (penalty += runC >= 5 ? runC - 2 : 0, 1);
        runR = (mat[c][r] === mat[c - 1][r]) ? runR + 1 : (penalty += runR >= 5 ? runR - 2 : 0, 1);
      }
      if (runC >= 5) penalty += runC - 2;
      if (runR >= 5) penalty += runR - 2;
    }

    // Rule 2: 2x2 blocks
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) penalty += 3;
      }
    }

    // Rule 3: 1:1:3:1:1 patterns
    for (let r = 0; r < n; r++) {
      for (let c = 0; c <= n - 11; c++) {
        // Horizontal
        if (mat[r][c] === 1 && mat[r][c+1] === 0 && mat[r][c+2] === 1 && mat[r][c+3] === 1 && mat[r][c+4] === 1 && mat[r][c+5] === 0 && mat[r][c+6] === 1 &&
            ((mat[r][c+7] === 0 && mat[r][c+8] === 0 && mat[r][c+9] === 0 && mat[r][c+10] === 0) ||
             (c >= 4 && mat[r][c-1] === 0 && mat[r][c-2] === 0 && mat[r][c-3] === 0 && mat[r][c-4] === 0))) {
          penalty += 40;
        }
        // Vertical
        if (mat[c][r] === 1 && mat[c+1][r] === 0 && mat[c+2][r] === 1 && mat[c+3][r] === 1 && mat[c+4][r] === 1 && mat[c+5][r] === 0 && mat[c+6][r] === 1 &&
            ((mat[c+7][r] === 0 && mat[c+8][r] === 0 && mat[c+9][r] === 0 && mat[c+10][r] === 0) ||
             (c >= 4 && mat[c-1][r] === 0 && mat[c-2][r] === 0 && mat[c-3][r] === 0 && mat[c-4][r] === 0))) {
          penalty += 40;
        }
      }
    }

    // Rule 4: Dark balance
    let dark = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mat[r][c] === 1) dark++;
    const pct = (dark * 100) / (n * n);
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;

    return penalty;
  }

  function encodeMatrix(text) {
    const bytes = utf8Bytes(text);
    const version = selectVersion(bytes.length);
    const size = version * 4 + 17;
    const codewords = buildCodewords(bytes, version);

    const base = createEmptyMatrix(size);
    const fixed = createEmptyMatrix(size);
    for (let r = 0; r < size; r++) fixed[r].fill(0);

    placeFinder(base, fixed, 0, 0);
    placeFinder(base, fixed, 0, size - 7);
    placeFinder(base, fixed, size - 7, 0);

    const aligns = ECC_M_TABLE[version][5];
    for (let i = 0; i < aligns.length; i++) {
      for (let j = 0; j < aligns.length; j++) {
        placeAlignment(base, fixed, aligns[i], aligns[j]);
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      const bit = (i % 2 === 0) ? 1 : 0;
      if (!fixed[6][i]) { base[6][i] = bit; fixed[6][i] = 1; }
      if (!fixed[i][6]) { base[i][6] = bit; fixed[i][6] = 1; }
    }

    reserveFormatAndVersion(base, fixed, version);

    // Zig-zag bit placement
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let dirUp = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const r = dirUp ? (size - 1 - step) : step;
        for (let k = 0; k < 2; k++) {
          const c = col - k;
          if (!fixed[r][c]) {
            let bit = 0;
            if (bitIdx < totalBits) {
              bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            base[r][c] = bit;
          }
        }
      }
      dirUp = !dirUp;
    }

    // Pick lowest penalty mask
    let bestMat = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const candidate = base.map((row, r) => {
        const copy = new Int8Array(row);
        for (let c = 0; c < size; c++) {
          if (!fixed[r][c] && MASK_FNS[m](r, c)) copy[c] ^= 1;
        }
        return copy;
      });
      applyFormat(candidate, m);
      const score = scorePenalty(candidate);
      if (score < bestScore) {
        bestScore = score;
        bestMat = candidate;
      }
    }

    return {
      version,
      size,
      modules: bestMat.map(row => Array.from(row))
    };
  }

  function renderToCanvas(canvas, text, opts) {
    if (!canvas) return null;
    const options = opts || {};
    const displaySize = options.size || 200;
    const quiet = options.quietModules !== undefined ? options.quietModules : 3;
    const darkColor = options.darkColor || '#0f172a';
    const lightColor = options.lightColor || '#ffffff';

    const qr = encodeMatrix(text);
    const totalMods = qr.size + quiet * 2;
    const scale = Math.max(1, Math.floor(displaySize / totalMods));
    const pxSize = totalMods * scale;

    canvas.width = pxSize;
    canvas.height = pxSize;
    canvas.style.width = displaySize + 'px';
    canvas.style.height = displaySize + 'px';

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = lightColor;
    ctx.fillRect(0, 0, pxSize, pxSize);
    ctx.fillStyle = darkColor;

    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c] === 1) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
    return qr;
  }

  return { encodeMatrix, renderToCanvas };
}));
