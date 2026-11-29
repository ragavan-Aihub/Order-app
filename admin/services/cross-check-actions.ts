'use server';

import { getAdminSession } from '@/services/supabase/admin-session';
import { createServerSupabaseClient } from '@/services/supabase/server';
import type { OrderItem } from '@/types/order';

const ITEM_COLUMNS =
  'id, order_id, product_id, product_name, product_price, quantity, subtotal, selling_type, selling_unit, pack_option_id, pack_weight_grams, weight_grams, volume_ml, created_at';

const CHUNK = 80;

/** Bulk-load order lines for the cross-check print (admin only, same business). */
export async function loadOrderItemsByOrderIds(
  orderIds: string[],
): Promise<{
  error: string | null;
  businessName: string;
  itemsByOrderId: Record<string, OrderItem[]>;
}> {
  const ids = [...new Set(orderIds.map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) {
    return { error: null, businessName: 'Shop', itemsByOrderId: {} };
  }

  const session = await getAdminSession();
  if ('error' in session || !session.profile.business_id) {
    return { error: 'You are not signed in as an admin.', businessName: 'Shop', itemsByOrderId: {} };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: 'Supabase is not configured.', businessName: 'Shop', itemsByOrderId: {} };
  }

  const businessId = session.profile.business_id;
  const { data: business } = await supabase
    .from('businesses')
    .select('business_name')
    .eq('id', businessId)
    .maybeSingle();
  const businessName = business?.business_name?.trim() || 'Shop';

  const allowed: string[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const { data, error } = await supabase
      .from('orders')
      .select('id')
      .eq('business_id', businessId)
      .in('id', chunk);
    if (error) {
      return { error: error.message, businessName, itemsByOrderId: {} };
    }
    for (const row of data ?? []) {
      allowed.push(row.id as string);
    }
  }

  const itemsByOrderId: Record<string, OrderItem[]> = {};
  for (const id of allowed) {
    itemsByOrderId[id] = [];
  }

  for (let i = 0; i < allowed.length; i += CHUNK) {
    const chunk = allowed.slice(i, i + CHUNK);
    const { data, error } = await supabase
      .from('order_items')
      .select(ITEM_COLUMNS)
      .in('order_id', chunk)
      .order('created_at', { ascending: true });

    if (error) {
      return { error: error.message, businessName, itemsByOrderId: {} };
    }

    for (const row of (data ?? []) as OrderItem[]) {
      itemsByOrderId[row.order_id] = itemsByOrderId[row.order_id] ?? [];
      itemsByOrderId[row.order_id].push(row);
    }
  }

  return { error: null, businessName, itemsByOrderId };
}
