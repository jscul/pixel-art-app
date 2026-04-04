import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import { ImageFormat, useCanvasRef } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  type GestureResponderEvent,
  PanResponder,
  PixelRatio,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  useWindowDimensions,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { LayerRow } from './src/components/LayerRow';
import { PaletteSwatch } from './src/components/PaletteSwatch';
import {
  PixelCanvas,
  type CanvasPoint,
  type CanvasInteractionInput,
  type PixelCanvasHandle,
  type CanvasWheelEvent,
} from './src/components/PixelCanvas';
import { ScrubNumberInput } from './src/components/ScrubNumberInput';
import { ToolChip } from './src/components/ToolChip';
import { Tooltip } from './src/components/Tooltip';
import { blendPixelColor } from './src/lib/color';
import {
  createFramePngDataUrl,
  createAnimatedGifDataUrl,
  createPngSequenceDataUrls,
  createSpriteSheetPngDataUrl,
  downloadDataUrl,
} from './src/lib/exporters';
import {
  collectPreviewFillCells,
  clampPasteOrigin,
  clampSelectionOffset,
  clearSelectionPixels,
  countSelectionCells,
  copySelectionPixels,
  createSelectionFromCells,
  createSelectionFromColor,
  createSelectionFromPolygon,
  fillAllPixels,
  fillSelectionPixelsByColor,
  filterPixelPerfectPath,
  flipSelectionPixels,
  getMirroredCells,
  moveSelectionPixels,
  normalizeSelectionBounds,
  parseProjectDocument,
  pasteSelectionPixels,
  renameFrames,
  sanitizeFrameDurationUnits,
  selectionContainsCell,
  serializeProjectDocument,
  type Cell,
  type FillMode,
  type PlaybackRangeMode,
  type ProjectDocument,
  type SelectionBounds,
  type SelectionClipboard,
} from './src/lib/editorUtils';
import {
  ART_SIZES,
  DEFAULT_GRID_SIZE,
  DEFAULT_FRAME_DURATION_UNITS,
  MAX_HISTORY,
  PIXEL_PALETTE,
  bresenhamLine,
  countPaintedPixels,
  createPixelFrame,
  createPixelGrid,
  createPixelLayer,
  createStarterPixelGrid,
  floodFillPixels,
  mergeFrameLayers,
  moveItem,
  resizeFrames,
  supercoverLine,
  type PixelColor,
  type PixelFrame,
  type Tool,
} from './src/lib/pixelArt';
import { THEMES, type AppTheme, type ThemeName } from './src/lib/theme';

const RETRO_FONT = Platform.select({
  ios: 'Courier New',
  android: 'monospace',
  default: 'monospace',
});

const ZOOM_MIN = 1;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.5;
const ZOOM_PRESETS = [1, 2, 3] as const;
const DEGREE_TO_RADIAN = Math.PI / 180;
const RADIAN_TO_DEGREE = 180 / Math.PI;
const INITIAL_FRAME_ID = 'frame-1';
const INITIAL_LAYER_ID = 'layer-1';
const FLOATING_DOCK_PADDING = 8;
const FLOATING_DOCK_GAP = 8;
const FLOATING_DOCK_SNAP_DISTANCE = 18;
const AUTOSAVE_KEY = 'pixel-studio.autosave.v1';
const AUTOSAVE_FILENAME = 'pixel-studio-autosave.pxstudio.json';
const DEFAULT_BRUSH_SIZE = 2;
const DEFAULT_BRUSH_SOFTNESS = 50;
const DEFAULT_ERASER_SIZE = 1;
const DEFAULT_FPS = 8;
const DEFAULT_ONION_SKIN_INTENSITY = 2;
const STAGE_HEADER_ICON_SIZE = 14;
const MIN_TOOL_SIZE = 1;
const MAX_TOOL_SIZE = 3;
const TOOL_ICONS = {
  brush: 'brush',
  pencil: 'pencil',
  erase: 'eraser',
  line: 'vector-line',
  fill: 'format-color-fill',
  move: 'cursor-move',
  select: 'select-drag',
  lasso: 'lasso',
  colorSelect: 'select-color',
} as const;
const TOOL_GROUPS = [
  {
    key: 'draw',
    icon: 'brush-variant',
    label: 'Draw',
    tools: [
      { key: 'brush', icon: 'brush', label: 'Brush', tone: 'ink' },
      { key: 'pencil', icon: 'pencil', label: 'Pencil', tone: 'ink' },
      { key: 'line', icon: 'vector-line', label: 'Line', tone: 'ink' },
      { key: 'erase', icon: 'eraser', label: 'Erase', tone: 'sand' },
    ],
  },
  {
    key: 'fill',
    icon: 'format-color-fill',
    label: 'Fill',
    tools: [{ key: 'fill', icon: 'format-color-fill', label: 'Bucket', tone: 'coral' }],
  },
  {
    key: 'select',
    icon: 'cursor-default-outline',
    label: 'Select',
    tools: [
      { key: 'select', icon: 'select-drag', label: 'Marquee', tone: 'teal' },
      { key: 'lasso', icon: 'lasso', label: 'Lasso', tone: 'teal' },
      { key: 'colorSelect', icon: 'select-color', label: 'By Color', tone: 'teal' },
      { key: 'move', icon: 'cursor-move', label: 'Move', tone: 'teal' },
    ],
  },
] as const;
const TOOL_SHORTCUTS: Partial<Record<Tool, string>> = {
  brush: 'B',
  pencil: 'P',
  erase: 'E',
  line: 'L',
  fill: 'G',
  select: 'V',
  lasso: 'Q',
  colorSelect: 'W',
};

type ViewportOffset = { x: number; y: number };
type StageTouch = { locationX?: number; locationY?: number; pageX?: number; pageY?: number };
type StageNativeEvent = {
  x?: number;
  y?: number;
  locationX?: number;
  locationY?: number;
  touches?: StageTouch[];
};
type StageGestureState = {
  angle: number;
  centroid: CanvasPoint;
  contentPoint: CanvasPoint;
  offset: ViewportOffset;
  pointerCount: number;
  rotation: number;
  zoom: number;
  distance: number;
};
type StageViewportBounds = { width: number; height: number };
type StageViewportRect = { left: number; top: number; width: number; height: number };
type FloatingDockKey = 'timeline' | 'palette';
type FloatingDockBounds = { width: number; height: number };
type FloatingDockPositions = Record<FloatingDockKey, ViewportOffset>;
type PlaybackRangeIds = { startFrameId: string; endFrameId: string };
type ProjectNotice = { text: string; tone: 'info' | 'success' | 'danger' };
type BufferedWheelGesture = {
  anchor: CanvasPoint | null;
  deltaX: number;
  deltaY: number;
  mode: 'pan' | 'zoom' | null;
  zoomFactor: number;
};
type SelectionGestureState =
  | { anchor: Cell; mode: 'marquee' }
  | { mode: 'lasso'; path: Cell[] }
  | {
      anchor: Cell;
      baseBounds: SelectionBounds;
      mode: 'move';
      sourcePixels: PixelColor[];
    };
type LineGestureState = {
  anchor: Cell;
  sourcePixels: PixelColor[];
};
type WebGestureNativeEvent = Event & {
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
  rotation?: number;
  scale?: number;
  preventDefault: () => void;
};
type WebGestureStartState = {
  rotation: number;
  zoom: number;
};

type EditorSnapshot = {
  activeFrameId: string;
  activeLayerId: string;
  frames: PixelFrame[];
  gridSize: number;
};

function createInitialFrames(size: number) {
  return [
    createPixelFrame(INITIAL_FRAME_ID, 'Frame 1', [
      createPixelLayer(INITIAL_LAYER_ID, 'Layer 1', size, {
        pixels: createStarterPixelGrid(size),
      }),
    ]),
  ];
}

function cloneSnapshot(snapshot: EditorSnapshot): EditorSnapshot {
  return {
    activeFrameId: snapshot.activeFrameId,
    activeLayerId: snapshot.activeLayerId,
    frames: snapshot.frames.map((frame) => ({
      ...frame,
      layers: frame.layers.map((layer) => ({
        ...layer,
        pixels: layer.pixels.slice(),
      })),
    })),
    gridSize: snapshot.gridSize,
  };
}

function resolveFrame(frames: PixelFrame[], frameId: string) {
  return frames.find((frame) => frame.id === frameId) ?? frames[0];
}

function resolveLayer(frame: PixelFrame, layerId: string) {
  return frame.layers.find((layer) => layer.id === layerId) ?? frame.layers[0];
}

function normalizeSnapshot(snapshot: EditorSnapshot): EditorSnapshot {
  const frames = snapshot.frames.length ? snapshot.frames : createInitialFrames(snapshot.gridSize);
  const activeFrame = resolveFrame(frames, snapshot.activeFrameId);
  const activeLayer = resolveLayer(activeFrame, snapshot.activeLayerId);

  return {
    activeFrameId: activeFrame.id,
    activeLayerId: activeLayer.id,
    frames,
    gridSize: snapshot.gridSize,
  };
}

function cellsEqual(left: Cell | null, right: Cell | null) {
  return left?.x === right?.x && left?.y === right?.y;
}

function collectStampCells(
  centerCell: Cell,
  size: number,
  radius: number,
  mirrorX: boolean,
  mirrorY: boolean,
  softBrushEnabled = false,
  softness = 0,
  selection?: SelectionBounds | null,
) {
  const uniqueCells = new Map<string, Cell>();
  const normalizedSoftness = Math.max(0, Math.min(1, softness / 100));

  for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
    for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
      const distance = Math.abs(offsetX) + Math.abs(offsetY);

      if (distance > radius) {
        continue;
      }

      if (
        softBrushEnabled &&
        radius > 0 &&
        1 - (distance / radius) * normalizedSoftness <= 0.001
      ) {
        continue;
      }

      const cellX = centerCell.x + offsetX;
      const cellY = centerCell.y + offsetY;

      if (cellX < 0 || cellY < 0 || cellX >= size || cellY >= size) {
        continue;
      }

      for (const mirroredCell of getMirroredCells({ x: cellX, y: cellY }, size, mirrorX, mirrorY)) {
        if (selection && !selectionContainsCell(selection, mirroredCell)) {
          continue;
        }

        uniqueCells.set(`${mirroredCell.x}:${mirroredCell.y}`, mirroredCell);
      }
    }
  }

  return Array.from(uniqueCells.values());
}

export default function App() {
  const systemColorScheme = useColorScheme();
  const { width, height } = useWindowDimensions();
  const [gridSize, setGridSize] = useState(DEFAULT_GRID_SIZE);
  const [frames, setFrames] = useState<PixelFrame[]>(() => createInitialFrames(DEFAULT_GRID_SIZE));
  const [activeFrameId, setActiveFrameId] = useState(INITIAL_FRAME_ID);
  const [activeLayerId, setActiveLayerId] = useState(INITIAL_LAYER_ID);
  const [selectedColor, setSelectedColor] = useState<string>(PIXEL_PALETTE[0]);
  const [tool, setTool] = useState<Tool>('brush');
  const [brushSize, setBrushSize] = useState(DEFAULT_BRUSH_SIZE);
  const [brushSoftness, setBrushSoftness] = useState(DEFAULT_BRUSH_SOFTNESS);
  const [eraserSize, setEraserSize] = useState(DEFAULT_ERASER_SIZE);
  const [fillMode, setFillMode] = useState<FillMode>('contiguous');
  const [mirrorX, setMirrorX] = useState(false);
  const [mirrorY, setMirrorY] = useState(false);
  const [pixelPerfect, setPixelPerfect] = useState(false);
  const [softBrush, setSoftBrush] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [showGrid, setShowGrid] = useState(true);
  const [showCheckerboard, setShowCheckerboard] = useState(true);
  const [selection, setSelection] = useState<SelectionBounds | null>(null);
  const [selectionPreview, setSelectionPreview] = useState<SelectionBounds | null>(null);
  const [selectionClipboard, setSelectionClipboard] = useState<SelectionClipboard | null>(null);
  const [onionSkin, setOnionSkin] = useState(false);
  const [onionSkinIntensity, setOnionSkinIntensity] = useState(DEFAULT_ONION_SKIN_INTENSITY);
  const [fps, setFps] = useState(DEFAULT_FPS);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackFrameIndex, setPlaybackFrameIndex] = useState(0);
  const [playbackRangeMode, setPlaybackRangeMode] = useState<PlaybackRangeMode>('all');
  const [playbackRangeIds, setPlaybackRangeIds] = useState<PlaybackRangeIds>({
    startFrameId: INITIAL_FRAME_ID,
    endFrameId: INITIAL_FRAME_ID,
  });
  const [projectNotice, setProjectNotice] = useState<ProjectNotice | null>(null);
  const [selectionOutlinePhase, setSelectionOutlinePhase] = useState(false);
  const [isEyedropperArmed, setIsEyedropperArmed] = useState(false);
  const [hoverCell, setHoverCell] = useState<Cell | null>(null);
  const [draggingFrameId, setDraggingFrameId] = useState<string | null>(null);
  const [draggingFrameOffset, setDraggingFrameOffset] = useState(0);
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const [autosaveAt, setAutosaveAt] = useState<string | null>(null);
  const [hasHydratedProject, setHasHydratedProject] = useState(false);
  const [themeName, setThemeName] = useState<ThemeName>(() =>
    systemColorScheme === 'light' ? 'light' : 'dark',
  );
  const [viewportOffset, setViewportOffset] = useState<ViewportOffset>({ x: 0, y: 0 });
  const [stageViewportBounds, setStageViewportBounds] = useState<StageViewportBounds>({
    width: 0,
    height: 0,
  });
  const [floatingDockBounds, setFloatingDockBounds] = useState<FloatingDockBounds>({
    width: 0,
    height: 0,
  });
  const [floatingDockMeasuredSizes, setFloatingDockMeasuredSizes] = useState<
    Record<FloatingDockKey, FloatingDockBounds>
  >({
    timeline: { width: 0, height: 0 },
    palette: { width: 0, height: 0 },
  });
  const [floatingDockPositions, setFloatingDockPositions] = useState<FloatingDockPositions>({
    timeline: { x: FLOATING_DOCK_PADDING, y: FLOATING_DOCK_PADDING },
    palette: { x: FLOATING_DOCK_PADDING, y: FLOATING_DOCK_PADDING },
  });
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const [isSharing, setIsSharing] = useState(false);

  const gridSizeRef = useRef(gridSize);
  const framesRef = useRef(frames);
  const activeFrameIdRef = useRef(activeFrameId);
  const activeLayerIdRef = useRef(activeLayerId);
  const viewportOffsetRef = useRef(viewportOffset);
  const zoomRef = useRef(zoom);
  const rotationRef = useRef(rotation);
  const renderedCanvasZoomRef = useRef(1);
  const stageCanvasLocalFrameSizeRef = useRef(DEFAULT_GRID_SIZE * 8 + 2);
  const stageViewportBoundsRef = useRef(stageViewportBounds);
  const stageViewportRectRef = useRef<StageViewportRect>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  });
  const hasInitializedViewportRef = useRef(false);
  const lastCenteredGridSizeRef = useRef(gridSize);
  const floatingDockBoundsRef = useRef(floatingDockBounds);
  const floatingDockPositionsRef = useRef(floatingDockPositions);
  const floatingDockSizeRef = useRef<Record<FloatingDockKey, FloatingDockBounds>>({
    timeline: { width: 0, height: 0 },
    palette: { width: 0, height: 0 },
  });
  const floatingDockDragStartRef = useRef<FloatingDockPositions>(floatingDockPositions);
  const hasInitializedFloatingDockPositionsRef = useRef(false);
  const paletteDockPanResponderRef = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  const stageViewportRef = useRef<View | null>(null);
  const stageCanvasWrapRef = useRef<View | null>(null);
  const stageCanvasTransformFrameRef = useRef<number | null>(null);
  const autosaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const projectNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const webGestureStartRef = useRef<WebGestureStartState | null>(null);
  const viewportStateSyncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelGestureFrameRef = useRef<number | null>(null);
  const bufferedWheelGestureRef = useRef<BufferedWheelGesture>({
    anchor: null,
    deltaX: 0,
    deltaY: 0,
    mode: null,
    zoomFactor: 1,
  });
  const pendingSnapshotRef = useRef<EditorSnapshot | null>(null);
  const snapshotFrameRef = useRef<number | null>(null);
  const strokeSnapshotRef = useRef<EditorSnapshot | null>(null);
  const strokeCommittedRef = useRef(false);
  const lastCellRef = useRef<Cell | null>(null);
  const selectionGestureRef = useRef<SelectionGestureState | null>(null);
  const selectionRef = useRef<SelectionBounds | null>(selection);
  const selectionPreviewRef = useRef<SelectionBounds | null>(selectionPreview);
  const lineGestureRef = useRef<LineGestureState | null>(null);
  const stageGestureRef = useRef<StageGestureState | null>(null);
  const hoverCellRef = useRef<Cell | null>(hoverCell);
  const idCounterRef = useRef(2);
  const stageCanvasHandleRef = useRef<PixelCanvasHandle | null>(null);
  const canvasRef = useCanvasRef();
  const ui = THEMES[themeName];
  const styles = APP_STYLES[themeName];
  const isWeb = Platform.OS === 'web';

  useEffect(() => {
    gridSizeRef.current = gridSize;
  }, [gridSize]);

  useEffect(() => {
    framesRef.current = frames;
  }, [frames]);

  useEffect(() => {
    activeFrameIdRef.current = activeFrameId;
  }, [activeFrameId]);

  useEffect(() => {
    activeLayerIdRef.current = activeLayerId;
  }, [activeLayerId]);

  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  useEffect(() => {
    selectionPreviewRef.current = selectionPreview;
  }, [selectionPreview]);

  useEffect(() => {
    hoverCellRef.current = hoverCell;
  }, [hoverCell]);

  useEffect(() => {
    viewportOffsetRef.current = viewportOffset;
  }, [viewportOffset]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    rotationRef.current = rotation;
  }, [rotation]);

  useEffect(() => {
    stageViewportBoundsRef.current = stageViewportBounds;
  }, [stageViewportBounds]);

  useEffect(() => {
    floatingDockBoundsRef.current = floatingDockBounds;
  }, [floatingDockBounds]);

  useEffect(() => {
    floatingDockPositionsRef.current = floatingDockPositions;
  }, [floatingDockPositions]);

  useEffect(() => {
    return () => {
      if (viewportStateSyncTimeoutRef.current !== null) {
        clearTimeout(viewportStateSyncTimeoutRef.current);
      }

      if (snapshotFrameRef.current !== null) {
        cancelAnimationFrame(snapshotFrameRef.current);
      }

      if (stageCanvasTransformFrameRef.current !== null) {
        cancelAnimationFrame(stageCanvasTransformFrameRef.current);
      }

      if (autosaveTimeoutRef.current !== null) {
        clearTimeout(autosaveTimeoutRef.current);
      }

      if (projectNoticeTimeoutRef.current !== null) {
        clearTimeout(projectNoticeTimeoutRef.current);
      }

      if (wheelGestureFrameRef.current !== null) {
        cancelAnimationFrame(wheelGestureFrameRef.current);
      }
    };
  }, []);

  const activeFrameIndex = useMemo(
    () => Math.max(0, frames.findIndex((frame) => frame.id === activeFrameId)),
    [activeFrameId, frames],
  );
  const activeFrame = frames[activeFrameIndex] ?? frames[0];
  const activeLayer = useMemo(
    () => resolveLayer(activeFrame, activeLayerId),
    [activeFrame, activeLayerId],
  );
  const activeLayerLocked = activeLayer.locked;
  const frameCompositePixels = useMemo(
    () => frames.map((frame) => mergeFrameLayers(frame.layers, gridSize)),
    [frames, gridSize],
  );
  const blankPixels = useMemo(() => createPixelGrid(gridSize), [gridSize]);
  const compositePixels = frameCompositePixels[activeFrameIndex] ?? createPixelGrid(gridSize);
  const isSmall = width < 760;
  const isMedium = width >= 760;
  const isWide = width >= 1120;
  const isCompactHeight = height < 820;
  const pagePadding = width < 420 ? 8 : width < 760 ? 10 : 14;
  const workspaceWidth = Math.min(width - pagePadding * 2, 1440);
  const utilityRailWidth = 172;
  const inspectorRailWidth = 280;
  const stageWidthBudget = isMedium
    ? workspaceWidth - utilityRailWidth - inspectorRailWidth - 52
    : workspaceWidth - 18;
  const stageHeightLimit = height * (isWide ? 0.52 : isMedium ? 0.42 : 0.3);
  const stageMaxSize = isWide ? 680 : isMedium ? 520 : width - pagePadding * 2 - 28;
  const stageMinSize = width < 420 ? 160 : isSmall ? 180 : 240;
  const stageSize = Math.max(
    stageMinSize,
    Math.min(stageWidthBudget, stageHeightLimit, stageMaxSize),
  );
  const canvasFitSize = Math.floor(stageSize * (isSmall ? 0.82 : 0.76));
  const fittedPixelSize = Math.max(
    isSmall ? 6 : 8,
    Math.floor((canvasFitSize - 16) / gridSize),
  );
  const minCanvasPixelSize = isSmall ? 6 : 8;
  const webPixelStep = isWeb ? 1 / Math.max(1, PixelRatio.get()) : 1;
  const renderedWebPixelSize = isWeb
    ? Math.max(
        minCanvasPixelSize,
        Math.round((fittedPixelSize * zoom) / webPixelStep) * webPixelStep,
      )
    : fittedPixelSize;
  const pixelSize = isWeb
    ? renderedWebPixelSize
    : Math.max(minCanvasPixelSize, Math.floor(fittedPixelSize * zoom));
  const renderedCanvasZoom = isWeb ? renderedWebPixelSize / fittedPixelSize : 1;
  const previewPixelSize = Math.max(4, Math.floor((isWide ? 124 : isSmall ? 84 : 104) / gridSize));
  const framePreviewPixelSize = Math.max(2, Math.floor((isWide ? 48 : isSmall ? 40 : 44) / gridSize));
  const timelineFrameCellWidth = gridSize * framePreviewPixelSize;
  const timelineLayerLabelWidth = isSmall ? 64 : 82;
  const paintedCount = countPaintedPixels(compositePixels);
  const activeLayerPaintedCount = countPaintedPixels(activeLayer.pixels);
  const stageCardMinHeight = stageSize + (isCompactHeight ? 48 : 56);
  const maxFloatingDockWidth = floatingDockBounds.width
    ? Math.max(0, floatingDockBounds.width - FLOATING_DOCK_PADDING * 2)
    : undefined;
  const timelineDockWidth = Math.min(
    maxFloatingDockWidth ?? 384,
    isSmall ? Math.max(232, Math.floor(stageSize * 0.94)) : Math.max(280, Math.floor(stageSize * 0.74)),
  );
  const paletteDockWidth = Math.min(
    maxFloatingDockWidth ?? 224,
    isSmall ? Math.max(164, Math.floor(stageSize * 0.56)) : Math.max(192, Math.floor(stageSize * 0.46)),
  );
  const timelineDockFallbackHeight = isSmall ? 118 : 124;
  const paletteDockFallbackHeight = isSmall ? 90 : 96;
  const canUndo = undoStack.length > 0;
  const canRedo = redoStack.length > 0;
  const canShare = paintedCount > 0 && !isSharing;
  const canDeleteFrame = frames.length > 1;
  const canDeleteLayer = activeFrame.layers.length > 1;
  const canPasteSelection = Boolean(selectionClipboard);
  const activeSelection = selectionPreview ?? selection;
  const playbackRangeIndexes = useMemo(() => {
    if (playbackRangeMode !== 'marked' || frames.length === 0) {
      return { start: 0, end: Math.max(0, frames.length - 1) };
    }

    const startIndex = Math.max(
      0,
      frames.findIndex((frame) => frame.id === playbackRangeIds.startFrameId),
    );
    const endIndex = Math.max(
      0,
      frames.findIndex((frame) => frame.id === playbackRangeIds.endFrameId),
    );

    return startIndex <= endIndex
      ? { start: startIndex, end: endIndex }
      : { start: endIndex, end: startIndex };
  }, [frames, playbackRangeIds.endFrameId, playbackRangeIds.startFrameId, playbackRangeMode]);
  const previewFramePixels =
    frameCompositePixels[isPlaying ? playbackFrameIndex : activeFrameIndex] ?? compositePixels;
  const onionUnderlays = useMemo(() => {
    if (!onionSkin || frames.length < 2) {
      return [];
    }

    const previous = frameCompositePixels[(activeFrameIndex - 1 + frames.length) % frames.length];
    const next = frameCompositePixels[(activeFrameIndex + 1) % frames.length];

    return [
      {
        opacity: 0.1 + onionSkinIntensity * 0.04,
        pixels: previous,
        tint: '#7bc7ff',
      },
      {
        opacity: 0.07 + onionSkinIntensity * 0.035,
        pixels: next,
        tint: '#ff8e72',
      },
    ];
  }, [activeFrameIndex, frameCompositePixels, frames.length, onionSkin, onionSkinIntensity]);
  const effectiveTool = isSpacePanning ? 'move' : tool;
  const autosaveLabel = autosaveAt
    ? new Date(autosaveAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;
  const zoomLabel = Number(zoom.toFixed(2)).toString();
  const activeFrameDurationUnits = sanitizeFrameDurationUnits(activeFrame.durationUnits);
  const activeFrameDurationMs = Math.max(40, Math.round((1000 / fps) * activeFrameDurationUnits));
  const activeSelectionLabel = activeSelection
    ? activeSelection.mask
      ? `${countSelectionCells(activeSelection)} px`
      : `${activeSelection.width}x${activeSelection.height}`
    : null;
  const selectionMaskCells = useMemo(() => {
    if (!activeSelection?.mask) {
      return [];
    }

    const overlays = [];

    for (let index = 0; index < activeSelection.mask.length; index += 1) {
      if (!activeSelection.mask[index]) {
        continue;
      }

      overlays.push(
        <View
          key={`selection-mask-${index}`}
          pointerEvents="none"
          style={[
            styles.selectionMaskCell,
            selectionPreview && styles.selectionMaskCellPreview,
            {
              left: (index % activeSelection.width) * pixelSize,
              top: Math.floor(index / activeSelection.width) * pixelSize,
              width: pixelSize,
              height: pixelSize,
            },
          ]}
        />,
      );
    }

    return overlays;
  }, [activeSelection, pixelSize, selectionPreview, styles.selectionMaskCell, styles.selectionMaskCellPreview]);
  const toolPreviewSelection = useMemo(() => {
    if (
      !hoverCell ||
      isEyedropperArmed ||
      effectiveTool === 'move' ||
      effectiveTool === 'select' ||
      effectiveTool === 'lasso' ||
      effectiveTool === 'colorSelect'
    ) {
      return null;
    }

    if (tool === 'fill') {
      return createSelectionFromCells(
        collectPreviewFillCells(
          activeLayer.pixels,
          selectedColor,
          gridSize,
          hoverCell,
          fillMode,
          selection,
        ),
      );
    }

    const radius =
      tool === 'brush' || tool === 'line'
        ? Math.max(0, brushSize - 1)
        : tool === 'erase'
          ? Math.max(0, eraserSize - 1)
          : 0;

    return createSelectionFromCells(
      collectStampCells(
        hoverCell,
        gridSize,
        radius,
        mirrorX,
        mirrorY,
        tool === 'brush' && softBrush,
        brushSoftness,
        selection,
      ),
    );
  }, [
    activeLayer.pixels,
    brushSize,
    brushSoftness,
    effectiveTool,
    eraserSize,
    fillMode,
    gridSize,
    hoverCell,
    isEyedropperArmed,
    mirrorX,
    mirrorY,
    selectedColor,
    selection,
    softBrush,
    tool,
  ]);
  const toolPreviewMaskCells = useMemo(() => {
    if (!toolPreviewSelection?.mask) {
      return [];
    }

    const overlays = [];

    for (let index = 0; index < toolPreviewSelection.mask.length; index += 1) {
      if (!toolPreviewSelection.mask[index]) {
        continue;
      }

      overlays.push(
        <View
          key={`tool-preview-mask-${index}`}
          pointerEvents="none"
          style={[
            styles.toolPreviewCell,
            tool === 'fill' && styles.toolPreviewCellFill,
            {
              left: (index % toolPreviewSelection.width) * pixelSize,
              top: Math.floor(index / toolPreviewSelection.width) * pixelSize,
              width: pixelSize,
              height: pixelSize,
            },
          ]}
        />,
      );
    }

    return overlays;
  }, [
    pixelSize,
    styles.toolPreviewCell,
    styles.toolPreviewCellFill,
    tool,
    toolPreviewSelection,
  ]);
  const showsBrushSizeControls = tool === 'brush' || tool === 'erase' || tool === 'line';
  const showsSoftBrushControls = tool === 'brush';
  const showsFillModeControls = tool === 'fill';
  const showsPixelPerfectControl = tool === 'brush' || tool === 'pencil' || tool === 'erase';
  const showsSelectionActions = Boolean(selection || canPasteSelection);
  const playbackRangeLabel =
    playbackRangeMode === 'marked'
      ? `${playbackRangeIndexes.start + 1}-${playbackRangeIndexes.end + 1}`
      : 'All';
  const timelineRows = useMemo(() => {
    const canonicalLayers = frames[0]?.layers ?? activeFrame.layers;

    return canonicalLayers.map((layer, layerIndex) => ({
      id: layer.id,
      index: layerIndex,
      name: layer.name,
      visible: layer.visible,
      frameLayers: frames.map(
        (frame) => frame.layers.find((candidate) => candidate.id === layer.id) ?? frame.layers[layerIndex] ?? null,
      ),
    }));
  }, [activeFrame.layers, frames]);
  const canvasCursor = isWeb
    ? isEyedropperArmed
      ? 'copy'
      : effectiveTool === 'move'
        ? 'grab'
        : effectiveTool === 'select' || effectiveTool === 'lasso' || effectiveTool === 'colorSelect' || effectiveTool === 'line'
          ? 'crosshair'
          : 'default'
    : undefined;

  useEffect(() => {
    renderedCanvasZoomRef.current = renderedCanvasZoom;
  }, [renderedCanvasZoom]);

  useEffect(() => {
    stageCanvasLocalFrameSizeRef.current = gridSize * pixelSize + 2;
  }, [gridSize, pixelSize]);

  useEffect(() => {
    floatingDockSizeRef.current = {
      timeline: {
        width: floatingDockMeasuredSizes.timeline.width || timelineDockWidth,
        height: floatingDockMeasuredSizes.timeline.height || timelineDockFallbackHeight,
      },
      palette: {
        width: floatingDockMeasuredSizes.palette.width || paletteDockWidth,
        height: floatingDockMeasuredSizes.palette.height || paletteDockFallbackHeight,
      },
    };
  }, [
    floatingDockMeasuredSizes.palette.height,
    floatingDockMeasuredSizes.palette.width,
    floatingDockMeasuredSizes.timeline.height,
    floatingDockMeasuredSizes.timeline.width,
    paletteDockFallbackHeight,
    paletteDockWidth,
    timelineDockFallbackHeight,
    timelineDockWidth,
  ]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const autosaveDocument = await readAutosaveDocument();

        if (cancelled || !autosaveDocument) {
          return;
        }

        applyProjectDocument(autosaveDocument);
        setAutosaveAt(autosaveDocument.savedAt);
      } catch {
        // Ignore invalid autosave data and continue with the starter document.
      } finally {
        if (!cancelled) {
          setHasHydratedProject(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hasHydratedProject) {
      return;
    }

    if (autosaveTimeoutRef.current !== null) {
      clearTimeout(autosaveTimeoutRef.current);
    }

    autosaveTimeoutRef.current = setTimeout(() => {
      autosaveTimeoutRef.current = null;
      const document = createProjectDocument();

      void writeAutosaveDocument(document).then(() => {
        setAutosaveAt(document.savedAt);
      });
    }, 350);
  }, [
    activeFrameId,
    activeLayerId,
    brushSize,
    brushSoftness,
    eraserSize,
    fillMode,
    fps,
    frames,
    gridSize,
    hasHydratedProject,
      mirrorX,
      mirrorY,
      onionSkin,
      onionSkinIntensity,
      pixelPerfect,
      playbackRangeIds.endFrameId,
      playbackRangeIds.startFrameId,
      playbackRangeMode,
      showCheckerboard,
      showGrid,
      softBrush,
      themeName,
      tool,
    zoom,
  ]);

  useEffect(() => {
    if (!isPlaying) {
      setPlaybackFrameIndex(activeFrameIndex);
      return;
    }

    if (
      playbackFrameIndex < playbackRangeIndexes.start ||
      playbackFrameIndex > playbackRangeIndexes.end
    ) {
      setPlaybackFrameIndex(
        activeFrameIndex >= playbackRangeIndexes.start && activeFrameIndex <= playbackRangeIndexes.end
          ? activeFrameIndex
          : playbackRangeIndexes.start,
      );
      return;
    }

    const playbackDelay = Math.max(
      40,
      Math.round((1000 / fps) * sanitizeFrameDurationUnits(frames[playbackFrameIndex]?.durationUnits)),
    );
    const playbackTimeout = setTimeout(() => {
      setPlaybackFrameIndex((current) => {
        const nextIndex = current + 1;
        return nextIndex > playbackRangeIndexes.end ? playbackRangeIndexes.start : nextIndex;
      });
    }, playbackDelay);

    return () => {
      clearTimeout(playbackTimeout);
    };
  }, [
    activeFrameIndex,
    fps,
    frames,
    isPlaying,
    playbackFrameIndex,
    playbackRangeIndexes.end,
    playbackRangeIndexes.start,
  ]);

  useEffect(() => {
    if (!activeSelection) {
      setSelectionOutlinePhase(false);
      return;
    }

    const outlineInterval = setInterval(() => {
      setSelectionOutlinePhase((current) => !current);
    }, 220);

    return () => {
      clearInterval(outlineInterval);
    };
  }, [activeSelection]);

  useEffect(() => {
    applyStageCanvasTransform();
  }, [
    gridSize,
    fittedPixelSize,
    isWeb,
    renderedCanvasZoom,
    stageViewportBounds.height,
    stageViewportBounds.width,
  ]);

  useEffect(() => {
    if (!stageViewportBounds.width || !stageViewportBounds.height) {
      return;
    }

    if (!hasInitializedViewportRef.current) {
      hasInitializedViewportRef.current = true;
      lastCenteredGridSizeRef.current = gridSize;
      commitViewportOffset(getCenteredViewportOffset());
      return;
    }

    if (lastCenteredGridSizeRef.current !== gridSize) {
      lastCenteredGridSizeRef.current = gridSize;
      commitViewportOffset(getCenteredViewportOffset());
    }
  }, [gridSize, stageViewportBounds.height, stageViewportBounds.width]);

  useEffect(() => {
    if (!floatingDockBounds.width || !floatingDockBounds.height) {
      return;
    }

    if (!hasInitializedFloatingDockPositionsRef.current) {
      const defaultPositions = getDefaultFloatingDockPositions();
      hasInitializedFloatingDockPositionsRef.current = true;
      applyFloatingDockPositions(defaultPositions);
      return;
    }

    const clampedPositions = clampFloatingDockPositions(floatingDockPositionsRef.current);

    if (!floatingDockPositionsEqual(clampedPositions, floatingDockPositionsRef.current)) {
      applyFloatingDockPositions(clampedPositions);
    }
  }, [
    floatingDockBounds.height,
    floatingDockBounds.width,
    floatingDockMeasuredSizes.palette.height,
    floatingDockMeasuredSizes.palette.width,
    paletteDockWidth,
    floatingDockMeasuredSizes.timeline.height,
    floatingDockMeasuredSizes.timeline.width,
    timelineDockWidth,
  ]);

  useEffect(() => {
    setPlaybackRangeIds((currentRange) => {
      const normalizedRange = normalizePlaybackRangeIds(frames, currentRange);

      return normalizedRange.startFrameId === currentRange.startFrameId &&
        normalizedRange.endFrameId === currentRange.endFrameId
        ? currentRange
        : normalizedRange;
    });
  }, [frames]);

  function createId(prefix: string) {
    idCounterRef.current += 1;
    return `${prefix}-${idCounterRef.current}`;
  }

  function getDefaultPlaybackRangeIds(nextFrames: PixelFrame[]) {
    return {
      startFrameId: nextFrames[0]?.id ?? INITIAL_FRAME_ID,
      endFrameId: nextFrames[nextFrames.length - 1]?.id ?? INITIAL_FRAME_ID,
    };
  }

  function normalizePlaybackRangeIds(nextFrames: PixelFrame[], nextRangeIds?: PlaybackRangeIds) {
    const defaults = getDefaultPlaybackRangeIds(nextFrames);

    if (!nextFrames.length || !nextRangeIds) {
      return defaults;
    }

    const hasStart = nextFrames.some((frame) => frame.id === nextRangeIds.startFrameId);
    const hasEnd = nextFrames.some((frame) => frame.id === nextRangeIds.endFrameId);

    return {
      startFrameId: hasStart ? nextRangeIds.startFrameId : defaults.startFrameId,
      endFrameId: hasEnd ? nextRangeIds.endFrameId : defaults.endFrameId,
    };
  }

  function showProjectNotice(text: string, tone: ProjectNotice['tone'] = 'info') {
    setProjectNotice({ text, tone });

    if (projectNoticeTimeoutRef.current !== null) {
      clearTimeout(projectNoticeTimeoutRef.current);
    }

    projectNoticeTimeoutRef.current = setTimeout(() => {
      projectNoticeTimeoutRef.current = null;
      setProjectNotice(null);
    }, 2200);
  }

  function clearSelectionState() {
    selectionGestureRef.current = null;
    selectionPreviewRef.current = null;
    lineGestureRef.current = null;
    setSelectionPreview(null);
    setSelection(null);
  }

  function ensureActiveLayerEditable() {
    if (!activeLayerLocked) {
      return true;
    }

    showProjectNotice('Layer is locked', 'danger');
    void Haptics.selectionAsync();
    return false;
  }

  function createProjectDocument(snapshot = readSnapshot()): ProjectDocument {
    return {
      version: 1 as const,
      savedAt: new Date().toISOString(),
      activeFrameId: snapshot.activeFrameId,
      activeLayerId: snapshot.activeLayerId,
      frames: snapshot.frames.map((frame) => ({
        ...frame,
        layers: frame.layers.map((layer) => ({
          ...layer,
          pixels: layer.pixels.slice(),
        })),
      })),
      gridSize: snapshot.gridSize,
      settings: {
        brushSize,
        brushSoftness,
        eraserSize,
        fillMode,
        fps,
        mirrorX,
        mirrorY,
        onionSkin,
        onionSkinIntensity,
        pixelPerfect,
        softBrush,
        playbackRangeMode,
        playbackRangeStartFrameId: playbackRangeIds.startFrameId,
        playbackRangeEndFrameId: playbackRangeIds.endFrameId,
        showCheckerboard,
        showGrid,
        themeName,
        tool,
        rotation: rotationRef.current,
        zoom: zoomRef.current,
      },
    };
  }

  function applyProjectDocument(document: ProjectDocument) {
    const normalizedSnapshot = normalizeSnapshot({
      activeFrameId: document.activeFrameId,
      activeLayerId: document.activeLayerId,
      frames: document.frames,
      gridSize: document.gridSize,
    });

    setBrushSize(document.settings.brushSize ?? DEFAULT_BRUSH_SIZE);
    setBrushSoftness(document.settings.brushSoftness ?? DEFAULT_BRUSH_SOFTNESS);
    setEraserSize(document.settings.eraserSize ?? DEFAULT_ERASER_SIZE);
    setFillMode(document.settings.fillMode ?? 'contiguous');
    setFps(document.settings.fps ?? DEFAULT_FPS);
    setMirrorX(document.settings.mirrorX ?? false);
    setMirrorY(document.settings.mirrorY ?? false);
    setOnionSkin(document.settings.onionSkin ?? false);
    setOnionSkinIntensity(document.settings.onionSkinIntensity ?? DEFAULT_ONION_SKIN_INTENSITY);
    setPixelPerfect(document.settings.pixelPerfect ?? false);
    setSoftBrush(document.settings.softBrush ?? false);
    setPlaybackRangeMode(document.settings.playbackRangeMode ?? 'all');
    setPlaybackRangeIds(
      normalizePlaybackRangeIds(document.frames, {
        startFrameId:
          document.settings.playbackRangeStartFrameId ?? document.frames[0]?.id ?? INITIAL_FRAME_ID,
        endFrameId:
          document.settings.playbackRangeEndFrameId ??
          document.frames[document.frames.length - 1]?.id ??
          INITIAL_FRAME_ID,
      }),
    );
    setShowCheckerboard(document.settings.showCheckerboard ?? true);
    setShowGrid(document.settings.showGrid ?? true);
    setThemeName(document.settings.themeName ?? (systemColorScheme === 'light' ? 'light' : 'dark'));
    setTool(document.settings.tool ?? 'brush');
    rotationRef.current = document.settings.rotation ?? 0;
    setRotation(rotationRef.current);
    zoomRef.current = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, document.settings.zoom ?? 1));
    setZoom(zoomRef.current);
    setUndoStack([]);
    setRedoStack([]);
    setPlaybackFrameIndex(0);
    setIsPlaying(false);
    setSelectedColor(PIXEL_PALETTE[0]);
    clearSelectionState();
    replaceSnapshot(normalizedSnapshot, { immediate: true });
  }

  function readSnapshot(): EditorSnapshot {
    return {
      activeFrameId: activeFrameIdRef.current,
      activeLayerId: activeLayerIdRef.current,
      frames: framesRef.current,
      gridSize: gridSizeRef.current,
    };
  }

  function captureSnapshot() {
    return cloneSnapshot(readSnapshot());
  }

  function commitSnapshot(nextSnapshot: EditorSnapshot, options?: { immediate?: boolean }) {
    if (!strokeCommittedRef.current && strokeSnapshotRef.current) {
      pushUndo(strokeSnapshotRef.current);
      strokeCommittedRef.current = true;
    }

    replaceSnapshot(nextSnapshot, options);
  }

  function drawStage(snapshot: EditorSnapshot) {
    const normalizedSnapshot = normalizeSnapshot(snapshot);
    const frame = resolveFrame(normalizedSnapshot.frames, normalizedSnapshot.activeFrameId);
    stageCanvasHandleRef.current?.drawPixels(
      mergeFrameLayers(frame.layers, normalizedSnapshot.gridSize),
    );
  }

  function flushPendingSnapshot() {
    if (snapshotFrameRef.current !== null) {
      cancelAnimationFrame(snapshotFrameRef.current);
      snapshotFrameRef.current = null;
    }

    if (!pendingSnapshotRef.current) {
      return;
    }

    const nextSnapshot = pendingSnapshotRef.current;
    setGridSize(nextSnapshot.gridSize);
    setFrames(nextSnapshot.frames);
    setActiveFrameId(nextSnapshot.activeFrameId);
    setActiveLayerId(nextSnapshot.activeLayerId);
    pendingSnapshotRef.current = null;
  }

  function scheduleSnapshotCommit() {
    if (snapshotFrameRef.current !== null) {
      return;
    }

    snapshotFrameRef.current = requestAnimationFrame(() => {
      snapshotFrameRef.current = null;

      if (!pendingSnapshotRef.current) {
        return;
      }

      const nextSnapshot = pendingSnapshotRef.current;
      setGridSize(nextSnapshot.gridSize);
      setFrames(nextSnapshot.frames);
      setActiveFrameId(nextSnapshot.activeFrameId);
      setActiveLayerId(nextSnapshot.activeLayerId);
      pendingSnapshotRef.current = null;
    });
  }

  function replaceSnapshot(nextSnapshot: EditorSnapshot, options?: { immediate?: boolean }) {
    const normalizedSnapshot = normalizeSnapshot(nextSnapshot);

    gridSizeRef.current = normalizedSnapshot.gridSize;
    framesRef.current = normalizedSnapshot.frames;
    activeFrameIdRef.current = normalizedSnapshot.activeFrameId;
    activeLayerIdRef.current = normalizedSnapshot.activeLayerId;

    drawStage(normalizedSnapshot);
    pendingSnapshotRef.current = normalizedSnapshot;

    if (options?.immediate) {
      flushPendingSnapshot();
      return;
    }

    if (strokeSnapshotRef.current && Platform.OS === 'web') {
      return;
    }

    scheduleSnapshotCommit();
  }

  function pushUndo(snapshot: EditorSnapshot) {
    setUndoStack((previous) => [...previous.slice(-(MAX_HISTORY - 1)), cloneSnapshot(snapshot)]);
    setRedoStack([]);
  }

  function beginStroke() {
    strokeSnapshotRef.current = captureSnapshot();
    strokeCommittedRef.current = false;
    lastCellRef.current = null;
  }

  function endStroke() {
    flushPendingSnapshot();
    strokeSnapshotRef.current = null;
    strokeCommittedRef.current = false;
    lastCellRef.current = null;
  }

  function mutateActiveLayer(mutator: (draft: PixelColor[]) => boolean) {
    if (activeLayerLocked) {
      return false;
    }

    const currentSnapshot = readSnapshot();
    const nextFrames = currentSnapshot.frames.map((frame) => ({
      ...frame,
      layers: frame.layers.map((layer) => ({
        ...layer,
        pixels: layer.pixels.slice(),
      })),
    }));
    const frameIndex = nextFrames.findIndex((frame) => frame.id === currentSnapshot.activeFrameId);

    if (frameIndex < 0) {
      return false;
    }

    const layerIndex = nextFrames[frameIndex].layers.findIndex(
      (layer) => layer.id === currentSnapshot.activeLayerId,
    );

    if (layerIndex < 0) {
      return false;
    }

    const changed = mutator(nextFrames[frameIndex].layers[layerIndex].pixels);

    if (!changed) {
      return false;
    }

    commitSnapshot({
      ...currentSnapshot,
      frames: nextFrames,
    });
    return true;
  }

  function replaceActiveLayerPixels(nextPixels: PixelColor[], options?: { immediate?: boolean }) {
    if (activeLayerLocked) {
      return;
    }

    const currentSnapshot = readSnapshot();
    const nextFrames = currentSnapshot.frames.map((frame) => ({
      ...frame,
      layers: frame.layers.map((layer) =>
        frame.id === currentSnapshot.activeFrameId && layer.id === currentSnapshot.activeLayerId
          ? {
              ...layer,
              pixels: nextPixels.slice(),
            }
          : {
              ...layer,
              pixels: layer.pixels.slice(),
            },
      ),
    }));

    commitSnapshot(
      {
        ...currentSnapshot,
        frames: nextFrames,
      },
      options,
    );
  }

  function pointToCell(locationX: number, locationY: number) {
    const x = Math.floor(locationX / pixelSize);
    const y = Math.floor(locationY / pixelSize);

    if (x < 0 || y < 0 || x >= gridSizeRef.current || y >= gridSizeRef.current) {
      return null;
    }

    return { x, y };
  }

  function updateHoverCell(nextCell: Cell | null) {
    if (cellsEqual(hoverCellRef.current, nextCell)) {
      return;
    }

    hoverCellRef.current = nextCell;
    setHoverCell(nextCell);
  }

  function handleCanvasHover(point: CanvasPoint) {
    updateHoverCell(pointToCell(point.x, point.y));
  }

  function clearCanvasHover() {
    updateHoverCell(null);
  }

  function getToolRadius() {
    if (tool === 'brush') {
      return Math.max(0, brushSize - 1);
    }

    if (tool === 'erase') {
      return Math.max(0, eraserSize - 1);
    }

    if (tool === 'line') {
      return Math.max(0, brushSize - 1);
    }

    return 0;
  }

  function isSelectionTool(nextTool: Tool) {
    return nextTool === 'select' || nextTool === 'lasso' || nextTool === 'colorSelect';
  }

  function selectionAllowsCell(cell: Cell, activeSelection = selectionRef.current) {
    return !activeSelection || selectionContainsCell(activeSelection, cell);
  }

  function sampleCellColor(cell: Cell) {
    const sampledColor = compositePixels[cell.y * gridSizeRef.current + cell.x];

    if (!sampledColor) {
      return;
    }

    setSelectedColor(sampledColor);
    showProjectNotice(`Sampled ${sampledColor.toUpperCase()}`, 'success');
    void Haptics.selectionAsync();
  }

  function paintStamp(
    draft: PixelColor[],
    centerCell: Cell,
    targetColor: PixelColor,
    radius: number,
  ) {
    let localChange = false;
    const usesSoftBrush = tool === 'brush' && softBrush && targetColor !== null;
    const normalizedSoftness = Math.max(0, Math.min(1, brushSoftness / 100));

    for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        const distance = Math.abs(offsetX) + Math.abs(offsetY);

        if (distance > radius) {
          continue;
        }

        const cellX = centerCell.x + offsetX;
        const cellY = centerCell.y + offsetY;

        if (
          cellX < 0 ||
          cellY < 0 ||
          cellX >= gridSizeRef.current ||
          cellY >= gridSizeRef.current
        ) {
          continue;
        }

        if (!selectionAllowsCell({ x: cellX, y: cellY })) {
          continue;
        }

        const index = cellY * gridSizeRef.current + cellX;
        const nextColor =
          usesSoftBrush && radius > 0
            ? blendPixelColor(
                draft[index],
                targetColor,
                Math.max(0, 1 - (distance / radius) * normalizedSoftness),
              )
            : targetColor;

        if (draft[index] !== nextColor) {
          draft[index] = nextColor;
          localChange = true;
        }
      }
    }

    return localChange;
  }

  function paintCell(nextCell: Cell) {
    if (lastCellRef.current?.x === nextCell.x && lastCellRef.current?.y === nextCell.y) {
      return;
    }

    const targetColor = tool === 'erase' ? null : selectedColor;
    const mirroredCells = getMirroredCells(nextCell, gridSizeRef.current, mirrorX, mirrorY);

    mutateActiveLayer((draft) => {
      let localChange = false;

      for (const cell of mirroredCells) {
        if (paintStamp(draft, cell, targetColor, 0)) {
          localChange = true;
        }
      }

      return localChange;
    });

    lastCellRef.current = nextCell;
  }

  function paintStrokeTowardsCell(nextCell: Cell) {
    const targetColor = tool === 'erase' ? null : selectedColor;
    const origin = lastCellRef.current ?? nextCell;
    const radius = getToolRadius();
    const rawPath = supercoverLine(origin, nextCell);
    const path =
      pixelPerfect && (tool !== 'brush' || radius === 0)
        ? filterPixelPerfectPath(rawPath)
        : rawPath;

    mutateActiveLayer((draft) => {
      let localChange = false;

      for (const cell of path) {
        const mirroredCells = getMirroredCells(cell, gridSizeRef.current, mirrorX, mirrorY);

        for (const mirroredCell of mirroredCells) {
          if (paintStamp(draft, mirroredCell, targetColor, radius)) {
            localChange = true;
          }
        }
      }

      return localChange;
    });

    lastCellRef.current = nextCell;
  }

  function createLinePixels(sourcePixels: PixelColor[], originCell: Cell, nextCell: Cell) {
    const nextPixels = sourcePixels.slice();
    const targetColor = selectedColor;
    const radius = Math.max(0, brushSize - 1);
    const linePath = bresenhamLine(originCell, nextCell);

    for (const cell of linePath) {
      const mirroredCells = getMirroredCells(cell, gridSizeRef.current, mirrorX, mirrorY);

      for (const mirroredCell of mirroredCells) {
        paintStamp(nextPixels, mirroredCell, targetColor, radius);
      }
    }

    return nextPixels;
  }

  function updateLineGesture(nextCell: Cell) {
    const gesture = lineGestureRef.current;

    if (!gesture) {
      return;
    }

    replaceActiveLayerPixels(createLinePixels(gesture.sourcePixels, gesture.anchor, nextCell), {
      immediate: true,
    });
  }

  function appendSelectionPath(path: Cell[], nextCell: Cell) {
    const lastCell = path[path.length - 1];

    if (!lastCell) {
      return [nextCell];
    }

    if (lastCell.x === nextCell.x && lastCell.y === nextCell.y) {
      return path;
    }

    const nextPath = path.slice();
    const segment = supercoverLine(lastCell, nextCell);

    for (let index = 1; index < segment.length; index += 1) {
      nextPath.push(segment[index]);
    }

    return nextPath;
  }

  function beginSelectionGesture(cell: Cell) {
    const currentSelection = selectionRef.current;

    if (currentSelection && selectionContainsCell(currentSelection, cell)) {
      if (!ensureActiveLayerEditable()) {
        return;
      }

      beginStroke();
      selectionGestureRef.current = {
        anchor: cell,
        baseBounds: currentSelection,
        mode: 'move',
        sourcePixels: activeLayer.pixels.slice(),
      };
      return;
    }

    if (effectiveTool === 'lasso') {
      const previewSelection = createSelectionFromCells([cell]);
      selectionGestureRef.current = {
        mode: 'lasso',
        path: [cell],
      };
      selectionPreviewRef.current = previewSelection;
      setSelectionPreview(previewSelection);
      return;
    }

    selectionGestureRef.current = {
      anchor: cell,
      mode: 'marquee',
    };
    selectionPreviewRef.current = normalizeSelectionBounds(cell, cell);
    setSelectionPreview(selectionPreviewRef.current);
  }

  function updateSelectionGesture(cell: Cell) {
    const gesture = selectionGestureRef.current;

    if (!gesture) {
      return;
    }

    if (gesture.mode === 'marquee') {
      selectionPreviewRef.current = normalizeSelectionBounds(gesture.anchor, cell);
      setSelectionPreview(selectionPreviewRef.current);
      return;
    }

    if (gesture.mode === 'lasso') {
      const nextPath = appendSelectionPath(gesture.path, cell);
      const nextSelection = createSelectionFromPolygon(nextPath) ?? createSelectionFromCells(nextPath);

      selectionGestureRef.current = {
        mode: 'lasso',
        path: nextPath,
      };
      selectionPreviewRef.current = nextSelection;
      setSelectionPreview(nextSelection);
      return;
    }

    const offset = clampSelectionOffset(
      gesture.baseBounds,
      gridSizeRef.current,
      cell.x - gesture.anchor.x,
      cell.y - gesture.anchor.y,
    );
    const result = moveSelectionPixels(
      gesture.sourcePixels,
      gridSizeRef.current,
      gesture.baseBounds,
      offset.x,
      offset.y,
    );

    replaceActiveLayerPixels(result.pixels, { immediate: true });
    setSelection(result.bounds);
  }

  function finishSelectionGesture() {
    const gesture = selectionGestureRef.current;

    if (!gesture) {
      return;
    }

    if (gesture.mode === 'marquee') {
      setSelection(
        selectionPreviewRef.current ?? normalizeSelectionBounds(gesture.anchor, gesture.anchor),
      );
      selectionPreviewRef.current = null;
      setSelectionPreview(null);
    } else if (gesture.mode === 'lasso') {
      setSelection(selectionPreviewRef.current ?? createSelectionFromCells(gesture.path));
      selectionPreviewRef.current = null;
      setSelectionPreview(null);
    } else {
      endStroke();
    }

    selectionGestureRef.current = null;
  }

  function selectByColor(cell: Cell) {
    const targetColor = activeLayer.pixels[cell.y * gridSizeRef.current + cell.x];
    const nextSelection = createSelectionFromColor(
      activeLayer.pixels,
      gridSizeRef.current,
      targetColor,
    );

    selectionGestureRef.current = null;
    selectionPreviewRef.current = null;
    setSelectionPreview(null);
    setSelection(nextSelection);
    void Haptics.selectionAsync();
  }

  function handleCanvasStart(point: CanvasPoint) {
    clearCanvasHover();

    if (isEyedropperArmed) {
      const cell = pointToCell(point.x, point.y);

      if (cell) {
        sampleCellColor(cell);
      }

      return;
    }

    if (effectiveTool === 'move') {
      return;
    }

    const cell = pointToCell(point.x, point.y);
    if (!cell) {
      return;
    }

    if (effectiveTool === 'select') {
      beginSelectionGesture(cell);
      return;
    }

    if (effectiveTool === 'lasso') {
      beginSelectionGesture(cell);
      return;
    }

    if (effectiveTool === 'colorSelect') {
      selectByColor(cell);
      return;
    }

    if (!ensureActiveLayerEditable()) {
      return;
    }

    beginStroke();

    if (tool === 'fill') {
      const currentSelection = selectionRef.current;

      mutateActiveLayer((draft) => {
        const mirroredCells = getMirroredCells(cell, gridSizeRef.current, mirrorX, mirrorY);
        let changed = false;

        for (const fillCell of mirroredCells) {
          if (!selectionAllowsCell(fillCell, currentSelection)) {
            continue;
          }

          const localChange =
            currentSelection
              ? fillSelectionPixelsByColor(
                  draft,
                  selectedColor,
                  gridSizeRef.current,
                  currentSelection,
                  fillCell,
                )
              : fillMode === 'global'
              ? fillAllPixels(draft, selectedColor, gridSizeRef.current, currentSelection)
              : floodFillPixels(
                  draft,
                  gridSizeRef.current,
                  fillCell.x,
                  fillCell.y,
                  selectedColor,
                  currentSelection
                    ? (nextFillCell) => selectionContainsCell(currentSelection, nextFillCell)
                    : undefined,
                );

          if (localChange) {
            changed = true;
          }
        }

        return changed;
      });
      void Haptics.selectionAsync();
      endStroke();
      return;
    }

    if (tool === 'pencil') {
      paintCell(cell);
      return;
    }

    if (tool === 'line') {
      lineGestureRef.current = {
        anchor: cell,
        sourcePixels: activeLayer.pixels.slice(),
      };
      updateLineGesture(cell);
      return;
    }

    paintStrokeTowardsCell(cell);
  }

  function handleCanvasMove(point: CanvasPoint) {
    if (effectiveTool === 'select' || effectiveTool === 'lasso') {
      const cell = pointToCell(point.x, point.y);

      if (!cell) {
        return;
      }

      updateSelectionGesture(cell);
      return;
    }

    if (tool === 'line') {
      const cell = pointToCell(point.x, point.y);

      if (!cell) {
        return;
      }

      updateLineGesture(cell);
      return;
    }

    if (tool !== 'brush' && tool !== 'pencil' && tool !== 'erase') {
      return;
    }

    const cell = pointToCell(point.x, point.y);
    if (!cell) {
      return;
    }

    if (tool === 'pencil') {
      paintCell(cell);
      return;
    }

    paintStrokeTowardsCell(cell);
  }

  function handleCanvasEnd() {
    if (effectiveTool === 'select' || effectiveTool === 'lasso') {
      finishSelectionGesture();
      return;
    }

    if (tool === 'line') {
      lineGestureRef.current = null;
    }

    endStroke();
  }

  function copySelectionToClipboard() {
    if (!selectionRef.current) {
      return;
    }

    setSelectionClipboard(copySelectionPixels(activeLayer.pixels, gridSize, selectionRef.current));
    void Haptics.selectionAsync();
  }

  function cutSelectionToClipboard() {
    if (!selectionRef.current) {
      return;
    }

    if (!ensureActiveLayerEditable()) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    const nextPixels = activeLayer.pixels.slice();
    const clipboard = copySelectionPixels(nextPixels, gridSize, selectionRef.current);
    const changed = clearSelectionPixels(nextPixels, gridSize, selectionRef.current);

    setSelectionClipboard(clipboard);

    if (!changed) {
      return;
    }

    pushUndo(currentSnapshot);
    replaceActiveLayerPixels(nextPixels, { immediate: true });
    void Haptics.selectionAsync();
  }

  function pasteSelectionFromClipboard() {
    if (!selectionClipboard) {
      return;
    }

    if (!ensureActiveLayerEditable()) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    const nextPixels = activeLayer.pixels.slice();
    const origin = clampPasteOrigin(
      gridSize,
      selectionClipboard,
      selectionRef.current
        ? { x: selectionRef.current.x, y: selectionRef.current.y }
        : {
            x: Math.floor((gridSize - selectionClipboard.width) / 2),
            y: Math.floor((gridSize - selectionClipboard.height) / 2),
          },
    );
    const changed = pasteSelectionPixels(nextPixels, gridSize, selectionClipboard, origin);

    if (!changed) {
      return;
    }

    pushUndo(currentSnapshot);
    replaceActiveLayerPixels(nextPixels, { immediate: true });
    setSelection({
      x: origin.x,
      y: origin.y,
      width: selectionClipboard.width,
      height: selectionClipboard.height,
      mask: selectionClipboard.mask?.slice(),
    });
    setTool('select');
    setSelectionPreview(null);
    void Haptics.selectionAsync();
  }

  function flipActiveSelection(axis: 'horizontal' | 'vertical') {
    if (!selectionRef.current) {
      return;
    }

    if (!ensureActiveLayerEditable()) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    const result = flipSelectionPixels(activeLayer.pixels, gridSize, selectionRef.current, axis);
    pushUndo(currentSnapshot);
    replaceActiveLayerPixels(result.pixels, { immediate: true });
    setSelection(result.selection);
    void Haptics.selectionAsync();
  }

  function clearSelectedPixels() {
    if (!selectionRef.current) {
      return;
    }

    if (!ensureActiveLayerEditable()) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    const nextPixels = activeLayer.pixels.slice();
    const changed = clearSelectionPixels(nextPixels, gridSize, selectionRef.current);

    if (!changed) {
      return;
    }

    pushUndo(currentSnapshot);
    replaceActiveLayerPixels(nextPixels, { immediate: true });
    void Haptics.selectionAsync();
  }

  function nudgeActiveSelection(deltaX: number, deltaY: number) {
    if (!selectionRef.current) {
      return;
    }

    if (!ensureActiveLayerEditable()) {
      return;
    }

    const clampedOffset = clampSelectionOffset(
      selectionRef.current,
      gridSize,
      deltaX,
      deltaY,
    );

    if (clampedOffset.x === 0 && clampedOffset.y === 0) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    const result = moveSelectionPixels(
      activeLayer.pixels,
      gridSize,
      selectionRef.current,
      clampedOffset.x,
      clampedOffset.y,
    );

    pushUndo(currentSnapshot);
    replaceActiveLayerPixels(result.pixels, { immediate: true });
    setSelection(result.bounds);
    setSelectionPreview(null);
    void Haptics.selectionAsync();
  }

  function handleUndo() {
    if (!undoStack.length) {
      return;
    }

    const previousState = undoStack[undoStack.length - 1];
    setUndoStack((currentUndo) => currentUndo.slice(0, -1));
    setRedoStack((currentRedo) => [
      ...currentRedo.slice(-(MAX_HISTORY - 1)),
      captureSnapshot(),
    ]);
    replaceSnapshot(cloneSnapshot(previousState), { immediate: true });
    void Haptics.selectionAsync();
  }

  function handleRedo() {
    if (!redoStack.length) {
      return;
    }

    const nextState = redoStack[redoStack.length - 1];
    setRedoStack((currentRedo) => currentRedo.slice(0, -1));
    setUndoStack((currentUndo) => [
      ...currentUndo.slice(-(MAX_HISTORY - 1)),
      captureSnapshot(),
    ]);
    replaceSnapshot(cloneSnapshot(nextState), { immediate: true });
    void Haptics.selectionAsync();
  }

  function clearActiveLayer() {
    if (!activeLayerPaintedCount) {
      return;
    }

    if (!ensureActiveLayerEditable()) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    const nextFrames = currentSnapshot.frames.map((frame) => ({
      ...frame,
      layers: frame.layers.map((layer) => ({
        ...layer,
        pixels:
          frame.id === currentSnapshot.activeFrameId && layer.id === currentSnapshot.activeLayerId
            ? createPixelGrid(currentSnapshot.gridSize)
            : layer.pixels.slice(),
      })),
    }));

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        frames: nextFrames,
      },
      { immediate: true },
    );
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  function resizeCanvas(nextSize: (typeof ART_SIZES)[number]) {
    if (nextSize === gridSizeRef.current) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    pushUndo(currentSnapshot);
    zoomRef.current = 1;
    rotationRef.current = 0;
    setZoom(1);
    setRotation(0);
    commitViewportOffset(getCenteredViewportOffset(), 1, 0);
    replaceSnapshot(
      {
        ...currentSnapshot,
        frames: resizeFrames(currentSnapshot.frames, currentSnapshot.gridSize, nextSize),
        gridSize: nextSize,
      },
      { immediate: true },
    );
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  function selectFrame(frameId: string) {
    const currentSnapshot = readSnapshot();
    const nextFrame = currentSnapshot.frames.find((frame) => frame.id === frameId);

    if (!nextFrame) {
      return;
    }

    const hadSelection = Boolean(selectionRef.current || selectionPreviewRef.current);
    clearSelectionState();
    const nextLayer = nextFrame.layers.find((layer) => layer.id === currentSnapshot.activeLayerId);

    replaceSnapshot(
      {
        ...currentSnapshot,
        activeFrameId: frameId,
        activeLayerId: nextLayer?.id ?? nextFrame.layers[0]?.id ?? currentSnapshot.activeLayerId,
      },
      { immediate: true },
    );
    setPlaybackFrameIndex(
      Math.max(0, currentSnapshot.frames.findIndex((frame) => frame.id === frameId)),
    );
    if (hadSelection) {
      showProjectNotice('Selection cleared on frame switch');
    }
    void Haptics.selectionAsync();
  }

  function selectFrameLayer(frameId: string, layerId: string) {
    const currentSnapshot = readSnapshot();
    const nextFrame = currentSnapshot.frames.find((frame) => frame.id === frameId);

    if (!nextFrame) {
      return;
    }

    const nextLayer = nextFrame.layers.find((layer) => layer.id === layerId) ?? nextFrame.layers[0];

    if (!nextLayer) {
      return;
    }

    const hadSelection = Boolean(selectionRef.current || selectionPreviewRef.current);
    clearSelectionState();
    replaceSnapshot(
      {
        ...currentSnapshot,
        activeFrameId: frameId,
        activeLayerId: nextLayer.id,
      },
      { immediate: true },
    );
    setPlaybackFrameIndex(
      Math.max(0, currentSnapshot.frames.findIndex((frame) => frame.id === frameId)),
    );
    if (hadSelection) {
      showProjectNotice('Selection cleared on frame/layer switch');
    }
    void Haptics.selectionAsync();
  }

  function addFrame() {
    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const frameId = createId('frame');
    const templateLayers =
      currentSnapshot.frames[0]?.layers.map((layer) => ({
        id: layer.id,
        locked: layer.locked,
        name: layer.name,
        opacity: layer.opacity,
        visible: layer.visible,
      })) ?? [];
    const nextFrameLayers = templateLayers.map((layer) =>
      createPixelLayer(layer.id, layer.name, currentSnapshot.gridSize, {
        locked: layer.locked,
        opacity: layer.opacity,
        visible: layer.visible,
      }),
    );
    const nextFrames = renameFrames([
      ...currentSnapshot.frames,
      createPixelFrame(frameId, `Frame ${currentSnapshot.frames.length + 1}`, nextFrameLayers, {
        durationUnits: resolveFrame(currentSnapshot.frames, currentSnapshot.activeFrameId).durationUnits,
      }),
    ]);
    const nextLayerId =
      nextFrameLayers.find((layer) => layer.id === currentSnapshot.activeLayerId)?.id ??
      nextFrameLayers[0]?.id ??
      currentSnapshot.activeLayerId;

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        activeFrameId: frameId,
        activeLayerId: nextLayerId,
        frames: nextFrames,
      },
      { immediate: true },
    );
    setPlaybackRangeIds(normalizePlaybackRangeIds(nextFrames, playbackRangeIds));
    void Haptics.selectionAsync();
  }

  function deleteActiveFrame() {
    if (!canDeleteFrame) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const frameIndex = currentSnapshot.frames.findIndex(
      (frame) => frame.id === currentSnapshot.activeFrameId,
    );
    const nextFrames = renameFrames(currentSnapshot.frames.filter(
      (frame) => frame.id !== currentSnapshot.activeFrameId,
    ));
    const fallbackFrame = nextFrames[Math.max(0, frameIndex - 1)] ?? nextFrames[0];

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        activeFrameId: fallbackFrame.id,
        activeLayerId:
          fallbackFrame.layers.find((layer) => layer.id === currentSnapshot.activeLayerId)?.id ??
          fallbackFrame.layers[0].id,
        frames: nextFrames,
      },
      { immediate: true },
    );
    setPlaybackRangeIds(normalizePlaybackRangeIds(nextFrames, playbackRangeIds));
    void Haptics.selectionAsync();
  }

  function duplicateActiveFrame() {
    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const sourceFrame = resolveFrame(currentSnapshot.frames, currentSnapshot.activeFrameId);
    const duplicateFrameId = createId('frame');
    const duplicatedFrame = createPixelFrame(
      duplicateFrameId,
      sourceFrame.name,
      sourceFrame.layers.map((layer) => ({
        ...layer,
        pixels: layer.pixels.slice(),
      })),
      { durationUnits: sourceFrame.durationUnits },
    );
    const insertIndex = Math.max(
      0,
      currentSnapshot.frames.findIndex((frame) => frame.id === sourceFrame.id),
    );
    const nextFrames = currentSnapshot.frames.slice();
    nextFrames.splice(insertIndex + 1, 0, duplicatedFrame);

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        activeFrameId: duplicateFrameId,
        frames: renameFrames(nextFrames),
      },
      { immediate: true },
    );
    setPlaybackRangeIds(normalizePlaybackRangeIds(nextFrames, playbackRangeIds));
    void Haptics.selectionAsync();
  }

  function moveFrameToIndex(frameId: string, nextIndex: number) {
    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const currentIndex = currentSnapshot.frames.findIndex(
      (frame) => frame.id === frameId,
    );

    if (currentIndex < 0 || nextIndex === currentIndex) {
      return;
    }

    const reorderedFrames = renameFrames(moveItem(currentSnapshot.frames, currentIndex, nextIndex));

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        frames: reorderedFrames,
      },
      { immediate: true },
    );
    setPlaybackRangeIds(normalizePlaybackRangeIds(reorderedFrames, playbackRangeIds));
    void Haptics.selectionAsync();
  }

  function moveFrame(direction: 'backward' | 'forward') {
    const currentIndex = frames.findIndex((frame) => frame.id === activeFrameId);
    const nextIndex =
      direction === 'backward'
        ? Math.max(0, currentIndex - 1)
        : Math.min(frames.length - 1, currentIndex + 1);

    moveFrameToIndex(activeFrameId, nextIndex);
  }

  function selectLayer(layerId: string) {
    const hadSelection = Boolean(selectionRef.current || selectionPreviewRef.current);
    clearSelectionState();
    replaceSnapshot(
      {
        ...readSnapshot(),
        activeLayerId: layerId,
      },
      { immediate: true },
    );
    if (hadSelection) {
      showProjectNotice('Selection cleared on layer switch');
    }
    void Haptics.selectionAsync();
  }

  function addLayer() {
    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const nextLayerId = createId('layer');
    const nextLayerName = `Layer ${(currentSnapshot.frames[0]?.layers.length ?? 0) + 1}`;
    const nextFrames = currentSnapshot.frames.map((frame) =>
      ({
        ...frame,
        layers: [
          createPixelLayer(nextLayerId, nextLayerName, currentSnapshot.gridSize),
          ...frame.layers.map((layer) => ({
            ...layer,
            pixels: layer.pixels.slice(),
          })),
        ],
      }),
    );

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        activeLayerId: nextLayerId,
        frames: nextFrames,
      },
      { immediate: true },
    );
    void Haptics.selectionAsync();
  }

  function duplicateLayer(layerId: string) {
    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const sourceLayerIndex = currentSnapshot.frames[0]?.layers.findIndex((layer) => layer.id === layerId) ?? -1;

    if (sourceLayerIndex < 0) {
      return;
    }

    const sourceLayer = currentSnapshot.frames[0]?.layers[sourceLayerIndex];

    if (!sourceLayer) {
      return;
    }

    const nextLayerId = createId('layer');
    const nextLayerName = `${sourceLayer.name} Copy`;
    const nextFrames = currentSnapshot.frames.map((frame) => {
      const frameSourceLayer = frame.layers.find((layer) => layer.id === layerId);

      if (!frameSourceLayer) {
        return {
          ...frame,
          layers: frame.layers.map((layer) => ({
            ...layer,
            pixels: layer.pixels.slice(),
          })),
        };
      }

      const duplicatedLayer = createPixelLayer(nextLayerId, nextLayerName, currentSnapshot.gridSize, {
        locked: frameSourceLayer.locked,
        opacity: frameSourceLayer.opacity,
        pixels: frameSourceLayer.pixels.slice(),
        visible: frameSourceLayer.visible,
      });
      const nextLayers = frame.layers.map((layer) => ({
        ...layer,
        pixels: layer.pixels.slice(),
      }));
      nextLayers.splice(sourceLayerIndex + 1, 0, duplicatedLayer);

      return {
        ...frame,
        layers: nextLayers,
      };
    });

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        activeLayerId: nextLayerId,
        frames: nextFrames,
      },
      { immediate: true },
    );
    void Haptics.selectionAsync();
  }

  function deleteLayer(layerId: string) {
    if (!canDeleteLayer) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const currentLayers = currentSnapshot.frames[0]?.layers ?? [];
    const layerIndex = currentLayers.findIndex((layer) => layer.id === layerId);

    if (layerIndex < 0 || currentLayers.length <= 1) {
      return;
    }

    const nextLayers = currentLayers.filter((layer) => layer.id !== layerId);
    const fallbackLayer = nextLayers[Math.min(layerIndex, nextLayers.length - 1)];
    const nextFrames = currentSnapshot.frames.map((frame, index) =>
      ({
        ...frame,
        layers: frame.layers
          .filter((layer) => layer.id !== layerId)
          .map((layer) => ({
            ...layer,
            pixels: layer.pixels.slice(),
          })),
      }),
    );

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        activeLayerId: fallbackLayer.id,
        frames: nextFrames,
      },
      { immediate: true },
    );
    void Haptics.selectionAsync();
  }

  function toggleLayerLocked(layerId: string) {
    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const nextFrames = currentSnapshot.frames.map((frame) => ({
      ...frame,
      layers: frame.layers.map((layer) =>
        layer.id === layerId
          ? {
              ...layer,
              locked: !layer.locked,
              pixels: layer.pixels.slice(),
            }
          : {
              ...layer,
              pixels: layer.pixels.slice(),
            },
      ),
    }));

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        frames: nextFrames,
      },
      { immediate: true },
    );
    void Haptics.selectionAsync();
  }

  function toggleLayerVisible(layerId: string) {
    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const nextFrames = currentSnapshot.frames.map((frame) => ({
      ...frame,
      layers: frame.layers.map((layer) =>
        layer.id === layerId
          ? {
              ...layer,
              visible: !layer.visible,
              pixels: layer.pixels.slice(),
            }
          : {
              ...layer,
              pixels: layer.pixels.slice(),
            },
      ),
    }));

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        frames: nextFrames,
      },
      { immediate: true },
    );
    void Haptics.selectionAsync();
  }

  function setLayerOpacity(layerId: string, nextOpacity: number) {
    const normalizedOpacity = Math.max(0, Math.min(100, Math.round(nextOpacity)));
    const currentSnapshot = captureSnapshot();
    const currentLayer = currentSnapshot.frames[0]?.layers.find((layer) => layer.id === layerId);

    if (!currentLayer || currentLayer.opacity === normalizedOpacity) {
      return;
    }

    clearSelectionState();
    const nextFrames = currentSnapshot.frames.map((frame) => ({
      ...frame,
      layers: frame.layers.map((layer) =>
        layer.id === layerId
          ? {
              ...layer,
              opacity: normalizedOpacity,
              pixels: layer.pixels.slice(),
            }
          : {
              ...layer,
              pixels: layer.pixels.slice(),
            },
      ),
    }));

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        frames: nextFrames,
      },
      { immediate: true },
    );
  }

  function moveLayer(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    clearSelectionState();
    const nextFrames = currentSnapshot.frames.map((frame) =>
      ({
        ...frame,
        layers: moveItem(
          frame.layers.map((layer) => ({
            ...layer,
            pixels: layer.pixels.slice(),
          })),
          fromIndex,
          toIndex,
        ),
      }),
    );

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        frames: nextFrames,
      },
      { immediate: true },
    );
  }

  function changeZoom(direction: 'in' | 'out') {
    const { width: viewportWidth, height: viewportHeight } = getStageViewportSize();
    const nextZoom =
      direction === 'in'
        ? Math.min(ZOOM_MAX, zoomRef.current + ZOOM_STEP)
        : Math.max(ZOOM_MIN, zoomRef.current - ZOOM_STEP);

    applyViewportTransform(
      nextZoom,
      rotationRef.current,
      { x: viewportWidth / 2, y: viewportHeight / 2 },
      { syncState: true },
    );
    void Haptics.selectionAsync();
  }

  function applyZoomPreset(nextZoom: (typeof ZOOM_PRESETS)[number]) {
    const { width: viewportWidth, height: viewportHeight } = getStageViewportSize();

    applyViewportTransform(nextZoom, rotationRef.current, { x: viewportWidth / 2, y: viewportHeight / 2 }, {
      syncState: true,
    });
    void Haptics.selectionAsync();
  }

  function recenterViewport() {
    commitViewportOffset(getCenteredViewportOffset(), zoomRef.current, rotationRef.current, {
      syncState: true,
    });
    void Haptics.selectionAsync();
  }

  function fitViewportToCanvas() {
    const { width: viewportWidth, height: viewportHeight } = getStageViewportSize();
    const baseFrameSize = gridSize * fittedPixelSize + 2;
    const nextZoom = Math.max(
      ZOOM_MIN,
      Math.min(
        ZOOM_MAX,
        Math.min(
          Math.max(1, viewportWidth - 18) / Math.max(1, baseFrameSize),
          Math.max(1, viewportHeight - 18) / Math.max(1, baseFrameSize),
        ),
      ),
    );

    zoomRef.current = nextZoom;
    setZoom(nextZoom);
    commitViewportOffset(getCenteredViewportOffset(), nextZoom, rotationRef.current, {
      syncState: true,
    });
    void Haptics.selectionAsync();
  }

  function resetViewport() {
    zoomRef.current = 1;
    rotationRef.current = 0;
    setZoom(1);
    setRotation(0);
    commitViewportOffset(getCenteredViewportOffset(), 1, 0, { syncState: true });
    void Haptics.selectionAsync();
  }

  function pickColor(nextColor: string) {
    setSelectedColor(nextColor);
    void Haptics.selectionAsync();
  }

  function pickTool(nextTool: Tool) {
    setTool(nextTool);

    if (!isSelectionTool(nextTool)) {
      setSelectionPreview(null);
    }

    void Haptics.selectionAsync();
  }

  function togglePlaybackRangeMode() {
    setPlaybackRangeMode((currentMode) => (currentMode === 'all' ? 'marked' : 'all'));
    void Haptics.selectionAsync();
  }

  function markPlaybackRangeBoundary(boundary: 'start' | 'end') {
    setPlaybackRangeIds((currentRange) => {
      const nextRange = {
        ...currentRange,
        [boundary === 'start' ? 'startFrameId' : 'endFrameId']: activeFrameId,
      };
      return normalizePlaybackRangeIds(frames, nextRange);
    });

    if (playbackRangeMode !== 'marked') {
      setPlaybackRangeMode('marked');
    }

    showProjectNotice(
      `${boundary === 'start' ? 'Loop start' : 'Loop end'} set to frame ${activeFrameIndex + 1}`,
      'success',
    );
    void Haptics.selectionAsync();
  }

  function nudgeOnionSkinIntensity(direction: 'down' | 'up') {
    setOnionSkinIntensity((current) =>
      direction === 'down' ? Math.max(1, current - 1) : Math.min(3, current + 1),
    );
    void Haptics.selectionAsync();
  }

  function nudgeActiveFrameDuration(direction: 'down' | 'up') {
    const nextDurationUnits =
      direction === 'down'
        ? Math.max(1, activeFrameDurationUnits - 1)
        : Math.min(12, activeFrameDurationUnits + 1);

    if (nextDurationUnits === activeFrameDurationUnits) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    const nextFrames = currentSnapshot.frames.map((frame) =>
      frame.id === currentSnapshot.activeFrameId
        ? {
            ...frame,
            durationUnits: nextDurationUnits,
            layers: frame.layers.map((layer) => ({
              ...layer,
              pixels: layer.pixels.slice(),
            })),
          }
        : {
            ...frame,
            layers: frame.layers.map((layer) => ({
              ...layer,
              pixels: layer.pixels.slice(),
            })),
          },
    );

    pushUndo(currentSnapshot);
    replaceSnapshot(
      {
        ...currentSnapshot,
        frames: nextFrames,
      },
      { immediate: true },
    );
    void Haptics.selectionAsync();
  }

  function toggleTheme() {
    setThemeName((currentTheme) => (currentTheme === 'dark' ? 'light' : 'dark'));
    void Haptics.selectionAsync();
  }

  function togglePlayback() {
    setIsPlaying((current) => {
      const nextIsPlaying = !current;

      if (nextIsPlaying) {
        const nextFrameIndex =
          activeFrameIndex >= playbackRangeIndexes.start && activeFrameIndex <= playbackRangeIndexes.end
            ? activeFrameIndex
            : playbackRangeIndexes.start;
        setPlaybackFrameIndex(nextFrameIndex);
      }

      return nextIsPlaying;
    });
    void Haptics.selectionAsync();
  }

  function nudgeFps(direction: 'down' | 'up') {
    setFps((current) =>
      direction === 'down' ? Math.max(2, current - 1) : Math.min(24, current + 1),
    );
    void Haptics.selectionAsync();
  }

  function getFrameDurationsMs(nextFrames = frames) {
    return nextFrames.map((frame) =>
      Math.max(40, Math.round((1000 / fps) * sanitizeFrameDurationUnits(frame.durationUnits))),
    );
  }

  async function readAutosaveDocument() {
    if (isWeb) {
      const raw = window.localStorage.getItem(AUTOSAVE_KEY);
      return raw ? parseProjectDocument(raw) : null;
    }

    if (!FileSystem.documentDirectory) {
      return null;
    }

    const fileUri = `${FileSystem.documentDirectory}${AUTOSAVE_FILENAME}`;
    const info = await FileSystem.getInfoAsync(fileUri);

    if (!info.exists) {
      return null;
    }

    return parseProjectDocument(await FileSystem.readAsStringAsync(fileUri));
  }

  async function writeAutosaveDocument(document: ProjectDocument) {
    const serialized = serializeProjectDocument(document);

    if (isWeb) {
      window.localStorage.setItem(AUTOSAVE_KEY, serialized);
      return;
    }

    if (!FileSystem.documentDirectory) {
      return;
    }

    await FileSystem.writeAsStringAsync(
      `${FileSystem.documentDirectory}${AUTOSAVE_FILENAME}`,
      serialized,
    );
  }

  function downloadJsonFile(filename: string, raw: string) {
    downloadDataUrl(
      filename,
      `data:application/json;charset=utf-8,${encodeURIComponent(raw)}`,
    );
  }

  async function exportProjectFile() {
    const document = createProjectDocument();
    const serialized = serializeProjectDocument(document);

    if (isWeb) {
      downloadJsonFile(
        `pixel-studio-${new Date(document.savedAt).toISOString().replace(/[:.]/g, '-')}.pxstudio.json`,
        serialized,
      );
      showProjectNotice('Project exported', 'success');
      return;
    }

    if (!FileSystem.documentDirectory) {
      Alert.alert('Export unavailable', 'The project export path is not available on this device.');
      return;
    }

    const fileUri = `${FileSystem.documentDirectory}pixel-studio-project.pxstudio.json`;
    await FileSystem.writeAsStringAsync(fileUri, serialized);

    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(fileUri, {
        dialogTitle: 'Export project',
      });
    }

    showProjectNotice('Project exported', 'success');
  }

  async function importProjectFile() {
    if (!isWeb) {
      try {
        const autosaveDocument = await readAutosaveDocument();

        if (!autosaveDocument) {
          Alert.alert('No autosave found', 'There is no saved project available to load.');
          return;
        }

        applyProjectDocument(autosaveDocument);
        setAutosaveAt(autosaveDocument.savedAt);
        showProjectNotice('Autosave loaded', 'success');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown load error.';
        Alert.alert('Load failed', message);
      }

      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.pxstudio.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];

      if (!file) {
        return;
      }

      try {
        const raw = await file.text();
        const documentFile = parseProjectDocument(raw);
        applyProjectDocument(documentFile);
        setAutosaveAt(documentFile.savedAt);
        showProjectNotice('Project opened', 'success');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown import error.';
        Alert.alert('Import failed', message);
      }
    };
    input.click();
  }

  function exportSpriteSheet() {
    if (!isWeb) {
      Alert.alert('Web only', 'Sprite-sheet export is currently available on web.');
      return;
    }

    try {
      downloadDataUrl(
        `pixel-studio-sheet-${frames.length}f.png`,
        createSpriteSheetPngDataUrl(frameCompositePixels, gridSize),
      );
      showProjectNotice('Sprite sheet exported', 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown export error.';
      Alert.alert('Export failed', message);
    }
  }

  function exportPngSequence() {
    if (!isWeb) {
      Alert.alert('Web only', 'PNG sequence export is currently available on web.');
      return;
    }

    try {
      const files = createPngSequenceDataUrls(frameCompositePixels, gridSize);

      files.forEach((file, index) => {
        window.setTimeout(() => {
          downloadDataUrl(file.name, file.dataUrl);
        }, index * 80);
      });
      showProjectNotice('PNG sequence exported', 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown export error.';
      Alert.alert('Export failed', message);
    }
  }

  function exportAnimatedGif() {
    if (!isWeb) {
      Alert.alert('Web only', 'Animated GIF export is currently available on web.');
      return;
    }

    try {
      downloadDataUrl(
        `pixel-studio-${frames.length}f-${fps}fps.gif`,
        createAnimatedGifDataUrl(frameCompositePixels, gridSize, fps, getFrameDurationsMs()),
      );
      showProjectNotice('Animated GIF exported', 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown export error.';
      Alert.alert('Export failed', message);
    }
  }

  async function shareArtwork() {
    if (isWeb) {
      try {
        downloadDataUrl(
          `pixel-studio-frame-${String(activeFrameIndex + 1).padStart(2, '0')}.png`,
          createFramePngDataUrl(compositePixels, gridSize),
        );
        showProjectNotice('PNG exported', 'success');
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown export error.';
        Alert.alert('Export failed', message);
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      return;
    }

    if (!canvasRef.current || !FileSystem.documentDirectory) {
      Alert.alert('Share unavailable', 'The canvas export path is not available on this device.');
      return;
    }

    try {
      setIsSharing(true);
      const snapshot = canvasRef.current.makeImageSnapshot();
      const fileUri = `${FileSystem.documentDirectory}pixel-studio-${Date.now()}.png`;

      await FileSystem.writeAsStringAsync(
        fileUri,
        snapshot.encodeToBase64(ImageFormat.PNG, 100),
        { encoding: FileSystem.EncodingType.Base64 },
      );

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          dialogTitle: `Share ${activeFrame.name}`,
        });
      } else {
        Alert.alert('Saved snapshot', fileUri);
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown export error.';
      Alert.alert('Export failed', message);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsSharing(false);
    }
  }

  function getPixelSizeForZoom(nextZoom: number) {
    return Math.max(isSmall ? 6 : 8, Math.floor(fittedPixelSize * nextZoom));
  }

  function getCanvasFrameSize(nextZoom: number) {
    if (isWeb) {
      return (gridSize * fittedPixelSize + 2) * nextZoom;
    }

    return gridSize * getPixelSizeForZoom(nextZoom) + 2;
  }

  function getCanvasRenderScale(nextZoom = zoomRef.current) {
    if (!isWeb) {
      return 1;
    }

    const renderedZoom = Math.max(0.001, renderedCanvasZoomRef.current);
    return nextZoom / renderedZoom;
  }

  function getCanvasLocalFrameSize() {
    return Math.max(2, stageCanvasLocalFrameSizeRef.current);
  }

  function getCanvasLocalCenter() {
    const frameSize = getCanvasLocalFrameSize();
    return {
      x: frameSize / 2,
      y: frameSize / 2,
    };
  }

  function normalizeViewportRotation(nextRotation: number) {
    if (!Number.isFinite(nextRotation)) {
      return rotationRef.current;
    }

    let normalizedRotation = nextRotation % 360;

    if (normalizedRotation > 180) {
      normalizedRotation -= 360;
    } else if (normalizedRotation <= -180) {
      normalizedRotation += 360;
    }

    return normalizedRotation;
  }

  function resolveCanvasVectorToViewport(
    vector: CanvasPoint,
    nextZoom = zoomRef.current,
    nextRotation = rotationRef.current,
  ) {
    const scale = getCanvasRenderScale(nextZoom);
    const radians = nextRotation * DEGREE_TO_RADIAN;
    const scaledX = vector.x * scale;
    const scaledY = vector.y * scale;

    return {
      x: scaledX * Math.cos(radians) - scaledY * Math.sin(radians),
      y: scaledX * Math.sin(radians) + scaledY * Math.cos(radians),
    };
  }

  function viewportPointToCanvasPoint(
    viewportPoint: CanvasPoint,
    nextZoom = zoomRef.current,
    nextRotation = rotationRef.current,
    nextOffset = viewportOffsetRef.current,
  ) {
    const center = getCanvasLocalCenter();
    const scale = Math.max(0.001, getCanvasRenderScale(nextZoom));
    const radians = nextRotation * DEGREE_TO_RADIAN;
    const dx = viewportPoint.x - nextOffset.x;
    const dy = viewportPoint.y - nextOffset.y;
    const unrotatedX = dx * Math.cos(radians) + dy * Math.sin(radians);
    const unrotatedY = -dx * Math.sin(radians) + dy * Math.cos(radians);

    return {
      x: center.x + unrotatedX / scale,
      y: center.y + unrotatedY / scale,
    };
  }

  function applyStageCanvasTransform(
    nextOffset = viewportOffsetRef.current,
    nextZoom = zoomRef.current,
    nextRotation = rotationRef.current,
  ) {
    const target = stageCanvasWrapRef.current as
      | (View & { setNativeProps?: (props: { style: { transform: unknown[] } }) => void })
      | null;

    if (!target) {
      return;
    }

    if (isWeb) {
      const element = target as unknown as HTMLDivElement | null;

      if (!element) {
        return;
      }

      if (stageCanvasTransformFrameRef.current !== null) {
        cancelAnimationFrame(stageCanvasTransformFrameRef.current);
      }

      stageCanvasTransformFrameRef.current = requestAnimationFrame(() => {
        stageCanvasTransformFrameRef.current = null;
        const center = getCanvasLocalCenter();
        const residualZoom = getCanvasRenderScale(nextZoom);
        const translateX = nextOffset.x - center.x;
        const translateY = nextOffset.y - center.y;

        element.style.transformOrigin = 'center center';
        element.style.willChange = 'transform';
        element.style.transform = `translate3d(${translateX}px, ${translateY}px, 0) rotate(${nextRotation}deg) scale(${residualZoom})`;
      });
      return;
    }

    const center = getCanvasLocalCenter();
    target.setNativeProps?.({
      style: {
        transform: [
          { translateX: nextOffset.x - center.x },
          { translateY: nextOffset.y - center.y },
          { rotate: `${nextRotation}deg` },
        ],
      },
    });
  }

  function flushViewportStateSync() {
    if (viewportStateSyncTimeoutRef.current !== null) {
      clearTimeout(viewportStateSyncTimeoutRef.current);
      viewportStateSyncTimeoutRef.current = null;
    }

    setZoom(zoomRef.current);
    setRotation(rotationRef.current);
    setViewportOffset(viewportOffsetRef.current);
  }

  function scheduleViewportStateSync() {
    if (!isWeb) {
      return;
    }

    if (viewportStateSyncTimeoutRef.current !== null) {
      clearTimeout(viewportStateSyncTimeoutRef.current);
    }

    viewportStateSyncTimeoutRef.current = setTimeout(() => {
      viewportStateSyncTimeoutRef.current = null;
      flushViewportStateSync();
    }, 90);
  }

  function getStageViewportSize() {
    return {
      width: stageViewportBoundsRef.current.width || stageSize,
      height: stageViewportBoundsRef.current.height || stageSize,
    };
  }

  function getCenteredViewportOffset() {
    const { width: viewportWidth, height: viewportHeight } = getStageViewportSize();
    return {
      x: viewportWidth / 2,
      y: viewportHeight / 2,
    };
  }

  function normalizeViewportOffset(nextOffset: ViewportOffset) {
    const currentOffset = viewportOffsetRef.current;
    return {
      x: Number.isFinite(nextOffset.x) ? nextOffset.x : currentOffset.x,
      y: Number.isFinite(nextOffset.y) ? nextOffset.y : currentOffset.y,
    };
  }

  function commitViewportOffset(
    nextOffset: ViewportOffset,
    nextZoom = zoomRef.current,
    nextRotation = rotationRef.current,
    options?: { syncState?: boolean },
  ) {
    const syncState = options?.syncState ?? !isWeb;
    const normalizedOffset = normalizeViewportOffset(nextOffset);
    viewportOffsetRef.current = normalizedOffset;
    applyStageCanvasTransform(normalizedOffset, nextZoom, nextRotation);

    if (syncState) {
      setViewportOffset(normalizedOffset);
      return;
    }

    scheduleViewportStateSync();
  }

  function applyViewportTransform(
    nextZoom: number,
    nextRotation: number,
    anchor: CanvasPoint,
    options?: { syncState?: boolean },
  ) {
    const syncState = options?.syncState ?? !isWeb;
    const normalizedZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, nextZoom));
    const normalizedRotation = normalizeViewportRotation(nextRotation);
    const currentZoom = zoomRef.current;
    const currentRotation = rotationRef.current;

    if (
      Math.abs(normalizedZoom - currentZoom) < 0.001 &&
      Math.abs(normalizedRotation - currentRotation) < 0.01
    ) {
      return;
    }

    const center = getCanvasLocalCenter();
    const contentPoint = viewportPointToCanvasPoint(
      anchor,
      currentZoom,
      currentRotation,
      viewportOffsetRef.current,
    );
    const transformedVector = resolveCanvasVectorToViewport(
      {
        x: contentPoint.x - center.x,
        y: contentPoint.y - center.y,
      },
      normalizedZoom,
      normalizedRotation,
    );
    const nextOffset = {
      x: anchor.x - transformedVector.x,
      y: anchor.y - transformedVector.y,
    };

    zoomRef.current = normalizedZoom;
    rotationRef.current = normalizedRotation;
    if (syncState) {
      setZoom(normalizedZoom);
      setRotation(normalizedRotation);
    }

    commitViewportOffset(nextOffset, normalizedZoom, normalizedRotation, { syncState });
  }

  function readStageTouches(nativeEvent: StageNativeEvent) {
    if (Array.isArray(nativeEvent.touches) && nativeEvent.touches.length > 0) {
      return nativeEvent.touches
        .map((touch) => {
          const x = typeof touch.locationX === 'number' ? touch.locationX : touch.pageX;
          const y = typeof touch.locationY === 'number' ? touch.locationY : touch.pageY;

          if (typeof x !== 'number' || typeof y !== 'number') {
            return null;
          }

          return { x, y };
        })
        .filter((touch): touch is CanvasPoint => Boolean(touch));
    }

    const x =
      typeof nativeEvent.locationX === 'number' ? nativeEvent.locationX : nativeEvent.x;
    const y =
      typeof nativeEvent.locationY === 'number' ? nativeEvent.locationY : nativeEvent.y;

    if (typeof x === 'number' && typeof y === 'number') {
      return [{ x, y }];
    }

    return [];
  }

  function measureStageGesture(points: CanvasPoint[]) {
    if (!points.length) {
      return null;
    }

    const centroid =
      points.length === 1
        ? points[0]
        : {
            x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
            y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
          };
    const distance =
      points.length >= 2
        ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
        : 0;
    const angle =
      points.length >= 2 ? Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x) : 0;

    return { angle, centroid, distance };
  }

  function seedStageGesture(points: CanvasPoint[]) {
    const metrics = measureStageGesture(points);

    if (!metrics) {
      stageGestureRef.current = null;
      return;
    }

    stageGestureRef.current = {
      angle: metrics.angle,
      centroid: metrics.centroid,
      contentPoint: viewportPointToCanvasPoint(
        metrics.centroid,
        zoomRef.current,
        rotationRef.current,
        viewportOffsetRef.current,
      ),
      offset: viewportOffsetRef.current,
      pointerCount: points.length,
      rotation: rotationRef.current,
      zoom: zoomRef.current,
      distance: Math.max(metrics.distance, 1),
    };
  }

  function shouldCaptureStageGesture(nativeEvent: StageNativeEvent) {
    const points = readStageTouches(nativeEvent);
    return points.length >= 2 || (effectiveTool === 'move' && points.length === 1);
  }

  function handleStageGestureGrant(event: GestureResponderEvent) {
    seedStageGesture(readStageTouches(event.nativeEvent));
  }

  function handleStageGestureMove(event: GestureResponderEvent) {
    const points = readStageTouches(event.nativeEvent);

    if (!points.length) {
      return;
    }

    const currentGesture = stageGestureRef.current;
    if (!currentGesture || currentGesture.pointerCount !== points.length) {
      seedStageGesture(points);
      return;
    }

    const metrics = measureStageGesture(points);
    if (!metrics) {
      return;
    }

    if (points.length >= 2) {
      const nextZoom = Math.max(
        ZOOM_MIN,
        Math.min(ZOOM_MAX, currentGesture.zoom * (metrics.distance / currentGesture.distance)),
      );
      const nextRotation =
        currentGesture.rotation +
        (metrics.angle - currentGesture.angle) * RADIAN_TO_DEGREE;

      applyViewportTransform(nextZoom, nextRotation, metrics.centroid, {
        syncState: !isWeb,
      });
      return;
    }

    if (effectiveTool === 'move') {
      commitViewportOffset({
        x: currentGesture.offset.x + (metrics.centroid.x - currentGesture.centroid.x),
        y: currentGesture.offset.y + (metrics.centroid.y - currentGesture.centroid.y),
      });
    }
  }

  function handleStageGestureEnd() {
    stageGestureRef.current = null;

    if (isWeb) {
      flushBufferedWheelGesture();
      flushViewportStateSync();
    }
  }

  function flushBufferedWheelGesture() {
    if (wheelGestureFrameRef.current !== null) {
      cancelAnimationFrame(wheelGestureFrameRef.current);
      wheelGestureFrameRef.current = null;
    }

    const bufferedGesture = bufferedWheelGestureRef.current;

    if (bufferedGesture.mode === 'zoom' && bufferedGesture.anchor) {
      applyViewportTransform(
        zoomRef.current * bufferedGesture.zoomFactor,
        rotationRef.current,
        bufferedGesture.anchor,
        {
          syncState: false,
        },
      );
    } else if (
      bufferedGesture.mode === 'pan' &&
      (bufferedGesture.deltaX !== 0 || bufferedGesture.deltaY !== 0)
    ) {
      commitViewportOffset(
        {
          x: viewportOffsetRef.current.x - bufferedGesture.deltaX,
          y: viewportOffsetRef.current.y - bufferedGesture.deltaY,
        },
        zoomRef.current,
        rotationRef.current,
        { syncState: false },
      );
    }

    bufferedWheelGestureRef.current = {
      anchor: null,
      deltaX: 0,
      deltaY: 0,
      mode: null,
      zoomFactor: 1,
    };
  }

  function scheduleBufferedWheelGesture() {
    if (wheelGestureFrameRef.current !== null) {
      return;
    }

    wheelGestureFrameRef.current = requestAnimationFrame(() => {
      wheelGestureFrameRef.current = null;
      flushBufferedWheelGesture();
    });
  }

  function handleCanvasWheel(event: CanvasWheelEvent) {
    if (event.ctrlKey) {
      if (bufferedWheelGestureRef.current.mode === 'pan') {
        flushBufferedWheelGesture();
      }

      bufferedWheelGestureRef.current.mode = 'zoom';
      bufferedWheelGestureRef.current.zoomFactor *= Math.exp(-event.deltaY * 0.0085);
      bufferedWheelGestureRef.current.anchor = event.point;
      scheduleBufferedWheelGesture();
      return;
    }

    if (bufferedWheelGestureRef.current.mode === 'zoom') {
      flushBufferedWheelGesture();
    }

    bufferedWheelGestureRef.current.mode = 'pan';
    bufferedWheelGestureRef.current.deltaX += event.deltaX * 0.92;
    bufferedWheelGestureRef.current.deltaY += event.deltaY * 0.92;
    scheduleBufferedWheelGesture();
  }

  function getFloatingDockSize(dock: FloatingDockKey) {
    return floatingDockSizeRef.current[dock];
  }

  function floatingDockPositionsEqual(
    left: FloatingDockPositions,
    right: FloatingDockPositions,
  ) {
    return (
      left.timeline.x === right.timeline.x &&
      left.timeline.y === right.timeline.y &&
      left.palette.x === right.palette.x &&
      left.palette.y === right.palette.y
    );
  }

  function clampFloatingDockPosition(dock: FloatingDockKey, nextOffset: ViewportOffset) {
    const bounds = floatingDockBoundsRef.current;

    if (!bounds.width || !bounds.height) {
      return nextOffset;
    }

    const dockSize = getFloatingDockSize(dock);

    return {
      x: Math.min(
        Math.max(FLOATING_DOCK_PADDING, nextOffset.x),
        Math.max(FLOATING_DOCK_PADDING, bounds.width - dockSize.width - FLOATING_DOCK_PADDING),
      ),
      y: Math.min(
        Math.max(FLOATING_DOCK_PADDING, nextOffset.y),
        Math.max(FLOATING_DOCK_PADDING, bounds.height - dockSize.height - FLOATING_DOCK_PADDING),
      ),
    };
  }

  function clampFloatingDockPositions(nextPositions: FloatingDockPositions) {
    return {
      timeline: clampFloatingDockPosition('timeline', nextPositions.timeline),
      palette: clampFloatingDockPosition('palette', nextPositions.palette),
    } satisfies FloatingDockPositions;
  }

  function snapFloatingDockAxis(offset: number, targets: number[]) {
    let nextOffset = offset;
    let closestDistance = FLOATING_DOCK_SNAP_DISTANCE + 1;

    for (const target of targets) {
      const distance = Math.abs(target - offset);

      if (distance < closestDistance) {
        closestDistance = distance;
        nextOffset = target;
      }
    }

    return closestDistance <= FLOATING_DOCK_SNAP_DISTANCE ? nextOffset : offset;
  }

  function snapFloatingDockPosition(dock: FloatingDockKey, nextOffset: ViewportOffset) {
    const bounds = floatingDockBoundsRef.current;
    const dockSize = getFloatingDockSize(dock);
    const clampedOffset = clampFloatingDockPosition(dock, nextOffset);

    if (!bounds.width || !bounds.height) {
      return clampedOffset;
    }

    const minX = FLOATING_DOCK_PADDING;
    const minY = FLOATING_DOCK_PADDING;
    const maxX = Math.max(FLOATING_DOCK_PADDING, bounds.width - dockSize.width - FLOATING_DOCK_PADDING);
    const maxY = Math.max(FLOATING_DOCK_PADDING, bounds.height - dockSize.height - FLOATING_DOCK_PADDING);
    const defaultPosition = getDefaultFloatingDockPositions()[dock];

    return {
      x: snapFloatingDockAxis(clampedOffset.x, [minX, maxX, defaultPosition.x]),
      y: snapFloatingDockAxis(clampedOffset.y, [minY, maxY, defaultPosition.y]),
    };
  }

  function applyFloatingDockPositions(nextPositions: FloatingDockPositions) {
    floatingDockPositionsRef.current = nextPositions;
    setFloatingDockPositions((currentPositions) =>
      floatingDockPositionsEqual(currentPositions, nextPositions) ? currentPositions : nextPositions,
    );
  }

  function commitFloatingDockPosition(
    dock: FloatingDockKey,
    nextOffset: ViewportOffset,
    options?: { snap?: boolean },
  ) {
    const clampedOffset = options?.snap
      ? snapFloatingDockPosition(dock, nextOffset)
      : clampFloatingDockPosition(dock, nextOffset);
    const nextPositions = {
      ...floatingDockPositionsRef.current,
      [dock]: clampedOffset,
    };

    applyFloatingDockPositions(nextPositions);
  }

  function getDefaultFloatingDockPositions() {
    const bounds = floatingDockBoundsRef.current;
    const paletteSize = getFloatingDockSize('palette');

    if (!bounds.width || !bounds.height) {
      return floatingDockPositionsRef.current;
    }

    return {
      timeline: {
        x: FLOATING_DOCK_PADDING,
        y: FLOATING_DOCK_PADDING,
      },
      palette: {
        x: Math.max(FLOATING_DOCK_PADDING, bounds.width - paletteSize.width - FLOATING_DOCK_PADDING),
        y: Math.max(
          FLOATING_DOCK_PADDING,
          bounds.height - paletteSize.height - FLOATING_DOCK_PADDING,
        ),
      },
    } satisfies FloatingDockPositions;
  }

  function handleFloatingDockBounds(widthValue: number, heightValue: number) {
    setFloatingDockBounds((currentBounds) =>
      currentBounds.width === widthValue && currentBounds.height === heightValue
        ? currentBounds
        : { width: widthValue, height: heightValue },
    );
  }

  function handleFloatingDockLayout(
    dock: FloatingDockKey,
    widthValue: number,
    heightValue: number,
  ) {
    setFloatingDockMeasuredSizes((currentSizes) => {
      const currentSize = currentSizes[dock];

      if (currentSize.width === widthValue && currentSize.height === heightValue) {
        return currentSizes;
      }

      return {
        ...currentSizes,
        [dock]: { width: widthValue, height: heightValue },
      };
    });
  }

  function createFloatingDockPanResponder(dock: FloatingDockKey) {
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dx) > 2 || Math.abs(gestureState.dy) > 2,
      onMoveShouldSetPanResponderCapture: (_, gestureState) =>
        Math.abs(gestureState.dx) > 2 || Math.abs(gestureState.dy) > 2,
      onPanResponderGrant: () => {
        floatingDockDragStartRef.current = floatingDockPositionsRef.current;
      },
      onPanResponderMove: (_, gestureState) => {
        const dragOrigin = floatingDockDragStartRef.current[dock];

        commitFloatingDockPosition(dock, {
          x: dragOrigin.x + gestureState.dx,
          y: dragOrigin.y + gestureState.dy,
        });
      },
      onPanResponderRelease: (_, gestureState) => {
        const dragOrigin = floatingDockDragStartRef.current[dock];

        commitFloatingDockPosition(
          dock,
          {
            x: dragOrigin.x + gestureState.dx,
            y: dragOrigin.y + gestureState.dy,
          },
          { snap: true },
        );
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: (_, gestureState) => {
        const dragOrigin = floatingDockDragStartRef.current[dock];

        commitFloatingDockPosition(
          dock,
          {
            x: dragOrigin.x + gestureState.dx,
            y: dragOrigin.y + gestureState.dy,
          },
          { snap: true },
        );
      },
    });
  }

  function getStageViewportPoint(clientX?: number, clientY?: number) {
    const { left, top, width, height } = stageViewportRectRef.current;
    const { width: viewportWidth, height: viewportHeight } = getStageViewportSize();

    if (
      typeof clientX !== 'number' ||
      typeof clientY !== 'number' ||
      !width ||
      !height
    ) {
      return {
        x: viewportWidth / 2,
        y: viewportHeight / 2,
      };
    }

    return {
      x: clientX - left,
      y: clientY - top,
    };
  }

  function resolveCanvasInteractionPoint(input: CanvasInteractionInput) {
    const hasViewportRect =
      stageViewportRectRef.current.width > 0 && stageViewportRectRef.current.height > 0;

    if (hasViewportRect && typeof input.clientX === 'number' && typeof input.clientY === 'number') {
      return viewportPointToCanvasPoint(getStageViewportPoint(input.clientX, input.clientY));
    }

    if (hasViewportRect && typeof input.pageX === 'number' && typeof input.pageY === 'number') {
      return viewportPointToCanvasPoint(getStageViewportPoint(input.pageX, input.pageY));
    }

    if (typeof input.localX === 'number' && typeof input.localY === 'number') {
      return {
        x: input.localX,
        y: input.localY,
      };
    }

    return null;
  }

  function syncStageViewportRect() {
    const target = stageViewportRef.current as
      | (View & { measureInWindow?: (callback: (x: number, y: number, width: number, height: number) => void) => void })
      | null;

    if (!target) {
      return;
    }

    if (!isWeb) {
      target.measureInWindow?.((left, top, width, height) => {
        stageViewportRectRef.current = {
          left,
          top,
          width,
          height,
        };
      });
      return;
    }

    const element = target as unknown as HTMLDivElement | null;

    if (!element) {
      return;
    }

    const rect = element.getBoundingClientRect();
    stageViewportRectRef.current = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  }

  function handleStageViewportLayout(widthValue: number, heightValue: number) {
    setStageViewportBounds((currentBounds) =>
      currentBounds.width === widthValue && currentBounds.height === heightValue
        ? currentBounds
        : { width: widthValue, height: heightValue },
    );

    stageViewportRectRef.current = {
      ...stageViewportRectRef.current,
      width: widthValue,
      height: heightValue,
    };

    requestAnimationFrame(() => {
      syncStageViewportRect();
    });
  }

  if (!paletteDockPanResponderRef.current) {
    paletteDockPanResponderRef.current = createFloatingDockPanResponder('palette');
  }

  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      const isEditable =
        target?.isContentEditable ||
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select';

      if (isEditable) {
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();

        if (event.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }

        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        setSelection({ x: 0, y: 0, width: gridSize, height: gridSize });
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        copySelectionToClipboard();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'x') {
        event.preventDefault();
        cutSelectionToClipboard();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        pasteSelectionFromClipboard();
        return;
      }

      switch (event.key.toLowerCase()) {
        case ' ':
          event.preventDefault();
          if (!event.repeat) {
            setIsSpacePanning(true);
          }
          break;
        case 'alt':
          if (!event.repeat) {
            setIsEyedropperArmed(true);
          }
          break;
        case 'backspace':
        case 'delete':
          if (selectionRef.current) {
            event.preventDefault();
            clearSelectedPixels();
          }
          break;
        case 'escape':
          if (selectionRef.current || selectionPreviewRef.current) {
            event.preventDefault();
            clearSelectionState();
          }
          break;
        case 'b':
          pickTool('brush');
          break;
        case 'p':
          pickTool('pencil');
          break;
        case 'e':
          pickTool('erase');
          break;
        case 'l':
          pickTool('line');
          break;
        case 'g':
          pickTool('fill');
          break;
        case 'v':
          pickTool('select');
          break;
        case 'q':
          pickTool('lasso');
          break;
        case 'w':
          pickTool('colorSelect');
          break;
        case 'f':
          if (event.metaKey || event.ctrlKey) {
            break;
          }
          event.preventDefault();
          fitViewportToCanvas();
          break;
        case '-':
        case '_':
          if (event.metaKey || event.ctrlKey) {
            break;
          }
          event.preventDefault();
          changeZoom('out');
          break;
        case '=':
        case '+':
          if (event.metaKey || event.ctrlKey) {
            break;
          }
          event.preventDefault();
          changeZoom('in');
          break;
        case '0':
          if (event.metaKey || event.ctrlKey) {
            break;
          }
          event.preventDefault();
          if (event.shiftKey) {
            resetViewport();
          } else {
            recenterViewport();
          }
          break;
        case '1':
          applyZoomPreset(1);
          break;
        case '2':
          applyZoomPreset(2);
          break;
        case '3':
          applyZoomPreset(3);
          break;
        case 'arrowup':
          if (selectionRef.current) {
            event.preventDefault();
            nudgeActiveSelection(0, event.shiftKey ? -4 : -1);
          }
          break;
        case 'arrowdown':
          if (selectionRef.current) {
            event.preventDefault();
            nudgeActiveSelection(0, event.shiftKey ? 4 : 1);
          }
          break;
        case 'arrowleft':
          if (selectionRef.current) {
            event.preventDefault();
            nudgeActiveSelection(event.shiftKey ? -4 : -1, 0);
          }
          break;
        case 'arrowright':
          if (selectionRef.current) {
            event.preventDefault();
            nudgeActiveSelection(event.shiftKey ? 4 : 1, 0);
          }
          break;
        case '[':
          nudgeActiveFrameDuration('down');
          break;
        case ']':
          nudgeActiveFrameDuration('up');
          break;
        default:
          break;
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') {
        setIsSpacePanning(false);
      }

      if (event.key === 'Alt') {
        setIsEyedropperArmed(false);
      }
    };
    const handleWindowBlur = () => {
      setIsSpacePanning(false);
      setIsEyedropperArmed(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [
    activeFrameIndex,
    brushSize,
    effectiveTool,
    eraserSize,
    fillMode,
    fps,
    gridSize,
    playbackRangeMode,
    selectionClipboard,
  ]);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }

    const element = stageViewportRef.current as unknown as HTMLDivElement | null;

    if (!element) {
      return;
    }

    syncStageViewportRect();

    const handleWheelEvent = (nativeEvent: WheelEvent) => {
      nativeEvent.preventDefault();
      handleCanvasWheel({
        ctrlKey: nativeEvent.ctrlKey || nativeEvent.metaKey,
        deltaX: nativeEvent.deltaX,
        deltaY: nativeEvent.deltaY,
        point: getStageViewportPoint(nativeEvent.clientX, nativeEvent.clientY),
      });
    };
    const handleGestureStart = (nativeEvent: Event) => {
      const gestureEvent = nativeEvent as WebGestureNativeEvent;

      if (typeof gestureEvent.scale !== 'number') {
        return;
      }

      gestureEvent.preventDefault();
      webGestureStartRef.current = {
        rotation: rotationRef.current,
        zoom: zoomRef.current,
      };
    };
    const handleGestureChange = (nativeEvent: Event) => {
      const gestureEvent = nativeEvent as WebGestureNativeEvent;

      if (
        webGestureStartRef.current === null ||
        typeof gestureEvent.scale !== 'number'
      ) {
        return;
      }

      gestureEvent.preventDefault();
      applyViewportTransform(
        webGestureStartRef.current.zoom * gestureEvent.scale,
        webGestureStartRef.current.rotation + (gestureEvent.rotation ?? 0),
        getStageViewportPoint(
          gestureEvent.clientX ?? gestureEvent.pageX,
          gestureEvent.clientY ?? gestureEvent.pageY,
        ),
        { syncState: false },
      );
    };
    const handleGestureEnd = (nativeEvent: Event) => {
      (nativeEvent as WebGestureNativeEvent).preventDefault();
      webGestureStartRef.current = null;
      flushViewportStateSync();
    };
    const handleWindowResize = () => {
      syncStageViewportRect();
    };

    element.addEventListener('wheel', handleWheelEvent, { passive: false });
    element.addEventListener('gesturestart', handleGestureStart as EventListener, {
      passive: false,
    });
    element.addEventListener('gesturechange', handleGestureChange as EventListener, {
      passive: false,
    });
    element.addEventListener('gestureend', handleGestureEnd as EventListener, {
      passive: false,
    });
    element.addEventListener('gesturecancel', handleGestureEnd as EventListener, {
      passive: false,
    });
    window.addEventListener('resize', handleWindowResize);

    return () => {
      element.removeEventListener('wheel', handleWheelEvent);
      element.removeEventListener('gesturestart', handleGestureStart as EventListener);
      element.removeEventListener('gesturechange', handleGestureChange as EventListener);
      element.removeEventListener('gestureend', handleGestureEnd as EventListener);
      element.removeEventListener('gesturecancel', handleGestureEnd as EventListener);
      window.removeEventListener('resize', handleWindowResize);
    };
  }, [fittedPixelSize, gridSize, isSmall, stageSize]);

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar style={ui.statusBar} />
      <SafeAreaView style={styles.safeArea}>
        <View pointerEvents="none" style={styles.backgroundWrap}>
          <View style={styles.backgroundPlane} />
          <View style={styles.backgroundGlowTop} />
          <View style={styles.backgroundGlowBottom} />
        </View>

        <View
          style={[
            styles.page,
            { paddingHorizontal: pagePadding, paddingVertical: pagePadding },
          ]}
        >
          <View style={[styles.workspaceShell, { maxWidth: workspaceWidth }]}>
            <View style={[styles.topBar, styles.topBarWide]}>
              <View style={styles.topStatStrip}>
                <View style={styles.statBadge}>
                  <MaterialCommunityIcons color={ui.textMuted} name="grid-large" size={14} />
                  <Text style={styles.statValue}>{gridSize}</Text>
                </View>
                <View style={styles.statBadge}>
                  <MaterialCommunityIcons color={ui.textMuted} name="image-multiple-outline" size={14} />
                  <Text style={styles.statValue}>{frames.length}</Text>
                </View>
                <View style={styles.statBadge}>
                  <MaterialCommunityIcons color={ui.textMuted} name="layers-outline" size={14} />
                  <Text style={styles.statValue}>{activeFrame.layers.length}</Text>
                </View>
                <View style={styles.statBadge}>
                  <MaterialCommunityIcons color={ui.textMuted} name="brush-variant" size={14} />
                  <Text style={styles.statValue}>{paintedCount}</Text>
                </View>
                {autosaveLabel ? (
                  <View style={styles.statBadge}>
                    <MaterialCommunityIcons color={ui.textMuted} name="content-save-outline" size={14} />
                    <Text style={styles.statValue}>{autosaveLabel}</Text>
                  </View>
                ) : null}
                {projectNotice ? (
                  <View
                    style={[
                      styles.statBadge,
                      styles.noticeBadge,
                      projectNotice.tone === 'success' && styles.noticeBadgeSuccess,
                      projectNotice.tone === 'danger' && styles.noticeBadgeDanger,
                    ]}
                  >
                    <MaterialCommunityIcons
                      color={projectNotice.tone === 'success' ? ui.border : ui.textMuted}
                      name={
                        projectNotice.tone === 'success'
                          ? 'check'
                          : projectNotice.tone === 'danger'
                            ? 'alert-circle-outline'
                            : 'information-outline'
                      }
                      size={14}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.statValue,
                        projectNotice.tone === 'success' && styles.noticeBadgeTextSuccess,
                      ]}
                    >
                      {projectNotice.text}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.topActionStrip}>
                <Tooltip
                  label={`Switch to ${themeName === 'dark' ? 'light' : 'dark'} theme`}
                  theme={ui}
                >
                  <Pressable
                    accessibilityLabel={`Switch to ${themeName === 'dark' ? 'light' : 'dark'} theme`}
                    onPress={toggleTheme}
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed && styles.actionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons
                      color={ui.text}
                      name={themeName === 'dark' ? 'weather-sunny' : 'weather-night'}
                      size={18}
                    />
                  </Pressable>
                </Tooltip>
                <Tooltip label="Undo" shortcut="Cmd/Ctrl+Z" theme={ui}>
                  <Pressable
                    accessibilityLabel="Undo"
                    onPress={handleUndo}
                    style={({ pressed }) => [
                      styles.actionButton,
                      !canUndo && styles.actionButtonDisabled,
                      pressed && canUndo && styles.actionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons color={ui.text} name="undo-variant" size={18} />
                  </Pressable>
                </Tooltip>
                <Tooltip label="Redo" shortcut="Shift+Cmd/Ctrl+Z" theme={ui}>
                  <Pressable
                    accessibilityLabel="Redo"
                    onPress={handleRedo}
                    style={({ pressed }) => [
                      styles.actionButton,
                      !canRedo && styles.actionButtonDisabled,
                      pressed && canRedo && styles.actionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons color={ui.text} name="redo-variant" size={18} />
                  </Pressable>
                </Tooltip>
                <Tooltip label={isSharing ? 'Exporting PNG' : 'Export PNG'} theme={ui}>
                  <Pressable
                    accessibilityLabel={isSharing ? 'Exporting PNG' : 'Export PNG'}
                    onPress={shareArtwork}
                    style={({ pressed }) => [
                      styles.actionButton,
                      styles.primaryActionButton,
                      !canShare && styles.actionButtonDisabled,
                      pressed && canShare && styles.primaryActionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons
                      color={ui.border}
                      name={isSharing ? 'progress-upload' : 'export-variant'}
                      size={18}
                    />
                  </Pressable>
                </Tooltip>
                <Tooltip label="Open project" theme={ui}>
                  <Pressable
                    accessibilityLabel="Open project"
                    onPress={importProjectFile}
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed && styles.actionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons color={ui.text} name="folder-open-outline" size={18} />
                  </Pressable>
                </Tooltip>
                <Tooltip label="Save project" theme={ui}>
                  <Pressable
                    accessibilityLabel="Save project"
                    onPress={exportProjectFile}
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed && styles.actionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons color={ui.text} name="content-save-outline" size={18} />
                  </Pressable>
                </Tooltip>
                <Tooltip label="Export sprite sheet" theme={ui}>
                  <Pressable
                    accessibilityLabel="Export sprite sheet"
                    onPress={exportSpriteSheet}
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed && styles.actionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons color={ui.text} name="grid-large" size={18} />
                  </Pressable>
                </Tooltip>
                <Tooltip label="Export PNG sequence" theme={ui}>
                  <Pressable
                    accessibilityLabel="Export PNG sequence"
                    onPress={exportPngSequence}
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed && styles.actionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons color={ui.text} name="image-multiple-outline" size={18} />
                  </Pressable>
                </Tooltip>
                <Tooltip label="Export animated GIF" theme={ui}>
                  <Pressable
                    accessibilityLabel="Export animated GIF"
                    onPress={exportAnimatedGif}
                    style={({ pressed }) => [
                      styles.actionButton,
                      pressed && styles.actionButtonPressed,
                    ]}
                  >
                    <MaterialCommunityIcons color={ui.text} name="file-gif-box" size={18} />
                  </Pressable>
                </Tooltip>
              </View>
            </View>

            <View style={[styles.workspaceBody, isWide && styles.workspaceBodyWide]}>
              <View
                style={[
                  styles.utilityRail,
                  isMedium && styles.utilityRailWide,
                  isSmall && styles.compactRailRow,
                ]}
              >
                <View style={[styles.dockCard, styles.utilityRailDock, isSmall && styles.compactHalfDock]}>
                  <View style={styles.compactDockHeader}>
                    <View style={styles.previewBadge}>
                      <MaterialCommunityIcons color={ui.textMuted} name="brush-variant" size={14} />
                    </View>
                  </View>
                  <View style={styles.toolSectionList}>
                    {TOOL_GROUPS.map((group, groupIndex) => (
                      <View key={group.key} style={styles.toolSection}>
                        {groupIndex > 0 ? <View style={styles.separator} /> : null}
                        <View style={styles.toolSectionHeader}>
                          <View style={styles.toolSectionBadge}>
                            <MaterialCommunityIcons color={ui.textMuted} name={group.icon} size={13} />
                          </View>
                          <Text style={styles.subsectionLabel}>{group.label}</Text>
                        </View>
                        <View style={[styles.toolRail, !isWide && styles.toolRailWrap]}>
                          {group.tools.map((groupTool) => (
                            <ToolChip
                              icon={groupTool.icon}
                              key={groupTool.key}
                              label={groupTool.label}
                              shortcut={TOOL_SHORTCUTS[groupTool.key]}
                              selected={tool === groupTool.key}
                              theme={ui}
                              tone={groupTool.tone}
                              onPress={() => pickTool(groupTool.key)}
                            />
                          ))}
                        </View>
                      </View>
                    ))}
                  </View>
                </View>

                <View style={[styles.dockCard, styles.utilityRailDock, isSmall && styles.compactHalfDock]}>
                  <View style={styles.compactDockHeader}>
                    <View style={styles.previewBadge}>
                      <MaterialCommunityIcons color={ui.textMuted} name="crop-free" size={14} />
                    </View>
                  </View>
                  <View style={styles.viewRow}>
                    <Tooltip label="Zoom out" shortcut="-" theme={ui}>
                      <Pressable
                        accessibilityLabel="Zoom out"
                        onPress={() => changeZoom('out')}
                        style={({ pressed }) => [
                          styles.viewButton,
                          zoom <= ZOOM_MIN && styles.actionButtonDisabled,
                          pressed && zoom > ZOOM_MIN && styles.viewButtonPressed,
                        ]}
                      >
                        <MaterialCommunityIcons color={ui.text} name="minus" size={18} />
                      </Pressable>
                    </Tooltip>
                    <View style={styles.zoomBadge}>
                      <MaterialCommunityIcons color={ui.textMuted} name="magnify" size={14} />
                      <Text style={styles.zoomReadout}>{zoomLabel}</Text>
                    </View>
                    <Tooltip label="Zoom in" shortcut="=" theme={ui}>
                      <Pressable
                        accessibilityLabel="Zoom in"
                        onPress={() => changeZoom('in')}
                        style={({ pressed }) => [
                          styles.viewButton,
                          zoom >= ZOOM_MAX && styles.actionButtonDisabled,
                          pressed && zoom < ZOOM_MAX && styles.viewButtonPressed,
                        ]}
                      >
                        <MaterialCommunityIcons color={ui.text} name="plus" size={18} />
                      </Pressable>
                    </Tooltip>
                    <Tooltip label={showGrid ? 'Hide grid lines' : 'Show grid lines'} theme={ui}>
                      <Pressable
                        accessibilityLabel={showGrid ? 'Hide grid lines' : 'Show grid lines'}
                        onPress={() => setShowGrid((current) => !current)}
                        style={({ pressed }) => [
                          styles.toggleButton,
                          showGrid && styles.toggleButtonActive,
                          pressed && styles.sizeButtonPressed,
                        ]}
                      >
                        <MaterialCommunityIcons
                          color={showGrid ? ui.text : ui.textMuted}
                          name="grid"
                          size={18}
                        />
                      </Pressable>
                    </Tooltip>
                    <Tooltip
                      label={showCheckerboard ? 'Hide transparency pattern' : 'Show transparency pattern'}
                      theme={ui}
                    >
                      <Pressable
                        accessibilityLabel={
                          showCheckerboard ? 'Hide transparency pattern' : 'Show transparency pattern'
                        }
                        onPress={() => setShowCheckerboard((current) => !current)}
                        style={({ pressed }) => [
                          styles.toggleButton,
                          showCheckerboard && styles.toggleButtonActive,
                          pressed && styles.sizeButtonPressed,
                        ]}
                      >
                        <MaterialCommunityIcons
                          color={showCheckerboard ? ui.text : ui.textMuted}
                          name="checkerboard"
                          size={18}
                        />
                      </Pressable>
                    </Tooltip>
                    <Tooltip label="Fit canvas to viewport" shortcut="F" theme={ui}>
                      <Pressable
                        accessibilityLabel="Fit canvas to viewport"
                        onPress={fitViewportToCanvas}
                        style={({ pressed }) => [
                          styles.viewButton,
                          pressed && styles.viewButtonPressed,
                        ]}
                      >
                        <MaterialCommunityIcons color={ui.text} name="fit-to-screen-outline" size={18} />
                      </Pressable>
                    </Tooltip>
                    <Tooltip label="Recenter canvas" shortcut="0" theme={ui}>
                      <Pressable
                        accessibilityLabel="Recenter canvas"
                        onPress={recenterViewport}
                        style={({ pressed }) => [
                          styles.viewButton,
                          pressed && styles.viewButtonPressed,
                        ]}
                      >
                        <MaterialCommunityIcons
                          color={ui.text}
                          name="image-filter-center-focus-strong"
                          size={18}
                        />
                      </Pressable>
                    </Tooltip>
                    <Tooltip label="Reset view" shortcut="Shift+0" theme={ui}>
                      <Pressable
                        accessibilityLabel="Reset view"
                        onPress={resetViewport}
                        style={({ pressed }) => [
                          styles.viewButton,
                          pressed && styles.viewButtonPressed,
                        ]}
                      >
                        <MaterialCommunityIcons color={ui.text} name="backup-restore" size={18} />
                      </Pressable>
                    </Tooltip>
                  </View>

                  <View style={styles.separator} />

                  <View style={styles.sizeRow}>
                    {ART_SIZES.map((size) => (
                      <Tooltip
                        key={size}
                        label={`Set canvas size to ${size} by ${size}`}
                        theme={ui}
                      >
                        <Pressable
                          accessibilityLabel={`Set canvas size to ${size} by ${size}`}
                          onPress={() => resizeCanvas(size)}
                          style={({ pressed }) => [
                            styles.sizeButton,
                            size === gridSize && styles.sizeButtonActive,
                            pressed && styles.sizeButtonPressed,
                          ]}
                        >
                          <View style={styles.sizeButtonInner}>
                            <MaterialCommunityIcons
                              color={size === gridSize ? ui.border : ui.textMuted}
                              name="grid-large"
                              size={12}
                            />
                            <Text
                              style={[
                                styles.sizeButtonText,
                                size === gridSize && styles.sizeButtonTextActive,
                              ]}
                            >
                              {size}
                            </Text>
                          </View>
                        </Pressable>
                      </Tooltip>
                    ))}
                  </View>
                </View>

              </View>

              <View style={styles.canvasColumn}>
                <View
                  onLayout={(event) =>
                    handleFloatingDockBounds(
                      event.nativeEvent.layout.width,
                      event.nativeEvent.layout.height,
                    )
                  }
                  style={[styles.stageCard, { minHeight: stageCardMinHeight }]}
                >
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.stageHeaderScroll}
                    contentContainerStyle={styles.stageHeaderBar}
                  >
                    <View style={styles.stageStatusBar}>
                      <View style={styles.stageStatusChip}>
                        <MaterialCommunityIcons
                          color={ui.text}
                          name={TOOL_ICONS[effectiveTool]}
                          size={STAGE_HEADER_ICON_SIZE}
                        />
                      </View>
                      <View style={styles.stageStatusChip}>
                        <MaterialCommunityIcons
                          color={ui.textMuted}
                          name="image-outline"
                          size={STAGE_HEADER_ICON_SIZE}
                        />
                        <Text style={styles.stageStatusText}>{activeFrameIndex + 1}</Text>
                      </View>
                      <View style={styles.stageStatusChip}>
                        <MaterialCommunityIcons
                          color={ui.textMuted}
                          name="layers-outline"
                          size={STAGE_HEADER_ICON_SIZE}
                        />
                        <Text style={styles.stageStatusText}>{activeFrame.layers.length}</Text>
                      </View>
                      <View style={styles.stageStatusChip}>
                        <View style={[styles.stageStatusSwatch, { backgroundColor: selectedColor }]} />
                      </View>
                      {activeSelectionLabel ? (
                        <View style={styles.stageStatusChip}>
                          <MaterialCommunityIcons
                            color={ui.textMuted}
                            name="select-drag"
                            size={STAGE_HEADER_ICON_SIZE}
                          />
                          <Text style={styles.stageStatusText}>{activeSelectionLabel}</Text>
                        </View>
                      ) : null}
                      {playbackRangeMode === 'marked' ? (
                        <View style={styles.stageStatusChip}>
                          <MaterialCommunityIcons
                            color={ui.textMuted}
                            name="repeat"
                            size={STAGE_HEADER_ICON_SIZE}
                          />
                          <Text style={styles.stageStatusText}>{playbackRangeLabel}</Text>
                        </View>
                      ) : null}
                      {isEyedropperArmed ? (
                        <View style={styles.stageStatusChip}>
                          <MaterialCommunityIcons
                            color={ui.textMuted}
                            name="eyedropper"
                            size={STAGE_HEADER_ICON_SIZE}
                          />
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.stageToolBar}>
                      {showsBrushSizeControls ? (
                        <View style={styles.stageToolGroup}>
                          <View style={styles.stageToolBadge}>
                            <MaterialCommunityIcons
                              color={ui.textMuted}
                              name={TOOL_ICONS[tool]}
                              size={STAGE_HEADER_ICON_SIZE}
                            />
                          </View>
                          <Tooltip
                            label={`${
                              tool === 'erase' ? 'Eraser' : tool === 'line' ? 'Line' : 'Brush'
                            } size, type or drag horizontally`}
                            theme={ui}
                          >
                            <ScrubNumberInput
                              accessibilityLabel={`${
                                tool === 'erase' ? 'Eraser' : tool === 'line' ? 'Line' : 'Brush'
                              } size`}
                              icon={tool === 'erase' ? 'eraser' : tool === 'line' ? 'vector-line' : 'brush'}
                              max={MAX_TOOL_SIZE}
                              min={MIN_TOOL_SIZE}
                              theme={ui}
                              value={tool === 'erase' ? eraserSize : brushSize}
                              onChange={(nextSize) =>
                                tool === 'erase' ? setEraserSize(nextSize) : setBrushSize(nextSize)
                              }
                            />
                          </Tooltip>
                          {showsSoftBrushControls ? (
                            <>
                              <Tooltip
                                label={softBrush ? 'Disable soft brush edges' : 'Enable soft brush edges'}
                                theme={ui}
                              >
                                <Pressable
                                  accessibilityLabel={softBrush ? 'Disable soft brush edges' : 'Enable soft brush edges'}
                                  onPress={() => setSoftBrush((current) => !current)}
                                  style={({ pressed }) => [
                                    styles.toolSettingButton,
                                    softBrush && styles.toolSettingButtonActive,
                                    pressed && styles.sizeButtonPressed,
                                  ]}
                                >
                                  <MaterialCommunityIcons
                                    color={softBrush ? ui.border : ui.text}
                                    name="blur"
                                    size={STAGE_HEADER_ICON_SIZE}
                                  />
                                </Pressable>
                              </Tooltip>
                              {softBrush ? (
                                <Tooltip
                                  label="Brush softness, type or drag horizontally"
                                  theme={ui}
                                >
                                  <ScrubNumberInput
                                    accessibilityLabel="Brush softness"
                                    icon="blur-linear"
                                    max={100}
                                    min={0}
                                    theme={ui}
                                    value={brushSoftness}
                                    onChange={setBrushSoftness}
                                  />
                                </Tooltip>
                              ) : null}
                            </>
                          ) : null}
                        </View>
                      ) : null}

                      {showsFillModeControls ? (
                        <View style={styles.stageToolGroup}>
                          <View style={styles.stageToolBadge}>
                            <MaterialCommunityIcons
                              color={ui.textMuted}
                              name="format-color-fill"
                              size={STAGE_HEADER_ICON_SIZE}
                            />
                          </View>
                          <Tooltip label="Contiguous fill" theme={ui}>
                            <Pressable
                              accessibilityLabel="Contiguous fill"
                              onPress={() => setFillMode('contiguous')}
                              style={({ pressed }) => [
                                styles.toolSettingButton,
                                fillMode === 'contiguous' && styles.toolSettingButtonActive,
                                pressed && styles.sizeButtonPressed,
                              ]}
                            >
                              <MaterialCommunityIcons
                                color={fillMode === 'contiguous' ? ui.border : ui.text}
                                name="format-color-fill"
                                size={STAGE_HEADER_ICON_SIZE}
                              />
                            </Pressable>
                          </Tooltip>
                          <Tooltip label="Global fill" theme={ui}>
                            <Pressable
                              accessibilityLabel="Global fill"
                              onPress={() => setFillMode('global')}
                              style={({ pressed }) => [
                                styles.toolSettingButton,
                                fillMode === 'global' && styles.toolSettingButtonActive,
                                pressed && styles.sizeButtonPressed,
                              ]}
                            >
                              <MaterialCommunityIcons
                                color={fillMode === 'global' ? ui.border : ui.text}
                                name="select-all"
                                size={STAGE_HEADER_ICON_SIZE}
                              />
                            </Pressable>
                          </Tooltip>
                        </View>
                      ) : null}

                      <View style={styles.stageToolGroup}>
                        <View style={styles.stageToolBadge}>
                          <MaterialCommunityIcons
                            color={ui.textMuted}
                            name="reflect-horizontal"
                            size={STAGE_HEADER_ICON_SIZE}
                          />
                        </View>
                        <Tooltip label={mirrorX ? 'Disable horizontal mirror' : 'Enable horizontal mirror'} theme={ui}>
                          <Pressable
                            accessibilityLabel={mirrorX ? 'Disable horizontal mirror' : 'Enable horizontal mirror'}
                            onPress={() => setMirrorX((current) => !current)}
                            style={({ pressed }) => [
                              styles.toolSettingButton,
                              mirrorX && styles.toolSettingButtonActive,
                              pressed && styles.sizeButtonPressed,
                            ]}
                          >
                            <MaterialCommunityIcons
                              color={mirrorX ? ui.border : ui.text}
                              name="reflect-horizontal"
                              size={STAGE_HEADER_ICON_SIZE}
                            />
                          </Pressable>
                        </Tooltip>
                        <Tooltip label={mirrorY ? 'Disable vertical mirror' : 'Enable vertical mirror'} theme={ui}>
                          <Pressable
                            accessibilityLabel={mirrorY ? 'Disable vertical mirror' : 'Enable vertical mirror'}
                            onPress={() => setMirrorY((current) => !current)}
                            style={({ pressed }) => [
                              styles.toolSettingButton,
                              mirrorY && styles.toolSettingButtonActive,
                              pressed && styles.sizeButtonPressed,
                            ]}
                          >
                            <MaterialCommunityIcons
                              color={mirrorY ? ui.border : ui.text}
                              name="reflect-vertical"
                              size={STAGE_HEADER_ICON_SIZE}
                            />
                          </Pressable>
                        </Tooltip>
                        {showsPixelPerfectControl ? (
                          <Tooltip
                            label={pixelPerfect ? 'Disable pixel-perfect path' : 'Enable pixel-perfect path'}
                            theme={ui}
                          >
                            <Pressable
                              accessibilityLabel={pixelPerfect ? 'Disable pixel-perfect path' : 'Enable pixel-perfect path'}
                              onPress={() => setPixelPerfect((current) => !current)}
                              style={({ pressed }) => [
                                styles.toolSettingButton,
                                pixelPerfect && styles.toolSettingButtonActive,
                                pressed && styles.sizeButtonPressed,
                              ]}
                            >
                              <MaterialCommunityIcons
                                color={pixelPerfect ? ui.border : ui.text}
                                name="vector-polyline"
                                size={STAGE_HEADER_ICON_SIZE}
                              />
                            </Pressable>
                          </Tooltip>
                        ) : null}
                      </View>

                      {showsSelectionActions ? (
                        <View style={styles.stageToolGroup}>
                          <View style={styles.stageToolBadge}>
                            <MaterialCommunityIcons
                              color={ui.textMuted}
                              name="select-drag"
                              size={STAGE_HEADER_ICON_SIZE}
                            />
                          </View>
                          {selection ? (
                            <>
                              <Tooltip label="Copy selection" shortcut="Cmd/Ctrl+C" theme={ui}>
                                <Pressable
                                  accessibilityLabel="Copy selection"
                                  onPress={copySelectionToClipboard}
                                  style={styles.toolSettingButton}
                                >
                                  <MaterialCommunityIcons
                                    color={ui.text}
                                    name="content-copy"
                                    size={STAGE_HEADER_ICON_SIZE}
                                  />
                                </Pressable>
                              </Tooltip>
                              <Tooltip label="Cut selection" shortcut="Cmd/Ctrl+X" theme={ui}>
                                <Pressable
                                  accessibilityLabel="Cut selection"
                                  onPress={cutSelectionToClipboard}
                                  style={styles.toolSettingButton}
                                >
                                  <MaterialCommunityIcons
                                    color={ui.text}
                                    name="content-cut"
                                    size={STAGE_HEADER_ICON_SIZE}
                                  />
                                </Pressable>
                              </Tooltip>
                              <Tooltip label="Flip selection horizontally" theme={ui}>
                                <Pressable
                                  accessibilityLabel="Flip selection horizontally"
                                  onPress={() => flipActiveSelection('horizontal')}
                                  style={styles.toolSettingButton}
                                >
                                  <MaterialCommunityIcons
                                    color={ui.text}
                                    name="flip-horizontal"
                                    size={STAGE_HEADER_ICON_SIZE}
                                  />
                                </Pressable>
                              </Tooltip>
                              <Tooltip label="Flip selection vertically" theme={ui}>
                                <Pressable
                                  accessibilityLabel="Flip selection vertically"
                                  onPress={() => flipActiveSelection('vertical')}
                                  style={styles.toolSettingButton}
                                >
                                  <MaterialCommunityIcons
                                    color={ui.text}
                                    name="flip-vertical"
                                    size={STAGE_HEADER_ICON_SIZE}
                                  />
                                </Pressable>
                              </Tooltip>
                              <Tooltip label="Clear selected pixels" shortcut="Delete" theme={ui}>
                                <Pressable
                                  accessibilityLabel="Clear selected pixels"
                                  onPress={clearSelectedPixels}
                                  style={styles.toolSettingButton}
                                >
                                  <MaterialCommunityIcons
                                    color={ui.text}
                                    name="eraser"
                                    size={STAGE_HEADER_ICON_SIZE}
                                  />
                                </Pressable>
                              </Tooltip>
                              <Tooltip label="Clear selection" shortcut="Escape" theme={ui}>
                                <Pressable
                                  accessibilityLabel="Clear selection"
                                  onPress={clearSelectionState}
                                  style={styles.toolSettingButton}
                                >
                                  <MaterialCommunityIcons
                                    color={ui.text}
                                    name="selection-remove"
                                    size={STAGE_HEADER_ICON_SIZE}
                                  />
                                </Pressable>
                              </Tooltip>
                            </>
                          ) : null}

                          {canPasteSelection ? (
                            <Tooltip label="Paste selection" shortcut="Cmd/Ctrl+V" theme={ui}>
                              <Pressable
                                accessibilityLabel="Paste selection"
                                onPress={pasteSelectionFromClipboard}
                                style={styles.toolSettingButton}
                              >
                                <MaterialCommunityIcons
                                  color={ui.text}
                                  name="content-paste"
                                  size={STAGE_HEADER_ICON_SIZE}
                                />
                              </Pressable>
                            </Tooltip>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  </ScrollView>
                  <View
                    collapsable={false}
                    onLayout={(event) =>
                      handleStageViewportLayout(
                        event.nativeEvent.layout.width,
                        event.nativeEvent.layout.height,
                      )
                    }
                    onMoveShouldSetResponderCapture={(event) => shouldCaptureStageGesture(event.nativeEvent as StageNativeEvent)}
                    onResponderGrant={handleStageGestureGrant}
                    onResponderMove={handleStageGestureMove}
                    onResponderRelease={handleStageGestureEnd}
                    onResponderTerminate={handleStageGestureEnd}
                    onStartShouldSetResponderCapture={(event) => shouldCaptureStageGesture(event.nativeEvent as StageNativeEvent)}
                    ref={stageViewportRef}
                    style={[styles.stageViewport, { minHeight: stageSize }]}
                  >
                    <View
                      ref={stageCanvasWrapRef}
                      style={[
                        styles.stageCanvasWrap,
                        !isWeb && {
                          transformOrigin: 'center',
                          transform: [
                            { translateX: viewportOffset.x - (gridSize * pixelSize + 2) / 2 },
                            { translateY: viewportOffset.y - (gridSize * pixelSize + 2) / 2 },
                            { rotate: `${rotation}deg` },
                          ],
                        },
                      ]}
                    >
                      <PixelCanvas
                        canvasHandleRef={stageCanvasHandleRef}
                        canvasRef={canvasRef}
                        gridSize={gridSize}
                        onHoverLeave={clearCanvasHover}
                        onHoverMove={handleCanvasHover}
                        pixelSize={pixelSize}
                        pixels={compositePixels}
                        resolveInteractionPoint={resolveCanvasInteractionPoint}
                        showCheckerboard={showCheckerboard}
                        showGrid={showGrid}
                        theme={ui}
                        cursor={canvasCursor}
                        underlays={onionUnderlays}
                        onTouchEnd={handleCanvasEnd}
                        onTouchMove={
                          effectiveTool === 'move' || tool === 'fill' ? undefined : handleCanvasMove
                        }
                        onTouchStart={effectiveTool === 'move' ? undefined : handleCanvasStart}
                      />
                      {toolPreviewSelection ? (
                        <View
                          pointerEvents="none"
                          style={[
                            {
                              left: toolPreviewSelection.x * pixelSize + 1,
                              top: toolPreviewSelection.y * pixelSize + 1,
                              width: toolPreviewSelection.width * pixelSize,
                              height: toolPreviewSelection.height * pixelSize,
                            },
                            styles.selectionBoundsWrap,
                          ]}
                        >
                          {toolPreviewMaskCells}
                          <View
                            style={[
                              styles.toolPreviewBounds,
                              tool === 'fill' && styles.toolPreviewBoundsFill,
                            ]}
                          />
                        </View>
                      ) : null}
                      {activeSelection ? (
                        <View
                          pointerEvents="none"
                          style={[
                            {
                              left: activeSelection.x * pixelSize + 1,
                              top: activeSelection.y * pixelSize + 1,
                              width: activeSelection.width * pixelSize,
                              height: activeSelection.height * pixelSize,
                            },
                            styles.selectionBoundsWrap,
                          ]}
                        >
                          {selectionMaskCells}
                          <View
                            style={[
                              styles.selectionBounds,
                              selectionOutlinePhase && styles.selectionBoundsPhaseAlt,
                              selectionPreview && styles.selectionBoundsPreview,
                            ]}
                          />
                          <View
                            style={[
                              styles.selectionBoundsInverse,
                              selectionOutlinePhase && styles.selectionBoundsInversePhaseAlt,
                              selectionPreview && styles.selectionBoundsInversePreview,
                            ]}
                          />
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>
                <View style={styles.bottomDock}>
                  <View style={[styles.dockCard, styles.timelineDock]}>
                    <View style={styles.timelineHeader}>
                      <View style={styles.previewBadge}>
                        <MaterialCommunityIcons color={ui.textMuted} name="filmstrip-box-multiple" size={14} />
                      </View>
                      <View style={styles.floatingDockActions}>
                        <Tooltip label={onionSkin ? 'Hide onion skin' : 'Show onion skin'} theme={ui}>
                          <Pressable
                            accessibilityLabel={onionSkin ? 'Hide onion skin' : 'Show onion skin'}
                            onPress={() => setOnionSkin((current) => !current)}
                            style={[
                              styles.miniActionButton,
                              onionSkin && styles.toolSettingButtonActive,
                            ]}
                          >
                            <MaterialCommunityIcons
                              color={onionSkin ? ui.border : ui.text}
                              name="layers-triple-outline"
                              size={16}
                            />
                          </Pressable>
                        </Tooltip>
                        <Tooltip label="Reduce onion skin intensity" theme={ui}>
                          <Pressable
                            accessibilityLabel="Reduce onion skin intensity"
                            onPress={() => nudgeOnionSkinIntensity('down')}
                            style={styles.miniActionButton}
                          >
                            <MaterialCommunityIcons color={ui.text} name="minus" size={16} />
                          </Pressable>
                        </Tooltip>
                        <View style={styles.miniMetaBadge}>
                          <Text style={styles.miniMetaText}>{`O${onionSkinIntensity}`}</Text>
                        </View>
                        <Tooltip label="Increase onion skin intensity" theme={ui}>
                          <Pressable
                            accessibilityLabel="Increase onion skin intensity"
                            onPress={() => nudgeOnionSkinIntensity('up')}
                            style={styles.miniActionButton}
                          >
                            <MaterialCommunityIcons color={ui.text} name="plus" size={16} />
                          </Pressable>
                        </Tooltip>
                        <Tooltip
                          label={
                            playbackRangeMode === 'marked'
                              ? 'Loop all frames'
                              : 'Loop marked frame range'
                          }
                          theme={ui}
                        >
                          <Pressable
                            accessibilityLabel={
                              playbackRangeMode === 'marked'
                                ? 'Loop all frames'
                                : 'Loop marked frame range'
                            }
                            onPress={togglePlaybackRangeMode}
                            style={[
                              styles.miniActionButton,
                              playbackRangeMode === 'marked' && styles.toolSettingButtonActive,
                            ]}
                          >
                            <MaterialCommunityIcons
                              color={playbackRangeMode === 'marked' ? ui.border : ui.text}
                              name="repeat"
                              size={16}
                            />
                          </Pressable>
                        </Tooltip>
                        <Tooltip label="Mark loop start at active frame" theme={ui}>
                          <Pressable
                            accessibilityLabel="Mark loop start at active frame"
                            onPress={() => markPlaybackRangeBoundary('start')}
                            style={[
                              styles.miniActionButton,
                              activeFrame.id === playbackRangeIds.startFrameId &&
                                playbackRangeMode === 'marked' &&
                                styles.toolSettingButtonActive,
                            ]}
                          >
                            <MaterialCommunityIcons
                              color={
                                activeFrame.id === playbackRangeIds.startFrameId &&
                                playbackRangeMode === 'marked'
                                  ? ui.border
                                  : ui.text
                              }
                              name="page-first"
                              size={16}
                            />
                          </Pressable>
                        </Tooltip>
                        <Tooltip label="Mark loop end at active frame" theme={ui}>
                          <Pressable
                            accessibilityLabel="Mark loop end at active frame"
                            onPress={() => markPlaybackRangeBoundary('end')}
                            style={[
                              styles.miniActionButton,
                              activeFrame.id === playbackRangeIds.endFrameId &&
                                playbackRangeMode === 'marked' &&
                                styles.toolSettingButtonActive,
                            ]}
                          >
                            <MaterialCommunityIcons
                              color={
                                activeFrame.id === playbackRangeIds.endFrameId &&
                                playbackRangeMode === 'marked'
                                  ? ui.border
                                  : ui.text
                              }
                              name="page-last"
                              size={16}
                            />
                          </Pressable>
                        </Tooltip>
                        <View style={styles.miniMetaBadge}>
                          <Text style={styles.miniMetaText}>{playbackRangeLabel}</Text>
                        </View>
                        <Tooltip label="Move frame backward" theme={ui}>
                          <Pressable
                            accessibilityLabel="Move frame backward"
                            onPress={() => moveFrame('backward')}
                            style={styles.miniActionButton}
                          >
                            <MaterialCommunityIcons color={ui.text} name="arrow-left" size={16} />
                          </Pressable>
                        </Tooltip>
                        <Tooltip label="Move frame forward" theme={ui}>
                          <Pressable
                            accessibilityLabel="Move frame forward"
                            onPress={() => moveFrame('forward')}
                            style={styles.miniActionButton}
                          >
                            <MaterialCommunityIcons color={ui.text} name="arrow-right" size={16} />
                          </Pressable>
                        </Tooltip>
                        <Tooltip label="Duplicate frame" theme={ui}>
                          <Pressable
                            accessibilityLabel="Duplicate frame"
                            onPress={duplicateActiveFrame}
                            style={styles.miniActionButton}
                          >
                            <MaterialCommunityIcons color={ui.text} name="content-duplicate" size={16} />
                          </Pressable>
                        </Tooltip>
                        <Tooltip label="Add frame" theme={ui}>
                          <Pressable
                            accessibilityLabel="Add frame"
                            onPress={addFrame}
                            style={styles.miniActionButton}
                          >
                            <MaterialCommunityIcons color={ui.text} name="image-plus" size={16} />
                          </Pressable>
                        </Tooltip>
                        <Tooltip label="Delete active frame" theme={ui}>
                          <Pressable
                            accessibilityLabel="Delete active frame"
                            onPress={deleteActiveFrame}
                            style={[
                              styles.miniActionButton,
                              !canDeleteFrame && styles.actionButtonDisabled,
                            ]}
                          >
                            <MaterialCommunityIcons color={ui.text} name="delete-outline" size={16} />
                          </Pressable>
                        </Tooltip>
                      </View>
                    </View>

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.timelineGrid}
                    >
                      <View>
                        <View style={styles.timelineGridRow}>
                          <View
                            style={[
                              styles.timelineGridCorner,
                              { width: timelineLayerLabelWidth },
                            ]}
                          >
                            <MaterialCommunityIcons
                              color={ui.textMuted}
                              name="layers-outline"
                              size={12}
                            />
                          </View>
                          {frames.map((frame, index) => {
                            const isSelected = frame.id === activeFrameId;
                            const isLoopStart =
                              playbackRangeMode === 'marked' && frame.id === playbackRangeIds.startFrameId;
                            const isLoopEnd =
                              playbackRangeMode === 'marked' && frame.id === playbackRangeIds.endFrameId;
                            const framePanResponder = PanResponder.create({
                              onMoveShouldSetPanResponder: (_, gestureState) =>
                                Math.abs(gestureState.dx) > 2 || Math.abs(gestureState.dy) > 2,
                              onMoveShouldSetPanResponderCapture: (_, gestureState) =>
                                Math.abs(gestureState.dx) > 2 || Math.abs(gestureState.dy) > 2,
                              onPanResponderGrant: () => {
                                setDraggingFrameId(frame.id);
                                setDraggingFrameOffset(0);
                              },
                              onPanResponderMove: (_, gestureState) => {
                                setDraggingFrameOffset(gestureState.dx);
                              },
                              onPanResponderRelease: (_, gestureState) => {
                                const nextIndex = Math.max(
                                  0,
                                  Math.min(
                                    frames.length - 1,
                                    index + Math.round(gestureState.dx / timelineFrameCellWidth),
                                  ),
                                );

                                setDraggingFrameId(null);
                                setDraggingFrameOffset(0);

                                if (nextIndex !== index) {
                                  moveFrameToIndex(frame.id, nextIndex);
                                }
                              },
                              onPanResponderTerminate: () => {
                                setDraggingFrameId(null);
                                setDraggingFrameOffset(0);
                              },
                              onPanResponderTerminationRequest: () => false,
                              onStartShouldSetPanResponder: () => true,
                              onStartShouldSetPanResponderCapture: () => true,
                            });

                            return (
                              <Pressable
                                key={frame.id}
                                onPress={() => selectFrame(frame.id)}
                                style={({ pressed }) => [
                                  styles.timelineFrameHeaderCell,
                                  { width: timelineFrameCellWidth },
                                  isSelected && styles.timelineFrameHeaderCellActive,
                                  pressed && styles.sizeButtonPressed,
                                  draggingFrameId === frame.id && {
                                    transform: [{ translateX: draggingFrameOffset }],
                                    zIndex: 30,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.timelineFrameHeaderText,
                                    isSelected && styles.timelineFrameHeaderTextActive,
                                  ]}
                                >
                                  {String(index + 1).padStart(2, '0')}
                                </Text>
                                <View style={styles.timelineFrameHeaderMeta}>
                                  {isLoopStart ? (
                                    <MaterialCommunityIcons
                                      color={isSelected ? ui.activeMeta : ui.textMuted}
                                      name="page-first"
                                      size={10}
                                    />
                                  ) : null}
                                  {isLoopEnd ? (
                                    <MaterialCommunityIcons
                                      color={isSelected ? ui.activeMeta : ui.textMuted}
                                      name="page-last"
                                      size={10}
                                    />
                                  ) : null}
                                  <Text
                                    style={[
                                      styles.timelineFrameHeaderDuration,
                                      isSelected && styles.timelineFrameHeaderDurationActive,
                                    ]}
                                  >
                                    {`x${sanitizeFrameDurationUnits(frame.durationUnits)}`}
                                  </Text>
                                </View>
                                <View
                                  {...framePanResponder.panHandlers}
                                  style={styles.timelineFrameHeaderHandle}
                                >
                                  <MaterialCommunityIcons
                                    color={isSelected ? ui.activeMeta : ui.textMuted}
                                    name="drag-horizontal-variant"
                                    size={11}
                                  />
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>

                        {timelineRows.map((row) => (
                          <View key={row.id} style={styles.timelineGridRow}>
                            <Pressable
                              accessibilityLabel={`Select ${row.name}`}
                              onPress={() => selectLayer(row.id)}
                              style={({ pressed }) => [
                                styles.timelineLayerCell,
                                { width: timelineLayerLabelWidth },
                                activeLayerId === row.id && styles.timelineLayerCellActive,
                                !row.visible && styles.timelineLayerCellMuted,
                                pressed && styles.sizeButtonPressed,
                              ]}
                            >
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.timelineLayerText,
                                  activeLayerId === row.id && styles.timelineLayerTextActive,
                                ]}
                              >
                                {row.name.replace(/^Layer\s+/i, 'L')}
                              </Text>
                              <MaterialCommunityIcons
                                color={row.visible ? ui.textMuted : ui.textDim}
                                name={row.visible ? 'eye-outline' : 'eye-off-outline'}
                                size={11}
                              />
                            </Pressable>
                            {row.frameLayers.map((frameLayer, frameIndex) => {
                              const frame = frames[frameIndex];
                              const isActiveCell =
                                frame?.id === activeFrameId && frameLayer?.id === activeLayerId;
                              const isFrameActive = frame?.id === activeFrameId;
                              const isLayerActive = frameLayer?.id === activeLayerId;

                              return (
                                <Pressable
                                  key={`${row.id}-${frame?.id ?? frameIndex}`}
                                  accessibilityLabel={`Select ${row.name} in frame ${frameIndex + 1}`}
                                  onPress={() =>
                                    frame && frameLayer ? selectFrameLayer(frame.id, frameLayer.id) : undefined
                                  }
                                  style={({ pressed }) => [
                                    styles.timelineGridCell,
                                    { width: timelineFrameCellWidth },
                                    isFrameActive && styles.timelineGridCellFrameActive,
                                    isLayerActive && styles.timelineGridCellLayerActive,
                                    isActiveCell && styles.timelineGridCellActive,
                                    !row.visible && styles.timelineGridCellMuted,
                                    pressed && styles.sizeButtonPressed,
                                  ]}
                                >
                                  <View style={styles.timelineGridPreview}>
                                    <PixelCanvas
                                      framed={false}
                                      gridSize={gridSize}
                                      pixelSize={framePreviewPixelSize}
                                      pixels={frameLayer?.pixels ?? blankPixels}
                                      showCheckerboard={false}
                                      theme={ui}
                                    />
                                  </View>
                                </Pressable>
                              );
                            })}
                          </View>
                        ))}
                      </View>
                    </ScrollView>
                  </View>
                </View>
                <View pointerEvents="box-none" style={styles.floatingDockLayer}>
                  <View
                    onLayout={(event) =>
                      handleFloatingDockLayout(
                        'palette',
                        event.nativeEvent.layout.width,
                        event.nativeEvent.layout.height,
                      )
                    }
                    style={[
                      styles.dockCard,
                      styles.paletteDock,
                      styles.floatingDockCard,
                      {
                        left: floatingDockPositions.palette.x,
                        top: floatingDockPositions.palette.y,
                        width: paletteDockWidth,
                      },
                    ]}
                  >
                    <View style={styles.paletteHeader}>
                      <View style={styles.previewBadge}>
                        <MaterialCommunityIcons color={ui.textMuted} name="palette-outline" size={14} />
                      </View>
                      <View style={styles.floatingDockActions}>
                        <View style={styles.activeColorReadout}>
                          <View style={[styles.activeColorSwatch, { backgroundColor: selectedColor }]} />
                        </View>
                        <Tooltip label="Drag color panel" theme={ui}>
                          <View
                            collapsable={false}
                            accessibilityLabel="Drag color panel"
                            {...paletteDockPanResponderRef.current.panHandlers}
                            style={styles.dockDragHandle}
                          >
                            <MaterialCommunityIcons
                              color={ui.textMuted}
                              name="drag-horizontal-variant"
                              size={16}
                            />
                          </View>
                        </Tooltip>
                      </View>
                    </View>

                    <View style={styles.paletteRow}>
                      {PIXEL_PALETTE.map((color) => (
                        <PaletteSwatch
                          key={color}
                          color={color}
                          selected={selectedColor === color}
                          theme={ui}
                          onPress={() => pickColor(color)}
                        />
                      ))}
                    </View>
                  </View>
                </View>
              </View>

              <View
                style={[
                  styles.inspectorRail,
                  isMedium && styles.inspectorRailWide,
                  isSmall && styles.compactRailRow,
                ]}
              >
                <View style={[styles.dockCard, isSmall && styles.compactLayersDock]}>
                  <View style={styles.inlineActionRow}>
                    <Tooltip label="Add layer" theme={ui}>
                      <Pressable
                        accessibilityLabel="Add layer"
                        onPress={addLayer}
                        style={styles.miniActionButton}
                      >
                        <MaterialCommunityIcons color={ui.text} name="layers-plus" size={16} />
                      </Pressable>
                    </Tooltip>
                    <Tooltip label="Clear active layer" theme={ui}>
                      <Pressable
                        accessibilityLabel="Clear active layer"
                        onPress={clearActiveLayer}
                        style={({ pressed }) => [
                          styles.miniActionButton,
                          styles.miniWarningButton,
                          (!activeLayerPaintedCount || activeLayerLocked) && styles.actionButtonDisabled,
                          pressed && activeLayerPaintedCount > 0 && !activeLayerLocked && styles.sizeButtonPressed,
                        ]}
                      >
                        <MaterialCommunityIcons color={ui.text} name="broom" size={16} />
                      </Pressable>
                    </Tooltip>
                  </View>

                  <View style={styles.layerList}>
                    {activeFrame.layers.map((layer, index) => (
                      <LayerRow
                        key={layer.id}
                        index={index}
                        layer={layer}
                        onChangeOpacity={(nextOpacity) => setLayerOpacity(layer.id, nextOpacity)}
                        selected={layer.id === activeLayerId}
                        theme={ui}
                        total={activeFrame.layers.length}
                        onDelete={canDeleteLayer ? () => deleteLayer(layer.id) : undefined}
                        onDuplicate={() => duplicateLayer(layer.id)}
                        onMove={moveLayer}
                        onSelect={() => selectLayer(layer.id)}
                        onToggleLocked={() => toggleLayerLocked(layer.id)}
                        onToggleVisible={() => toggleLayerVisible(layer.id)}
                      />
                    ))}
                  </View>
                </View>

                <View style={[styles.dockCard, isSmall && styles.compactPreviewDock]}>
                  <View style={styles.previewHeader}>
                    <View style={styles.previewBadge}>
                      <MaterialCommunityIcons color={ui.textMuted} name="image-outline" size={14} />
                    </View>
                    <View style={styles.activeColorReadout}>
                      <View style={[styles.activeColorSwatch, { backgroundColor: selectedColor }]} />
                    </View>
                  </View>

                  <View style={styles.previewStage}>
                    <PixelCanvas
                      gridSize={gridSize}
                      pixelSize={previewPixelSize}
                      pixels={previewFramePixels}
                      theme={ui}
                    />
                  </View>

                  <View style={styles.previewPlaybackRow}>
                    <Tooltip label={isPlaying ? 'Pause preview' : 'Play preview'} theme={ui}>
                      <Pressable
                        accessibilityLabel={isPlaying ? 'Pause preview' : 'Play preview'}
                        onPress={togglePlayback}
                        style={[
                          styles.miniActionButton,
                          isPlaying && styles.toolSettingButtonActive,
                        ]}
                      >
                        <MaterialCommunityIcons
                          color={isPlaying ? ui.border : ui.text}
                          name={isPlaying ? 'pause' : 'play'}
                          size={16}
                        />
                      </Pressable>
                    </Tooltip>
                    <Tooltip label="Decrease playback FPS" theme={ui}>
                      <Pressable
                        accessibilityLabel="Decrease playback FPS"
                        onPress={() => nudgeFps('down')}
                        style={styles.miniActionButton}
                      >
                        <MaterialCommunityIcons color={ui.text} name="minus" size={16} />
                      </Pressable>
                    </Tooltip>
                    <View style={styles.previewFpsBadge}>
                      <Text style={styles.previewFpsValue}>{fps} fps</Text>
                    </View>
                    <Tooltip label="Increase playback FPS" theme={ui}>
                      <Pressable
                        accessibilityLabel="Increase playback FPS"
                        onPress={() => nudgeFps('up')}
                        style={styles.miniActionButton}
                      >
                        <MaterialCommunityIcons color={ui.text} name="plus" size={16} />
                      </Pressable>
                    </Tooltip>
                    <Tooltip label="Shorter active frame duration" theme={ui}>
                      <Pressable
                        accessibilityLabel="Shorter active frame duration"
                        onPress={() => nudgeActiveFrameDuration('down')}
                        style={styles.miniActionButton}
                      >
                        <MaterialCommunityIcons color={ui.text} name="minus" size={16} />
                      </Pressable>
                    </Tooltip>
                    <View style={styles.previewFpsBadge}>
                      <Text style={styles.previewFpsValue}>{`x${activeFrameDurationUnits}`}</Text>
                    </View>
                    <Tooltip label="Longer active frame duration" theme={ui}>
                      <Pressable
                        accessibilityLabel="Longer active frame duration"
                        onPress={() => nudgeActiveFrameDuration('up')}
                        style={styles.miniActionButton}
                      >
                        <MaterialCommunityIcons color={ui.text} name="plus" size={16} />
                      </Pressable>
                    </Tooltip>
                    <View style={styles.previewFpsBadge}>
                      <Text style={styles.previewFpsValue}>{`${activeFrameDurationMs} ms`}</Text>
                    </View>
                  </View>
                </View>
              </View>
            </View>
          </View>
        </View>
      </SafeAreaView>
    </GestureHandlerRootView>
  );
}

function createStyles(ui: AppTheme) {
  return StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ui.background,
  },
  safeArea: {
    flex: 1,
    overflow: 'hidden',
  },
  backgroundWrap: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  backgroundPlane: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: ui.background,
  },
  backgroundGlowTop: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    height: 148,
    backgroundColor: ui.backgroundTop,
    opacity: 0.56,
  },
  backgroundGlowBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 110,
    backgroundColor: ui.backgroundBottom,
    opacity: 0.58,
  },
  page: {
    flex: 1,
    alignItems: 'center',
    overflow: 'hidden',
  },
  workspaceShell: {
    flex: 1,
    width: '100%',
    gap: 8,
    padding: 8,
    minHeight: 0,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: ui.border,
    backgroundColor: ui.workspace,
  },
  topBar: {
    gap: 6,
    padding: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.border,
    backgroundColor: ui.panel,
  },
  topBarWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandBlock: {
    gap: 2,
    flexShrink: 1,
  },
  brandEyebrow: {
    color: ui.goldSoft,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  brandTitle: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '700',
  },
  brandHint: {
    maxWidth: 420,
    color: ui.textMuted,
    fontFamily: RETRO_FONT,
    fontSize: 11,
    lineHeight: 14,
  },
  topStatStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    alignItems: 'center',
  },
  statBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 7,
    paddingVertical: 6,
    borderRadius: 4,
    backgroundColor: ui.panelRaised,
    borderWidth: 1,
    borderColor: ui.borderSoft,
  },
  noticeBadge: {
    maxWidth: 190,
  },
  noticeBadgeSuccess: {
    backgroundColor: ui.gold,
    borderColor: ui.goldSoft,
  },
  noticeBadgeDanger: {
    backgroundColor: ui.danger,
  },
  noticeBadgeTextSuccess: {
    color: ui.border,
  },
  statLabel: {
    color: ui.textDim,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  statValue: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 12,
    fontWeight: '700',
  },
  topActionStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    alignItems: 'center',
  },
  actionButton: {
    width: 36,
    height: 36,
    borderRadius: 4,
    backgroundColor: ui.panelRaised,
    borderWidth: 1,
    borderColor: ui.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonDisabled: {
    opacity: 0.4,
  },
  actionButtonPressed: {
    transform: [{ translateY: 1 }],
  },
  actionButtonText: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
  },
  primaryActionButton: {
    backgroundColor: ui.gold,
  },
  primaryActionButtonPressed: {
    backgroundColor: ui.goldPressed,
  },
  primaryActionText: {
    color: ui.border,
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
  },
  workspaceBody: {
    flex: 1,
    gap: 8,
    minHeight: 0,
  },
  workspaceBodyWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  utilityRail: {
    gap: 6,
    minHeight: 0,
  },
  utilityRailWide: {
    width: 172,
    flexShrink: 0,
  },
  compactRailRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  compactHalfDock: {
    flex: 1,
    minWidth: 0,
  },
  canvasColumn: {
    flex: 1,
    gap: 8,
    minHeight: 0,
    position: 'relative',
  },
  inspectorRail: {
    gap: 6,
    minHeight: 0,
  },
  inspectorRailWide: {
    width: 280,
    flexShrink: 0,
  },
  compactLayersDock: {
    flex: 1,
    minWidth: 0,
  },
  compactPreviewDock: {
    width: 156,
    flexShrink: 0,
  },
  dockCard: {
    gap: 6,
    padding: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.border,
    backgroundColor: ui.panel,
  },
  utilityRailDock: {
    gap: 5,
    padding: 6,
  },
  compactDockHeader: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  dockHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  dockHeaderText: {
    flex: 1,
    gap: 2,
    minWidth: 150,
  },
  dockEyebrow: {
    color: ui.goldSoft,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  dockTitle: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 15,
    fontWeight: '700',
  },
  dockCopy: {
    color: ui.textMuted,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    lineHeight: 13,
  },
  toolRail: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  toolSectionList: {
    gap: 5,
  },
  toolSection: {
    gap: 5,
  },
  toolSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  toolSectionBadge: {
    width: 20,
    height: 20,
    borderRadius: 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
  },
  toolRailWrap: {
    justifyContent: 'flex-start',
  },
  toolSettingButton: {
    width: 34,
    height: 34,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ui.panelRaised,
    borderWidth: 1,
    borderColor: ui.border,
  },
  toolSettingButtonActive: {
    backgroundColor: ui.gold,
    borderColor: ui.goldSoft,
  },
  toolSettingValue: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
  },
  toolSettingValueActive: {
    color: ui.border,
  },
  canvasHeaderCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.border,
    backgroundColor: ui.panel,
  },
  canvasEyebrow: {
    color: ui.goldSoft,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  canvasTitle: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 16,
    fontWeight: '700',
  },
  canvasHeaderMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaBadge: {
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  metaBadgeLabel: {
    color: ui.textMuted,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  stageCard: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
    minHeight: 0,
    borderRadius: 4,
    padding: 8,
    backgroundColor: ui.panelInset,
    borderWidth: 1,
    borderColor: ui.border,
  },
  stageHeaderScroll: {
    marginBottom: 8,
    flexGrow: 0,
  },
  stageHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: '100%',
    gap: 6,
    paddingRight: 4,
  },
  stageStatusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'nowrap',
    flexShrink: 0,
  },
  stageToolBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'nowrap',
    marginLeft: 'auto',
    justifyContent: 'flex-end',
    flexShrink: 0,
  },
  stageToolGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'nowrap',
    minHeight: 38,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panel,
  },
  stageToolBadge: {
    width: 20,
    height: 20,
    borderRadius: 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
  },
  stageStatusChip: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panel,
  },
  stageStatusText: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  stageStatusSwatch: {
    width: 14,
    height: 14,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: ui.border,
  },
  stageViewport: {
    flex: 1,
    minHeight: 0,
    alignSelf: 'stretch',
    overflow: 'hidden',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.workspace,
  },
  stageCanvasWrap: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  selectionBoundsWrap: {
    position: 'absolute',
  },
  selectionMaskCell: {
    position: 'absolute',
    backgroundColor: ui.name === 'dark' ? 'rgba(243, 203, 112, 0.16)' : 'rgba(190, 144, 38, 0.18)',
    borderWidth: 1,
    borderColor: ui.name === 'dark' ? 'rgba(243, 203, 112, 0.2)' : 'rgba(190, 144, 38, 0.26)',
  },
  selectionMaskCellPreview: {
    backgroundColor: ui.name === 'dark' ? 'rgba(123, 199, 255, 0.18)' : 'rgba(65, 128, 192, 0.16)',
    borderColor: ui.name === 'dark' ? 'rgba(123, 199, 255, 0.22)' : 'rgba(65, 128, 192, 0.22)',
  },
  toolPreviewCell: {
    position: 'absolute',
    backgroundColor: ui.name === 'dark' ? 'rgba(243, 203, 112, 0.18)' : 'rgba(190, 144, 38, 0.16)',
    borderWidth: 1,
    borderColor: ui.name === 'dark' ? 'rgba(243, 203, 112, 0.32)' : 'rgba(190, 144, 38, 0.28)',
  },
  toolPreviewCellFill: {
    backgroundColor: ui.name === 'dark' ? 'rgba(123, 199, 255, 0.2)' : 'rgba(65, 128, 192, 0.18)',
    borderColor: ui.name === 'dark' ? 'rgba(123, 199, 255, 0.34)' : 'rgba(65, 128, 192, 0.3)',
  },
  toolPreviewBounds: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: ui.goldSoft,
    backgroundColor: ui.name === 'dark' ? 'rgba(243, 203, 112, 0.06)' : 'rgba(190, 144, 38, 0.08)',
    borderStyle: 'dashed',
  },
  toolPreviewBoundsFill: {
    borderColor: ui.teal,
    backgroundColor: ui.name === 'dark' ? 'rgba(123, 199, 255, 0.06)' : 'rgba(65, 128, 192, 0.08)',
  },
  selectionBounds: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: ui.goldSoft,
    backgroundColor: ui.name === 'dark' ? 'rgba(243, 203, 112, 0.08)' : 'rgba(190, 144, 38, 0.12)',
    borderStyle: 'dashed',
  },
  selectionBoundsPhaseAlt: {
    opacity: 0.7,
  },
  selectionBoundsInverse: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: ui.border,
    borderStyle: 'dashed',
    opacity: 0.45,
  },
  selectionBoundsInversePhaseAlt: {
    opacity: 0.85,
  },
  selectionBoundsPreview: {
    backgroundColor: ui.name === 'dark' ? 'rgba(123, 199, 255, 0.08)' : 'rgba(65, 128, 192, 0.12)',
    borderColor: ui.teal,
  },
  selectionBoundsInversePreview: {
    borderColor: ui.text,
    opacity: 0.28,
  },
  inlineActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  miniActionButton: {
    width: 34,
    height: 34,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.border,
    backgroundColor: ui.panelRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniWarningButton: {
    backgroundColor: ui.danger,
  },
  miniActionLabel: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  separator: {
    height: 1,
    backgroundColor: ui.borderSoft,
  },
  subsectionLabel: {
    color: ui.textDim,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  frameRow: {
    gap: 4,
    alignItems: 'stretch',
    paddingRight: 4,
  },
  timelineGrid: {
    gap: 0,
    paddingRight: 4,
  },
  timelineGridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 0,
  },
  timelineGridCorner: {
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineFrameHeaderCell: {
    minHeight: 28,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
    paddingHorizontal: 5,
    paddingVertical: 3,
    gap: 2,
  },
  timelineFrameHeaderCellActive: {
    backgroundColor: ui.gold,
    borderColor: ui.goldSoft,
  },
  timelineFrameHeaderText: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  timelineFrameHeaderTextActive: {
    color: ui.border,
  },
  timelineFrameHeaderMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 10,
  },
  timelineFrameHeaderDuration: {
    color: ui.textMuted,
    fontFamily: RETRO_FONT,
    fontSize: 8,
    fontWeight: '700',
  },
  timelineFrameHeaderDurationActive: {
    color: ui.activeMeta,
  },
  timelineFrameHeaderHandle: {
    alignSelf: 'flex-end',
    width: 14,
    height: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineLayerCell: {
    minHeight: 38,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
    paddingHorizontal: 6,
    paddingVertical: 4,
    justifyContent: 'space-between',
  },
  timelineLayerCellActive: {
    backgroundColor: ui.panelRaised,
    borderColor: ui.teal,
  },
  timelineLayerCellMuted: {
    opacity: 0.58,
  },
  timelineLayerText: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 9,
    fontWeight: '700',
  },
  timelineLayerTextActive: {
    color: ui.teal,
  },
  timelineGridCell: {
    minHeight: 0,
    borderRadius: 0,
    borderWidth: 0,
    borderColor: 'transparent',
    backgroundColor: ui.canvas.checkerBase,
    padding: 0,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  timelineGridCellFrameActive: {
    borderWidth: 1,
    borderColor: ui.goldSoft,
  },
  timelineGridCellLayerActive: {
    borderWidth: 1,
    borderColor: ui.teal,
  },
  timelineGridCellActive: {
    borderWidth: 1,
    borderColor: ui.goldSoft,
  },
  timelineGridCellMuted: {
    opacity: 0.58,
  },
  timelineGridPreview: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  frameCard: {
    width: 78,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.border,
    backgroundColor: ui.panelInset,
    padding: 4,
    gap: 4,
  },
  frameCardActive: {
    backgroundColor: ui.gold,
    borderColor: ui.goldSoft,
  },
  frameCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  frameCardIndex: {
    color: ui.textMuted,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  frameCardIndexActive: {
    color: ui.border,
  },
  frameCardIndicator: {
    width: 8,
    height: 8,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.workspace,
  },
  frameCardIndicatorActive: {
    borderColor: ui.border,
    backgroundColor: ui.goldSoft,
  },
  frameCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  frameCardMetaCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flex: 1,
  },
  frameCardLabel: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
    flex: 1,
  },
  frameCardLabelActive: {
    color: ui.border,
  },
  frameCardMeta: {
    color: ui.textMuted,
    fontFamily: RETRO_FONT,
    fontSize: 9,
  },
  frameCardMetaActive: {
    color: ui.activeMeta,
  },
  frameCardHandle: {
    width: 20,
    height: 20,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  framePreviewWrap: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    backgroundColor: ui.name === 'dark' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.24)',
    borderWidth: 1,
    borderColor: ui.borderSoft,
  },
  layerList: {
    gap: 6,
  },
  paletteRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sizeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  sizeButton: {
    borderRadius: 4,
    minWidth: 52,
    paddingHorizontal: 0,
    paddingVertical: 7,
    backgroundColor: ui.panelRaised,
    borderWidth: 1,
    borderColor: ui.border,
    alignItems: 'center',
  },
  sizeButtonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sizeButtonActive: {
    backgroundColor: ui.gold,
    borderColor: ui.goldSoft,
  },
  sizeButtonPressed: {
    transform: [{ translateY: 1 }],
  },
  sizeButtonText: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
  },
  sizeButtonTextActive: {
    color: ui.border,
  },
  viewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  viewButton: {
    width: 36,
    height: 36,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ui.panelRaised,
    borderWidth: 1,
    borderColor: ui.border,
  },
  viewButtonPressed: {
    transform: [{ translateY: 1 }],
  },
  viewButtonText: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 18,
    fontWeight: '700',
  },
  zoomReadout: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  zoomBadge: {
    minWidth: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  toggleButton: {
    width: 36,
    height: 36,
    borderRadius: 4,
    backgroundColor: ui.panelRaised,
    borderWidth: 1,
    borderColor: ui.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleButtonActive: {
    backgroundColor: ui.teal,
  },
  toggleButtonText: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
  },
  toggleButtonTextActive: {
    color: ui.text,
  },
  activeColorReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: 28,
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
  },
  activeColorSwatch: {
    width: 16,
    height: 16,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: ui.border,
  },
  previewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  previewBadge: {
    width: 28,
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeColorHex: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  previewStage: {
    alignSelf: 'center',
    borderRadius: 4,
    padding: 6,
    backgroundColor: ui.panelInset,
    borderWidth: 1,
    borderColor: ui.border,
  },
  previewPlaybackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    flexWrap: 'wrap',
  },
  previewFpsBadge: {
    minWidth: 58,
    height: 34,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  previewFpsValue: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  timelineHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  paletteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  floatingDockLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  floatingDockCard: {
    position: 'absolute',
    zIndex: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 8,
  },
  floatingDockActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
  },
  miniMetaBadge: {
    minWidth: 36,
    height: 34,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  miniMetaText: {
    color: ui.text,
    fontFamily: RETRO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  dockDragHandle: {
    width: 34,
    height: 34,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: ui.borderSoft,
    backgroundColor: ui.panelInset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomDock: {
    minHeight: 0,
    gap: 6,
  },
  bottomDockWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  bottomDockPrimary: {
    flex: 1.45,
    minWidth: 0,
  },
  bottomDockSecondary: {
    flex: 1,
    minWidth: 0,
  },
  compactTimelineDock: {
    flex: 1.2,
  },
  compactPaletteDock: {
    flex: 0.95,
  },
  timelineDock: {
    minHeight: 0,
    gap: 4,
    padding: 6,
  },
  paletteDock: {
    minHeight: 92,
  },
  });
}

const APP_STYLES = {
  dark: createStyles(THEMES.dark),
  light: createStyles(THEMES.light),
} as const;
