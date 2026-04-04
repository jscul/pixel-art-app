import { bresenhamLine, createPixelGrid, type PixelColor, type PixelFrame, type Tool } from './pixelArt';
import type { ThemeName } from './theme';

export type Cell = { x: number; y: number };

export type SelectionBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
  mask?: boolean[];
};

export type SelectionClipboard = {
  width: number;
  height: number;
  mask?: boolean[];
  pixels: PixelColor[];
};

export type FillMode = 'contiguous' | 'global';
export type PlaybackRangeMode = 'all' | 'marked';

export type ProjectDocument = {
  version: 1;
  savedAt: string;
  activeFrameId: string;
  activeLayerId: string;
  frames: PixelFrame[];
  gridSize: number;
  settings: {
    brushSize: number;
    brushSoftness: number;
    eraserSize: number;
    fillMode: FillMode;
    fps: number;
    mirrorX: boolean;
    mirrorY: boolean;
    onionSkin: boolean;
    onionSkinIntensity: number;
    pixelPerfect: boolean;
    softBrush: boolean;
    playbackRangeMode: PlaybackRangeMode;
    playbackRangeStartFrameId: string;
    playbackRangeEndFrameId: string;
    showCheckerboard: boolean;
    showGrid: boolean;
    themeName: ThemeName;
    tool: Tool;
    rotation: number;
    zoom: number;
  };
};

export function normalizeSelectionBounds(start: Cell, end: Cell): SelectionBounds {
  const minX = Math.min(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxX = Math.max(start.x, end.x);
  const maxY = Math.max(start.y, end.y);

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

function normalizeSelectionMask(width: number, height: number, mask?: boolean[]) {
  if (!mask || mask.length !== width * height) {
    return undefined;
  }

  for (const value of mask) {
    if (!value) {
      return mask;
    }
  }

  return undefined;
}

function selectionOffsetIsActive(bounds: SelectionBounds, offsetX: number, offsetY: number) {
  if (!bounds.mask) {
    return true;
  }

  return bounds.mask[offsetY * bounds.width + offsetX] === true;
}

export function selectionContainsCell(bounds: SelectionBounds, cell: Cell) {
  if (
    cell.x < bounds.x ||
    cell.y < bounds.y ||
    cell.x >= bounds.x + bounds.width ||
    cell.y >= bounds.y + bounds.height
  ) {
    return false;
  }

  return selectionOffsetIsActive(bounds, cell.x - bounds.x, cell.y - bounds.y);
}

export function countSelectionCells(bounds: SelectionBounds) {
  if (!bounds.mask) {
    return bounds.width * bounds.height;
  }

  return bounds.mask.reduce((count, value) => count + (value ? 1 : 0), 0);
}

export function createSelectionFromCells(cells: Cell[]) {
  const uniqueCells = new Map<string, Cell>();

  for (const cell of cells) {
    uniqueCells.set(`${cell.x}:${cell.y}`, cell);
  }

  const uniqueValues = Array.from(uniqueCells.values());

  if (!uniqueValues.length) {
    return null;
  }

  let minX = uniqueValues[0].x;
  let minY = uniqueValues[0].y;
  let maxX = uniqueValues[0].x;
  let maxY = uniqueValues[0].y;

  for (const cell of uniqueValues) {
    minX = Math.min(minX, cell.x);
    minY = Math.min(minY, cell.y);
    maxX = Math.max(maxX, cell.x);
    maxY = Math.max(maxY, cell.y);
  }

  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const mask = Array<boolean>(width * height).fill(false);

  for (const cell of uniqueValues) {
    mask[(cell.y - minY) * width + (cell.x - minX)] = true;
  }

  return {
    x: minX,
    y: minY,
    width,
    height,
    mask: normalizeSelectionMask(width, height, mask),
  } satisfies SelectionBounds;
}

function pointInPolygon(pointX: number, pointY: number, polygon: Array<{ x: number; y: number }>) {
  let inside = false;

  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const currentPoint = polygon[index];
    const previousPoint = polygon[previous];
    const crossesVerticalRange =
      currentPoint.y > pointY !== previousPoint.y > pointY;

    if (!crossesVerticalRange) {
      continue;
    }

    const intersectX =
      ((previousPoint.x - currentPoint.x) * (pointY - currentPoint.y)) /
        (previousPoint.y - currentPoint.y) +
      currentPoint.x;

    if (pointX < intersectX) {
      inside = !inside;
    }
  }

  return inside;
}

export function createSelectionFromPolygon(path: Cell[]) {
  if (!path.length) {
    return null;
  }

  if (path.length < 3) {
    return createSelectionFromCells(path);
  }

  const outlineCells = new Map<string, Cell>();

  for (let index = 0; index < path.length; index += 1) {
    const start = path[index];
    const end = path[(index + 1) % path.length];

    for (const cell of bresenhamLine(start, end)) {
      outlineCells.set(`${cell.x}:${cell.y}`, cell);
    }
  }

  const polygon = path.map((cell) => ({
    x: cell.x + 0.5,
    y: cell.y + 0.5,
  }));
  const outlineValues = Array.from(outlineCells.values());

  if (!outlineValues.length) {
    return null;
  }

  let minX = outlineValues[0].x;
  let minY = outlineValues[0].y;
  let maxX = outlineValues[0].x;
  let maxY = outlineValues[0].y;

  for (const cell of outlineValues) {
    minX = Math.min(minX, cell.x);
    minY = Math.min(minY, cell.y);
    maxX = Math.max(maxX, cell.x);
    maxY = Math.max(maxY, cell.y);
  }

  const selectedCells: Cell[] = outlineValues.slice();

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (outlineCells.has(`${x}:${y}`)) {
        continue;
      }

      if (pointInPolygon(x + 0.5, y + 0.5, polygon)) {
        selectedCells.push({ x, y });
      }
    }
  }

  return createSelectionFromCells(selectedCells);
}

export function createSelectionFromColor(pixels: PixelColor[], size: number, targetColor: PixelColor) {
  if (!targetColor) {
    return null;
  }

  const selectedCells: Cell[] = [];

  for (let index = 0; index < pixels.length; index += 1) {
    if (pixels[index] !== targetColor) {
      continue;
    }

    selectedCells.push({
      x: index % size,
      y: Math.floor(index / size),
    });
  }

  return createSelectionFromCells(selectedCells);
}

export function clampSelectionOffset(
  bounds: SelectionBounds,
  size: number,
  deltaX: number,
  deltaY: number,
) {
  return {
    x: Math.min(Math.max(-bounds.x, deltaX), size - bounds.x - bounds.width),
    y: Math.min(Math.max(-bounds.y, deltaY), size - bounds.y - bounds.height),
  };
}

export function copySelectionPixels(
  pixels: PixelColor[],
  size: number,
  bounds: SelectionBounds,
): SelectionClipboard {
  const nextPixels = Array<PixelColor>(bounds.width * bounds.height).fill(null);

  for (let offsetY = 0; offsetY < bounds.height; offsetY += 1) {
    for (let offsetX = 0; offsetX < bounds.width; offsetX += 1) {
      if (!selectionOffsetIsActive(bounds, offsetX, offsetY)) {
        continue;
      }

      const sourceIndex = (bounds.y + offsetY) * size + bounds.x + offsetX;
      nextPixels[offsetY * bounds.width + offsetX] = pixels[sourceIndex];
    }
  }

  return {
    width: bounds.width,
    height: bounds.height,
    mask: bounds.mask?.slice(),
    pixels: nextPixels,
  };
}

export function clearSelectionPixels(
  pixels: PixelColor[],
  size: number,
  bounds: SelectionBounds,
) {
  let changed = false;

  for (let offsetY = 0; offsetY < bounds.height; offsetY += 1) {
    for (let offsetX = 0; offsetX < bounds.width; offsetX += 1) {
      if (!selectionOffsetIsActive(bounds, offsetX, offsetY)) {
        continue;
      }

      const index = (bounds.y + offsetY) * size + bounds.x + offsetX;

      if (pixels[index] !== null) {
        pixels[index] = null;
        changed = true;
      }
    }
  }

  return changed;
}

export function pasteSelectionPixels(
  pixels: PixelColor[],
  size: number,
  clipboard: SelectionClipboard,
  origin: Cell,
) {
  let changed = false;

  for (let offsetY = 0; offsetY < clipboard.height; offsetY += 1) {
    for (let offsetX = 0; offsetX < clipboard.width; offsetX += 1) {
      const sourceIndex = offsetY * clipboard.width + offsetX;

      if (clipboard.mask && clipboard.mask[sourceIndex] !== true) {
        continue;
      }

      const targetX = origin.x + offsetX;
      const targetY = origin.y + offsetY;

      if (targetX < 0 || targetY < 0 || targetX >= size || targetY >= size) {
        continue;
      }

      const targetIndex = targetY * size + targetX;
      const nextColor = clipboard.pixels[sourceIndex];

      if (pixels[targetIndex] !== nextColor) {
        pixels[targetIndex] = nextColor;
        changed = true;
      }
    }
  }

  return changed;
}

export function moveSelectionPixels(
  pixels: PixelColor[],
  size: number,
  bounds: SelectionBounds,
  deltaX: number,
  deltaY: number,
) {
  const clipboard = copySelectionPixels(pixels, size, bounds);
  const nextPixels = pixels.slice();
  clearSelectionPixels(nextPixels, size, bounds);
  pasteSelectionPixels(nextPixels, size, clipboard, {
    x: bounds.x + deltaX,
    y: bounds.y + deltaY,
  });

  return {
    bounds: {
      ...bounds,
      x: bounds.x + deltaX,
      y: bounds.y + deltaY,
      mask: bounds.mask?.slice(),
    },
    pixels: nextPixels,
  };
}

export function flipSelectionPixels(
  pixels: PixelColor[],
  size: number,
  bounds: SelectionBounds,
  axis: 'horizontal' | 'vertical',
) {
  const clipboard = copySelectionPixels(pixels, size, bounds);
  const flipped = Array<PixelColor>(clipboard.width * clipboard.height).fill(null);
  const flippedMask = clipboard.mask ? Array<boolean>(clipboard.width * clipboard.height).fill(false) : undefined;

  for (let offsetY = 0; offsetY < clipboard.height; offsetY += 1) {
    for (let offsetX = 0; offsetX < clipboard.width; offsetX += 1) {
      const sourceIndex = offsetY * clipboard.width + offsetX;
      if (clipboard.mask && clipboard.mask[sourceIndex] !== true) {
        continue;
      }

      const targetX = axis === 'horizontal' ? clipboard.width - offsetX - 1 : offsetX;
      const targetY = axis === 'vertical' ? clipboard.height - offsetY - 1 : offsetY;
      const targetIndex = targetY * clipboard.width + targetX;
      flipped[targetIndex] = clipboard.pixels[sourceIndex];

      if (flippedMask) {
        flippedMask[targetIndex] = true;
      }
    }
  }

  const nextPixels = pixels.slice();
  clearSelectionPixels(nextPixels, size, bounds);
  pasteSelectionPixels(nextPixels, size, { ...clipboard, pixels: flipped, mask: flippedMask }, {
    x: bounds.x,
    y: bounds.y,
  });
  return {
    pixels: nextPixels,
    selection: {
      ...bounds,
      mask: normalizeSelectionMask(bounds.width, bounds.height, flippedMask),
    } satisfies SelectionBounds,
  };
}

export function fillAllPixels(
  pixels: PixelColor[],
  nextColor: PixelColor,
  size: number,
  selection?: SelectionBounds | null,
) {
  let changed = false;

  for (let index = 0; index < pixels.length; index += 1) {
    if (selection) {
      const cell = {
        x: index % size,
        y: Math.floor(index / size),
      };

      if (!selectionContainsCell(selection, cell)) {
        continue;
      }
    }

    if (pixels[index] !== nextColor) {
      pixels[index] = nextColor;
      changed = true;
    }
  }

  return changed;
}

export function fillSelectionPixelsByColor(
  pixels: PixelColor[],
  nextColor: PixelColor,
  size: number,
  selection: SelectionBounds,
  sourceCell: Cell,
) {
  const sourceIndex = sourceCell.y * size + sourceCell.x;
  const sourceColor = pixels[sourceIndex];

  if (sourceColor === nextColor) {
    return false;
  }

  let changed = false;

  for (let index = 0; index < pixels.length; index += 1) {
    const cell = {
      x: index % size,
      y: Math.floor(index / size),
    };

    if (!selectionContainsCell(selection, cell) || pixels[index] !== sourceColor) {
      continue;
    }

    pixels[index] = nextColor;
    changed = true;
  }

  return changed;
}

export function collectPreviewFillCells(
  pixels: PixelColor[],
  nextColor: PixelColor,
  size: number,
  sourceCell: Cell,
  fillMode: FillMode,
  selection?: SelectionBounds | null,
) {
  if (
    sourceCell.x < 0 ||
    sourceCell.y < 0 ||
    sourceCell.x >= size ||
    sourceCell.y >= size ||
    (selection && !selectionContainsCell(selection, sourceCell))
  ) {
    return [];
  }

  const previewCells: Cell[] = [];
  const sourceIndex = sourceCell.y * size + sourceCell.x;
  const sourceColor = pixels[sourceIndex];

  if (selection) {
    for (let index = 0; index < pixels.length; index += 1) {
      const cell = {
        x: index % size,
        y: Math.floor(index / size),
      };

      if (!selectionContainsCell(selection, cell) || pixels[index] !== sourceColor) {
        continue;
      }

      if (pixels[index] !== nextColor) {
        previewCells.push(cell);
      }
    }

    return previewCells;
  }

  if (fillMode === 'global') {
    for (let index = 0; index < pixels.length; index += 1) {
      if (pixels[index] !== nextColor) {
        previewCells.push({
          x: index % size,
          y: Math.floor(index / size),
        });
      }
    }

    return previewCells;
  }

  if (sourceColor === nextColor) {
    return [];
  }

  const visited = new Set<number>();
  const queue = [sourceCell];

  while (queue.length) {
    const cell = queue.shift();

    if (!cell) {
      continue;
    }

    const index = cell.y * size + cell.x;

    if (visited.has(index) || pixels[index] !== sourceColor) {
      continue;
    }

    visited.add(index);
    previewCells.push(cell);

    if (cell.x > 0) {
      queue.push({ x: cell.x - 1, y: cell.y });
    }
    if (cell.x < size - 1) {
      queue.push({ x: cell.x + 1, y: cell.y });
    }
    if (cell.y > 0) {
      queue.push({ x: cell.x, y: cell.y - 1 });
    }
    if (cell.y < size - 1) {
      queue.push({ x: cell.x, y: cell.y + 1 });
    }
  }

  return previewCells;
}

export function getMirroredCells(
  cell: Cell,
  size: number,
  mirrorX: boolean,
  mirrorY: boolean,
) {
  const uniqueCells = new Map<string, Cell>();
  const candidates = [
    cell,
    mirrorX ? { x: size - cell.x - 1, y: cell.y } : null,
    mirrorY ? { x: cell.x, y: size - cell.y - 1 } : null,
    mirrorX && mirrorY ? { x: size - cell.x - 1, y: size - cell.y - 1 } : null,
  ];

  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }

    uniqueCells.set(`${candidate.x}:${candidate.y}`, candidate);
  }

  return Array.from(uniqueCells.values());
}

export function filterPixelPerfectPath(points: Cell[]) {
  const filtered: Cell[] = [];

  for (const point of points) {
    filtered.push(point);

    if (filtered.length < 3) {
      continue;
    }

    const first = filtered[filtered.length - 3];
    const middle = filtered[filtered.length - 2];
    const last = filtered[filtered.length - 1];
    const isCorner =
      (first.x === middle.x && middle.y === last.y) ||
      (first.y === middle.y && middle.x === last.x);
    const changesBothAxes = first.x !== last.x && first.y !== last.y;

    if (isCorner && changesBothAxes) {
      filtered.splice(filtered.length - 2, 1);
    }
  }

  return filtered;
}

export function renameFrames(frames: PixelFrame[]) {
  return frames.map((frame, index) => ({
    ...frame,
    name: `Frame ${index + 1}`,
    durationUnits: sanitizeFrameDurationUnits(frame.durationUnits),
    layers: frame.layers.map((layer) => ({
      ...layer,
      pixels: layer.pixels.slice(),
    })),
  }));
}

export function clampPasteOrigin(
  size: number,
  clipboard: SelectionClipboard,
  origin: Cell,
) {
  return {
    x: Math.max(0, Math.min(size - clipboard.width, origin.x)),
    y: Math.max(0, Math.min(size - clipboard.height, origin.y)),
  };
}

export function serializeProjectDocument(document: ProjectDocument) {
  return JSON.stringify(document, null, 2);
}

export function sanitizeFrameDurationUnits(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 1;
  }

  return Math.max(1, Math.min(12, Math.round(value)));
}

function sanitizeProjectFrames(framesValue: unknown, gridSize: number) {
  if (!Array.isArray(framesValue)) {
    return [];
  }

  const cellCount = gridSize * gridSize;

  return framesValue.flatMap((frameValue, frameIndex) => {
    if (!frameValue || typeof frameValue !== 'object' || Array.isArray(frameValue)) {
      return [];
    }

    const frameRecord = frameValue as Record<string, unknown>;

    if (!Array.isArray(frameRecord.layers) || frameRecord.layers.length === 0) {
      return [];
    }

    const layers = frameRecord.layers.flatMap((layerValue, layerIndex) => {
      if (!layerValue || typeof layerValue !== 'object' || Array.isArray(layerValue)) {
        return [];
      }

      const layerRecord = layerValue as Record<string, unknown>;
      const nextPixels = createPixelGrid(gridSize);

      if (Array.isArray(layerRecord.pixels)) {
        for (let index = 0; index < Math.min(cellCount, layerRecord.pixels.length); index += 1) {
          const pixelValue = layerRecord.pixels[index];
          nextPixels[index] = typeof pixelValue === 'string' ? pixelValue : null;
        }
      }

      return [
        {
          id:
            typeof layerRecord.id === 'string' && layerRecord.id.length > 0
              ? layerRecord.id
              : `layer-${frameIndex + 1}-${layerIndex + 1}`,
          name:
            typeof layerRecord.name === 'string' && layerRecord.name.length > 0
              ? layerRecord.name
              : `Layer ${layerIndex + 1}`,
          locked: typeof layerRecord.locked === 'boolean' ? layerRecord.locked : false,
          opacity:
            typeof layerRecord.opacity === 'number' && Number.isFinite(layerRecord.opacity)
              ? Math.max(0, Math.min(100, Math.round(layerRecord.opacity)))
              : 100,
          visible: typeof layerRecord.visible === 'boolean' ? layerRecord.visible : true,
          pixels: nextPixels,
        },
      ];
    });

    if (!layers.length) {
      return [];
    }

    return [
      {
        id:
          typeof frameRecord.id === 'string' && frameRecord.id.length > 0
            ? frameRecord.id
            : `frame-${frameIndex + 1}`,
        name:
          typeof frameRecord.name === 'string' && frameRecord.name.length > 0
            ? frameRecord.name
            : `Frame ${frameIndex + 1}`,
        durationUnits: sanitizeFrameDurationUnits(frameRecord.durationUnits),
        layers,
      } satisfies PixelFrame,
    ];
  });
}

export function parseProjectDocument(raw: string): ProjectDocument {
  const parsed = JSON.parse(raw) as Partial<ProjectDocument>;

  if (parsed.version !== 1 || typeof parsed.gridSize !== 'number') {
    throw new Error('Invalid project file.');
  }

  const gridSize = Math.max(1, Math.min(128, Math.round(parsed.gridSize)));
  const frames = sanitizeProjectFrames(parsed.frames, gridSize);

  if (!frames.length) {
    throw new Error('Project file does not contain any usable frames.');
  }

  const activeFrame =
    frames.find((frame) => frame.id === parsed.activeFrameId) ??
    frames[0];
  const activeLayer =
    activeFrame.layers.find((layer) => layer.id === parsed.activeLayerId) ??
    activeFrame.layers[0];
  const settings =
    parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings)
      ? (parsed.settings as Record<string, unknown>)
      : {};
  const tool: Tool =
    settings.tool === 'brush' ||
    settings.tool === 'pencil' ||
    settings.tool === 'erase' ||
    settings.tool === 'line' ||
    settings.tool === 'fill' ||
    settings.tool === 'move' ||
    settings.tool === 'select' ||
    settings.tool === 'lasso' ||
    settings.tool === 'colorSelect'
      ? settings.tool
      : 'brush';
  const themeName: ThemeName =
    settings.themeName === 'light' || settings.themeName === 'dark'
      ? settings.themeName
      : 'dark';
  const playbackRangeMode: PlaybackRangeMode =
    settings.playbackRangeMode === 'marked' || settings.playbackRangeMode === 'all'
      ? settings.playbackRangeMode
      : 'all';
  const playbackRangeStartFrameId =
    typeof settings.playbackRangeStartFrameId === 'string' &&
    frames.some((frame) => frame.id === settings.playbackRangeStartFrameId)
      ? settings.playbackRangeStartFrameId
      : frames[0].id;
  const playbackRangeEndFrameId =
    typeof settings.playbackRangeEndFrameId === 'string' &&
    frames.some((frame) => frame.id === settings.playbackRangeEndFrameId)
      ? settings.playbackRangeEndFrameId
      : frames[frames.length - 1].id;

  return {
    version: 1 as const,
    savedAt:
      typeof parsed.savedAt === 'string' && parsed.savedAt.length > 0
        ? parsed.savedAt
        : new Date().toISOString(),
    activeFrameId: activeFrame.id,
    activeLayerId: activeLayer.id,
    frames,
    gridSize,
    settings: {
      brushSize:
        typeof settings.brushSize === 'number' && Number.isFinite(settings.brushSize)
          ? Math.max(1, Math.min(3, Math.round(settings.brushSize)))
          : 2,
      brushSoftness:
        typeof settings.brushSoftness === 'number' && Number.isFinite(settings.brushSoftness)
          ? Math.max(0, Math.min(100, Math.round(settings.brushSoftness)))
          : 50,
      eraserSize:
        typeof settings.eraserSize === 'number' && Number.isFinite(settings.eraserSize)
          ? Math.max(1, Math.min(3, Math.round(settings.eraserSize)))
          : 1,
      fillMode: settings.fillMode === 'global' ? 'global' : 'contiguous',
      fps:
        typeof settings.fps === 'number' && Number.isFinite(settings.fps)
          ? Math.max(2, Math.min(24, Math.round(settings.fps)))
          : 8,
      mirrorX: Boolean(settings.mirrorX),
      mirrorY: Boolean(settings.mirrorY),
      onionSkin: Boolean(settings.onionSkin),
      onionSkinIntensity:
        typeof settings.onionSkinIntensity === 'number' && Number.isFinite(settings.onionSkinIntensity)
          ? Math.max(1, Math.min(3, Math.round(settings.onionSkinIntensity)))
          : 2,
      pixelPerfect: Boolean(settings.pixelPerfect),
      softBrush: Boolean(settings.softBrush),
      playbackRangeMode,
      playbackRangeStartFrameId,
      playbackRangeEndFrameId,
      showCheckerboard: settings.showCheckerboard !== false,
      showGrid: settings.showGrid !== false,
      themeName,
      tool,
      rotation:
        typeof settings.rotation === 'number' && Number.isFinite(settings.rotation)
          ? ((settings.rotation % 360) + 540) % 360 - 180
          : 0,
      zoom:
        typeof settings.zoom === 'number' && Number.isFinite(settings.zoom)
          ? Math.max(1, Math.min(3, settings.zoom))
          : 1,
    },
  };
}
