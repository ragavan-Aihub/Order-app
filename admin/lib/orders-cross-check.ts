import type { Order, OrderItem, OrderStatus } from '@/types/order';
import { normalizeStatus } from '@/types/order-workflow';

/** Pending-delivery statuses eligible for the cross-check print (never delivered/cancelled). */
export const CROSS_CHECK_STATUSES: readonly OrderStatus[] = [
  'new',
  'confirmed',
  'packed',
  'out_for_delivery',
] as const;

export function isCrossCheckStatus(status: string): boolean {
  return (CROSS_CHECK_STATUSES as readonly string[]).includes(normalizeStatus(status));
}

export function filterCrossCheckOrders(orders: Order[]): Order[] {
  return orders.filter((order) => isCrossCheckStatus(order.status));
}

export type CrossCheckOrder = Order & {
  order_items: OrderItem[];
};
