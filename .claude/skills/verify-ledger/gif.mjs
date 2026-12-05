import { writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const GIF_HEADER = Buffer.from('GIF89a', 'ascii');

const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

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

/**
 * 解码 8 位、非隔行、RGB(2)/RGBA(6) 的 PNG，返回 { width, height, data }，data 为 RGBA。
 */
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

  const out = Buffer.alloc(width * height * 4);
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

    const outRow = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const src = x * channels;
      const dst = outRow + x * 4;
      out[dst] = line[src];
      out[dst + 1] = line[src + 1];
      out[dst + 2] = line[src + 2];
      // Chrome 截图本身不透明；透明像素按不透明处理。
      out[dst + 3] = channels === 4 ? line[src + 3] : 255;
    }
    prev.set(line);
  }

  return { width, height, data: out };
}

/**
 * box averaging 缩放到 round(width*scale) x round(height*scale)，返回 RGB buffer。
 */
function downscale(rgba, width, height, scale) {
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
        const rowOffset = sy * width * 4;
        for (let sx = sourceX0; sx < sourceX1; sx += 1) {
          const index = rowOffset + sx * 4;
          r += rgba[index];
          g += rgba[index + 1];
          b += rgba[index + 2];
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

/**
 * 3-3-2 调色板量化：索引 = (r>>5)<<5 | (g>>5)<<2 | (b>>6)。
 * 按 4x4 Bayer 加偏移，降低暗色渐变的条带。
 */
function quantize(rgb, width, height) {
  const indices = Buffer.alloc(width * height);
  let source = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // Bayer 阈值映射到 [-0.5, 0.5) 个量化步长；红/绿步长 32，蓝步长 64。
      const threshold = (BAYER_4X4[((y & 3) << 2) | (x & 3)] + 0.5) / 16 - 0.5;
      const r = clampByte(rgb[source] + threshold * 32);
      const g = clampByte(rgb[source + 1] + threshold * 32);
      const b = clampByte(rgb[source + 2] + threshold * 64);
      indices[y * width + x] = ((r >> 5) << 5) | ((g >> 5) << 2) | (b >> 6);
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
    palette[i * 3] = ((i >> 5) & 7) * 36;
    palette[i * 3 + 1] = ((i >> 2) & 7) * 36;
    palette[i * 3 + 2] = (i & 3) * 85;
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
