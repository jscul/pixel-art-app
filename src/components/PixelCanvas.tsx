import { Canvas, Rect, type CanvasRef } from '@shopify/react-native-skia';
import React, { useEffect, useRef, type RefObject } from 'react';
import {
  Platform,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type ViewStyle,
} from 'react-native';

import { CHECKER_COLORS, type PixelColor } from '../lib/pixelArt';

const FRAME_BORDER_WIDTH = 2;

export type CanvasPoint = {
  x: number;
  y: number;
};

export type PixelCanvasHandle = {
  drawPixels: (pixels: PixelColor[]) => void;
};

interface PixelCanvasProps {
  pixels: PixelColor[];
  gridSize: number;
  pixelSize: number;
  showGrid?: boolean;
  style?: ViewStyle;
  canvasRef?: RefObject<CanvasRef | null>;
  canvasHandleRef?: RefObject<PixelCanvasHandle | null>;
  onTouchStart?: (point: CanvasPoint) => void;
  onTouchMove?: (point: CanvasPoint) => void;
  onTouchEnd?: () => void;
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

export function PixelCanvas({
  pixels,
  gridSize,
  pixelSize,
  showGrid = false,
  style,
  canvasRef,
  canvasHandleRef,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
}: PixelCanvasProps) {
  const artboardSize = gridSize * pixelSize;
  const frameSize = artboardSize + FRAME_BORDER_WIDTH * 2;
  const checkerRects = [];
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

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    context.fillStyle = CHECKER_COLORS.base;
    context.fillRect(0, 0, artboardSize, artboardSize);

    for (let y = 0; y < gridSize; y += 1) {
      for (let x = 0; x < gridSize; x += 1) {
        const cellIndex = y * gridSize + x;
        const cellColor = nextPixels[cellIndex];
        const cellX = x * pixelSize;
        const cellY = y * pixelSize;

        if ((x + y) % 2 === 1) {
          context.fillStyle = CHECKER_COLORS.alt;
          context.fillRect(cellX, cellY, pixelSize, pixelSize);
        }

        if (cellColor) {
          context.fillStyle = cellColor;
          context.fillRect(cellX, cellY, pixelSize, pixelSize);
        }
      }
    }
  }

  useEffect(() => {
    drawWebPixels(pixels);
  }, [artboardSize, gridSize, pixelSize, pixels]);

  useEffect(() => {
    if (!canvasHandleRef) {
      return;
    }

    canvasHandleRef.current = { drawPixels: drawWebPixels };

    return () => {
      canvasHandleRef.current = null;
    };
  }, [artboardSize, canvasHandleRef, gridSize, pixelSize]);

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

    if (x === null || y === null) {
      return;
    }

    callback({ x, y });
  }

  function pointFromWebEvent(event: WebPointerEvent) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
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
    if (!onTouchMove) {
      return;
    }

    if ((event.buttons & 1) !== 1 && !event.currentTarget.hasPointerCapture?.(event.pointerId)) {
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

  for (let y = 0; y < gridSize; y += 1) {
    for (let x = 0; x < gridSize; x += 1) {
      const cellIndex = y * gridSize + x;
      const cellColor = pixels[cellIndex];
      const cellX = x * pixelSize;
      const cellY = y * pixelSize;

      if ((x + y) % 2 === 1) {
        checkerRects.push(
          <Rect
            key={`checker-${x}-${y}`}
            x={cellX}
            y={cellY}
            width={pixelSize}
            height={pixelSize}
            color={CHECKER_COLORS.alt}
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

  if (showGrid) {
    for (let line = 1; line < gridSize; line += 1) {
      const offset = line * pixelSize;

      gridLines.push(
        <View
          key={`vertical-${line}`}
          pointerEvents="none"
          style={[styles.verticalGridLine, { left: offset - 0.5, height: artboardSize }]}
        />,
      );
      gridLines.push(
        <View
          key={`horizontal-${line}`}
          pointerEvents="none"
          style={[styles.horizontalGridLine, { top: offset - 0.5, width: artboardSize }]}
        />,
      );
    }
  }

  return (
    <View style={[styles.frame, style, { width: frameSize, height: frameSize }]}>
      <View style={[styles.surface, { width: artboardSize, height: artboardSize }]}>
        {Platform.OS === 'web' ? (
          React.createElement('canvas', {
            ref: webCanvasRef,
            height: artboardSize,
            style: {
              display: 'block',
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
            <Rect x={0} y={0} width={artboardSize} height={artboardSize} color={CHECKER_COLORS.base} />
            {checkerRects}
            {pixelRects}
          </Canvas>
        )}
        {Platform.OS === 'web' ? (
          React.createElement('div', {
            onPointerCancel: handleWebPointerUp,
            onPointerDown: handleWebPointerDown,
            onPointerMove: handleWebPointerMove,
            onPointerUp: handleWebPointerUp,
            style: {
              backgroundColor: 'transparent',
              inset: 0,
              pointerEvents: onTouchStart || onTouchMove ? 'auto' : 'none',
              position: 'absolute',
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
        {showGrid ? <View pointerEvents="none" style={styles.gridOverlay}>{gridLines}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: 18,
    borderWidth: FRAME_BORDER_WIDTH,
    borderColor: '#111111',
    backgroundColor: CHECKER_COLORS.base,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  surface: {
    position: 'relative',
    overflow: 'hidden',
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
    backgroundColor: 'rgba(17,17,17,0.18)',
  },
  horizontalGridLine: {
    position: 'absolute',
    left: 0,
    height: 1,
    backgroundColor: 'rgba(17,17,17,0.18)',
  },
});
