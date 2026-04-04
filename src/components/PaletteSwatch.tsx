import { Pressable, StyleSheet, View } from 'react-native';
import { memo, useEffect } from 'react';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { AppTheme } from '../lib/theme';
import { Tooltip } from './Tooltip';

interface PaletteSwatchProps {
  color: string;
  selected: boolean;
  theme: AppTheme;
  onPress: () => void;
}

function PaletteSwatchComponent({ color, selected, theme, onPress }: PaletteSwatchProps) {
  const scale = useSharedValue(selected ? 1.04 : 1);

  useEffect(() => {
    scale.value = withTiming(selected ? 1.04 : 1, { duration: 140 });
  }, [scale, selected]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Tooltip label={color.toUpperCase()} theme={theme}>
      <Animated.View style={animatedStyle}>
        <Pressable onPress={onPress} style={({ pressed }) => [pressed && styles.pressed]}>
          <View
            style={[
              styles.swatch,
              {
                backgroundColor: color,
                borderColor: selected ? theme.goldSoft : theme.border,
                borderWidth: selected ? 2 : 1,
              },
            ]}
          />
        </Pressable>
      </Animated.View>
    </Tooltip>
  );
}

export const PaletteSwatch = memo(PaletteSwatchComponent);

const styles = StyleSheet.create({
  swatch: {
    width: 32,
    height: 32,
    borderRadius: 2,
  },
  pressed: {
    transform: [{ translateY: 1 }],
  },
});
