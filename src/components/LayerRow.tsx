import { useMemo, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import type { PixelLayer } from '../lib/pixelArt';

const ROW_HEIGHT = 58;

interface LayerRowProps {
  index: number;
  layer: PixelLayer;
  selected: boolean;
  total: number;
  onDelete?: () => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  onSelect: () => void;
  onToggleVisible: () => void;
}

export function LayerRow({
  index,
  layer,
  selected,
  total,
  onDelete,
  onMove,
  onSelect,
  onToggleVisible,
}: LayerRowProps) {
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) =>
          Math.abs(gestureState.dy) > 2 || Math.abs(gestureState.dx) > 2,
        onMoveShouldSetPanResponderCapture: (_, gestureState) =>
          Math.abs(gestureState.dy) > 2 || Math.abs(gestureState.dx) > 2,
        onPanResponderGrant: () => {
          setIsDragging(true);
          setDragOffset(0);
        },
        onPanResponderMove: (_, gestureState) => {
          setDragOffset(gestureState.dy);
        },
        onPanResponderRelease: (_, gestureState) => {
          const nextIndex = Math.max(
            0,
            Math.min(total - 1, index + Math.round(gestureState.dy / ROW_HEIGHT)),
          );

          setDragOffset(0);
          setIsDragging(false);

          if (nextIndex !== index) {
            onMove(index, nextIndex);
          }
        },
        onPanResponderTerminate: () => {
          setDragOffset(0);
          setIsDragging(false);
        },
        onPanResponderTerminationRequest: () => false,
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
      }),
    [index, onMove, total],
  );

  return (
    <View
      style={[
        styles.row,
        selected && styles.rowSelected,
        !layer.visible && styles.rowHidden,
        isDragging && {
          transform: [{ translateY: dragOffset }],
          zIndex: 20,
        },
      ]}
    >
      <Pressable onPress={onSelect} style={styles.layerButton}>
        <View style={styles.titleWrap}>
          <Text style={styles.layerName}>{layer.name}</Text>
          <Text style={styles.layerMeta}>{layer.visible ? 'Visible' : 'Hidden'}</Text>
        </View>
      </Pressable>

      <Pressable onPress={onToggleVisible} style={styles.controlButton}>
        <Text style={styles.controlLabel}>{layer.visible ? 'Hide' : 'Show'}</Text>
      </Pressable>

      {onDelete ? (
        <Pressable onPress={onDelete} style={[styles.controlButton, styles.deleteButton]}>
          <Text style={styles.controlLabel}>Del</Text>
        </Pressable>
      ) : null}

      <View {...panResponder.panHandlers} style={styles.dragHandle}>
        <Text style={styles.dragHandleText}>::</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#111111',
    backgroundColor: '#fff8eb',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowSelected: {
    backgroundColor: '#f4d7a0',
  },
  rowHidden: {
    opacity: 0.72,
  },
  layerButton: {
    flex: 1,
  },
  titleWrap: {
    gap: 2,
  },
  layerName: {
    color: '#111111',
    fontFamily: 'monospace',
    fontSize: 13,
    fontWeight: '700',
  },
  layerMeta: {
    color: '#5b493f',
    fontFamily: 'monospace',
    fontSize: 11,
  },
  controlButton: {
    minWidth: 54,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#111111',
    backgroundColor: '#ffffff',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  deleteButton: {
    backgroundColor: '#ffd1c7',
  },
  controlLabel: {
    color: '#111111',
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: '700',
  },
  dragHandle: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#111111',
    backgroundColor: '#efe0c2',
  },
  dragHandleText: {
    color: '#111111',
    fontFamily: 'monospace',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -1,
  },
});
