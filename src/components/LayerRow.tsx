import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import type { PixelLayer } from '../lib/pixelArt';
import type { AppTheme } from '../lib/theme';
import { ScrubNumberInput } from './ScrubNumberInput';
import { Tooltip } from './Tooltip';

const ROW_HEIGHT = 54;

interface LayerRowProps {
  index: number;
  layer: PixelLayer;
  selected: boolean;
  theme: AppTheme;
  total: number;
  onDelete?: () => void;
  onDuplicate: () => void;
  onChangeOpacity: (nextOpacity: number) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  onSelect: () => void;
  onToggleLocked: () => void;
  onToggleVisible: () => void;
}

export function LayerRow({
  index,
  layer,
  selected,
  theme,
  total,
  onDelete,
  onDuplicate,
  onChangeOpacity,
  onMove,
  onSelect,
  onToggleLocked,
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
        {
          backgroundColor: theme.panel,
          borderColor: theme.border,
        },
        selected && styles.rowSelected,
        selected && {
          backgroundColor: theme.gold,
          borderColor: theme.goldSoft,
        },
        !layer.visible && styles.rowHidden,
        isDragging && {
          transform: [{ translateY: dragOffset }],
          zIndex: 20,
        },
      ]}
    >
      <Pressable onPress={onSelect} style={styles.layerButton}>
        <View style={styles.titleWrap}>
          <View style={styles.layerLabelRow}>
            <MaterialCommunityIcons
              color={selected ? theme.border : theme.textMuted}
              name="layers-outline"
              size={14}
            />
            <Text
              style={[
                styles.layerName,
                { color: theme.text },
                selected && styles.layerNameSelected,
                selected && { color: theme.border },
              ]}
            >
              {layer.name}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <Text
              style={[
                styles.metaText,
                { color: selected ? theme.activeMeta : theme.textDim },
              ]}
            >
              {`${layer.opacity}%`}
            </Text>
            {layer.locked ? (
              <MaterialCommunityIcons
                color={selected ? theme.activeMeta : theme.textDim}
                name="lock-outline"
                size={11}
              />
            ) : null}
          </View>
        </View>
      </Pressable>

      <Tooltip label="Layer opacity" theme={theme}>
        <ScrubNumberInput
          accessibilityLabel="Layer opacity"
          compact
          icon="opacity"
          max={100}
          min={0}
          theme={theme}
          value={layer.opacity}
          width={68}
          onChange={onChangeOpacity}
        />
      </Tooltip>

      <Tooltip label={layer.visible ? 'Hide layer' : 'Show layer'} theme={theme}>
        <Pressable
          accessibilityLabel={layer.visible ? 'Hide layer' : 'Show layer'}
          onPress={onToggleVisible}
          style={[styles.controlButton, { backgroundColor: theme.panelRaised, borderColor: theme.border }]}
        >
          <MaterialCommunityIcons
            color={theme.text}
            name={layer.visible ? 'eye-outline' : 'eye-off-outline'}
            size={15}
          />
        </Pressable>
      </Tooltip>

      <Tooltip label={layer.locked ? 'Unlock layer' : 'Lock layer'} theme={theme}>
        <Pressable
          accessibilityLabel={layer.locked ? 'Unlock layer' : 'Lock layer'}
          onPress={onToggleLocked}
          style={[styles.controlButton, { backgroundColor: theme.panelRaised, borderColor: theme.border }]}
        >
          <MaterialCommunityIcons
            color={theme.text}
            name={layer.locked ? 'lock-outline' : 'lock-open-variant-outline'}
            size={15}
          />
        </Pressable>
      </Tooltip>

      <Tooltip label="Duplicate layer" theme={theme}>
        <Pressable
          accessibilityLabel="Duplicate layer"
          onPress={onDuplicate}
          style={[styles.controlButton, { backgroundColor: theme.panelRaised, borderColor: theme.border }]}
        >
          <MaterialCommunityIcons color={theme.text} name="content-duplicate" size={15} />
        </Pressable>
      </Tooltip>

      {onDelete ? (
        <Tooltip label="Delete layer" theme={theme}>
          <Pressable
            accessibilityLabel="Delete layer"
            onPress={onDelete}
            style={[
              styles.controlButton,
              styles.deleteButton,
              { backgroundColor: theme.danger, borderColor: theme.border },
            ]}
          >
            <MaterialCommunityIcons color={theme.text} name="delete-outline" size={15} />
          </Pressable>
        </Tooltip>
      ) : null}

      <Tooltip label="Reorder layer" theme={theme}>
        <View
          {...panResponder.panHandlers}
          style={[styles.dragHandle, { backgroundColor: theme.panelInset, borderColor: theme.border }]}
        >
          <MaterialCommunityIcons color={theme.textMuted} name="drag-vertical" size={15} />
        </View>
      </Tooltip>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  rowSelected: {},
  rowHidden: {
    opacity: 0.58,
  },
  layerButton: {
    flex: 1,
  },
  titleWrap: {
    gap: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  metaText: {
    fontFamily: 'monospace',
    fontSize: 9,
    fontWeight: '700',
  },
  layerLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  layerName: {
    fontFamily: 'monospace',
    fontSize: 12,
    fontWeight: '700',
  },
  layerNameSelected: {},
  controlButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    borderWidth: 1,
  },
  deleteButton: {},
  dragHandle: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    borderWidth: 1,
  },
});
