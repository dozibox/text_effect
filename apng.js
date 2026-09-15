/**
 * apng.js
 * 순수 JS APNG 인코더 (의존성 없음)
 * encodeAPNG(W, H, rawFrames, delays, options?) → Uint8Array
 *
 * options.colors: 0 = RGBA(32bit), 256 = 팔레트(256색) 압축
 */

/**
 * @param {number}       W
 * @param {number}       H
 * @param {Uint8Array[]} rawFrames  RGBA 픽셀 배열
 * @param {number[]}     delays     ms
 * @param {{ colors?: number, loop?: boolean }} [options]
 * @returns {Uint8Array}
 */
function encodeAPNG(W, H, rawFrames, delays, options = {}) {
  const colorLimit = options.colors || 0;
  const numPlays = options.loop === false ? 1 : 0;
  if (colorLimit > 0 && colorLimit <= 256) {
    return encodeAPNGPalette(W, H, rawFrames, delays, colorLimit, numPlays);
  }
  return encodeAPNGRGBA(W, H, rawFrames, delays, numPlays);
}

// ── 공통 헬퍼 ──────────────────────────────────────────────

const _enc = new TextEncoder();

function u32be(v) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, false);
  return b;
}

function u16be(v) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v, false);
  return b;
}

function crc32(data) {
  const table = makeCRCTable();
  let crc = 0xFFFFFFFF;
  for (const byte of data) crc = table[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function makeCRCTable() {
  if (makeCRCTable._t) return makeCRCTable._t;
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1;
    t[i] = c;
  }
  makeCRCTable._t = t;
  return t;
}

function makeChunk(type, data) {
  const typeBytes = _enc.encode(type);
  const len       = u32be(data.length);
  const crcInput  = new Uint8Array(4 + data.length);
  crcInput.set(typeBytes);
  crcInput.set(data, 4);
  const crcVal = u32be(crc32(crcInput));

  const chunk = new Uint8Array(4 + 4 + data.length + 4);
  chunk.set(len,       0);
  chunk.set(typeBytes, 4);
  chunk.set(data,      8);
  chunk.set(crcVal,    8 + data.length);
  return chunk;
}

function deflateStore(data) {
  const MAXBLOCK = 65535;
  const blocks = Math.ceil(data.length / MAXBLOCK) || 1;
  const out = new Uint8Array(2 + blocks * 5 + data.length + 4);
  out[0] = 0x78; out[1] = 0x01;
  let off = 2, pos = 0;

  for (let b = 0; b < blocks; b++) {
    const isLast = b === blocks - 1 ? 1 : 0;
    const len    = Math.min(MAXBLOCK, data.length - pos);
    out[off++] = isLast;
    out[off++] = len & 0xFF;
    out[off++] = (len >> 8) & 0xFF;
    out[off++] = (~len) & 0xFF;
    out[off++] = (~len >> 8) & 0xFF;
    out.set(data.slice(pos, pos + len), off);
    off += len;
    pos += len;
  }

  let a = 1, b2 = 0;
  for (const byte of data) { a = (a + byte) % 65521; b2 = (b2 + a) % 65521; }
  const adler = ((b2 << 16) | a) >>> 0;
  out[off++] = (adler >>> 24) & 0xFF;
  out[off++] = (adler >>> 16) & 0xFF;
  out[off++] = (adler >>> 8)  & 0xFF;
  out[off++] =  adler         & 0xFF;
  return out.slice(0, off);
}

function applyPNGFilterRGBA(rgba, width, height) {
  const stride   = width * 4;
  const filtered = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    filtered[y * (stride + 1)] = 0;
    filtered.set(rgba.slice(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  return filtered;
}

function applyPNGFilterIndexed(indexed, width, height) {
  const filtered = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) {
    filtered[y * (width + 1)] = 0;
    filtered.set(indexed.slice(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  return filtered;
}

function assembleAPNGChunks(W, H, ihdrColorType, extraHeaderChunks, framePayloads, delays, numPlays = 0) {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = new Uint8Array(13);
  const ihdrDV = new DataView(ihdr.buffer);
  ihdrDV.setUint32(0, W, false);
  ihdrDV.setUint32(4, H, false);
  ihdr[8]  = ihdrColorType === 6 ? 8 : 8;
  ihdr[9]  = ihdrColorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const n = framePayloads.length;
  const actl = new Uint8Array(8);
  const actlDV = new DataView(actl.buffer);
  actlDV.setUint32(0, n, false);
  actlDV.setUint32(4, numPlays, false);

  const chunks = [sig, makeChunk('IHDR', ihdr), ...extraHeaderChunks, makeChunk('acTL', actl)];

  let seqNum = 0;
  for (let fi = 0; fi < n; fi++) {
    const delayMs = delays[fi] || 100;
    const fctl   = new Uint8Array(26);
    const fctlDV = new DataView(fctl.buffer);
    fctlDV.setUint32(0,  seqNum++, false);
    fctlDV.setUint32(4,  W,        false);
    fctlDV.setUint32(8,  H,        false);
    fctlDV.setUint32(12, 0,        false);
    fctlDV.setUint32(16, 0,        false);
    fctlDV.setUint16(20, delayMs,  false);
    fctlDV.setUint16(22, 1000,     false);
    fctl[24] = 0;
    fctl[25] = 0;
    chunks.push(makeChunk('fcTL', fctl));

    const compressed = deflateStore(framePayloads[fi]);
    if (fi === 0) {
      chunks.push(makeChunk('IDAT', compressed));
    } else {
      const fdat = new Uint8Array(4 + compressed.length);
      new DataView(fdat.buffer).setUint32(0, seqNum++, false);
      fdat.set(compressed, 4);
      chunks.push(makeChunk('fdAT', fdat));
    }
  }

  chunks.push(makeChunk('IEND', new Uint8Array(0)));

  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out   = new Uint8Array(total);
  let offset  = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
}

// ── 256색 팔레트 양자화 ─────────────────────────────────────

function samplePixelsFromFrames(rawFrames, maxSample = 65536) {
  const pixelCount = rawFrames.length * (rawFrames[0].length / 4);
  const step = Math.max(1, Math.floor(pixelCount / maxSample));
  const samples = [];
  let idx = 0;

  for (const frame of rawFrames) {
    for (let i = 0; i < frame.length; i += 4) {
      if ((idx++ % step) !== 0) continue;
      const a = frame[i + 3];
      if (a === 0) continue;
      samples.push([frame[i], frame[i + 1], frame[i + 2], a]);
    }
  }
  return samples;
}

function boxChannelRange(pixels) {
  let minR = 255, maxR = 0, minG = 255, maxG = 0;
  let minB = 255, maxB = 0, minA = 255, maxA = 0;
  for (const p of pixels) {
    if (p[0] < minR) minR = p[0]; if (p[0] > maxR) maxR = p[0];
    if (p[1] < minG) minG = p[1]; if (p[1] > maxG) maxG = p[1];
    if (p[2] < minB) minB = p[2]; if (p[2] > maxB) maxB = p[2];
    if (p[3] < minA) minA = p[3]; if (p[3] > maxA) maxA = p[3];
  }
  const ranges = [maxR - minR, maxG - minG, maxB - minB, maxA - minA];
  let maxChannel = 0;
  for (let i = 1; i < 4; i++) {
    if (ranges[i] > ranges[maxChannel]) maxChannel = i;
  }
  return { ranges, maxChannel, total: ranges.reduce((s, v) => s + v, 0) };
}

function averagePixel(pixels) {
  if (!pixels.length) return { r: 0, g: 0, b: 0, a: 0 };
  let r = 0, g = 0, b = 0, a = 0;
  for (const p of pixels) {
    r += p[0]; g += p[1]; b += p[2]; a += p[3];
  }
  const n = pixels.length;
  return {
    r: Math.round(r / n),
    g: Math.round(g / n),
    b: Math.round(b / n),
    a: Math.round(a / n),
  };
}

function medianCutQuantize(samples, maxColors) {
  const transparent = { r: 0, g: 0, b: 0, a: 0 };
  if (!samples.length) return [transparent];

  const target = Math.max(1, Math.min(maxColors, 256));
  let boxes = [{ pixels: samples }];

  while (boxes.length < target) {
    let bestIdx = -1, bestRange = -1;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].pixels.length < 2) continue;
      const range = boxChannelRange(boxes[i].pixels);
      if (range.total > bestRange) {
        bestRange = range.total;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;

    const box = boxes[bestIdx];
    const { maxChannel } = boxChannelRange(box.pixels);
    box.pixels.sort((a, b) => a[maxChannel] - b[maxChannel]);
    const mid = Math.floor(box.pixels.length / 2);
    const left = box.pixels.slice(0, mid);
    const right = box.pixels.slice(mid);
    if (!left.length || !right.length) break;

    boxes.splice(bestIdx, 1, { pixels: left }, { pixels: right });
  }

  const palette = boxes.map(b => averagePixel(b.pixels));
  if (palette[0].a !== 0) palette.unshift(transparent);
  else palette[0] = transparent;

  return palette.slice(0, 256);
}

function nearestPaletteIndex(r, g, b, a, palette) {
  if (a === 0) return 0;

  let best = 1;
  let bestDist = Infinity;
  for (let i = 1; i < palette.length; i++) {
    const p = palette[i];
    const dr = r - p.r;
    const dg = g - p.g;
    const db = b - p.b;
    const da = a - p.a;
    const dist = dr * dr + dg * dg + db * db + da * da * 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

function buildGlobalPalette(rawFrames, maxColors) {
  const samples = samplePixelsFromFrames(rawFrames);
  const palette = medianCutQuantize(samples, maxColors);
  return palette;
}

function mapFrameToIndexed(rgba, width, height, palette) {
  const indexed = new Uint8Array(width * height);
  for (let i = 0, px = 0; i < rgba.length; i += 4, px++) {
    indexed[px] = nearestPaletteIndex(
      rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3], palette
    );
  }
  return indexed;
}

function makePaletteChunks(palette) {
  const count = palette.length;
  const plte = new Uint8Array(count * 3);
  const trns = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    plte[i * 3]     = palette[i].r;
    plte[i * 3 + 1] = palette[i].g;
    plte[i * 3 + 2] = palette[i].b;
    trns[i]         = palette[i].a;
  }
  return [makeChunk('PLTE', plte), makeChunk('tRNS', trns)];
}

function encodeAPNGPalette(W, H, rawFrames, delays, maxColors, numPlays = 0) {
  const palette = buildGlobalPalette(rawFrames, maxColors);
  const headerChunks = makePaletteChunks(palette);

  const framePayloads = rawFrames.map(frame => {
    const indexed  = mapFrameToIndexed(frame, W, H, palette);
    return applyPNGFilterIndexed(indexed, W, H);
  });

  return assembleAPNGChunks(W, H, 3, headerChunks, framePayloads, delays, numPlays);
}

// ── RGBA (기존) ─────────────────────────────────────────────

function encodeAPNGRGBA(W, H, rawFrames, delays, numPlays = 0) {
  const framePayloads = rawFrames.map(frame => applyPNGFilterRGBA(frame, W, H));
  return assembleAPNGChunks(W, H, 6, [], framePayloads, delays, numPlays);
}
