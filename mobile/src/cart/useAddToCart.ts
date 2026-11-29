import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { cartItemFromAdd, type CartAddExtras } from '@/cart/add-line';
import { showAppDialog } from '@/components/AppDialogHost';
import { useCart } from '@/cart/CartContext';
import { goModifyOrder } from '@/cart/modify-flow';
import { markExpectingCartItems } from '@/notifications/available-product-order';
import { checkOrderEditable } from '@/services/orders';
import type { Product } from '@/types/product';
import { canModifyOrder } from '@/types/order';
import { formatOrderNumber } from '@/utils/format';

export function useAddToCart() {
  const {
    addItem,
    beginEditOrder,
    editingOrderId,
    forgetOpenOrder,
    openOrderBlock,
    refreshOpenOrder,
  } = useCart();

  useFocusEffect(
    useCallback(() => {
      refreshOpenOrder();
    }, [refreshOpenOrder]),
  );

  return useCallback(
    (product: Product, quantity = 1, extras?: CartAddExtras) => {
      if (product.available === false) {
        return false;
      }
      const blocking = openOrderBlock;
      if (!blocking) {
        return addItem(product, quantity, extras);
      }

      // Local gate only — show confirm immediately (no network wait before the dialog).
      if (!canModifyOrder(blocking)) {
        showAppDialog({
          title: 'Order already placed',
          message: `Order #${formatOrderNumber(blocking.order_number)} can no longer be changed.`,
          icon: 'lock-closed',
          tone: 'warning',
        });
        void checkOrderEditable(blocking.id).then((check) => {
          if (check.state === 'closed') {
            forgetOpenOrder(blocking.id);
            refreshOpenOrder();
          }
        });
        return false;
      }

      markExpectingCartItems();
      if (editingOrderId === blocking.id) {
        addItem(product, quantity, extras);
        router.navigate('/cart');
        return true;
      }

      // Keep confirm so the user understands why edit cart opens.
      goModifyOrder(blocking, beginEditOrder, {
        additions: [cartItemFromAdd(product, quantity, extras)],
        onClosed: (orderId) => {
          forgetOpenOrder(orderId);
          refreshOpenOrder();
          addItem(product, quantity, extras);
        },
      });

      return true;
    },
    [
      addItem,
      beginEditOrder,
      editingOrderId,
      forgetOpenOrder,
      openOrderBlock,
      refreshOpenOrder,
    ],
  );
}
