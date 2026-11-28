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

      void (async () => {
        const check = await checkOrderEditable(blocking.id);
        if (check.state === 'closed') {
          // Delivered / cancelled — clear stale cache and start a new cart.
          forgetOpenOrder(blocking.id);
          refreshOpenOrder();
          addItem(product, quantity, extras);
          return;
        }

        if (!canModifyOrder(blocking)) {
          showAppDialog({
            title: 'Order already placed',
            message: `Order #${formatOrderNumber(blocking.order_number)} can no longer be changed.`,
            icon: 'lock-closed',
            tone: 'warning',
          });
          return;
        }

        markExpectingCartItems();
        if (editingOrderId === blocking.id) {
          addItem(product, quantity, extras);
          router.navigate('/cart');
          return;
        }

        goModifyOrder(blocking, beginEditOrder, {
          additions: [cartItemFromAdd(product, quantity, extras)],
          onClosed: (orderId) => {
            forgetOpenOrder(orderId);
            refreshOpenOrder();
          },
        });
      })();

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
