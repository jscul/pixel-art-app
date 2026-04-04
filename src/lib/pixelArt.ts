import { blendPixelColor } from './color';

export type PixelColor = string | null;
export type Tool =
  | 'brush'
  | 'pencil'
  | 'erase'
  | 'line'
  | 'fill'
  | 'move'
  | 'select'
  | 'lasso'
  | 'colorSelect';
export type PixelLayer = {
  id: string;
  name: string;
  locked: boolean;
  opacity: number;
  visible: boolean;
  pixels: PixelColor[];
};
export type PixelFrame = {
  id: string;
  name: string;
  durationUnits: number;
  layers: PixelLayer[];
};

export const DEFAULT_GRID_SIZE = 24;
export const MAX_HISTORY = 40;
export const ART_SIZES = [16, 24, 32] as const;
export const DEFAULT_FRAME_DURATION_UNITS = 1;

export const PIXEL_PALETTE = [
  '#111111',
  '#f25f5c',
  '#ff9f1c',
  '#ffd166',
  '#06d6a0',
  '#118ab2',
  '#f7a8b8',
  '#f4f1de',
  '#8d5524',
  '#5f0f40',
] as const;

export const CHECKER_COLORS = {
  base: '#fff8eb',
  alt: '#f3e2bf',
};

const STARTER_ART = [
  '........',
  '.KK..KK.',
  'KRRKKRRK',
  'KRRPPRRK',
  '.KRPPRK.',
  '..KPPK..',
  '...KK...',
  '........',
] as const;

const STARTER_COLORS = {
  K: '#111111',
  P: '#f7a8b8',
  R: '#f25f5c',
} as const;

type Cell = { x: number; y: number };

export function createPixelGrid(size: number) {
  return Array<PixelColor>(size * size).fill(null);
}

export function createPixelLayer(
  id: string,
  name: string,
  size: number,
  options?: {
    locked?: boolean;
    opacity?: number;
    pixels?: PixelColor[];
    visible?: boolean;
  },
) {
  return {
    id,
    name,
    locked: options?.locked ?? false,
    opacity: Math.max(0, Math.min(100, Math.round(options?.opacity ?? 100))),
    visible: options?.visible ?? true,
    pixels: options?.pixels?.slice() ?? createPixelGrid(size),
  } satisfies PixelLayer;
}

export function createPixelFrame(
  id: string,
  name: string,
  layers: PixelLayer[],
  options?: { durationUnits?: number },
) {
  return {
    id,
    name,
    durationUnits: Math.max(1, Math.round(options?.durationUnits ?? DEFAULT_FRAME_DURATION_UNITS)),
    layers: layers.map((layer) => ({
      ...layer,
      pixels: layer.pixels.slice(),
    })),
  } satisfies PixelFrame;
}

export function cloneFrames(frames: PixelFrame[]) {
  return frames.map((frame) => ({
    ...frame,
    layers: frame.layers.map((layer) => ({
      ...layer,
      pixels: layer.pixels.slice(),
    })),
  }));
}

export function createStarterPixelGrid(size: number) {
  const pixels = createPixelGrid(size);
  const spriteHeight = STARTER_ART.length;
  const spriteWidth = STARTER_ART[0]?.length ?? 0;
  const offsetX = Math.max(0, Math.floor((size - spriteWidth) / 2));
  const offsetY = Math.max(0, Math.floor((size - spriteHeight) / 2));

  for (let y = 0; y < spriteHeight; y += 1) {
    const row = STARTER_ART[y];

    for (let x = 0; x < spriteWidth; x += 1) {
      const token = row[x] as keyof typeof STARTER_COLORS | '.';
      const color = token === '.' ? null : STARTER_COLORS[token];

      if (!color) {
        continue;
      }

      const targetX = offsetX + x;
      const targetY = offsetY + y;

      if (targetX >= size || targetY >= size) {
        continue;
      }

      pixels[targetY * size + targetX] = color;
    }
  }

  return pixels;
}

export function resizeFrames(frames: PixelFrame[], oldSize: number, newSize: number) {
  return frames.map((frame) => ({
    ...frame,
    layers: frame.layers.map((layer) => ({
      ...layer,
      pixels: resizePixelGrid(layer.pixels, oldSize, newSize),
    })),
  }));
}

export function mergeFrameLayers(layers: PixelLayer[], size: number) {
  const mergedPixels = createPixelGrid(size);

  for (let layerIndex = layers.length - 1; layerIndex >= 0; layerIndex -= 1) {
    const layer = layers[layerIndex];

    if (!layer.visible) {
      continue;
    }

    for (let pixelIndex = 0; pixelIndex < layer.pixels.length; pixelIndex += 1) {
      const color = layer.pixels[pixelIndex];

      if (color) {
        mergedPixels[pixelIndex] = blendPixelColor(
          mergedPixels[pixelIndex],
          color,
          Math.max(0, Math.min(1, layer.opacity / 100)),
        );
      }
    }
  }

  return mergedPixels;
}

export function moveItem<T>(items: T[], fromIndex: number, toIndex: number) {
  const nextItems = items.slice();
  const [item] = nextItems.splice(fromIndex, 1);
  nextItems.splice(toIndex, 0, item);
  return nextItems;
}

export function resizePixelGrid(pixels: PixelColor[], oldSize: number, newSize: number) {
  const nextPixels = createPixelGrid(newSize);
  const offsetX = Math.floor((newSize - oldSize) / 2);
  const offsetY = Math.floor((newSize - oldSize) / 2);

  for (let y = 0; y < oldSize; y += 1) {
    for (let x = 0; x < oldSize; x += 1) {
      const nextX = x + offsetX;
      const nextY = y + offsetY;

      if (nextX < 0 || nextY < 0 || nextX >= newSize || nextY >= newSize) {
        continue;
      }

      const color = pixels[y * oldSize + x];
      if (color) {
        nextPixels[nextY * newSize + nextX] = color;
      }
    }
  }

  return nextPixels;
}

export function countPaintedPixels(pixels: PixelColor[]) {
  let paintedCount = 0;

  for (const color of pixels) {
    if (color) {
      paintedCount += 1;
    }
  }

  return paintedCount;
}

export function bresenhamLine(from: Cell, to: Cell) {
  const points: Cell[] = [];
  let x = from.x;
  let y = from.y;
  const deltaX = Math.abs(to.x - from.x);
  const deltaY = Math.abs(to.y - from.y);
  const stepX = from.x < to.x ? 1 : -1;
  const stepY = from.y < to.y ? 1 : -1;
  let error = deltaX - deltaY;

  while (true) {
    points.push({ x, y });

    if (x === to.x && y === to.y) {
      break;
    }

    const doubledError = error * 2;

    if (doubledError > -deltaY) {
      error -= deltaY;
      x += stepX;
    }

    if (doubledError < deltaX) {
      error += deltaX;
      y += stepY;
    }
  }

  return points;
}

export function supercoverLine(from: Cell, to: Cell) {
  const points: Cell[] = [];
  const deltaX = to.x - from.x;
  const deltaY = to.y - from.y;
  const stepX = Math.sign(deltaX);
  const stepY = Math.sign(deltaY);
  const totalX = Math.abs(deltaX);
  const totalY = Math.abs(deltaY);
  let x = from.x;
  let y = from.y;
  let traveledX = 0;
  let traveledY = 0;

  points.push({ x, y });

  while (traveledX < totalX || traveledY < totalY) {
    const nextHorizontal = (1 + 2 * traveledX) * totalY;
    const nextVertical = (1 + 2 * traveledY) * totalX;

    if (nextHorizontal === nextVertical) {
      if (traveledX < totalX) {
        x += stepX;
        traveledX += 1;
        points.push({ x, y });
      }

      if (traveledY < totalY) {
        y += stepY;
        traveledY += 1;
        points.push({ x, y });
      }

      continue;
    }

    if (nextHorizontal < nextVertical) {
      x += stepX;
      traveledX += 1;
    } else {
      y += stepY;
      traveledY += 1;
    }

    points.push({ x, y });
  }

  return points;
}

export function floodFillPixels(
  pixels: PixelColor[],
  size: number,
  startX: number,
  startY: number,
  nextColor: string,
  canFillCell?: (cell: Cell) => boolean,
) {
  const startIndex = startY * size + startX;
  const startColor = pixels[startIndex];

  if (startColor === nextColor) {
    return false;
  }

  if (canFillCell && !canFillCell({ x: startX, y: startY })) {
    return false;
  }

  const stack: Cell[] = [{ x: startX, y: startY }];
  let changed = false;

  while (stack.length) {
    const current = stack.pop();

    if (!current) {
      continue;
    }

    if (current.x < 0 || current.y < 0 || current.x >= size || current.y >= size) {
      continue;
    }

    if (canFillCell && !canFillCell(current)) {
      continue;
    }

    const index = current.y * size + current.x;

    if (pixels[index] !== startColor) {
      continue;
    }

    pixels[index] = nextColor;
    changed = true;

    stack.push({ x: current.x + 1, y: current.y });
    stack.push({ x: current.x - 1, y: current.y });
    stack.push({ x: current.x, y: current.y + 1 });
    stack.push({ x: current.x, y: current.y - 1 });
  }

  return changed;
}
