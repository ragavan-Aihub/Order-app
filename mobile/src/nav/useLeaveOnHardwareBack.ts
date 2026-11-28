import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { BackHandler } from 'react-native';

import { hapticTap } from '@/utils/haptics';

/** Android system back uses the same leave path as the header back control. */
export function useLeaveOnHardwareBack(leave: () => void) {
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        hapticTap();
        leaveRef.current();
        return true;
      });
      return () => subscription.remove();
    }, []),
  );
}
