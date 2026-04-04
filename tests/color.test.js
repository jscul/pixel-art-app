import { describe, expect, test } from 'bun:test';

import { blendPixelColor } from '../src/lib/color.ts';
import { createPixelLayer, mergeFrameLayers } from '../src/lib/pixelArt.ts';

describe('color', () => {
  test('blendPixelColor softens a color over transparency', () => {
    expect(blendPixelColor(null, '#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)');
  });

  test('mergeFrameLayers composites semi-transparent pixels over lower layers', () => {
    const merged = mergeFrameLayers(
      [
        createPixelLayer('top', 'Top', 1, { pixels: ['rgba(255, 0, 0, 0.5)'] }),
        createPixelLayer('bottom', 'Bottom', 1, { pixels: ['#0000ff'] }),
      ],
      1,
    );

    expect(merged).toEqual(['#800080']);
  });

  test('mergeFrameLayers respects layer opacity', () => {
    const merged = mergeFrameLayers(
      [
        createPixelLayer('top', 'Top', 1, { opacity: 50, pixels: ['#ff0000'] }),
        createPixelLayer('bottom', 'Bottom', 1, { pixels: ['#0000ff'] }),
      ],
      1,
    );

    expect(merged).toEqual(['#800080']);
  });
});
