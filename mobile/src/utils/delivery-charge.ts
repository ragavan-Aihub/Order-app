import { formatPrice } from '@/utils/format';

export type DeliveryShopSettings = {
  delivery_charge?: number | null;
  free_delivery_min_order?: number | null;
};

export function deliveryChargeOf(value: unknown): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    return 0;
  }
  return Math.round(amount * 100) / 100;
}

export function freeDeliveryMinOf(value: unknown): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    return 0;
  }
  return Math.round(amount * 100) / 100;
}

export type DeliveryBreakdown = {
  itemsSubtotal: number;
  listedCharge: number;
  charged: number;
  freeQualified: boolean;
  billTotal: number;
};

export function computeDeliveryBreakdown(
  itemsSubtotal: number,
  shop: DeliveryShopSettings | null | undefined,
): DeliveryBreakdown {
  const items = Math.max(0, Math.round(itemsSubtotal * 100) / 100);
  const listed = deliveryChargeOf(shop?.delivery_charge);
  const freeFrom = freeDeliveryMinOf(shop?.free_delivery_min_order);
  const freeQualified = freeFrom > 0 && items + 1e-9 >= freeFrom;
  const charged =
    listed <= 0 ? 0 : freeQualified ? 0 : listed;
  const billTotal = Math.round((items + charged) * 100) / 100;
  return {
    itemsSubtotal: items,
    listedCharge: listed,
    charged,
    freeQualified,
    billTotal,
  };
}

/** Minimum order compares payable total (items + delivery when delivery applies). */
export function billTotalForMinCheck(
  itemsSubtotal: number,
  shop: DeliveryShopSettings | null | undefined,
): number {
  return computeDeliveryBreakdown(itemsSubtotal, shop).billTotal;
}

export function freeDeliveryNudgeAmount(
  itemsSubtotal: number,
  freeFrom: number,
): number | null {
  if (freeFrom <= 0) {
    return null;
  }
  const gap = freeFrom - itemsSubtotal;
  if (gap <= 0) {
    return null;
  }
  return Math.ceil(gap);
}

export function freeDeliveryNudgeMessage(
  itemsSubtotal: number,
  shop: DeliveryShopSettings | null | undefined,
): string | null {
  return freeDeliveryProgress(itemsSubtotal, shop)?.message ?? null;
}

/** Progress toward free-delivery threshold for the cart UI indicator. */
export function freeDeliveryProgress(
  itemsSubtotal: number,
  shop: DeliveryShopSettings | null | undefined,
): {
  freeFrom: number;
  itemsSubtotal: number;
  /** 0–1 fill for the progress bar. */
  progress: number;
  remaining: number | null;
  qualified: boolean;
  message: string;
} | null {
  const listed = deliveryChargeOf(shop?.delivery_charge);
  const freeFrom = freeDeliveryMinOf(shop?.free_delivery_min_order);
  if (listed <= 0 || freeFrom <= 0) {
    return null;
  }
  const items = Math.max(0, Math.round(itemsSubtotal * 100) / 100);
  const { freeQualified } = computeDeliveryBreakdown(items, shop);
  // Once free delivery is earned, hide the nudge — bill row already shows Free.
  if (freeQualified) {
    return null;
  }
  const remaining = freeDeliveryNudgeAmount(items, freeFrom);
  if (remaining == null) {
    return null;
  }
  const progress = Math.min(1, Math.max(0, items / freeFrom));
  return {
    freeFrom,
    itemsSubtotal: items,
    progress,
    remaining,
    qualified: false,
    message: `Add ${formatPrice(remaining)} more for free delivery`,
  };
}

export function showDeliveryRow(shop: DeliveryShopSettings | null | undefined): boolean {
  return deliveryChargeOf(shop?.delivery_charge) > 0;
}