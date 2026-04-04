import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';
import { memo, useEffect, type ComponentProps } from 'react';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { AppTheme } from '../lib/theme';
import { Tooltip } from './Tooltip';

type ToolIconName = ComponentProps<typeof MaterialCommunityIcons>['name'];
type ToolTone = 'coral' | 'ink' | 'sand' | 'teal';

interface ToolChipProps {
  icon: ToolIconName;
  label: string;
  shortcut?: string;
  selected: boolean;
  theme: AppTheme;
  tone: ToolTone;
  onPress: () => void;
}

function ToolChipComponent({ icon, label, shortcut, selected, theme, tone, onPress }: ToolChipProps) {
  const scale = useSharedValue(selected ? 1.02 : 1);

  useEffect(() => {
    scale.value = withTiming(selected ? 1.02 : 1, { duration: 140 });
  }, [scale, selected]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Tooltip label={label} shortcut={shortcut} theme={theme}>
      <Animated.View style={animatedStyle}>
        <Pressable
          accessibilityLabel={label}
          onPress={onPress}
          style={({ pressed }) => [
            styles.chip,
            {
              backgroundColor: selected ? theme.toolTones[tone] : theme.panelInset,
              borderColor: theme.border,
            },
            pressed && styles.pressed,
          ]}
        >
          <MaterialCommunityIcons
            color={selected ? theme.border : theme.text}
            name={icon}
            size={17}
          />
        </Pressable>
      </Animated.View>
    </Tooltip>
  );
}

export const ToolChip = memo(ToolChipComponent);

const styles = StyleSheet.create({
  chip: {
    width: 42,
    height: 42,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  pressed: {
    transform: [{ translateY: 1 }],
  },
});
