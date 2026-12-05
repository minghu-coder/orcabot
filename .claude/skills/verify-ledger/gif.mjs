import { writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const GIF_HEADER = Buffer.from('GIF89a', 'ascii');

const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// 3-3-2 调色板：红绿各 8 级、蓝 4 级。索引布局与调色板表共用这些常量。
const PALETTE_SHIFT = { r: 5, g: 5, b: 6 };
const PALETTE_BITS = { r: 3, g: 3, b: 2 };
const PALETTE_INDEX_SHIFT = { r: 5, g: 2, b: 0 };
const DITHER_STEP = { r: 32, g: 32, b: 64 };
const PALETTE_SCALE = { r: 36, g: 36, b: 85 };

function paletteIndex(r, g, b) {
  const red = ((r >> PALETTE_SHIFT.r) & ((1 << PALETTE_BITS.r) - 1)) << PALETTE_INDEX_SHIFT.r;
  const green = ((g >> PALETTE_SHIFT.g) & ((1 << PALETTE_BITS.g) - 1)) << PALETTE_INDEX_SHIFT.g;
  const blue = ((b >> PALETTE_SHIFT.b) & ((1 << PALETTE_BITS.b) - 1)) << PALETTE_INDEX_SHIFT.b;
  return red | green | blue;
}

function paletteColor(index) {
  return [
    ((index >> PALETTE_INDEX_SHIFT.r) & ((1 << PALETTE_BITS.r) - 1)) * PALETTE_SCALE.r,
    ((index >> PALETTE_INDEX_SHIFT.g) & ((1 << PALETTE_BITS.g) - 1)) * PALETTE_SCALE.g,
    ((index >> PALETTE_INDEX_SHIFT.b) & ((1 << PALETTE_BITS.b) - 1)) * PALETTE_SCALE.b
  ];
}

function paeth(left, up, upLeft) {
  const p = left + up - upLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - upLeft);
  if (pa <= pb && pa <= pc) {
    return left;
  }
  if (pb <= pc) {
    return up;
  }
  return upLeft;
}

function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new Error('PNG 输入必须是 Buffer');
  }
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('不是 PNG：签名不匹配');
  }

  let offset = 8;
  let header = null;
  const idat = [];
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) {
      throw new Error('PNG 数据块越界：' + type);
    }
    if (type === 'IHDR') {
      header = {
        width: buffer.readUInt32BE(dataStart),
        height: buffer.readUInt32BE(dataStart + 4),
        bitDepth: buffer[dataStart + 8],
        colorType: buffer[dataStart + 9],
        compression: buffer[dataStart + 10],
        filter: buffer[dataStart + 11],
        interlace: buffer[dataStart + 12]
      };
    } else if (type === 'IDAT') {
      idat.push(buffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!header) {
    throw new Error('PNG 缺少 IHDR');
  }
  const { width, height, bitDepth, colorType, interlace } = header;
  if (bitDepth !== 8) {
    throw new Error('不支持的 PNG 位深：' + bitDepth + '（只支持 8 位）');
  }
  if (interlace !== 0) {
    throw new Error('不支持隔行 PNG（interlace=' + interlace + '）');
  }
  if (colorType !== 2 && colorType !== 6) {
    throw new Error('不支持的 PNG 颜色类型：' + colorType + '（只支持 2=RGB / 6=RGBA）');
  }
  if (idat.length === 0) {
    throw new Error('PNG 缺少 IDAT');
  }

  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  const expected = height * (stride + 1);
  if (raw.length < expected) {
    throw new Error('PNG 像素数据不完整：期望 ' + expected + ' 字节，实际 ' + raw.length);
  }

  const out = Buffer.alloc(width * height * 3);
  const line = Buffer.alloc(stride);
  const prev = Buffer.alloc(stride);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const filterType = raw[rowStart];
    const sourceStart = rowStart + 1;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[sourceStart + x];
      const left = x >= channels ? line[x - channels] : 0;
      const up = prev[x];
      const upLeft = x >= channels ? prev[x - channels] : 0;
      let decoded;
      switch (filterType) {
        case 0:
          decoded = value;
          break;
        case 1:
          decoded = value + left;
          break;
        case 2:
          decoded = value + up;
          break;
        case 3:
          decoded = value + ((left + up) >> 1);
          break;
        case 4:
          decoded = value + paeth(left, up, upLeft);
          break;
        default:
          throw new Error('未知 PNG 行滤波类型：' + filterType);
      }
      line[x] = decoded & 0xff;
    }

    const outRow = y * width * 3;
    for (let x = 0; x < width; x += 1) {
      const src = x * channels;
      const dst = outRow + x * 3;
      out[dst] = line[src];
      out[dst + 1] = line[src + 1];
      out[dst + 2] = line[src + 2];
    }
    prev.set(line);
  }

  return { width, height, data: out };
}

function downscale(rgb, width, height, scale) {
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const out = Buffer.alloc(targetWidth * targetHeight * 3);

  for (let dy = 0; dy < targetHeight; dy += 1) {
    const sourceY0 = Math.floor((dy * height) / targetHeight);
    const sourceY1 = Math.max(sourceY0 + 1, Math.floor(((dy + 1) * height) / targetHeight));
    for (let dx = 0; dx < targetWidth; dx += 1) {
      const sourceX0 = Math.floor((dx * width) / targetWidth);
      const sourceX1 = Math.max(sourceX0 + 1, Math.floor(((dx + 1) * width) / targetWidth));
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let sy = sourceY0; sy < sourceY1; sy += 1) {
        const rowOffset = sy * width * 3;
        for (let sx = sourceX0; sx < sourceX1; sx += 1) {
          const index = rowOffset + sx * 3;
          r += rgb[index];
          g += rgb[index + 1];
          b += rgb[index + 2];
          count += 1;
        }
      }
      const dst = (dy * targetWidth + dx) * 3;
      out[dst] = Math.round(r / count);
      out[dst + 1] = Math.round(g / count);
      out[dst + 2] = Math.round(b / count);
    }
  }

  return { width: targetWidth, height: targetHeight, data: out };
}

function quantize(rgb, width, height) {
  const indices = Buffer.alloc(width * height);
  let source = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const threshold = (BAYER_4X4[((y & 3) << 2) | (x & 3)] + 0.5) / 16 - 0.5;
      const r = clampByte(rgb[source] + threshold * DITHER_STEP.r);
      const g = clampByte(rgb[source + 1] + threshold * DITHER_STEP.g);
      const b = clampByte(rgb[source + 2] + threshold * DITHER_STEP.b);
      indices[y * width + x] = paletteIndex(r, g, b);
      source += 3;
    }
  }
  return indices;
}

function clampByte(value) {
  if (value <= 0) {
    return 0;
  }
  if (value >= 255) {
    return 255;
  }
  return Math.round(value);
}

function buildPalette() {
  const palette = Buffer.alloc(256 * 3);
  for (let i = 0; i < 256; i += 1) {
    const color = paletteColor(i);
    palette[i * 3] = color[0];
    palette[i * 3 + 1] = color[1];
    palette[i * 3 + 2] = color[2];
  }
  return palette;
}

/**
 * GIF LZW（最小码宽 8）。返回未分块的码流字节。
 *
 * 码宽在写出当前码之后再按 nextFree 判定加宽，这与参考实现（gifenc / GIFEncoder 的
 * output() 末尾 free_ent > maxcode）一致：加宽作用于下一个码。若在写出前就加宽，会整体
 * 提前一个码，解码端无法对齐。
 */
function lzwEncode(indices) {
  const bytes = [];
  let bitBuffer = 0;
  let bitCount = 0;
  let codeSize = 9;
  let nextFree = 258;
  let dictionary = new Map();

  const writeCode = (code) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuffer & 0xff);
      bitBuffer >>>= 8;
      bitCount -= 8;
    }
  };

  const emit = (code) => {
    writeCode(code);
    if (nextFree > (1 << codeSize) - 1 && codeSize < 12) {
      codeSize += 1;
    }
  };

  emit(256); // clear

  if (indices.length === 0) {
    emit(257); // EOI
    if (bitCount > 0) {
      bytes.push(bitBuffer & 0xff);
    }
    return bytes;
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i += 1) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const known = dictionary.get(key);
    if (known !== undefined) {
      prefix = known;
      continue;
    }

    emit(prefix);
    if (nextFree < 4096) {
      dictionary.set(key, nextFree);
      nextFree += 1;
    } else {
      // 字典满：按当前码宽输出 clear，再重置字典与码宽。
      writeCode(256);
      dictionary = new Map();
      nextFree = 258;
      codeSize = 9;
    }
    prefix = k;
  }

  emit(prefix);
  emit(257); // EOI

  if (bitCount > 0) {
    bytes.push(bitBuffer & 0xff);
  }
  return bytes;
}

function lzwImageData(indices) {
  const data = lzwEncode(indices);
  const parts = [];
  for (let i = 0; i < data.length; i += 255) {
    const chunk = data.slice(i, i + 255);
    parts.push(Buffer.from([chunk.length]));
    parts.push(Buffer.from(chunk));
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

function logicalScreenDescriptor(width, height) {
  const descriptor = Buffer.alloc(7);
  descriptor[0] = width & 0xff;
  descriptor[1] = (width >> 8) & 0xff;
  descriptor[2] = height & 0xff;
  descriptor[3] = (height >> 8) & 0xff;
  // 全局调色板存在 | 颜色分辨率 7 | 排序 0 | 表大小 7（256 色）
  descriptor[4] = 0x80 | (7 << 4) | 7;
  descriptor[5] = 0; // 背景色索引
  descriptor[6] = 0; // 像素宽高比
  return descriptor;
}

function graphicControlExtension(delay) {
  const packed = 0x04; // disposal=1（不清除），无透明色
  return Buffer.from([0x21, 0xf9, 0x04, packed, delay & 0xff, (delay >> 8) & 0xff, 0x00, 0x00]);
}

function netscapeLoopExtension() {
  return Buffer.from([
    0x21, 0xff, 0x0b,
    ...Buffer.from('NETSCAPE2.0', 'ascii'),
    0x03, 0x01, 0x00, 0x00,
    0x00
  ]);
}

function imageDescriptor(width, height) {
  return Buffer.from([
    0x2c,
    0x00, 0x00, 0x00, 0x00,
    width & 0xff, (width >> 8) & 0xff,
    height & 0xff, (height >> 8) & 0xff,
    0x00 // 无局部调色板、不隔行
  ]);
}

/**
 * 把多帧 PNG Buffer 编码成 GIF89a，写入 outputPath。纯同步。
 *
 * options:
 *   scale  缩放比例，默认 0.5
 *   delay  帧间隔，单位 0.01 秒，默认 80（0.8 秒）
 */
export function pngFramesToGif(pngBuffers, outputPath, options = {}) {
  if (!Array.isArray(pngBuffers) || pngBuffers.length === 0) {
    throw new Error('pngFramesToGif 需要至少一个 PNG Buffer');
  }
  const scale = options.scale === undefined ? 0.5 : Number(options.scale);
  const delay = options.delay === undefined ? 80 : Math.round(Number(options.delay));
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('scale 必须是正数：' + options.scale);
  }
  if (!Number.isFinite(delay) || delay < 0) {
    throw new Error('delay 必须是非负数（单位 0.01 秒）：' + options.delay);
  }

  const frames = pngBuffers.map((buffer) => {
    const decoded = decodePng(buffer);
    const scaled = downscale(decoded.data, decoded.width, decoded.height, scale);
    return {
      width: scaled.width,
      height: scaled.height,
      indices: quantize(scaled.data, scaled.width, scaled.height)
    };
  });

  const screenWidth = Math.max(...frames.map((frame) => frame.width));
  const screenHeight = Math.max(...frames.map((frame) => frame.height));

  const parts = [
    GIF_HEADER,
    logicalScreenDescriptor(screenWidth, screenHeight),
    buildPalette(),
    netscapeLoopExtension()
  ];

  for (const frame of frames) {
    parts.push(graphicControlExtension(delay));
    parts.push(imageDescriptor(frame.width, frame.height));
    parts.push(Buffer.from([8])); // LZW 最小码宽
    parts.push(lzwImageData(frame.indices));
  }

  parts.push(Buffer.from([0x3b])); // trailer

  writeFileSync(outputPath, Buffer.concat(parts));
  return outputPath;
}
