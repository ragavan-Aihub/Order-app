export type OrderStatus =
  | 'new'
  | 'confirmed'
  | 'packed'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentMethod = 'pending' | 'cash' | 'upi';

export type Order = {
  id: string;
  order_number: number;
  business_id: string;
  customer_name: string;
  mobile: string;
  delivery_address: string;
  pincode: string;
  total_amount: number;
  delivery_charge?: number | null;
  delivery_charge_listed?: number | null;
  delivery_charge_waived?: boolean | null;
  status: OrderStatus;
  payment_method: PaymentMethod;
  cancel_reason: string | null;
  invoice_prepared_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderItem = {
  id: string;
  product_id?: string | null;
  product_name: string;
  product_price?: number | null;
  quantity: number;
  subtotal: number;
  selling_type?: string | null;
  selling_unit?: string | null;
  pack_weight_grams?: number | null;
  weight_grams?: number | null;
  volume_ml?: number | null;
  image_url?: string | null;
};

export type OrderWithItems = Order & {
  order_items: OrderItem[];
  latest_delivery_attempt?: {
    outcome: 'delivered' | 'not_delivered';
    reason_text: string;
    next_action: string;
    created_at: string;
  } | null;
};

export const ORDER_STATUSES: { value: OrderStatus; label: string }[] = [
  { value: 'new', label: 'Placed' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'packed', label: 'Packed' },
  { value: 'out_for_delivery', label: 'Out for delivery' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  new: ['cancelled'],
  confirmed: ['cancelled'],
  packed: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export function orderStatusLabel(status: string): string {
  const value = status === 'preparing' ? 'confirmed' : status;
  return ORDER_STATUSES.find((item) => item.value === value)?.label ?? status;
}
