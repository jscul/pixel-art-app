import { Pressable, StyleSheet, Text } from 'react-native';
import { useEffect } from 'react';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

const TONES = {
  coral: '#ffd1c7',
  ink: '#efe0c2',
  sand: '#fff8eb',
  teal: '#cbe9e4',
} as const;

interface ToolChipProps {
  label: string;
  selected: boolean;
  tone: keyof typeof TONES;
  onPress: () => void;
}

export function ToolChip({ label, selected, tone, onPress }: ToolChipProps) {
  const scale = useSharedValue(selected ? 1.03 : 1);

  useEffect(() => {
    scale.value = withTiming(selected ? 1.03 : 1, { duration: 170 });
  }, [scale, selected]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.chip,
          { backgroundColor: selected ? '#111111' : TONES[tone] },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.label, selected && styles.activeLabel]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minWidth: 88,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#111111',
  },
  label: {
    color: '#111111',
    fontFamily: 'monospace',
    fontSize: 13,
    fontWeight: '700',
  },
  activeLabel: {
    color: '#fff8eb',
  },
  pressed: {
    transform: [{ translateY: 1 }],
  },
});
