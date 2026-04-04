import { MaterialCommunityIcons } from '@expo/vector-icons';
import { memo, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import {
  PanResponder,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import type { AppTheme } from '../lib/theme';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

interface ScrubNumberInputProps {
  accessibilityLabel: string;
  compact?: boolean;
  icon?: IconName;
  max: number;
  min: number;
  theme: AppTheme;
  value: number;
  width?: number;
  onChange: (nextValue: number) => void;
}

const SCRUB_STEP_PX = 18;

function clampValue(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function ScrubNumberInputComponent({
  accessibilityLabel,
  compact = false,
  icon = 'swap-horizontal',
  max,
  min,
  theme,
  value,
  width,
  onChange,
}: ScrubNumberInputProps) {
  const [draftValue, setDraftValue] = useState(String(value));
  const isFocusedRef = useRef(false);
  const valueRef = useRef(value);
  const dragStartValueRef = useRef(value);
  const inputRef = useRef<TextInput | null>(null);

  useEffect(() => {
    valueRef.current = value;

    if (!isFocusedRef.current) {
      setDraftValue(String(value));
    }
  }, [value]);

  function commitValue(rawValue: string | number) {
    const parsedValue =
      typeof rawValue === 'number' ? rawValue : Number.parseInt(rawValue.trim(), 10);

    if (!Number.isFinite(parsedValue)) {
      setDraftValue(String(valueRef.current));
      return;
    }

    const nextValue = clampValue(Math.round(parsedValue), min, max);
    setDraftValue(String(nextValue));

    if (nextValue !== valueRef.current) {
      onChange(nextValue);
    }
  }

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) =>
          Math.abs(gestureState.dx) > 4 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onMoveShouldSetPanResponderCapture: (_, gestureState) =>
          Math.abs(gestureState.dx) > 4 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onPanResponderGrant: () => {
          dragStartValueRef.current = valueRef.current;
          inputRef.current?.blur();
        },
        onPanResponderMove: (_, gestureState) => {
          const delta = Math.round(gestureState.dx / SCRUB_STEP_PX);
          const nextValue = clampValue(dragStartValueRef.current + delta, min, max);

          setDraftValue(String(nextValue));

          if (nextValue !== valueRef.current) {
            onChange(nextValue);
          }
        },
        onPanResponderRelease: () => {
          setDraftValue(String(valueRef.current));
        },
        onPanResponderTerminate: () => {
          setDraftValue(String(valueRef.current));
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [max, min, onChange],
  );

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.container,
        compact && styles.containerCompact,
        {
          borderColor: theme.border,
          backgroundColor: theme.panelRaised,
          width,
        },
      ]}
      {...panResponder.panHandlers}
    >
      <View
        style={[
          styles.iconWrap,
          compact && styles.iconWrapCompact,
          {
            borderColor: theme.borderSoft,
            backgroundColor: theme.panelInset,
          },
        ]}
      >
        <MaterialCommunityIcons color={theme.textMuted} name={icon} size={12} />
      </View>
      <TextInput
        accessibilityLabel={accessibilityLabel}
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="numeric"
        keyboardType="number-pad"
        onBlur={() => {
          isFocusedRef.current = false;
          commitValue(draftValue);
        }}
        onChangeText={setDraftValue}
        onFocus={() => {
          isFocusedRef.current = true;
        }}
        onSubmitEditing={() => commitValue(draftValue)}
        ref={inputRef}
        selectTextOnFocus
        selectionColor={theme.goldSoft}
        spellCheck={false}
        style={[
          styles.input,
          compact && styles.inputCompact,
          {
            color: theme.text,
          },
        ]}
        value={draftValue}
      />
      <MaterialCommunityIcons color={theme.textDim} name="swap-horizontal" size={12} />
    </View>
  );
}

export const ScrubNumberInput = memo(ScrubNumberInputComponent);

const styles = StyleSheet.create({
  container: {
    minWidth: 86,
    height: 34,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  containerCompact: {
    minWidth: 64,
    height: 30,
    paddingHorizontal: 5,
    gap: 4,
  },
  iconWrap: {
    width: 18,
    height: 18,
    borderRadius: 3,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapCompact: {
    width: 16,
    height: 16,
  },
  input: {
    minWidth: 24,
    paddingVertical: 0,
    paddingHorizontal: 0,
    fontSize: 11,
    fontWeight: '700',
    fontFamily: 'monospace',
    textAlign: 'center',
    flexGrow: 1,
  },
  inputCompact: {
    fontSize: 10,
  },
});
