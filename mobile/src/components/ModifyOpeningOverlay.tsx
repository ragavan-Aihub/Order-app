import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';

import {
  isModifyOpening,
  modifyOpeningLabel,
  subscribeModifyOpening,
} from '@/cart/modify-opening';
import { colors, radius, shadow, spacing } from '@/config/theme';

/** Full-screen progress while modify-order navigates into the cart. */
export function ModifyOpeningOverlay() {
  const [open, setOpen] = useState(isModifyOpening);
  const [label, setLabel] = useState(modifyOpeningLabel);

  useEffect(() => {
    return subscribeModifyOpening(() => {
      setOpen(isModifyOpening());
      setLabel(modifyOpeningLabel());
    });
  }, []);

  if (!open) {
    return null;
  }

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop} accessibilityViewIsModal accessibilityLabel={label}>
        <View style={styles.card}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.title}>{label}</Text>
          <Text style={styles.hint}>This can take a few seconds</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    padding: spacing.lg,
  },
  card: {
    minWidth: 220,
    maxWidth: 320,
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    ...shadow,
  },
  title: {
    marginTop: spacing.xs,
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  hint: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
