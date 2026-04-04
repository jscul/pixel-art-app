import { hasPartialAlpha, parsePixelColor } from './color';
import type { PixelColor } from './pixelArt';

function nextPowerOfTwo(value: number) {
  let current = 1;

  while (current < value) {
    current *= 2;
  }

  return current;
}

function writeWord(bytes: number[], value: number) {
  bytes.push(value & 0xff, (value >> 8) & 0xff);
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function drawPixelFrameToContext(
  context: CanvasRenderingContext2D,
  pixels: PixelColor[],
  gridSize: number,
  offsetX = 0,
  offsetY = 0,
  scale = 1,
) {
  context.clearRect(offsetX, offsetY, gridSize * scale, gridSize * scale);

  for (let y = 0; y < gridSize; y += 1) {
    for (let x = 0; x < gridSize; x += 1) {
      const color = pixels[y * gridSize + x];

      if (!color) {
        continue;
      }

      context.fillStyle = color;
      context.fillRect(offsetX + x * scale, offsetY + y * scale, scale, scale);
    }
  }
}

function paletteKey(color: PixelColor) {
  return color ?? '__transparent__';
}

function createPalette(frames: PixelColor[][]) {
  const palette = new Map<string, number>();
  const colors: Array<PixelColor> = [null];
  palette.set('__transparent__', 0);

  for (const frame of frames) {
    for (const color of frame) {
      if (!color) {
        continue;
      }

      if (hasPartialAlpha(color)) {
        throw new Error('Animated GIF export does not support semi-transparent brush pixels.');
      }

      if (!palette.has(color)) {
        palette.set(color, colors.length);
        colors.push(color);
      }
    }
  }

  if (colors.length > 256) {
    throw new Error('GIF export supports up to 255 visible colors plus transparency.');
  }

  return { colors, palette };
}

function encodeIndexedFrame(
  pixels: PixelColor[],
  palette: Map<string, number>,
) {
  const encoded = new Uint8Array(pixels.length);

  for (let index = 0; index < pixels.length; index += 1) {
    encoded[index] = palette.get(paletteKey(pixels[index])) ?? 0;
  }

  return encoded;
}

function encodeGifLzw(indices: Uint8Array, minimumCodeSize: number) {
  const clearCode = 1 << minimumCodeSize;
  const endCode = clearCode + 1;
  let nextCode = endCode + 1;
  let codeSize = minimumCodeSize + 1;
  let bitBuffer = 0;
  let bitLength = 0;
  const output: number[] = [];

  function writeCode(code: number) {
    bitBuffer |= code << bitLength;
    bitLength += codeSize;

    while (bitLength >= 8) {
      output.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitLength -= 8;
    }
  }

  function resetDictionary() {
    nextCode = endCode + 1;
    codeSize = minimumCodeSize + 1;
  }

  let dictionary = new Map<string, number>();

  function primeDictionary() {
    dictionary = new Map<string, number>();

    for (let code = 0; code < clearCode; code += 1) {
      dictionary.set(String(code), code);
    }
  }

  primeDictionary();
  writeCode(clearCode);

  let sequence = String(indices[0] ?? 0);

  for (let index = 1; index < indices.length; index += 1) {
    const nextIndex = String(indices[index]);
    const combined = `${sequence},${nextIndex}`;

    if (dictionary.has(combined)) {
      sequence = combined;
      continue;
    }

    writeCode(dictionary.get(sequence) ?? 0);

    if (nextCode < 4096) {
      dictionary.set(combined, nextCode);
      nextCode += 1;

      if (nextCode === 1 << codeSize && codeSize < 12) {
        codeSize += 1;
      }
    } else {
      writeCode(clearCode);
      primeDictionary();
      resetDictionary();
    }

    sequence = nextIndex;
  }

  writeCode(dictionary.get(sequence) ?? 0);
  writeCode(endCode);

  if (bitLength > 0) {
    output.push(bitBuffer & 0xff);
  }

  return new Uint8Array(output);
}

function writeSubBlocks(bytes: number[], payload: Uint8Array) {
  let offset = 0;

  while (offset < payload.length) {
    const length = Math.min(255, payload.length - offset);
    bytes.push(length);

    for (let index = 0; index < length; index += 1) {
      bytes.push(payload[offset + index]);
    }

    offset += length;
  }

  bytes.push(0);
}

function toBase64(bytes: Uint8Array) {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
}

export function createFramePngDataUrl(
  pixels: PixelColor[],
  gridSize: number,
  scale = 16,
) {
  const canvas = createCanvas(gridSize * scale, gridSize * scale);
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Canvas rendering context is not available.');
  }

  context.imageSmoothingEnabled = false;
  drawPixelFrameToContext(context, pixels, gridSize, 0, 0, scale);
  return canvas.toDataURL('image/png');
}

export function createSpriteSheetPngDataUrl(
  frames: PixelColor[][],
  gridSize: number,
  scale = 16,
) {
  const canvas = createCanvas(Math.max(1, frames.length) * gridSize * scale, gridSize * scale);
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Canvas rendering context is not available.');
  }

  context.imageSmoothingEnabled = false;

  frames.forEach((pixels, index) => {
    drawPixelFrameToContext(context, pixels, gridSize, index * gridSize * scale, 0, scale);
  });

  return canvas.toDataURL('image/png');
}

export function createPngSequenceDataUrls(
  frames: PixelColor[][],
  gridSize: number,
  scale = 16,
) {
  return frames.map((pixels, index) => ({
    dataUrl: createFramePngDataUrl(pixels, gridSize, scale),
    name: `pixel-studio-frame-${String(index + 1).padStart(2, '0')}.png`,
  }));
}

export function createAnimatedGifDataUrl(
  frames: PixelColor[][],
  gridSize: number,
  fps: number,
  frameDurationsMs?: number[],
) {
  const { colors, palette } = createPalette(frames);
  const colorTableSize = nextPowerOfTwo(colors.length);
  const colorTableBits = Math.max(1, Math.log2(colorTableSize) - 1);
  const minimumCodeSize = Math.max(2, Math.ceil(Math.log2(colorTableSize)));
  const bytes: number[] = [];

  for (const character of 'GIF89a') {
    bytes.push(character.charCodeAt(0));
  }

  writeWord(bytes, gridSize);
  writeWord(bytes, gridSize);
  bytes.push(0x80 | 0x70 | colorTableBits, 0, 0);

  for (let index = 0; index < colorTableSize; index += 1) {
    const color = colors[index];

    if (!color) {
      bytes.push(0, 0, 0);
      continue;
    }

    const parsedColor = parsePixelColor(color);

    if (!parsedColor) {
      throw new Error(`Unsupported GIF palette color: ${color}`);
    }

    const { r, g, b } = parsedColor;
    bytes.push(r, g, b);
  }

  bytes.push(
    0x21,
    0xff,
    0x0b,
    0x4e,
    0x45,
    0x54,
    0x53,
    0x43,
    0x41,
    0x50,
    0x45,
    0x32,
    0x2e,
    0x30,
    0x03,
    0x01,
    0x00,
    0x00,
    0x00,
  );

  const fallbackDelay = Math.max(2, Math.round(100 / fps));

  for (let frameIndex = 0; frameIndex < frames.length; frameIndex += 1) {
    const frame = frames[frameIndex];
    const indexed = encodeIndexedFrame(frame, palette);
    const imageData = encodeGifLzw(indexed, minimumCodeSize);
    const delay = frameDurationsMs?.[frameIndex]
      ? Math.max(2, Math.round(frameDurationsMs[frameIndex] / 10))
      : fallbackDelay;

    bytes.push(0x21, 0xf9, 0x04, 0x09);
    writeWord(bytes, delay);
    bytes.push(0x00, 0x00);

    bytes.push(0x2c);
    writeWord(bytes, 0);
    writeWord(bytes, 0);
    writeWord(bytes, gridSize);
    writeWord(bytes, gridSize);
    bytes.push(0x00);

    bytes.push(minimumCodeSize);
    writeSubBlocks(bytes, imageData);
  }

  bytes.push(0x3b);

  return `data:image/gif;base64,${toBase64(new Uint8Array(bytes))}`;
}

export function downloadDataUrl(filename: string, dataUrl: string) {
  const anchor = document.createElement('a');
  anchor.href = dataUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}
