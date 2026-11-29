import { router } from 'expo-router';

import type { CartItem } from '@/cart/CartContext';
import { showAppDialog } from '@/components/AppDialogHost';
import {
  enrichCartItemsForEdit,
  instantCartItemsForEdit,
  loadOrderItemsForEdit,
} from '@/cart/modify-order';
import { openOrderCartMessage, selectAddressForOrder } from '@/cart/open-cart-guard';
import { setModifyOpening } from '@/cart/modify-opening';
import { markExpectingCartItems } from '@/notifications/available-product-order';
import { isOrderShopModified } from '@/order-modifications/shop-modified';
import { checkOrderEditable, getMyOrderById, getOrderModifications } from '@/services/orders';
import {
  canModifyOrder,
  isOpenOrderStatus,
  orderLockedMessage,
  orderShopModifiedMessage,
  type Order,
  type OrderStatus,
  type OrderWithItems,
} from '@/types/order';
import { formatOrderNumber } from '@/utils/format';

type ModifyOptions = {
  skipConfirm?: boolean;
  additions?: CartItem[];
  /** Clear stale open-order cache when the server says this order is no longer editable. */
  onClosed?: (orderId: string) => void;
};

let modifyLock = false;
let modifyLockAt = 0;
const MODIFY_LOCK_MS = 8000;

export function tryLockModify() {
  const now = Date.now();
  if (modifyLock && now - modifyLockAt < MODIFY_LOCK_MS) {
    return false;
  }
  modifyLock = true;
  modifyLockAt = now;
  return true;
}

export function unlockModify() {
  modifyLock = false;
}

export function alertUpdateLimit(status: string) {
  showAppDialog({
    title: 'Modify limit reached',
    message: orderLockedMessage(status),
    icon: 'lock-closed',
    tone: 'warning',
  });
}

export function alertShopModified() {
  showAppDialog({
    title: 'Cannot modify',
    message: orderShopModifiedMessage(),
    icon: 'alert-circle',
    tone: 'warning',
  });
}

export function alertModifyDiscarded(status: OrderStatus | null, orderNumber: number | null) {
  const label = orderNumber ? `Order #${formatOrderNumber(orderNumber)}` : 'Your order';
  if (status === 'cancelled') {
    showAppDialog({
      title: `${label} was cancelled`,
      message: 'Your changes were not saved.',
      icon: 'close-circle',
      tone: 'danger',
    });
    return;
  }
  if (status === 'delivered') {
    showAppDialog({
      title: `${label} was delivered`,
      message: 'Your changes were not saved.',
      icon: 'checkmark-circle',
    });
    return;
  }
  if (status === 'out_for_delivery') {
    showAppDialog({
      title: `${label} is out for delivery`,
      message: 'Your changes were not saved. The order will arrive as originally placed.',
      icon: 'bicycle',
      tone: 'warning',
    });
    return;
  }
  showAppDialog({
    title: `${label} can no longer be changed`,
    message: 'Your changes were not saved.',
    icon: 'lock-closed',
    tone: 'warning',
  });
}

function orderWithItems(order: Order | OrderWithItems): OrderWithItems | undefined {
  if (!('order_items' in order) || !order.order_items.length) {
    return undefined;
  }
  return order;
}

type BeginEditOrder = (
  orderId: string,
  items: CartItem[],
  order?: Order,
  additions?: CartItem[],
) => void;

function openCartForEdit(
  order: Order,
  items: CartItem[],
  beginEditOrder: BeginEditOrder,
  additions?: CartItem[],
) {
  setModifyOpening(true, 'Loading your order…');
  // Hold the empty-cart redirect until React commits beginEditOrder items.
  markExpectingCartItems();
  beginEditOrder(order.id, items, order, additions);
  // Items are already in cart context — dismiss progress as soon as we navigate.
  if (items.length > 0) {
    setModifyOpening(false);
  }
  router.navigate('/cart');
  void selectAddressForOrder(order).catch(() => undefined);
  // Safety: cart also clears when items render; keep a backstop for empty restores.
  if (!items.length) {
    setTimeout(() => setModifyOpening(false), 12000);
  }
}

/** Leave cart after an optimistic open failed server checks. */
function leaveFailedEdit(orderId: string, onClosed?: (orderId: string) => void) {
  setModifyOpening(false);
  onClosed?.(orderId);
  try {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/orders');
    }
  } catch {
    router.replace('/orders');
  }
}

function backgroundEnrichEdit(
  order: OrderWithItems,
  beginEditOrder: BeginEditOrder,
  additions?: CartItem[],
) {
  // Prefer cache first so enrich does not wait on a full catalog fetch.
  void Promise.all([
    selectAddressForOrder(order).catch(() => undefined),
    enrichCartItemsForEdit(order),
    getMyOrderById(order.id).catch(() => null),
  ])
    .then(([, enriched, fresh]) => {
      if (enriched.length) {
        beginEditOrder(order.id, enriched, fresh ?? order, additions);
      }
    })
    .catch(() => undefined);
}

type ModifyGate = 'ok' | 'closed' | 'blocked' | 'verify_failed';

async function canEnterCustomerModify(
  order: Order | OrderWithItems,
  onClosed?: (orderId: string) => void,
): Promise<ModifyGate> {
  const [check, modsResult] = await Promise.all([
    checkOrderEditable(order.id),
    getOrderModifications(order.id).then(
      (mods) => ({ ok: true as const, mods }),
      () => ({ ok: false as const }),
    ),
  ]);

  if (check.state === 'closed') {
    onClosed?.(order.id);
    alertModifyDiscarded(check.status, check.orderNumber);
    return 'closed';
  }

  if (!canModifyOrder(order)) {
    if (isOpenOrderStatus(order.status)) {
      alertUpdateLimit(order.status);
    } else {
      onClosed?.(order.id);
      showAppDialog({
        title: 'Cannot modify',
        message: 'This order can no longer be changed.',
        icon: 'lock-closed',
        tone: 'warning',
      });
    }
    return 'blocked';
  }

  if (!modsResult.ok) {
    // Soft fail: cart can stay open; update-order will re-check on submit.
    return 'verify_failed';
  }

  if (isOrderShopModified(modsResult.mods)) {
    alertShopModified();
    return 'blocked';
  }

  return 'ok';
}

function enterModifyOrder(
  order: Order | OrderWithItems,
  beginEditOrder: BeginEditOrder,
  additions?: CartItem[],
  onClosed?: (orderId: string) => void,
) {
  if (!tryLockModify() && !additions?.length) {
    setModifyOpening(false);
    return;
  }

  const rejectIfClosed = (fresh: Order | OrderWithItems | null | undefined) => {
    const current = fresh ?? order;
    if (canModifyOrder(current) && isOpenOrderStatus(current.status)) {
      return false;
    }
    alertModifyDiscarded(
      (current.status as OrderStatus) ?? null,
      current.order_number ?? null,
    );
    leaveFailedEdit(order.id, onClosed);
    return true;
  };

  const snapshot = orderWithItems(order);
  if (snapshot) {
    const instant = instantCartItemsForEdit(snapshot);
    if (instant.length) {
      // Open cart immediately — verify + enrich in the background.
      openCartForEdit(order, instant, beginEditOrder, additions);
      void (async () => {
        try {
          const gate = await canEnterCustomerModify(order, onClosed);
          // Only leave when the order is definitely not editable — keep cart on soft verify fail.
          if (gate === 'closed' || gate === 'blocked') {
            leaveFailedEdit(order.id, onClosed);
            return;
          }
          backgroundEnrichEdit(snapshot, beginEditOrder, additions);
        } finally {
          unlockModify();
        }
      })();
      return;
    }
  }

  setModifyOpening(true, 'Loading your order…');
  void (async () => {
    try {
      const [gate, next] = await Promise.all([
        canEnterCustomerModify(order, onClosed),
        loadOrderItemsForEdit(order.id, undefined),
      ]);
      if (gate === 'closed' || gate === 'blocked') {
        setModifyOpening(false);
        return;
      }
      if (next === null) {
        throw new Error('Could not load that order.');
      }
      const fresh = (await getMyOrderById(order.id).catch(() => null)) ?? order;
      if (rejectIfClosed(fresh)) {
        return;
      }
      openCartForEdit(fresh, next, beginEditOrder, additions);
      void selectAddressForOrder(order).catch(() => undefined);
    } catch (error) {
      setModifyOpening(false);
      showAppDialog({
        title: 'Could not load',
        message: error instanceof Error ? error.message : 'Could not load that order.',
        icon: 'cloud-offline',
        tone: 'warning',
      });
    } finally {
      unlockModify();
    }
  })();
}

export function goModifyOrder(
  order: Order | OrderWithItems,
  beginEditOrder: BeginEditOrder,
  options?: ModifyOptions,
) {
  // Local gate only — do not wait on the network before the confirm / cart open.
  if (!canModifyOrder(order)) {
    setModifyOpening(false);
    if (isOpenOrderStatus(order.status)) {
      alertUpdateLimit(order.status);
    } else {
      options?.onClosed?.(order.id);
      showAppDialog({
        title: 'Cannot modify',
        message: 'This order can no longer be changed.',
        icon: 'lock-closed',
        tone: 'warning',
      });
    }
    return;
  }

  if (options?.skipConfirm) {
    setModifyOpening(true, 'Opening cart…');
    enterModifyOrder(order, beginEditOrder, options.additions, options.onClosed);
    return;
  }

  const orderLabel = order.order_number
    ? `order #${formatOrderNumber(order.order_number)}`
    : 'this order';
  showAppDialog({
    title: 'Modify this order?',
    message: options?.additions?.length
      ? `Add these items to ${orderLabel}? Your current order will be updated when you tap Update order.`
      : `Open the cart to change items on ${orderLabel}?`,
    icon: 'create',
    actions: [
      {
        label: 'Modify order',
        onPress: () => {
          setModifyOpening(true, 'Opening cart…');
          enterModifyOrder(order, beginEditOrder, options?.additions, options?.onClosed);
        },
      },
    ],
  });
}

export function promptOpenOrderModify(
  order: Order,
  beginEditOrder: BeginEditOrder,
) {
  showAppDialog({
    title: 'Open order',
    message: openOrderCartMessage(order),
    icon: 'bag-handle',
    actions: [
      {
        label: 'Modify',
        onPress: () => {
          goModifyOrder(order, beginEditOrder, { skipConfirm: true });
        },
      },
    ],
  });
}
