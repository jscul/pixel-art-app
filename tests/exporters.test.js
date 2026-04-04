import { describe, expect, test } from 'bun:test';

import { createAnimatedGifDataUrl } from '../src/lib/exporters.ts';

function decodeGif(dataUrl) {
  const [, base64] = dataUrl.split(',');
  return Buffer.from(base64, 'base64');
}

function readGraphicControlDelays(bytes) {
  const delays = [];

  for (let index = 0; index < bytes.length - 7; index += 1) {
    if (bytes[index] === 0x21 && bytes[index + 1] === 0xf9 && bytes[index + 2] === 0x04) {
      delays.push(bytes[index + 4] | (bytes[index + 5] << 8));
    }
  }

  return delays;
}

describe('exporters', () => {
  test('createAnimatedGifDataUrl writes per-frame delays when provided', () => {
    const frames = [
      ['#111111', null, null, null],
      [null, '#ff0000', null, null],
    ];

    const gif = createAnimatedGifDataUrl(frames, 2, 8, [120, 340]);
    const delays = readGraphicControlDelays(decodeGif(gif));

    expect(gif.startsWith('data:image/gif;base64,')).toBe(true);
    expect(delays).toEqual([12, 34]);
  });

  test('createAnimatedGifDataUrl rejects palettes above 255 visible colors', () => {
    const pixels = Array.from({ length: 256 }, (_, index) => {
      const hex = index.toString(16).padStart(2, '0');
      return `#${hex}00ff`;
    });

    expect(() => createAnimatedGifDataUrl([pixels], 16, 8)).toThrow(
      'GIF export supports up to 255 visible colors plus transparency.',
    );
  });

  test('createAnimatedGifDataUrl rejects semi-transparent colors', () => {
    expect(() =>
      createAnimatedGifDataUrl([['rgba(255, 0, 0, 0.5)']], 1, 8),
    ).toThrow('Animated GIF export does not support semi-transparent brush pixels.');
  });
});
