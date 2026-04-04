import type { PixelColor } from './pixelArt';

export type RgbaColor = {
  a: number;
  b: number;
  g: number;
  r: number;
};

function clampUnit(value: number) {
  return Math.max(0, Math.min(1, value));
}

function clampChannel(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function parseHexChannel(segment: string) {
  return Number.parseInt(segment, 16);
}

export function parsePixelColor(color: PixelColor): RgbaColor | null {
  if (!color) {
    return null;
  }

  const normalized = color.trim();

  if (normalized.startsWith('#')) {
    const value = normalized.slice(1);

    if (value.length === 3) {
      return {
        r: parseHexChannel(`${value[0]}${value[0]}`),
        g: parseHexChannel(`${value[1]}${value[1]}`),
        b: parseHexChannel(`${value[2]}${value[2]}`),
        a: 1,
      };
    }

    if (value.length === 4) {
      return {
        r: parseHexChannel(`${value[0]}${value[0]}`),
        g: parseHexChannel(`${value[1]}${value[1]}`),
        b: parseHexChannel(`${value[2]}${value[2]}`),
        a: parseHexChannel(`${value[3]}${value[3]}`) / 255,
      };
    }

    if (value.length === 6 || value.length === 8) {
      return {
        r: parseHexChannel(value.slice(0, 2)),
        g: parseHexChannel(value.slice(2, 4)),
        b: parseHexChannel(value.slice(4, 6)),
        a: value.length === 8 ? parseHexChannel(value.slice(6, 8)) / 255 : 1,
      };
    }

    return null;
  }

  const rgbMatch = normalized.match(/^rgba?\((.+)\)$/i);

  if (!rgbMatch) {
    return null;
  }

  const segments = rgbMatch[1].split(',').map((segment) => segment.trim());

  if (segments.length < 3 || segments.length > 4) {
    return null;
  }

  const r = Number.parseFloat(segments[0]);
  const g = Number.parseFloat(segments[1]);
  const b = Number.parseFloat(segments[2]);
  const a = segments[3] === undefined ? 1 : Number.parseFloat(segments[3]);

  if (![r, g, b, a].every((value) => Number.isFinite(value))) {
    return null;
  }

  return {
    r: clampChannel(r),
    g: clampChannel(g),
    b: clampChannel(b),
    a: clampUnit(a),
  };
}

export function stringifyPixelColor(color: RgbaColor | null): PixelColor {
  if (!color || color.a <= 0.001) {
    return null;
  }

  const r = clampChannel(color.r);
  const g = clampChannel(color.g);
  const b = clampChannel(color.b);
  const a = clampUnit(color.a);

  if (a >= 0.999) {
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
      .toString(16)
      .padStart(2, '0')}`;
  }

  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`;
}

export function blendPixelColor(
  background: PixelColor,
  foreground: PixelColor,
  opacity = 1,
): PixelColor {
  if (!foreground) {
    return null;
  }

  const parsedForeground = parsePixelColor(foreground);

  if (!parsedForeground) {
    return foreground;
  }

  const foregroundAlpha = clampUnit(parsedForeground.a * opacity);

  if (foregroundAlpha <= 0.001) {
    return background;
  }

  if (foregroundAlpha >= 0.999) {
    return stringifyPixelColor({ ...parsedForeground, a: 1 });
  }

  const parsedBackground = parsePixelColor(background);

  if (!parsedBackground || parsedBackground.a <= 0.001) {
    return stringifyPixelColor({ ...parsedForeground, a: foregroundAlpha });
  }

  const backgroundAlpha = clampUnit(parsedBackground.a);
  const resultAlpha = foregroundAlpha + backgroundAlpha * (1 - foregroundAlpha);

  if (resultAlpha <= 0.001) {
    return null;
  }

  return stringifyPixelColor({
    r:
      (parsedForeground.r * foregroundAlpha +
        parsedBackground.r * backgroundAlpha * (1 - foregroundAlpha)) /
      resultAlpha,
    g:
      (parsedForeground.g * foregroundAlpha +
        parsedBackground.g * backgroundAlpha * (1 - foregroundAlpha)) /
      resultAlpha,
    b:
      (parsedForeground.b * foregroundAlpha +
        parsedBackground.b * backgroundAlpha * (1 - foregroundAlpha)) /
      resultAlpha,
    a: resultAlpha,
  });
}

export function hasPartialAlpha(color: PixelColor) {
  const parsed = parsePixelColor(color);
  return Boolean(parsed && parsed.a > 0.001 && parsed.a < 0.999);
}
