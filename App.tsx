import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import { ImageFormat, useCanvasRef } from '@shopify/react-native-skia';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { LayerRow } from './src/components/LayerRow';
import { PaletteSwatch } from './src/components/PaletteSwatch';
import {
  PixelCanvas,
  type CanvasPoint,
  type PixelCanvasHandle,
} from './src/components/PixelCanvas';
import { ToolChip } from './src/components/ToolChip';
import {
  ART_SIZES,
  DEFAULT_GRID_SIZE,
  MAX_HISTORY,
  PIXEL_PALETTE,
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

const RETRO_FONT = Platform.select({
  ios: 'Courier New',
  android: 'monospace',
  default: 'monospace',
});

const ZOOM_MIN = 1;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.5;
const INITIAL_FRAME_ID = 'frame-1';
const INITIAL_LAYER_ID = 'layer-1';

type Cell = { x: number; y: number };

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

export default function App() {
  const { width, height } = useWindowDimensions();
  const [gridSize, setGridSize] = useState(DEFAULT_GRID_SIZE);
  const [frames, setFrames] = useState<PixelFrame[]>(() => createInitialFrames(DEFAULT_GRID_SIZE));
  const [activeFrameId, setActiveFrameId] = useState(INITIAL_FRAME_ID);
  const [activeLayerId, setActiveLayerId] = useState(INITIAL_LAYER_ID);
  const [selectedColor, setSelectedColor] = useState<string>(PIXEL_PALETTE[0]);
  const [tool, setTool] = useState<Tool>('brush');
  const [zoom, setZoom] = useState(1);
  const [showGrid, setShowGrid] = useState(true);
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const [isSharing, setIsSharing] = useState(false);

  const gridSizeRef = useRef(gridSize);
  const framesRef = useRef(frames);
  const activeFrameIdRef = useRef(activeFrameId);
  const activeLayerIdRef = useRef(activeLayerId);
  const pendingSnapshotRef = useRef<EditorSnapshot | null>(null);
  const snapshotFrameRef = useRef<number | null>(null);
  const strokeSnapshotRef = useRef<EditorSnapshot | null>(null);
  const strokeCommittedRef = useRef(false);
  const lastCellRef = useRef<Cell | null>(null);
  const idCounterRef = useRef(2);
  const stageCanvasHandleRef = useRef<PixelCanvasHandle | null>(null);
  const canvasRef = useCanvasRef();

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
    return () => {
      if (snapshotFrameRef.current !== null) {
        cancelAnimationFrame(snapshotFrameRef.current);
      }
    };
  }, []);

  const activeFrame = resolveFrame(frames, activeFrameId);
  const activeLayer = resolveLayer(activeFrame, activeLayerId);
  const compositePixels = mergeFrameLayers(activeFrame.layers, gridSize);
  const isMedium = width >= 760;
  const isWide = width >= 1120;
  const pagePadding = width < 420 ? 10 : width < 760 ? 12 : 18;
  const workspaceWidth = Math.min(width - pagePadding * 2, 1440);
  const stageWidthBudget = isWide
    ? workspaceWidth - 188 - 304 - 72
    : workspaceWidth - (isMedium ? 36 : 22);
  const stageHeightLimit = height * (isWide ? 0.58 : isMedium ? 0.44 : 0.36);
  const stageMaxSize = isWide ? 640 : isMedium ? 540 : width - pagePadding * 2 - 40;
  const stageMinSize = width < 420 ? 220 : 280;
  const stageSize = Math.max(
    stageMinSize,
    Math.min(stageWidthBudget, stageHeightLimit, stageMaxSize),
  );
  const fittedPixelSize = Math.max(10, Math.floor((stageSize - 28) / gridSize));
  const pixelSize = Math.max(8, Math.floor(fittedPixelSize * zoom));
  const previewPixelSize = Math.max(4, Math.floor((isWide ? 124 : 104) / gridSize));
  const framePreviewPixelSize = Math.max(2, Math.floor((isWide ? 60 : 52) / gridSize));
  const paintedCount = countPaintedPixels(compositePixels);
  const activeLayerPaintedCount = countPaintedPixels(activeLayer.pixels);
  const canUndo = undoStack.length > 0;
  const canRedo = redoStack.length > 0;
  const canShare = paintedCount > 0 && !isSharing;
  const canDeleteFrame = frames.length > 1;
  const canDeleteLayer = activeFrame.layers.length > 1;
  const editorHint =
    tool === 'move'
      ? 'Pan the stage while zoomed, then drop back into drawing.'
      : `Painting ${activeLayer.name} on ${activeFrame.name}. Drag layers to change stack order.`;
  const activeToolLabel = tool.toUpperCase();

  function createId(prefix: string) {
    idCounterRef.current += 1;
    return `${prefix}-${idCounterRef.current}`;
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

    if (!strokeCommittedRef.current && strokeSnapshotRef.current) {
      pushUndo(strokeSnapshotRef.current);
      strokeCommittedRef.current = true;
    }

    replaceSnapshot({
      ...currentSnapshot,
      frames: nextFrames,
    });
    return true;
  }

  function pointToCell(locationX: number, locationY: number) {
    const x = Math.floor(locationX / pixelSize);
    const y = Math.floor(locationY / pixelSize);

    if (x < 0 || y < 0 || x >= gridSizeRef.current || y >= gridSizeRef.current) {
      return null;
    }

    return { x, y };
  }

  function paintTowardsCell(nextCell: Cell) {
    const targetColor = tool === 'erase' ? null : selectedColor;
    const origin = lastCellRef.current ?? nextCell;

    mutateActiveLayer((draft) => {
      let localChange = false;

      for (const cell of supercoverLine(origin, nextCell)) {
        const index = cell.y * gridSizeRef.current + cell.x;

        if (draft[index] !== targetColor) {
          draft[index] = targetColor;
          localChange = true;
        }
      }

      return localChange;
    });

    lastCellRef.current = nextCell;
  }

  function handleCanvasStart(point: CanvasPoint) {
    if (tool === 'move') {
      return;
    }

    beginStroke();

    const cell = pointToCell(point.x, point.y);
    if (!cell) {
      endStroke();
      return;
    }

    if (tool === 'fill') {
      mutateActiveLayer((draft) =>
        floodFillPixels(draft, gridSizeRef.current, cell.x, cell.y, selectedColor),
      );
      endStroke();
      void Haptics.selectionAsync();
      return;
    }

    paintTowardsCell(cell);
  }

  function handleCanvasMove(point: CanvasPoint) {
    if (tool !== 'brush' && tool !== 'erase') {
      return;
    }

    const cell = pointToCell(point.x, point.y);
    if (!cell) {
      return;
    }

    paintTowardsCell(cell);
  }

  function handleCanvasEnd() {
    endStroke();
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
    pushUndo(currentSnapshot);
    setZoom(1);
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

    const nextLayer = nextFrame.layers.find((layer) => layer.id === currentSnapshot.activeLayerId);

    replaceSnapshot(
      {
        ...currentSnapshot,
        activeFrameId: frameId,
        activeLayerId: nextLayer?.id ?? nextFrame.layers[0]?.id ?? currentSnapshot.activeLayerId,
      },
      { immediate: true },
    );
    void Haptics.selectionAsync();
  }

  function addFrame() {
    const currentSnapshot = captureSnapshot();
    const frameId = createId('frame');
    const templateLayers =
      currentSnapshot.frames[0]?.layers.map((layer) => ({
        id: layer.id,
        name: layer.name,
        visible: layer.visible,
      })) ?? [];
    const nextFrameLayers = templateLayers.map((layer) =>
      createPixelLayer(layer.id, layer.name, currentSnapshot.gridSize, {
        visible: layer.visible,
      }),
    );
    const nextFrames = [
      ...currentSnapshot.frames,
      createPixelFrame(frameId, `Frame ${currentSnapshot.frames.length + 1}`, nextFrameLayers),
    ];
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
    void Haptics.selectionAsync();
  }

  function deleteActiveFrame() {
    if (!canDeleteFrame) {
      return;
    }

    const currentSnapshot = captureSnapshot();
    const frameIndex = currentSnapshot.frames.findIndex(
      (frame) => frame.id === currentSnapshot.activeFrameId,
    );
    const nextFrames = currentSnapshot.frames.filter(
      (frame) => frame.id !== currentSnapshot.activeFrameId,
    );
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
    void Haptics.selectionAsync();
  }

  function selectLayer(layerId: string) {
    replaceSnapshot(
      {
        ...readSnapshot(),
        activeLayerId: layerId,
      },
      { immediate: true },
    );
    void Haptics.selectionAsync();
  }

  function addLayer() {
    const currentSnapshot = captureSnapshot();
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

  function deleteLayer(layerId: string) {
    if (!canDeleteLayer) {
      return;
    }

    const currentSnapshot = captureSnapshot();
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

  function toggleLayerVisible(layerId: string) {
    const currentSnapshot = captureSnapshot();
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

  function moveLayer(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex) {
      return;
    }

    const currentSnapshot = captureSnapshot();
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
    setZoom((currentZoom) => {
      const nextZoom =
        direction === 'in'
          ? Math.min(ZOOM_MAX, currentZoom + ZOOM_STEP)
          : Math.max(ZOOM_MIN, currentZoom - ZOOM_STEP);

      return Number(nextZoom.toFixed(1));
    });
    void Haptics.selectionAsync();
  }

  function pickColor(nextColor: string) {
    setSelectedColor(nextColor);
    void Haptics.selectionAsync();
  }

  function pickTool(nextTool: Tool) {
    setTool(nextTool);
    void Haptics.selectionAsync();
  }

  async function shareArtwork() {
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

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea}>
        <View pointerEvents="none" style={styles.backgroundWrap}>
          <View style={styles.backgroundPlane} />
          <View style={styles.backgroundGlowTop} />
          <View style={styles.backgroundGlowBottom} />
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.page,
            { minHeight: height - pagePadding * 2, paddingHorizontal: pagePadding },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.workspaceShell, { maxWidth: workspaceWidth }]}>
            <View style={[styles.topBar, isMedium && styles.topBarWide]}>
              <View style={styles.brandBlock}>
                <Text style={styles.brandEyebrow}>Pixel Studio</Text>
                <Text style={styles.brandTitle}>Sprite Workspace</Text>
                <Text style={styles.brandHint}>{editorHint}</Text>
              </View>

              <View style={styles.topStatStrip}>
                <View style={styles.statBadge}>
                  <Text style={styles.statLabel}>Canvas</Text>
                  <Text style={styles.statValue}>
                    {gridSize} x {gridSize}
                  </Text>
                </View>
                <View style={styles.statBadge}>
                  <Text style={styles.statLabel}>Frame</Text>
                  <Text style={styles.statValue}>{activeFrame.name}</Text>
                </View>
                <View style={styles.statBadge}>
                  <Text style={styles.statLabel}>Layers</Text>
                  <Text style={styles.statValue}>{activeFrame.layers.length}</Text>
                </View>
                <View style={styles.statBadge}>
                  <Text style={styles.statLabel}>Painted</Text>
                  <Text style={styles.statValue}>{paintedCount}</Text>
                </View>
              </View>

              <View style={styles.topActionStrip}>
                <Pressable
                  onPress={handleUndo}
                  style={({ pressed }) => [
                    styles.actionButton,
                    !canUndo && styles.actionButtonDisabled,
                    pressed && canUndo && styles.actionButtonPressed,
                  ]}
                >
                  <Text style={styles.actionButtonText}>Undo</Text>
                </Pressable>
                <Pressable
                  onPress={handleRedo}
                  style={({ pressed }) => [
                    styles.actionButton,
                    !canRedo && styles.actionButtonDisabled,
                    pressed && canRedo && styles.actionButtonPressed,
                  ]}
                >
                  <Text style={styles.actionButtonText}>Redo</Text>
                </Pressable>
                <Pressable
                  onPress={shareArtwork}
                  style={({ pressed }) => [
                    styles.actionButton,
                    styles.primaryActionButton,
                    !canShare && styles.actionButtonDisabled,
                    pressed && canShare && styles.primaryActionButtonPressed,
                  ]}
                >
                  <Text style={styles.primaryActionText}>{isSharing ? 'Saving...' : 'Share PNG'}</Text>
                </Pressable>
              </View>
            </View>

            <View style={[styles.workspaceBody, isWide && styles.workspaceBodyWide]}>
              <View style={[styles.utilityRail, isWide && styles.utilityRailWide]}>
                <View style={styles.dockCard}>
                  <Text style={styles.dockEyebrow}>Tools</Text>
                  <Text style={styles.dockTitle}>Brush Deck</Text>
                  <Text style={styles.dockCopy}>
                    Switch modes quickly without leaving the canvas.
                  </Text>

                  <View style={[styles.toolRail, !isWide && styles.toolRailWrap]}>
                    <ToolChip
                      label="Brush"
                      selected={tool === 'brush'}
                      tone="ink"
                      onPress={() => pickTool('brush')}
                    />
                    <ToolChip
                      label="Erase"
                      selected={tool === 'erase'}
                      tone="sand"
                      onPress={() => pickTool('erase')}
                    />
                    <ToolChip
                      label="Fill"
                      selected={tool === 'fill'}
                      tone="coral"
                      onPress={() => pickTool('fill')}
                    />
                    <ToolChip
                      label="Move"
                      selected={tool === 'move'}
                      tone="teal"
                      onPress={() => pickTool('move')}
                    />
                  </View>
                </View>

                <View style={styles.dockCard}>
                  <Text style={styles.dockEyebrow}>Stage</Text>
                  <Text style={styles.dockTitle}>Viewport</Text>
                  <Text style={styles.dockCopy}>Zoom, pan, and resize the artboard.</Text>

                  <View style={styles.viewRow}>
                    <Pressable
                      onPress={() => changeZoom('out')}
                      style={({ pressed }) => [
                        styles.viewButton,
                        zoom <= ZOOM_MIN && styles.actionButtonDisabled,
                        pressed && zoom > ZOOM_MIN && styles.viewButtonPressed,
                      ]}
                    >
                      <Text style={styles.viewButtonText}>-</Text>
                    </Pressable>
                    <Text style={styles.zoomReadout}>{zoom.toFixed(1)}x</Text>
                    <Pressable
                      onPress={() => changeZoom('in')}
                      style={({ pressed }) => [
                        styles.viewButton,
                        zoom >= ZOOM_MAX && styles.actionButtonDisabled,
                        pressed && zoom < ZOOM_MAX && styles.viewButtonPressed,
                      ]}
                    >
                      <Text style={styles.viewButtonText}>+</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setShowGrid((current) => !current)}
                      style={({ pressed }) => [
                        styles.toggleButton,
                        showGrid && styles.toggleButtonActive,
                        pressed && styles.sizeButtonPressed,
                      ]}
                    >
                      <Text style={[styles.toggleButtonText, showGrid && styles.toggleButtonTextActive]}>
                        {showGrid ? 'Grid On' : 'Grid Off'}
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.separator} />

                  <Text style={styles.subsectionLabel}>Canvas Size</Text>
                  <View style={styles.sizeRow}>
                    {ART_SIZES.map((size) => (
                      <Pressable
                        key={size}
                        onPress={() => resizeCanvas(size)}
                        style={({ pressed }) => [
                          styles.sizeButton,
                          size === gridSize && styles.sizeButtonActive,
                          pressed && styles.sizeButtonPressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.sizeButtonText,
                            size === gridSize && styles.sizeButtonTextActive,
                          ]}
                        >
                          {size} x {size}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              </View>

              <View style={styles.canvasColumn}>
                <View style={styles.canvasHeaderCard}>
                  <View>
                    <Text style={styles.canvasEyebrow}>Active Surface</Text>
                    <Text style={styles.canvasTitle}>
                      {activeFrame.name} / {activeLayer.name}
                    </Text>
                  </View>

                  <View style={styles.canvasHeaderMeta}>
                    <View style={styles.metaBadge}>
                      <Text style={styles.metaBadgeLabel}>{activeToolLabel}</Text>
                    </View>
                    <View style={styles.metaBadge}>
                      <Text style={styles.metaBadgeLabel}>{zoom.toFixed(1)}x</Text>
                    </View>
                    <View style={styles.metaBadge}>
                      <Text style={styles.metaBadgeLabel}>{showGrid ? 'Grid On' : 'Grid Off'}</Text>
                    </View>
                  </View>
                </View>

                <View style={[styles.stageCard, { minHeight: stageSize + (isMedium ? 70 : 48) }]}>
                  <View pointerEvents="none" style={styles.stageGlowA} />
                  <View pointerEvents="none" style={styles.stageGlowB} />

                  <ScrollView
                    horizontal
                    bounces={false}
                    scrollEnabled={tool === 'move'}
                    showsHorizontalScrollIndicator={tool === 'move'}
                    contentContainerStyle={[
                      styles.stageScrollContent,
                      { minWidth: stageSize, minHeight: stageSize + 12 },
                    ]}
                  >
                    <ScrollView
                      bounces={false}
                      scrollEnabled={tool === 'move'}
                      showsVerticalScrollIndicator={tool === 'move'}
                      contentContainerStyle={[
                        styles.stageScrollContent,
                        { minWidth: stageSize, minHeight: stageSize },
                      ]}
                    >
                      <PixelCanvas
                        canvasHandleRef={stageCanvasHandleRef}
                        canvasRef={canvasRef}
                        gridSize={gridSize}
                        pixelSize={pixelSize}
                        pixels={compositePixels}
                        showGrid={showGrid}
                        onTouchEnd={handleCanvasEnd}
                        onTouchMove={tool === 'move' || tool === 'fill' ? undefined : handleCanvasMove}
                        onTouchStart={tool === 'move' ? undefined : handleCanvasStart}
                      />
                    </ScrollView>
                  </ScrollView>
                </View>
              </View>

              <View style={[styles.inspectorRail, isWide && styles.inspectorRailWide]}>
                <View style={styles.dockCard}>
                  <View style={styles.dockHeaderRow}>
                    <View style={styles.dockHeaderText}>
                      <Text style={styles.dockEyebrow}>Layers</Text>
                      <Text style={styles.dockTitle}>Stack Inspector</Text>
                      <Text style={styles.dockCopy}>
                        Layers are global across frames. Top renders over bottom.
                      </Text>
                    </View>

                    <View style={styles.inlineActionRow}>
                      <Pressable onPress={addLayer} style={styles.miniActionButton}>
                        <Text style={styles.miniActionLabel}>+ Layer</Text>
                      </Pressable>
                      <Pressable
                        onPress={clearActiveLayer}
                        style={({ pressed }) => [
                          styles.miniActionButton,
                          styles.miniWarningButton,
                          !activeLayerPaintedCount && styles.actionButtonDisabled,
                          pressed && activeLayerPaintedCount > 0 && styles.sizeButtonPressed,
                        ]}
                      >
                        <Text style={styles.miniActionLabel}>Clear</Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.layerList}>
                    {activeFrame.layers.map((layer, index) => (
                      <LayerRow
                        key={layer.id}
                        index={index}
                        layer={layer}
                        selected={layer.id === activeLayerId}
                        total={activeFrame.layers.length}
                        onDelete={canDeleteLayer ? () => deleteLayer(layer.id) : undefined}
                        onMove={moveLayer}
                        onSelect={() => selectLayer(layer.id)}
                        onToggleVisible={() => toggleLayerVisible(layer.id)}
                      />
                    ))}
                  </View>
                </View>

                <View style={styles.dockCard}>
                  <View style={styles.dockHeaderRow}>
                    <View style={styles.dockHeaderText}>
                      <Text style={styles.dockEyebrow}>Preview</Text>
                      <Text style={styles.dockTitle}>Export Surface</Text>
                      <Text style={styles.dockCopy}>
                        PNG export uses the visible layers from the active frame.
                      </Text>
                    </View>

                    <View style={styles.activeColorReadout}>
                      <View style={[styles.activeColorSwatch, { backgroundColor: selectedColor }]} />
                      <Text style={styles.activeColorHex}>{selectedColor}</Text>
                    </View>
                  </View>

                  <View style={styles.previewStage}>
                    <PixelCanvas gridSize={gridSize} pixelSize={previewPixelSize} pixels={compositePixels} />
                  </View>
                </View>
              </View>
            </View>

            <View style={[styles.bottomDock, isMedium && styles.bottomDockWide]}>
              <View style={[styles.dockCard, styles.timelineDock, isMedium && styles.bottomDockPrimary]}>
                <View style={styles.dockHeaderRow}>
                  <View style={styles.dockHeaderText}>
                    <Text style={styles.dockEyebrow}>Frames</Text>
                    <Text style={styles.dockTitle}>Timeline</Text>
                    <Text style={styles.dockCopy}>
                      Every frame shares the same layer stack. Select a frame to edit it.
                    </Text>
                  </View>

                  <View style={styles.inlineActionRow}>
                    <Pressable onPress={addFrame} style={styles.miniActionButton}>
                      <Text style={styles.miniActionLabel}>+ Frame</Text>
                    </Pressable>
                    <Pressable
                      onPress={deleteActiveFrame}
                      style={[styles.miniActionButton, !canDeleteFrame && styles.actionButtonDisabled]}
                    >
                      <Text style={styles.miniActionLabel}>Delete</Text>
                    </Pressable>
                  </View>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.frameRow}
                >
                  {frames.map((frame) => {
                    const framePixels = mergeFrameLayers(frame.layers, gridSize);
                    const isSelected = frame.id === activeFrameId;

                    return (
                      <Pressable
                        key={frame.id}
                        onPress={() => selectFrame(frame.id)}
                        style={({ pressed }) => [
                          styles.frameCard,
                          isSelected && styles.frameCardActive,
                          pressed && styles.sizeButtonPressed,
                        ]}
                      >
                        <Text style={[styles.frameCardLabel, isSelected && styles.frameCardLabelActive]}>
                          {frame.name}
                        </Text>
                        <Text style={[styles.frameCardMeta, isSelected && styles.frameCardMetaActive]}>
                          {frame.layers.length} layers
                        </Text>
                        <View style={styles.framePreviewWrap}>
                          <PixelCanvas
                            gridSize={gridSize}
                            pixelSize={framePreviewPixelSize}
                            pixels={framePixels}
                          />
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              <View style={[styles.dockCard, styles.paletteDock, isMedium && styles.bottomDockSecondary]}>
                <View style={styles.dockHeaderRow}>
                  <View style={styles.dockHeaderText}>
                    <Text style={styles.dockEyebrow}>Palette</Text>
                    <Text style={styles.dockTitle}>Color Strip</Text>
                    <Text style={styles.dockCopy}>
                      The selected swatch paints the active layer immediately.
                    </Text>
                  </View>

                  <View style={styles.activeColorReadout}>
                    <View style={[styles.activeColorSwatch, { backgroundColor: selectedColor }]} />
                    <Text style={styles.activeColorHex}>{selectedColor}</Text>
                  </View>
                </View>

                <View style={styles.paletteRow}>
                  {PIXEL_PALETTE.map((color) => (
                    <PaletteSwatch
                      key={color}
                      color={color}
                      selected={selectedColor === color}
                      onPress={() => pickColor(color)}
                    />
                  ))}
                </View>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#c8c3b6',
  },
  safeArea: {
    flex: 1,
  },
  backgroundWrap: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  backgroundPlane: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#d7d2c6',
  },
  backgroundGlowTop: {
    position: 'absolute',
    top: -160,
    right: -40,
    width: 360,
    height: 360,
    borderRadius: 999,
    backgroundColor: '#f2c56b',
    opacity: 0.3,
  },
  backgroundGlowBottom: {
    position: 'absolute',
    bottom: -140,
    left: -100,
    width: 340,
    height: 340,
    borderRadius: 999,
    backgroundColor: '#86b6a9',
    opacity: 0.24,
  },
  page: {
    paddingTop: 12,
    paddingBottom: 26,
    alignItems: 'center',
  },
  workspaceShell: {
    width: '100%',
    gap: 14,
    padding: 12,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: '#20221e',
    backgroundColor: 'rgba(248,245,239,0.92)',
    shadowColor: '#111111',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 8,
  },
  topBar: {
    gap: 12,
    padding: 14,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#20221e',
    backgroundColor: '#efe8da',
  },
  topBarWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  brandBlock: {
    gap: 4,
    flexShrink: 1,
  },
  brandEyebrow: {
    color: '#556358',
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  brandTitle: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
  },
  brandHint: {
    maxWidth: 520,
    color: '#524a42',
    fontSize: 13,
    lineHeight: 19,
  },
  topStatStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'flex-start',
  },
  statBadge: {
    minWidth: 86,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: '#f7f1e4',
    borderWidth: 1.5,
    borderColor: '#20221e',
    gap: 2,
  },
  statLabel: {
    color: '#6a5e50',
    fontFamily: RETRO_FONT,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  statValue: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 15,
    fontWeight: '700',
  },
  topActionStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'flex-start',
  },
  actionButton: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: '#f7f1e4',
    borderWidth: 1.5,
    borderColor: '#20221e',
  },
  actionButtonDisabled: {
    opacity: 0.4,
  },
  actionButtonPressed: {
    transform: [{ translateY: 1 }],
  },
  actionButtonText: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 12,
    fontWeight: '700',
  },
  primaryActionButton: {
    backgroundColor: '#1f2822',
  },
  primaryActionButtonPressed: {
    backgroundColor: '#303a33',
  },
  primaryActionText: {
    color: '#f7f1e4',
    fontFamily: RETRO_FONT,
    fontSize: 12,
    fontWeight: '700',
  },
  workspaceBody: {
    gap: 14,
  },
  workspaceBodyWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  utilityRail: {
    gap: 14,
  },
  utilityRailWide: {
    width: 188,
    flexShrink: 0,
  },
  canvasColumn: {
    flex: 1,
    gap: 14,
  },
  inspectorRail: {
    gap: 14,
  },
  inspectorRailWide: {
    width: 304,
    flexShrink: 0,
  },
  dockCard: {
    gap: 12,
    padding: 14,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#20221e',
    backgroundColor: '#f5efe3',
  },
  dockHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  dockHeaderText: {
    flex: 1,
    gap: 3,
    minWidth: 180,
  },
  dockEyebrow: {
    color: '#556358',
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  dockTitle: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 18,
    fontWeight: '700',
  },
  dockCopy: {
    color: '#5a5148',
    fontSize: 12,
    lineHeight: 18,
  },
  toolRail: {
    gap: 10,
  },
  toolRailWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  canvasHeaderCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: '#20221e',
    backgroundColor: '#efe8da',
  },
  canvasEyebrow: {
    color: '#556358',
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  canvasTitle: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 20,
    fontWeight: '700',
  },
  canvasHeaderMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaBadge: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1.5,
    borderColor: '#20221e',
    backgroundColor: '#f7f1e4',
  },
  metaBadgeLabel: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  stageCard: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 32,
    padding: 16,
    backgroundColor: '#5c6359',
    borderWidth: 2,
    borderColor: '#20221e',
  },
  stageGlowA: {
    position: 'absolute',
    top: -24,
    left: -10,
    width: 180,
    height: 180,
    borderRadius: 999,
    backgroundColor: '#f2c56b',
    opacity: 0.18,
  },
  stageGlowB: {
    position: 'absolute',
    right: -12,
    bottom: -34,
    width: 200,
    height: 200,
    borderRadius: 999,
    backgroundColor: '#8db3a4',
    opacity: 0.16,
  },
  stageScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inlineActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  miniActionButton: {
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#20221e',
    backgroundColor: '#ffffff',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  miniWarningButton: {
    backgroundColor: '#ffd6ca',
  },
  miniActionLabel: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
  },
  separator: {
    height: 1,
    backgroundColor: 'rgba(32,34,30,0.12)',
  },
  subsectionLabel: {
    color: '#6a5e50',
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  frameRow: {
    gap: 12,
    paddingRight: 4,
  },
  frameCard: {
    width: 124,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#20221e',
    backgroundColor: '#fffaf0',
    padding: 10,
    gap: 8,
  },
  frameCardActive: {
    backgroundColor: '#222923',
  },
  frameCardLabel: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 12,
    fontWeight: '700',
  },
  frameCardLabelActive: {
    color: '#fff8eb',
  },
  frameCardMeta: {
    color: '#5b493f',
    fontSize: 11,
  },
  frameCardMetaActive: {
    color: '#efe0c2',
  },
  framePreviewWrap: {
    alignSelf: 'flex-start',
  },
  layerList: {
    gap: 10,
  },
  paletteRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  sizeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  sizeButton: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#20221e',
  },
  sizeButtonActive: {
    backgroundColor: '#222923',
  },
  sizeButtonPressed: {
    transform: [{ translateY: 1 }],
  },
  sizeButtonText: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 12,
    fontWeight: '700',
  },
  sizeButtonTextActive: {
    color: '#fff8eb',
  },
  viewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  viewButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#20221e',
  },
  viewButtonPressed: {
    transform: [{ translateY: 1 }],
  },
  viewButtonText: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 22,
    fontWeight: '700',
  },
  zoomReadout: {
    minWidth: 72,
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  toggleButton: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#20221e',
  },
  toggleButtonActive: {
    backgroundColor: '#2d6456',
  },
  toggleButtonText: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 12,
    fontWeight: '700',
  },
  toggleButtonTextActive: {
    color: '#f7f1e4',
  },
  activeColorReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 38,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1.5,
    borderColor: '#20221e',
    backgroundColor: '#fffaf0',
  },
  activeColorSwatch: {
    width: 18,
    height: 18,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#20221e',
  },
  activeColorHex: {
    color: '#111111',
    fontFamily: RETRO_FONT,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  previewStage: {
    alignSelf: 'flex-start',
    borderRadius: 16,
    padding: 12,
    backgroundColor: '#fffaf0',
    borderWidth: 1.5,
    borderColor: '#20221e',
  },
  bottomDock: {
    gap: 14,
  },
  bottomDockWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  bottomDockPrimary: {
    flex: 1.45,
  },
  bottomDockSecondary: {
    flex: 1,
  },
  timelineDock: {
    minHeight: 208,
  },
  paletteDock: {
    minHeight: 168,
  },
});
