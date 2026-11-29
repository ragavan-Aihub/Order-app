import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { showAppDialog } from '@/components/AppDialogHost';

import { loadCart, loadEditingOrderId, saveCart, saveEditingOrderId } from '@/cart/cart-storage';
import {
  CART_LIMIT_ITEMS,
  CART_LIMIT_QTY,
  MAX_CART_ITEMS,
  MAX_ITEM_QTY,
} from '@/cart/limits';
import { findOpenOrderForSelectedAddress } from '@/cart/open-cart-guard';
import { getSelectedAddress, subscribeAddressBook } from '@/cart/address-book';
import { checkOrderEditable, getMyOrderById } from '@/services/orders';
import { isOpenOrderStatus, type Order } from '@/types/order';
import type { Product } from '@/types/product';
import { lineStockUnits, maxLineQty, stockLimitOf, stockMessage, unitSizeOf } from '@/utils/stock';
import { cartLineKey, cartLineTotal, sellingTypeOf } from '@/utils/selling-units';

export type CartItem = {
  product: Product;
  quantity: number;
  weightGrams?: number | null;
  volumeMl?: number | null;
  packOptionId?: string | null;
  packWeightGrams?: number | null;
};

export type RowChange = { kind: 'new' } | { kind: 'changed'; from: number } | null;

type CartContextValue = {
  items: CartItem[];
  itemCount: number;
  totalAmount: number;
  editingOrderId: string | null;
  editingItemsRevision: number | null;
  openOrder: Order | null;
  openOrderBlock: Order | null;
  openOrderReady: boolean;
  cartReady: boolean;
  addItem: (
    product: Product,
    quantity?: number,
    extras?: { weightGrams?: number; volumeMl?: number; packOptionId?: string; packWeightGrams?: number },
  ) => boolean;
  increase: (productId: string, lineKey?: string) => void;
  decrease: (productId: string, lineKey?: string) => void;
  remove: (productId: string, lineKey?: string) => void;
  replaceItems: (next: CartItem[]) => void;
  clearCart: () => void;
  beginEditOrder: (orderId: string, next: CartItem[], order?: Order, additions?: CartItem[]) => void;
  markOrderSaved: (next: CartItem[]) => void;
  clearEditOrder: () => void;
  syncEditingItemsRevision: (revision: number) => void;
  forgetOpenOrder: (orderId: string) => void;
  refreshOpenOrder: () => void;
  resumeEdit: boolean;
  takeResumeEdit: () => void;
  hasOrderChanges: boolean;
  canRevertEdit: boolean;
  revertEditChanges: () => boolean;
  rowChange: (productId: string) => RowChange;
};

const CartContext = createContext<CartContextValue | null>(null);

function unitsOfProduct(items: CartItem[], productId: string, exceptKey?: string): number {
  return items.reduce((sum, item) => {
    if (item.product.id !== productId || (exceptKey && cartLineKey(item) === exceptKey)) {
      return sum;
    }
    return sum + lineStockUnits(item);
  }, 0);
}

function reservedUnitsOf(original: CartItem[] | null | undefined, productId: string): number {
  if (!original?.length) {
    return 0;
  }
  return unitsOfProduct(original, productId);
}

function mergeCartLine(items: CartItem[], incoming: CartItem, reservedUnits: number): CartItem[] {
  const key = cartLineKey(incoming);
  const existing = items.find((item) => cartLineKey(item) === key);
  const others = unitsOfProduct(items, incoming.product.id, key);
  const size = unitSizeOf(incoming.product, { weightGrams: incoming.weightGrams, volumeMl: incoming.volumeMl });
  const max = maxLineQty(incoming.product.stock_qty, reservedUnits, others, size);
  if (max < 1 && !existing) {
    return items;
  }
  if (!existing) {
    return [...items, { ...incoming, quantity: Math.min(incoming.quantity, max) }];
  }
  return items.map((item) =>
    cartLineKey(item) === key
      ? { ...item, quantity: Math.min(max, item.quantity + incoming.quantity) }
      : item,
  );
}

function clampCart(items: CartItem[], opts?: { allowMissingUnitSize?: boolean }) {
  return items
    .filter((item) => {
      if (item.product.available === false) {
        return false;
      }
      // Order restore may lack weight/volume until catalog enrich — keep the line.
      if (!opts?.allowMissingUnitSize) {
        if (sellingTypeOf(item.product) === 'kg' && (item.weightGrams ?? 0) <= 0) {
          return false;
        }
        if (sellingTypeOf(item.product) === 'liter' && (item.volumeMl ?? 0) <= 0) {
          return false;
        }
      }
      return item.quantity > 0;
    })
    .slice(0, MAX_CART_ITEMS)
    .map((item) => ({
      ...item,
      quantity: Math.min(MAX_ITEM_QTY, Math.max(1, Math.floor(item.quantity))),
    }));
}

function cartFingerprint(items: CartItem[]) {
  return clampCart(items, { allowMissingUnitSize: true })
    .map((item) => `${cartLineKey(item)}:${item.quantity}:${item.weightGrams ?? 0}:${item.volumeMl ?? 0}`)
    .sort()
    .join('|');
}

function notifyLimit(kind: 'items' | 'qty') {
  showAppDialog({
    title: 'Order limit',
    message: kind === 'items' ? CART_LIMIT_ITEMS : CART_LIMIT_QTY,
    icon: 'alert-circle',
    tone: 'warning',
  });
}

function notifyStock(left: number, sellingType?: string | null) {
  showAppDialog({
    title: 'Not available',
    message: stockMessage(left, sellingType),
    icon: 'alert-circle',
    tone: 'warning',
  });
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editingItemsRevision, setEditingItemsRevision] = useState<number | null>(null);
  const [openOrder, setOpenOrder] = useState<Order | null>(null);
  const [ready, setReady] = useState(false);
  const [savedFingerprint, setSavedFingerprint] = useState<string | null>(null);
  const [originalItems, setOriginalItems] = useState<CartItem[] | null>(null);
  const [openOrderReady, setOpenOrderReady] = useState(false);
  const [openOrderCheck, setOpenOrderCheck] = useState(0);
  const [resumeEdit, setResumeEdit] = useState(false);
  const takeResumeEdit = useCallback(() => setResumeEdit(false), []);
  const refreshOpenOrder = useCallback(() => setOpenOrderCheck((count) => count + 1), []);

  const clearEditSession = useCallback(() => {
    setEditingOrderId(null);
    setEditingItemsRevision(null);
    setSavedFingerprint(null);
    setOriginalItems(null);
    setItems([]);
    setResumeEdit(false);
  }, []);

  const beginEditOrder = useCallback((orderId: string, next: CartItem[], order?: Order, additions?: CartItem[]) => {
    // Soft clamp: never drop existing order lines for missing kg/liter size on restore.
    const original = clampCart(next, { allowMissingUnitSize: true });
    const merged = clampCart(
      (additions ?? []).reduce(
        (rows, line) => mergeCartLine(rows, line, reservedUnitsOf(original, line.product.id)),
        original,
      ),
      { allowMissingUnitSize: true },
    );
    // Keep the session ready immediately — do not flip openOrderReady false (that
    // races with findOpenOrder and can wipe the cart for several seconds).
    if (order?.id === orderId) {
      setOpenOrder(order);
      setOpenOrderReady(true);
    }
    setEditingOrderId(orderId);
    setEditingItemsRevision(order?.items_revision ?? 0);
    setItems(merged);
    setSavedFingerprint(cartFingerprint(original));
    setOriginalItems(original);
    void getMyOrderById(orderId)
      .then((fresh) => {
        if (fresh?.items_revision != null) {
          setEditingItemsRevision(fresh.items_revision);
        }
      })
      .catch(() => undefined);
  }, []);

  const clearCart = useCallback(() => {
    setEditingOrderId(null);
    setEditingItemsRevision(null);
    setItems([]);
    setSavedFingerprint(null);
    setOriginalItems(null);
  }, []);

  const markOrderSaved = useCallback((next: CartItem[]) => {
    const clamped = clampCart(next);
    setItems(clamped);
    setSavedFingerprint(cartFingerprint(clamped));
    setOriginalItems(clamped);
  }, []);

  useEffect(() => {
    Promise.all([loadCart(), loadEditingOrderId()])
      .then(([stored, edit]) => {
        const restored = clampCart(stored);
        const changed = Boolean(
          edit?.fingerprint && restored.length && cartFingerprint(restored) !== edit.fingerprint,
        );
        if (edit && changed) {
          void checkOrderEditable(edit.orderId)
            .then((check) => {
              if (check.state === 'closed') {
                setItems([]);
                void saveEditingOrderId(null);
                return;
              }
              setItems(restored);
              setEditingOrderId(edit.orderId);
              setEditingItemsRevision(edit.itemsRevision ?? null);
              setSavedFingerprint(edit.fingerprint);
              setOriginalItems(edit.items ? clampCart(edit.items) : null);
              setResumeEdit(true);
              void getMyOrderById(edit.orderId)
                .then((fresh) => {
                  if (!fresh || !isOpenOrderStatus(fresh.status)) {
                    setItems([]);
                    setEditingOrderId(null);
                    setEditingItemsRevision(null);
                    setSavedFingerprint(null);
                    setOriginalItems(null);
                    setResumeEdit(false);
                    void saveEditingOrderId(null);
                    return;
                  }
                  if (fresh.items_revision != null) {
                    setEditingItemsRevision(fresh.items_revision);
                  }
                })
                .catch(() => undefined);
            })
            .catch(() => {
              setItems([]);
              void saveEditingOrderId(null);
            });
          return;
        }
        if (edit) {
          setItems([]);
          Promise.all([saveCart([]), saveEditingOrderId(null)]).catch(() => undefined);
          return;
        }
        setItems(restored);
      })
      .catch(() => setItems([]))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) {
      return;
    }
    saveEditingOrderId(
      editingOrderId,
      savedFingerprint,
      editingOrderId ? originalItems : null,
      editingOrderId ? editingItemsRevision : null,
    ).catch(() => undefined);
  }, [editingItemsRevision, editingOrderId, originalItems, ready, savedFingerprint]);

  useEffect(() => {
    let cancelled = false;
    const refresh = async (reload: boolean) => {
      try {
        if (editingOrderId) {
          // Edit mode: stay ready and keep items. Verify closed status in the
          // background — do not block or clear on a slow/missed address lookup.
          setOpenOrderReady(true);
          const check = await checkOrderEditable(editingOrderId);
          if (cancelled) {
            return;
          }
          if (check.state === 'closed') {
            clearEditSession();
            setOpenOrder(null);
            setOpenOrderReady(true);
            void saveEditingOrderId(null);
            return;
          }
          const open = await findOpenOrderForSelectedAddress(reload).catch(() => null);
          if (cancelled) {
            return;
          }
          if (open?.id === editingOrderId) {
            setOpenOrder((current) => {
              if (
                current &&
                current.id === open.id &&
                current.status === open.status &&
                current.total_amount === open.total_amount &&
                current.customer_address_id === open.customer_address_id &&
                current.update_count === open.update_count &&
                (current.items_revision ?? 0) === (open.items_revision ?? 0)
              ) {
                return current;
              }
              return open;
            });
          }
          return;
        }

        setOpenOrderReady(false);
        const open = await findOpenOrderForSelectedAddress(reload);
        if (cancelled) {
          return;
        }

        setOpenOrder((current) => {
          if (
            current &&
            open &&
            current.id === open.id &&
            current.status === open.status &&
            current.total_amount === open.total_amount &&
            current.customer_address_id === open.customer_address_id &&
            current.update_count === open.update_count &&
            (current.items_revision ?? 0) === (open.items_revision ?? 0)
          ) {
            return current;
          }
          return open;
        });
        setOpenOrderReady(true);
      } catch {
        if (!cancelled) {
          if (!editingOrderId) {
            setOpenOrder(null);
          }
          setOpenOrderReady(true);
        }
      }
    };
    void refresh(openOrderCheck === 0 || !getSelectedAddress());
    const unsubscribe = subscribeAddressBook(() => {
      if (!editingOrderId) {
        setOpenOrderReady(false);
      }
      void refresh(false);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [clearEditSession, editingOrderId, openOrderCheck]);

  useEffect(() => {
    if (editingOrderId && editingItemsRevision === null && openOrder?.id === editingOrderId) {
      setEditingItemsRevision(openOrder.items_revision ?? 0);
    }
  }, [editingItemsRevision, editingOrderId, openOrder]);

  useEffect(() => {
    if (!openOrderReady || !editingOrderId) {
      return;
    }
    // Keep editing while address/open-order lookup is still catching up (openOrder null).
    if (!openOrder) {
      return;
    }
    if (editingOrderId === openOrder.id) {
      // Only drop the session when this same order is no longer open.
      if (!isOpenOrderStatus(openOrder.status)) {
        clearEditSession();
        void saveEditingOrderId(null);
      }
      return;
    }
    // A different open order at the selected address must not wipe an active edit.
  }, [clearEditSession, editingOrderId, openOrder, openOrderReady]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    saveCart(items).catch(() => undefined);
  }, [items, ready]);

  const value = useMemo<CartContextValue>(() => {
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const totalAmount = items.reduce((sum, item) => sum + cartLineTotal(item), 0);
    const editing = Boolean(openOrder && editingOrderId === openOrder.id);
    const originalQty = new Map((originalItems ?? []).map((item) => [item.product.id, item.quantity]));

    return {
      items,
      itemCount,
      totalAmount,
      editingOrderId,
      editingItemsRevision,
      openOrder,
      openOrderBlock:
        editing || !openOrder || !isOpenOrderStatus(openOrder.status) ? null : openOrder,
      openOrderReady,
      cartReady: ready,
      hasOrderChanges: Boolean(
        editing &&
          savedFingerprint !== null &&
          items.length > 0 &&
          cartFingerprint(items) !== savedFingerprint,
      ),
      canRevertEdit: Boolean(editing && originalItems?.length),
      revertEditChanges() {
        if (!editing || !originalItems?.length) {
          return false;
        }
        setItems(originalItems);
        return true;
      },
      rowChange(productId) {
        if (!editing || !originalItems) {
          return null;
        }
        const before = originalQty.get(productId);
        if (before === undefined) {
          return { kind: 'new' };
        }
        const now = items.find((item) => item.product.id === productId)?.quantity;
        return now !== undefined && now !== before ? { kind: 'changed', from: before } : null;
      },
      addItem(product, quantity = 1, extras) {
        if (product.available === false) {
          return false;
        }
        const type = sellingTypeOf(product);
        const add = Math.max(1, Math.floor(quantity));
        const nextLine: CartItem = {
          product,
          quantity: add,
          weightGrams: extras?.weightGrams ?? (type === 'kg' ? 0 : null),
          volumeMl: extras?.volumeMl ?? (type === 'liter' ? 0 : null),
          packOptionId: extras?.packOptionId ?? null,
          packWeightGrams: extras?.packWeightGrams ?? null,
        };
        const key = cartLineKey(nextLine);
        const reserved = editing ? reservedUnitsOf(originalItems, product.id) : 0;
        const size = unitSizeOf(product, { weightGrams: nextLine.weightGrams, volumeMl: nextLine.volumeMl });
        const existing = items.find((item) => cartLineKey(item) === key);
        const others = unitsOfProduct(items, product.id, key);
        const lineMax = maxLineQty(product.stock_qty, reserved, others, size);
        const remaining = Math.max(0, (stockLimitOf(product.stock_qty) ?? 0) + reserved - others);
        const wanted = (existing?.quantity ?? 0) + add;
        if (!existing && items.length >= MAX_CART_ITEMS) {
          notifyLimit('items');
          return false;
        }
        if (wanted > lineMax) {
          if (lineMax < MAX_ITEM_QTY) {
            notifyStock(remaining, type);
          } else {
            notifyLimit('qty');
          }
          return false;
        }
        setItems((current) => mergeCartLine(current, nextLine, reserved));
        return true;
      },
      increase(productId, lineKey) {
        setItems((current) => {
          const key = lineKey ?? productId;
          const existing = current.find((item) => cartLineKey(item) === key);
          if (!existing) {
            return current;
          }
          const reserved = editing ? reservedUnitsOf(originalItems, existing.product.id) : 0;
          const others = unitsOfProduct(current, existing.product.id, key);
          const size = unitSizeOf(existing.product, {
            weightGrams: existing.weightGrams,
            volumeMl: existing.volumeMl,
          });
          const lineMax = maxLineQty(existing.product.stock_qty, reserved, others, size);
          if (existing.quantity >= lineMax) {
            if (lineMax < MAX_ITEM_QTY) {
              notifyStock(
                Math.max(0, (stockLimitOf(existing.product.stock_qty) ?? 0) + reserved - others),
                sellingTypeOf(existing.product),
              );
            } else {
              notifyLimit('qty');
            }
            return current;
          }
          return current.map((item) =>
            cartLineKey(item) === key ? { ...item, quantity: item.quantity + 1 } : item,
          );
        });
      },
      decrease(productId, lineKey) {
        setItems((current) =>
          current
            .map((item) => {
              const key = lineKey ?? productId;
              if (cartLineKey(item) !== key) {
                return item;
              }
              return { ...item, quantity: item.quantity - 1 };
            })
            .filter((item) => item.quantity > 0),
        );
      },
      remove(productId, lineKey) {
        const key = lineKey ?? productId;
        setItems((current) => current.filter((item) => cartLineKey(item) !== key));
      },
      replaceItems(next) {
        const usable = next.filter((item) => item.product.available !== false && item.quantity > 0);
        if (usable.length > MAX_CART_ITEMS) {
          notifyLimit('items');
        } else if (usable.some((item) => item.quantity > MAX_ITEM_QTY)) {
          notifyLimit('qty');
        }
        setItems(clampCart(next));
      },
      clearCart,
      beginEditOrder,
      markOrderSaved,
      refreshOpenOrder,
      resumeEdit,
      takeResumeEdit,
      clearEditOrder() {
        setEditingOrderId(null);
        setEditingItemsRevision(null);
        setSavedFingerprint(null);
        setOriginalItems(null);
      },
      syncEditingItemsRevision(revision: number) {
        setEditingItemsRevision(revision);
      },
      forgetOpenOrder(orderId: string) {
        setOpenOrder((current) => (current?.id === orderId ? null : current));
        if (editingOrderId === orderId) {
          clearEditSession();
          void saveEditingOrderId(null);
        }
      },
    };
  }, [
    beginEditOrder,
    clearCart,
    clearEditSession,
    editingOrderId,
    editingItemsRevision,
    items,
    markOrderSaved,
    openOrder,
    openOrderReady,
    originalItems,
    ready,
    refreshOpenOrder,
    resumeEdit,
    savedFingerprint,
    takeResumeEdit,
  ]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used inside CartProvider');
  }
  return context;
}
