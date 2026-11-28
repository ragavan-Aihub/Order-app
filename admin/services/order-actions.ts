'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';

import { isSupabaseConfigured } from '@/config/env';
import { notifyOrderStatusPush } from '@/lib/order-status-push';
import { logAdminAudit } from '@/services/admin-audit';
import { createServerSupabaseClient } from '@/services/supabase/server';
import { NEXT_STATUSES, ORDER_STATUSES, type OrderStatus, type PaymentMethod } from '@/types/order';
import { formatOrderNumber } from '@/utils/format';

/** Keep revalidation tight — status/invoice save should not rebuild dashboard + customers. */
function revalidateOrder(orderId: string) {
  revalidatePath(`/orders/${orderId}`);
  revalidatePath('/orders');
}

const INVOICE_REQUIRED_MESSAGE = 'Prepare and save the invoice before marking this order packed.';

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  options?: {
    mode?: 'normal' | 'correct';
    cancelReason?: string | null;
    /** Collect payment in the same round-trip when advancing to delivered. */
    collectPayment?: 'cash' | 'upi';
  },
): Promise<{ error: string | null }> {
  if (!ORDER_STATUSES.some((item) => item.value === status)) {
    return { error: 'Invalid status.' };
  }

  const cancelReason = options?.cancelReason?.trim() || null;
  if (status === 'cancelled' && !cancelReason) {
    return { error: 'Choose a cancellation reason.' };
  }

  const collectPayment = options?.collectPayment;
  if (collectPayment && collectPayment !== 'cash' && collectPayment !== 'upi') {
    return { error: 'Choose Cash or UPI.' };
  }
  if (collectPayment && status !== 'delivered') {
    return { error: 'Payment can only be collected when marking delivered.' };
  }

  if (!isSupabaseConfigured) {
    return { error: 'Supabase is not configured.' };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.' };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, business_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || !profile.business_id) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: current } = await supabase
    .from('orders')
    .select('id, status, payment_method, refund_status, order_number, invoice_prepared_at')
    .eq('id', orderId)
    .eq('business_id', profile.business_id)
    .maybeSingle();

  if (!current) {
    return { error: 'Could not update this order.' };
  }

  const currentStatus = (current.status === 'preparing' ? 'confirmed' : current.status) as OrderStatus;
  if (options?.mode !== 'correct' && !NEXT_STATUSES[currentStatus].includes(status)) {
    return { error: 'That status change is not allowed.' };
  }

  if (
    (status === 'packed' || status === 'out_for_delivery' || status === 'delivered') &&
    currentStatus !== 'packed' &&
    currentStatus !== 'out_for_delivery' &&
    currentStatus !== 'delivered' &&
    !current.invoice_prepared_at
  ) {
    return { error: INVOICE_REQUIRED_MESSAGE };
  }

  const paid = current.payment_method === 'cash' || current.payment_method === 'upi';
  let refundStatus = current.refund_status ?? null;
  if (status === 'cancelled' && paid && refundStatus !== 'refunded') {
    refundStatus = 'pending';
  }
  if (status !== 'cancelled' && refundStatus !== 'refunded') {
    refundStatus = null;
  }

  const { data, error } = await supabase
    .from('orders')
    .update({
      status,
      cancel_reason: status === 'cancelled' ? cancelReason : null,
      refund_status: refundStatus,
      ...(collectPayment ? { payment_method: collectPayment } : {}),
    })
    .eq('id', orderId)
    .eq('business_id', profile.business_id)
    .select('id')
    .maybeSingle();

  if (error) {
    if (/Prepare and save the invoice/i.test(error.message)) {
      return { error: INVOICE_REQUIRED_MESSAGE };
    }
    return { error: error.message };
  }
  if (!data) {
    return { error: 'Could not update this order.' };
  }

  revalidateOrder(orderId);
  const orderLabel = formatOrderNumber(current.order_number ?? 0);
  const accessToken = session.access_token;
  const businessId = profile.business_id;
  const adminUserId = user.id;
  after(async () => {
    await notifyOrderStatusPush(orderId, status, accessToken);
    await logAdminAudit(
      { supabase, businessId, adminUserId },
      {
        action: options?.mode === 'correct' ? 'order.status_correct' : 'order.status_update',
        entityType: 'order',
        entityId: orderId,
        summary:
          options?.mode === 'correct'
            ? `Order #${orderLabel} status corrected to ${status}`
            : `Order #${orderLabel} → ${status}`,
        details: {
          from: currentStatus,
          to: status,
          cancel_reason: cancelReason,
          ...(collectPayment ? { payment_method: collectPayment } : {}),
        },
      },
    );
  });
  return { error: null };
}

export async function updateOrderPayment(
  orderId: string,
  paymentMethod: PaymentMethod,
): Promise<{ error: string | null }> {
  if (paymentMethod !== 'cash' && paymentMethod !== 'upi' && paymentMethod !== 'pending') {
    return { error: 'Choose Cash, UPI or Not yet.' };
  }

  if (!isSupabaseConfigured) {
    return { error: 'Supabase is not configured.' };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.' };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, business_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || !profile.business_id) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: current } = await supabase
    .from('orders')
    .select('id, status, payment_method, refund_status, order_number')
    .eq('id', orderId)
    .eq('business_id', profile.business_id)
    .maybeSingle();

  if (!current) {
    return { error: 'Could not update this order.' };
  }

  if (current.status === 'cancelled') {
    const collected = current.payment_method === 'cash' || current.payment_method === 'upi';
    return {
      error: collected
        ? 'Use Mark refunded for paid cancelled orders.'
        : 'Cancelled unpaid orders stay Not Applicable.',
    };
  }

  const { data, error } = await supabase
    .from('orders')
    .update({ payment_method: paymentMethod, refund_status: null })
    .eq('id', orderId)
    .eq('business_id', profile.business_id)
    .select('id')
    .maybeSingle();

  if (error) {
    return { error: error.message };
  }
  if (!data) {
    return { error: 'Could not update this order.' };
  }

  revalidateOrder(orderId);
  const businessId = profile.business_id;
  const adminUserId = user.id;
  const fromMethod = current.payment_method;
  const orderLabel = formatOrderNumber(current.order_number ?? 0);
  after(async () => {
    await logAdminAudit(
      { supabase, businessId, adminUserId },
      {
        action: 'order.payment_update',
        entityType: 'order',
        entityId: orderId,
        summary: `Order #${orderLabel} payment → ${paymentMethod}`,
        details: { from: fromMethod, to: paymentMethod },
      },
    );
  });
  return { error: null };
}

export async function updateOrderRefund(orderId: string): Promise<{ error: string | null }> {
  if (!isSupabaseConfigured) {
    return { error: 'Supabase is not configured.' };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.' };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, business_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || !profile.business_id) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: current } = await supabase
    .from('orders')
    .select('id, status, payment_method, refund_status, order_number')
    .eq('id', orderId)
    .eq('business_id', profile.business_id)
    .maybeSingle();

  if (!current) {
    return { error: 'Could not update this order.' };
  }

  const paid = current.payment_method === 'cash' || current.payment_method === 'upi';
  if (current.status !== 'cancelled' || !paid) {
    return { error: 'Refund applies only to paid cancelled orders.' };
  }
  if (current.refund_status === 'refunded') {
    return { error: 'Refund is already recorded.' };
  }

  const { data, error } = await supabase
    .from('orders')
    .update({ refund_status: 'refunded' })
    .eq('id', orderId)
    .eq('business_id', profile.business_id)
    .select('id')
    .maybeSingle();

  if (error) {
    return { error: error.message };
  }
  if (!data) {
    return { error: 'Could not update this order.' };
  }

  revalidateOrder(orderId);
  const businessId = profile.business_id;
  const adminUserId = user.id;
  const orderLabel = formatOrderNumber(current.order_number ?? 0);
  after(async () => {
    await logAdminAudit(
      { supabase, businessId, adminUserId },
      {
        action: 'order.refund_marked',
        entityType: 'order',
        entityId: orderId,
        summary: `Order #${orderLabel} marked refunded`,
      },
    );
  });
  return { error: null };
}

export async function replaceAdminOrderItems(
  orderId: string,
  items: Array<{
    productId: string;
    quantity: number;
    weightGrams?: number | null;
    volumeMl?: number | null;
    packOptionId?: string | null;
  }>,
  options?: {
    reason?: string | null;
    expectedRevision?: number | null;
    relaxedValidation?: boolean;
  },
): Promise<{ error: string | null; conflict?: boolean }> {
  if (!items.length) {
    return { error: 'Add at least one item.' };
  }
  if (
    items.some((item) => {
      const qty = Number(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        return true;
      }
      const rounded = Math.round(qty * 100) / 100;
      if (rounded > 100 || Math.abs(rounded - qty) > 1e-9) {
        return true;
      }
      return false;
    })
  ) {
    return { error: 'Check item quantities. Kg and liter can use up to 2 decimal places.' };
  }
  if (items.length > 15) {
    return { error: 'You can add up to 15 items in one order.' };
  }

  if (!isSupabaseConfigured) {
    return { error: 'Supabase is not configured.' };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.' };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, business_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || !profile.business_id) {
    return { error: 'You are not signed in as an admin.' };
  }

  const payload = items.map((item) => ({
    product_id: item.productId,
    quantity: item.quantity,
    weight_grams: item.weightGrams ?? null,
    volume_ml: item.volumeMl ?? null,
    pack_option_id: item.packOptionId ?? null,
  }));

  const { error } = await supabase.rpc('admin_replace_order_items', {
    p_order_id: orderId,
    p_items: payload,
    p_reason: options?.reason?.trim() || null,
    p_expected_items_revision: options?.expectedRevision ?? null,
    p_relaxed_validation: options?.relaxedValidation ?? false,
  });

  if (error) {
    if (/ORDER_STALE/i.test(error.message)) {
      return {
        error: 'This order was updated elsewhere. Reload the page and try again.',
        conflict: true,
      };
    }
    return { error: error.message };
  }

  revalidateOrder(orderId);
  return { error: null };
}

export async function markAdminInvoicePrepared(
  orderId: string,
  expectedRevision?: number | null,
): Promise<{ error: string | null; conflict?: boolean }> {
  if (!isSupabaseConfigured) {
    return { error: 'Supabase is not configured.' };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.' };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, business_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || !profile.business_id) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { error } = await supabase.rpc('admin_mark_invoice_prepared', {
    p_order_id: orderId,
    p_expected_items_revision: expectedRevision ?? null,
  });

  if (error) {
    if (/ORDER_STALE/i.test(error.message)) {
      return {
        error: 'This order was updated elsewhere. Reload the page and try again.',
        conflict: true,
      };
    }
    return { error: error.message };
  }

  revalidateOrder(orderId);
  return { error: null };
}

export async function waiveOrderDelivery(
  orderId: string,
  reason?: string | null,
): Promise<{ error: string | null }> {
  if (!isSupabaseConfigured) {
    return { error: 'Supabase is not configured.' };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.' };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, business_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || !profile.business_id) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select('id, order_number, delivery_charge, total_amount')
    .eq('id', orderId)
    .eq('business_id', profile.business_id)
    .maybeSingle();

  if (orderError || !order) {
    return { error: orderError?.message ?? 'Order not found.' };
  }

  const { error } = await supabase.rpc('admin_waive_order_delivery', {
    p_order_id: orderId,
    p_reason: reason?.trim() || null,
  });

  if (error) {
    return { error: error.message };
  }

  await logAdminAudit(
    { supabase, businessId: profile.business_id, adminUserId: user.id },
    {
      action: 'order.delivery_waive',
      entityType: 'order',
      entityId: orderId,
      summary: `Made delivery free on order ${formatOrderNumber(order.order_number)}`,
      details: {
        previous_delivery_charge: order.delivery_charge,
        previous_total: order.total_amount,
        reason: reason?.trim() || null,
      },
    },
  );

  revalidateOrder(orderId);
  return { error: null };
}

export async function restoreOrderDelivery(
  orderId: string,
  reason?: string | null,
): Promise<{ error: string | null }> {
  if (!isSupabaseConfigured) {
    return { error: 'Supabase is not configured.' };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.' };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, business_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || !profile.business_id) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select('id, order_number, total_amount')
    .eq('id', orderId)
    .eq('business_id', profile.business_id)
    .maybeSingle();

  if (orderError || !order) {
    return { error: orderError?.message ?? 'Order not found.' };
  }

  const { error } = await supabase.rpc('admin_restore_order_delivery', {
    p_order_id: orderId,
    p_reason: reason?.trim() || null,
  });

  if (error) {
    return { error: error.message };
  }

  await logAdminAudit(
    { supabase, businessId: profile.business_id, adminUserId: user.id },
    {
      action: 'order.delivery_restore',
      entityType: 'order',
      entityId: orderId,
      summary: `Restored delivery on order ${formatOrderNumber(order.order_number)}`,
      details: {
        previous_total: order.total_amount,
        reason: reason?.trim() || null,
      },
    },
  );

  revalidateOrder(orderId);
  return { error: null };
}

export async function revertAdminOrderToPlaced(
  orderId: string,
  expectedRevision?: number | null,
): Promise<{ error: string | null; conflict?: boolean }> {
  if (!isSupabaseConfigured) {
    return { error: 'Supabase is not configured.' };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.' };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, business_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || profile.role !== 'admin' || !profile.business_id) {
    return { error: 'You are not signed in as an admin.' };
  }

  const { error } = await supabase.rpc('admin_revert_order_to_placed', {
    p_order_id: orderId,
    p_expected_items_revision: expectedRevision ?? null,
  });

  if (error) {
    if (/ORDER_STALE/i.test(error.message)) {
      return {
        error: 'This order was updated elsewhere. Reload the page and try again.',
        conflict: true,
      };
    }
    return { error: error.message };
  }

  revalidateOrder(orderId);
  return { error: null };
}
