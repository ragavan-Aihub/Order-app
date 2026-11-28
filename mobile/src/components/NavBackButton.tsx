import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '@/config/theme';
import { hapticTap } from '@/utils/haptics';

type NavBackButtonProps = {
  onPress: () => void;
  /** Ionicons glyph. */
  icon?: 'chevron-back' | 'arrow-back';
  color?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/**
 * Large easy-to-hit header back (misses around the arrow still count):
 * press → vibrate + grey rounded rectangle; release → go back.
 */
export function NavBackButton({
  onPress,
  icon = 'chevron-back',
  color = colors.text,
  size = 26,
  style,
  accessibilityLabel = 'Back',
}: NavBackButtonProps) {
  const [pressed, setPressed] = useState(false);
  const armedRef = useRef(false);

  return (
    <Pressable
      onPressIn={() => {
        armedRef.current = true;
        setPressed(true);
        hapticTap();
      }}
      onPressOut={() => {
        setPressed(false);
      }}
      onPress={() => {
        if (!armedRef.current) {
          return;
        }
        armedRef.current = false;
        onPress();
      }}
      // Extra margin outside the visible pad so near-miss taps still work.
      hitSlop={{ top: 20, bottom: 20, left: 28, right: 28 }}
      delayPressIn={0}
      style={[styles.hit, style]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {pressed ? <View style={styles.halo} pointerEvents="none" /> : null}
      <Ionicons name={icon} size={size} color={color} style={styles.icon} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  /** Full finger-sized pad — not just the chevron glyph. */
  hit: {
    width: 64,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  icon: {
    zIndex: 1,
  },
  /** Soft grey rounded rectangle (Android toolbar / system-back press, not a circle). */
  halo: {
    position: 'absolute',
    left: 4,
    right: 4,
    top: 8,
    bottom: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(80, 80, 80, 0.28)',
  },
});
