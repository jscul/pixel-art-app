import { Pressable, StyleSheet, View } from 'react-native';
import { useEffect } from 'react';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

interface PaletteSwatchProps {
  color: string;
  selected: boolean;
  onPress: () => void;
}

export function PaletteSwatch({ color, selected, onPress }: PaletteSwatchProps) {
  const scale = useSharedValue(selected ? 1.08 : 1);

  useEffect(() => {
    scale.value = withTiming(selected ? 1.08 : 1, { duration: 170 });
  }, [scale, selected]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={animatedStyle}>
      <Pressable onPress={onPress} style={({ pressed }) => [pressed && styles.pressed]}>
        <View
          style={[
            styles.swatch,
            { backgroundColor: color },
            selected && styles.selectedSwatch,
          ]}
        />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#111111',
  },
  selectedSwatch: {
    shadowColor: '#111111',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  pressed: {
    transform: [{ translateY: 1 }],
  },
});
