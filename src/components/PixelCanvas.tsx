import { Canvas, Rect, type CanvasRef } from '@shopify/react-native-skia';
import React, { memo, useEffect, useRef, type RefObject } from 'react';
import {
  Platform,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type ViewStyle,
} from 'react-native';

import type { PixelColor } from '../lib/pixelArt';
import { THEMES, type AppTheme } from '../lib/theme';

const FRAME_BORDER_WIDTH = 1;

export type CanvasPoint = {
  x: number;
  y: number;
};

export type CanvasWheelEvent = {
  ctrlKey: boolean;
  deltaX: number;
  deltaY: number;
  point: CanvasPoint;
};

export type PixelCanvasHandle = {
  drawPixels: (pixels: PixelColor[]) => void;
};

export type PixelCanvasLayer = {
  opacity: number;
  pixels: PixelColor[];
  tint?: string;
};

export type CanvasInteractionInput = {
  clientX?: number;
  clientY?: number;
  localX?: number | null;
  localY?: number | null;
  pageX?: number;
  pageY?: number;
};

interface PixelCanvasProps {
  pixels: PixelColor[];
  gridSize: number;
  pixelSize: number;
  framed?: boolean;
  showGrid?: boolean;
  showCheckerboard?: boolean;
  underlays?: PixelCanvasLayer[];
  theme?: AppTheme;
  style?: ViewStyle;
  cursor?: string;
  canvasRef?: RefObject<CanvasRef | null>;
  canvasHandleRef?: RefObject<PixelCanvasHandle | null>;
  onTouchStart?: (point: CanvasPoint) => void;
  onTouchMove?: (point: CanvasPoint) => void;
  onTouchEnd?: () => void;
  onWheel?: (event: CanvasWheelEvent) => void;
  onHoverMove?: (point: CanvasPoint) => void;
  onHoverLeave?: () => void;
  resolveInteractionPoint?: (input: CanvasInteractionInput) => CanvasPoint | null;
}

type NativeTouchEvent = GestureResponderEvent['nativeEvent'] & {
  offsetX?: number;
  offsetY?: number;
};

type WebPointerEvent = React.PointerEvent<HTMLDivElement>;

function readCoordinate(...values: Array<number | undefined>) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }

  return null;
}

function resolveCanvasColor(color: string, opacity: number, tint?: string) {
  const targetColor = tint ?? color;
  const normalized = targetColor.replace('#', '');
  const value =
    normalized.length === 3
      ? normalized
          .split('')
          .map((segment) => `${segment}${segment}`)
          .join('')
      : normalized;
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);

  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

function drawCanvasGrid(
  context: CanvasRenderingContext2D,
  artboardSize: number,
  gridSize: number,
  pixelSize: number,
  color: string,
) {
  context.fillStyle = color;

  for (let line = 1; line < gridSize; line += 1) {
    const offset = line * pixelSize - 0.5;

    context.fillRect(offset, 0, 1, artboardSize);
    context.fillRect(0, offset, artboardSize, 1);
  }
}

function PixelCanvasComponent({
  pixels,
  gridSize,
  pixelSize,
  framed = true,
  showGrid = false,
  showCheckerboard = true,
  underlays = [],
  theme = THEMES.dark,
  style,
  cursor,
  canvasRef,
  canvasHandleRef,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onWheel,
  onHoverMove,
  onHoverLeave,
  resolveInteractionPoint,
}: PixelCanvasProps) {
  const artboardSize = gridSize * pixelSize;
  const frameSize = artboardSize + FRAME_BORDER_WIDTH * 2;
  const checkerRects = [];
  const underlayRects = [];
  const pixelRects = [];
  const gridLines = [];
  const webCanvasRef = useRef<HTMLCanvasElement | null>(null);

  function drawWebPixels(nextPixels: PixelColor[]) {
    if (Platform.OS !== 'web') {
      return;
    }

    const canvas = webCanvasRef.current;
    if (!canvas) {
      return;
    }

    const ratio = window.devicePixelRatio || 1;
    const scaledWidth = Math.round(artboardSize * ratio);
    const scaledHeight = Math.round(artboardSize * ratio);

    if (canvas.width !== scaledWidth) {
      canvas.width = scaledWidth;
    }

    if (canvas.height !== scaledHeight) {
      canvas.height = scaledHeight;
    }

    canvas.style.width = `${artboardSize}px`;
    canvas.style.height = `${artboardSize}px`;

    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }

    context.imageSmoothingEnabled = false;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    context.fillStyle = theme.canvas.checkerBase;
    context.fillRect(0, 0, artboardSize, artboardSize);

    for (const layer of underlays) {
      for (let y = 0; y < gridSize; y += 1) {
        for (let x = 0; x < gridSize; x += 1) {
          const cellColor = layer.pixels[y * gridSize + x];

          if (!cellColor) {
            continue;
          }

          context.fillStyle = resolveCanvasColor(cellColor, layer.opacity, layer.tint);
          context.fillRect(x * pixelSize, y * pixelSize, pixelSize, pixelSize);
        }
      }
    }

    for (let y = 0; y < gridSize; y += 1) {
      for (let x = 0; x < gridSize; x += 1) {
        const cellIndex = y * gridSize + x;
        const cellColor = nextPixels[cellIndex];
        const cellX = x * pixelSize;
        const cellY = y * pixelSize;

        if (showCheckerboard && (x + y) % 2 === 1) {
          context.fillStyle = theme.canvas.checkerAlt;
          context.fillRect(cellX, cellY, pixelSize, pixelSize);
        }

        if (cellColor) {
          context.fillStyle = cellColor;
          context.fillRect(cellX, cellY, pixelSize, pixelSize);
        }
      }
    }

    if (showGrid) {
      drawCanvasGrid(context, artboardSize, gridSize, pixelSize, theme.canvas.gridLine);
    }
  }

  useEffect(() => {
    drawWebPixels(pixels);
  }, [artboardSize, gridSize, pixelSize, pixels, showCheckerboard, showGrid, theme, underlays]);

  useEffect(() => {
    if (!canvasHandleRef) {
      return;
    }

    canvasHandleRef.current = { drawPixels: drawWebPixels };

    return () => {
      canvasHandleRef.current = null;
    };
  }, [
    artboardSize,
    canvasHandleRef,
    gridSize,
    pixelSize,
    showCheckerboard,
    showGrid,
    theme,
    underlays,
  ]);

  function handlePointEvent(
    event: GestureResponderEvent,
    callback: ((point: CanvasPoint) => void) | undefined,
  ) {
    if (!callback) {
      return;
    }

    const nativeEvent = event.nativeEvent as NativeTouchEvent;
    const x = readCoordinate(nativeEvent.locationX, nativeEvent.offsetX);
    const y = readCoordinate(nativeEvent.locationY, nativeEvent.offsetY);

    if (resolveInteractionPoint) {
      const resolvedPoint = resolveInteractionPoint({
        localX: x,
        localY: y,
        pageX: nativeEvent.pageX,
        pageY: nativeEvent.pageY,
      });

      if (resolvedPoint) {
        callback(resolvedPoint);
      }
      return;
    }

    if (x !== null && y !== null) {
      callback({ x, y });
    }
  }

  function pointFromWebEvent(event: { clientX: number; clientY: number; currentTarget: EventTarget & Element }) {
    if (resolveInteractionPoint) {
      const resolvedPoint = resolveInteractionPoint({
        clientX: event.clientX,
        clientY: event.clientY,
      });

      if (resolvedPoint) {
        return resolvedPoint;
      }
    }

    const rect = event.currentTarget.getBoundingClientRect();

    if (!rect.width || !rect.height) {
      return {
        x: 0,
        y: 0,
      };
    }

    return {
      x: ((event.clientX - rect.left) / rect.width) * artboardSize,
      y: ((event.clientY - rect.top) / rect.height) * artboardSize,
    };
  }

  function handleWebPointerDown(event: WebPointerEvent) {
    if (!onTouchStart) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    onTouchStart(pointFromWebEvent(event));
  }

  function handleWebPointerMove(event: WebPointerEvent) {
    if ((event.buttons & 1) !== 1 && !event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      onHoverMove?.(pointFromWebEvent(event));
      return;
    }

    if (!onTouchMove) {
      return;
    }

    event.preventDefault();
    onTouchMove(pointFromWebEvent(event));
  }

  function handleWebPointerUp(event: WebPointerEvent) {
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }

    onTouchEnd?.();
  }

  function handleWebWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (!onWheel) {
      return;
    }

    event.preventDefault();
    onWheel({
      ctrlKey: event.ctrlKey,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      point: pointFromWebEvent(event),
    });
  }

  for (let y = 0; y < gridSize; y += 1) {
    for (let x = 0; x < gridSize; x += 1) {
      const cellIndex = y * gridSize + x;
      const cellColor = pixels[cellIndex];
      const cellX = x * pixelSize;
      const cellY = y * pixelSize;

      if (showCheckerboard && (x + y) % 2 === 1) {
        checkerRects.push(
          <Rect
            key={`checker-${x}-${y}`}
            x={cellX}
            y={cellY}
            width={pixelSize}
            height={pixelSize}
            color={theme.canvas.checkerAlt}
          />,
        );
      }

      if (cellColor) {
        pixelRects.push(
          <Rect
            key={`pixel-${x}-${y}`}
            x={cellX}
            y={cellY}
            width={pixelSize}
            height={pixelSize}
            color={cellColor}
          />,
        );
      }
    }
  }

  for (const layer of underlays) {
    for (let y = 0; y < gridSize; y += 1) {
      for (let x = 0; x < gridSize; x += 1) {
        const cellColor = layer.pixels[y * gridSize + x];

        if (!cellColor) {
          continue;
        }

        underlayRects.push(
          <Rect
            key={`underlay-${layer.tint ?? 'base'}-${layer.opacity}-${x}-${y}`}
            x={x * pixelSize}
            y={y * pixelSize}
            width={pixelSize}
            height={pixelSize}
            color={resolveCanvasColor(cellColor, layer.opacity, layer.tint)}
          />,
        );
      }
    }
  }

  if (showGrid) {
    for (let line = 1; line < gridSize; line += 1) {
      const offset = line * pixelSize;

      gridLines.push(
        <View
          key={`vertical-${line}`}
          pointerEvents="none"
          style={[
            styles.verticalGridLine,
            {
              left: offset - 0.5,
              height: artboardSize,
              backgroundColor: theme.canvas.gridLine,
            },
          ]}
        />,
      );
      gridLines.push(
        <View
          key={`horizontal-${line}`}
          pointerEvents="none"
          style={[
            styles.horizontalGridLine,
            {
              top: offset - 0.5,
              width: artboardSize,
              backgroundColor: theme.canvas.gridLine,
            },
          ]}
        />,
      );
    }
  }

  const content = (
      <View
        style={[
          styles.surface,
          !framed && styles.surfacePlain,
          { width: artboardSize, height: artboardSize },
        ]}
      >
        {Platform.OS === 'web' ? (
          React.createElement('canvas', {
            ref: webCanvasRef,
            height: artboardSize,
            style: {
              display: 'block',
              imageRendering: 'pixelated',
              left: 0,
              pointerEvents: 'none',
              position: 'absolute',
              top: 0,
              width: artboardSize,
              height: artboardSize,
            },
            width: artboardSize,
          })
        ) : (
          <Canvas ref={canvasRef} style={StyleSheet.absoluteFillObject}>
            <Rect
              x={0}
              y={0}
              width={artboardSize}
              height={artboardSize}
              color={theme.canvas.checkerBase}
            />
            {checkerRects}
            {underlayRects}
            {pixelRects}
          </Canvas>
        )}
        {Platform.OS === 'web' ? (
          React.createElement('div', {
            onPointerCancel: handleWebPointerUp,
            onPointerDown: handleWebPointerDown,
            onPointerLeave: onHoverLeave,
            onPointerMove: handleWebPointerMove,
            onPointerUp: handleWebPointerUp,
            onWheel: handleWebWheel,
            style: {
              backgroundColor: 'transparent',
              inset: 0,
              pointerEvents: onTouchStart || onTouchMove || onWheel || onHoverMove ? 'auto' : 'none',
              position: 'absolute',
              cursor,
              touchAction: 'none',
              userSelect: 'none',
            },
          })
        ) : (
          <View
            onMoveShouldSetResponder={() => Boolean(onTouchMove)}
            onResponderGrant={(event) => handlePointEvent(event, onTouchStart)}
            onResponderMove={(event) => handlePointEvent(event, onTouchMove)}
            onResponderRelease={onTouchEnd}
            onResponderTerminate={onTouchEnd}
            onStartShouldSetResponder={() => Boolean(onTouchStart)}
            style={styles.interactionLayer}
          />
        )}
        {showGrid && Platform.OS !== 'web' ? (
          <View pointerEvents="none" style={styles.gridOverlay}>
            {gridLines}
          </View>
        ) : null}
      </View>
  );

  if (!framed) {
    return <View style={style}>{content}</View>;
  }

  return (
    <View
      style={[
        styles.frame,
        style,
        {
          width: frameSize,
          height: frameSize,
          borderColor: theme.canvas.frameBorder,
          backgroundColor: theme.canvas.frameBackground,
        },
      ]}
    >
      {content}
    </View>
  );
}

export const PixelCanvas = memo(PixelCanvasComponent);

const styles = StyleSheet.create({
  frame: {
    borderRadius: 2,
    borderWidth: FRAME_BORDER_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  surface: {
    position: 'relative',
    overflow: 'hidden',
  },
  surfacePlain: {
    borderRadius: 0,
  },
  interactionLayer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
  },
  gridOverlay: {
    ...StyleSheet.absoluteFillObject,
  },
  verticalGridLine: {
    position: 'absolute',
    top: 0,
    width: 1,
  },
  horizontalGridLine: {
    position: 'absolute',
    left: 0,
    height: 1,
  },
});
