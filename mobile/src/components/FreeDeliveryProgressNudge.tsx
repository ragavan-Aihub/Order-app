import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing } from '@/config/theme';
import {
  freeDeliveryProgress,
  type DeliveryShopSettings,
} from '@/utils/delivery-charge';

type FreeDeliveryProgressNudgeProps = {
  itemsSubtotal: number;
  shop: DeliveryShopSettings | null | undefined;
  /** Optional: tap opens catalog to add more items. */
  onAddMore?: () => void;
};

/**
 * Dynamic free-delivery progress (truck + message + bar), per cart UX mock.
 */
export function FreeDeliveryProgressNudge({
  itemsSubtotal,
  shop,
  onAddMore,
}: FreeDeliveryProgressNudgeProps) {
  const state = freeDeliveryProgress(itemsSubtotal, shop);
  if (!state) {
    return null;
  }

  const body = (
    <>
      <View style={styles.row}>
        <View style={styles.iconWell}>
          <Ionicons name="bicycle" size={18} color={colors.primary} />
        </View>
        <Text style={styles.message} numberOfLines={2}>
          {state.message}
        </Text>
        {onAddMore ? <Ionicons name="chevron-forward" size={16} color={colors.primary} /> : null}
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityValue={{
          min: 0,
          max: Math.round(state.freeFrom),
          now: Math.round(state.itemsSubtotal),
        }}
        accessibilityLabel={state.message}
      >
        <View style={[styles.fill, { width: `${Math.round(state.progress * 100)}%` }]} />
      </View>
    </>
  );

  if (onAddMore) {
    return (
      <Pressable
        onPress={onAddMore}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${state.message}. Add more items`}
      >
        {body}
      </Pressable>
    );
  }

  return <View style={styles.card}>{body}</View>;
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    gap: 8,
  },
  pressed: {
    opacity: 0.92,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconWell: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  track: {
    height: 8,
    borderRadius: 999,
    backgroundColor: '#E8E8EC',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
});
