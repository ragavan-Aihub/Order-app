'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';

import { isSupabaseConfigured } from '@/config/env';
import { logAdminAudit } from '@/services/admin-audit';
import type { CustomerAddress } from '@/services/customers';
import { createServerSupabaseClient } from '@/services/supabase/server';
import { formatOrderNumber } from '@/utils/format';
import { ADMIN_CUSTOMER_SOURCE, CUSTOMER_SOURCES, normalizeMobile, type CustomerSource } from '@/types/customer';
import { composeAddressLine, isValidPincode, stateFromPincode } from '@/types/address';
import { ADMIN_ORDER_CHANNEL, type PaymentMethod } from '@/types/order';

export type ExistingCustomerMatch = {
  id: string;
  name: string | null;
  mobile: string | null;
  source: string;
  auth_user_id: string | null;
  orderCount: number;
  defaultAddress: string | null;
  addresses: CustomerAddress[];
};

type AdminContext = {
  supabase: NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>;
  businessId: string;
  adminUserId: string;
};

async function requireAdmin(): Promise<AdminContext | { error: string }> {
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

  return { supabase, businessId: profile.business_id, adminUserId: user.id };
}

function auditCtx(ctx: AdminContext) {
  return { supabase: ctx.supabase, businessId: ctx.businessId, adminUserId: ctx.adminUserId };
}

function revalidateCustomers(customerId?: string) {
  revalidatePath('/customers');
  if (customerId) {
    revalidatePath(`/customers/${customerId}`);
    revalidatePath(`/customers/${customerId}/edit`);
    revalidatePath(`/customers/${customerId}/orders/new`);
  }
  revalidatePath('/orders');
  revalidatePath('/');
}

async function buildCustomerMatch(
  ctx: AdminContext,
  person: {
    id: string;
    name: string | null;
    mobile: string | null;
    source: string;
    auth_user_id: string | null;
  },
): Promise<ExistingCustomerMatch> {
  const addressFilter = person.auth_user_id
    ? `customer_id.eq.${person.id},user_id.eq.${person.auth_user_id}`
    : `customer_id.eq.${person.id}`;

  const [{ data: addresses }, { count }] = await Promise.all([
    ctx.supabase
      .from('customer_addresses')
      .select(
        'id, user_id, customer_id, label, name, mobile, alt_mobile, house, locality, address, city, pincode, instructions, is_default, community_id',
      )
      .eq('business_id', ctx.businessId)
      .or(addressFilter)
      .order('is_default', { ascending: false }),
    ctx.supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', ctx.businessId)
      .eq('customer_id', person.id),
  ]);

  const seen = new Set<string>();
  const book = ((addresses ?? []) as CustomerAddress[]).filter((row) => {
    if (seen.has(row.id)) {
      return false;
    }
    seen.add(row.id);
    return true;
  });
  const preferred = book.find((item) => item.is_default) ?? book[0];
  return {
    id: person.id,
    name: person.name,
    mobile: person.mobile,
    source: person.source,
    auth_user_id: person.auth_user_id,
    orderCount: count ?? 0,
    defaultAddress: preferred
      ? composeAddressLine(
          preferred.house ?? '',
          preferred.address ?? '',
          preferred.locality ?? '',
          preferred.city ?? '',
          stateFromPincode(preferred.pincode),
        )
      : null,
    addresses: book,
  };
}

export async function findCustomerByMobile(mobile: string): Promise<{
  error: string | null;
  customer?: ExistingCustomerMatch;
  customers?: ExistingCustomerMatch[];
}> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const digits = normalizeMobile(mobile);
  if (digits.length !== 10) {
    return { error: null };
  }

  // Match account phone and receiver phones on saved addresses (two people can share a number).
  const [{ data: byAccount }, { data: addressHits }] = await Promise.all([
    ctx.supabase
      .from('customers')
      .select('id, name, mobile, source, auth_user_id, is_active')
      .eq('business_id', ctx.businessId)
      .eq('mobile', digits)
      .eq('is_active', true)
      .order('created_at', { ascending: true }),
    ctx.supabase
      .from('customer_addresses')
      .select('customer_id, user_id, mobile')
      .eq('business_id', ctx.businessId)
      .eq('mobile', digits),
  ]);

  const idSet = new Set<string>();
  for (const row of byAccount ?? []) {
    idSet.add(row.id as string);
  }

  const orphanAuthIds = new Set<string>();
  for (const row of addressHits ?? []) {
    if (row.customer_id) {
      idSet.add(row.customer_id as string);
    } else if (row.user_id) {
      orphanAuthIds.add(row.user_id as string);
    }
  }

  if (orphanAuthIds.size > 0) {
    const { data: byAuth } = await ctx.supabase
      .from('customers')
      .select('id, name, mobile, source, auth_user_id, is_active')
      .eq('business_id', ctx.businessId)
      .eq('is_active', true)
      .in('auth_user_id', [...orphanAuthIds]);
    for (const row of byAuth ?? []) {
      idSet.add(row.id as string);
    }
  }

  if (idSet.size === 0) {
    return { error: null };
  }

  const { data: people } = await ctx.supabase
    .from('customers')
    .select('id, name, mobile, source, auth_user_id, is_active')
    .eq('business_id', ctx.businessId)
    .eq('is_active', true)
    .in('id', [...idSet])
    .order('created_at', { ascending: true });

  const rows = people ?? [];
  if (rows.length === 0) {
    return { error: null };
  }

  // Prefer Google-linked first in the list for the single-customer convenience field.
  const ordered = [
    ...rows.filter((row) => Boolean(row.auth_user_id)),
    ...rows.filter((row) => !row.auth_user_id),
  ];

  const customers = await Promise.all(
    ordered.map((row) =>
      buildCustomerMatch(ctx, {
        id: row.id as string,
        name: row.name as string | null,
        mobile: row.mobile as string | null,
        source: row.source as string,
        auth_user_id: (row.auth_user_id as string | null) ?? null,
      }),
    ),
  );

  return {
    error: null,
    customer: customers[0],
    customers,
  };
}

export async function createCustomer(input: {
  name: string;
  /** Account phone — optional (email/app customers may have none). */
  mobile?: string;
  receiverName?: string;
  /** Delivery phone for the address row — required when account mobile is empty. */
  receiverMobile?: string;
  notes?: string;
  address?: string;
  pincode?: string;
  house?: string;
  locality?: string;
  city?: string;
}): Promise<{ error: string | null; id?: string; addressId?: string }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const name = input.name.trim();
  const accountMobile = normalizeMobile(input.mobile ?? '');
  const receiverMobile = normalizeMobile(input.receiverMobile ?? '');
  const receiverName = input.receiverName?.trim() || name;
  const notes = input.notes?.trim() || null;

  if (name.length < 2) {
    return { error: 'Enter the customer name.' };
  }
  if (accountMobile.length !== 10 && receiverMobile.length !== 10) {
    return { error: 'Enter a 10-digit mobile number for the customer or receiver.' };
  }

  const { data, error } = await ctx.supabase
    .from('customers')
    .insert({
      business_id: ctx.businessId,
      name,
      mobile: accountMobile.length === 10 ? accountMobile : null,
      source: ADMIN_CUSTOMER_SOURCE,
      notes,
    })
    .select('id')
    .maybeSingle();

  if (error || !data) {
    if (error?.code === '23505') {
      return { error: 'A customer with this mobile number already exists.' };
    }
    if (error?.code === '23514') {
      return {
        error:
          'That customer source is not enabled yet. In the SQL editor, run supabase/migrations/20260923000000_order_channels_sources.sql, then try again.',
      };
    }
    if (error?.message?.includes('schema cache') || error?.code === 'PGRST205') {
      return {
        error:
          'The customers table is not in this Supabase project yet. In the SQL editor, run supabase/migrations/20260922000000_admin_customers.sql, wait a few seconds, then try again.',
      };
    }
    return { error: error?.message ?? 'Could not create this customer.' };
  }

  const house = input.house?.trim() ?? '';
  const area = input.address?.trim() ?? '';
  const landmark = input.locality?.trim() ?? '';
  const pincode = input.pincode?.trim() ?? '';
  const addressMobile = receiverMobile.length === 10 ? receiverMobile : accountMobile;
  let addressId: string | undefined;
  if (house && area && isValidPincode(pincode)) {
    if (receiverName.length < 2) {
      return { error: 'Enter the receiver name for this address.', id: data.id };
    }
    if (addressMobile.length !== 10) {
      return { error: 'Enter a 10-digit receiver phone for this address.', id: data.id };
    }
    const { data: book, error: addressError } = await ctx.supabase
      .from('customer_addresses')
      .insert({
        customer_id: data.id,
        user_id: null,
        business_id: ctx.businessId,
        label: 'home',
        name: receiverName,
        mobile: addressMobile,
        house,
        locality: landmark || null,
        address: area,
        city: input.city?.trim() || null,
        pincode,
        is_default: true,
      })
      .select('id')
      .maybeSingle();
    if (addressError) {
      return { error: `Customer saved, but the address was not: ${addressError.message}`, id: data.id };
    }
    addressId = book?.id;
  }

  await logAdminAudit(auditCtx(ctx), {
    action: 'customer.create',
    entityType: 'customer',
    entityId: data.id,
    summary:
      accountMobile.length === 10
        ? `Added customer ${name} (${accountMobile})`
        : `Added customer ${name} (no account phone · delivery ${addressMobile})`,
  });
  revalidateCustomers(data.id);
  return { error: null, id: data.id, addressId };
}

export async function updateCustomer(
  customerId: string,
  input: { name: string; mobile: string; source: CustomerSource; notes?: string },
): Promise<{ error: string | null }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const name = input.name.trim();
  const mobile = normalizeMobile(input.mobile);
  const sourceOk = CUSTOMER_SOURCES.some((item) => item.value === input.source);
  const notes = input.notes?.trim() || null;

  if (name.length < 2) {
    return { error: 'Enter the customer name.' };
  }
  if (mobile.length !== 10) {
    return { error: 'Enter a 10-digit mobile number.' };
  }
  if (!sourceOk) {
    return { error: 'Choose how this customer was added.' };
  }

  const { data, error } = await ctx.supabase
    .from('customers')
    .update({ name, mobile, source: input.source, notes })
    .eq('id', customerId)
    .eq('business_id', ctx.businessId)
    .select('id, auth_user_id')
    .maybeSingle();

  if (error) {
    if (error.code === '23505') {
      return { error: 'A customer with this mobile number already exists.' };
    }
    return { error: error.message };
  }
  if (!data) {
    return { error: 'Could not update this customer.' };
  }

  if (data.auth_user_id) {
    await ctx.supabase.from('profiles').update({ name, mobile }).eq('id', data.auth_user_id).eq('role', 'customer');
  }

  await logAdminAudit(auditCtx(ctx), {
    action: 'customer.update',
    entityType: 'customer',
    entityId: customerId,
    summary: `Updated customer ${name}`,
  });
  revalidateCustomers(customerId);
  return { error: null };
}

export async function deleteCustomer(customerId: string): Promise<{ error: string | null }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const { data: doomed } = await ctx.supabase
    .from('customers')
    .select('name, auth_user_id')
    .eq('id', customerId)
    .eq('business_id', ctx.businessId)
    .maybeSingle();

  if (!doomed) {
    return { error: 'Customer not found.' };
  }
  if (doomed.auth_user_id) {
    return {
      error:
        'This is a Google-linked customer. Merge phone duplicates into them if needed — never delete the Google customer.',
    };
  }

  const { count } = await ctx.supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('customer_id', customerId)
    .eq('business_id', ctx.businessId);

  if ((count ?? 0) > 0) {
    return { error: 'This customer has orders. Cancel or keep the contact; do not delete it.' };
  }

  const { error } = await ctx.supabase.from('customers').delete().eq('id', customerId).eq('business_id', ctx.businessId);
  if (error) {
    return { error: error.message };
  }

  await logAdminAudit(auditCtx(ctx), {
    action: 'customer.delete',
    entityType: 'customer',
    entityId: customerId,
    summary: `Deleted customer ${doomed?.name ?? 'contact'}`,
  });
  revalidateCustomers();
  return { error: null };
}

/** Admin/phone customers only. Google-linked customers cannot be inactivated. */
export async function setCustomerActive(
  customerId: string,
  isActive: boolean,
): Promise<{ error: string | null }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const { data: person } = await ctx.supabase
    .from('customers')
    .select('id, name, mobile, auth_user_id, is_active, notes')
    .eq('id', customerId)
    .eq('business_id', ctx.businessId)
    .maybeSingle();

  if (!person) {
    return { error: 'Customer not found.' };
  }
  if (person.auth_user_id) {
    return {
      error:
        'Google-linked customers cannot be inactivated. Use merge for phone duplicates, or clear data at go-live.',
    };
  }

  if (person.is_active === isActive) {
    return { error: null };
  }

  const patch: { is_active: boolean; mobile?: null; notes?: string } = { is_active: isActive };
  if (!isActive) {
    const digits = normalizeMobile(person.mobile ?? '');
    // Free the unique mobile so another active contact can use it.
    patch.mobile = null;
    patch.notes = [
      (person.notes as string | null)?.trim(),
      digits.length === 10 ? `Marked inactive by admin (was mobile ${digits}).` : 'Marked inactive by admin.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const { error } = await ctx.supabase
    .from('customers')
    .update(patch)
    .eq('id', customerId)
    .eq('business_id', ctx.businessId);
  if (error) {
    return { error: error.message };
  }

  await logAdminAudit(auditCtx(ctx), {
    action: isActive ? 'customer.reactivate' : 'customer.inactivate',
    entityType: 'customer',
    entityId: customerId,
    summary: isActive
      ? `Reactivated customer ${person.name ?? customerId}`
      : `Inactivated customer ${person.name ?? customerId}`,
  });
  revalidateCustomers(customerId);
  return { error: null };
}

export type MergeCandidate = {
  id: string;
  name: string | null;
  mobile: string | null;
  email: string | null;
  source: string;
  auth_user_id: string | null;
  is_active: boolean;
  orderCount: number;
};

async function withOrderCounts(
  ctx: AdminContext,
  rows: Array<{
    id: string;
    name: string | null;
    mobile: string | null;
    email: string | null;
    source: string;
    auth_user_id: string | null;
    is_active: boolean;
  }>,
): Promise<MergeCandidate[]> {
  const out: MergeCandidate[] = [];
  for (const row of rows) {
    const { count } = await ctx.supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', ctx.businessId)
      .eq('customer_id', row.id);
    out.push({
      id: row.id,
      name: row.name,
      mobile: row.mobile,
      email: row.email,
      source: row.source,
      auth_user_id: row.auth_user_id,
      is_active: row.is_active,
      orderCount: count ?? 0,
    });
  }
  return out;
}

/**
 * Merge candidates: admin/phone (no auth) ↔ Google only, same mobile.
 * Also returns other Google accounts that share this mobile (phone assignment, not merge).
 */
export async function listMergeCandidates(customerId: string): Promise<{
  error: string | null;
  role?: 'google' | 'duplicate';
  candidates?: MergeCandidate[];
  googlePhoneConflicts?: MergeCandidate[];
}> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const { data: person } = await ctx.supabase
    .from('customers')
    .select('id, name, mobile, email, source, auth_user_id, is_active')
    .eq('id', customerId)
    .eq('business_id', ctx.businessId)
    .maybeSingle();

  if (!person) {
    return { error: 'Customer not found.' };
  }

  const role: 'google' | 'duplicate' = person.auth_user_id ? 'google' : 'duplicate';
  const digits = normalizeMobile(person.mobile ?? '');
  if (digits.length !== 10) {
    return { error: null, role, candidates: [], googlePhoneConflicts: [] };
  }

  const { data: rows } = await ctx.supabase
    .from('customers')
    .select('id, name, mobile, email, source, auth_user_id, is_active')
    .eq('business_id', ctx.businessId)
    .eq('mobile', digits)
    .eq('is_active', true)
    .neq('id', customerId);

  const peers = (rows ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string | null,
    mobile: row.mobile as string | null,
    email: (row.email as string | null) ?? null,
    source: row.source as string,
    auth_user_id: (row.auth_user_id as string | null) ?? null,
    is_active: row.is_active !== false,
  }));

  // Merge only admin/non-Google ↔ Google with exact same mobile.
  const mergePeers =
    role === 'google'
      ? peers.filter((row) => !row.auth_user_id)
      : peers.filter((row) => Boolean(row.auth_user_id));

  // Same mobile on two Google rows (rare under unique constraint; still surface if present).
  // Also detect via profiles.mobile when this customer is Google-linked.
  let googleConflicts = peers.filter((row) => Boolean(row.auth_user_id) && Boolean(person.auth_user_id));

  if (person.auth_user_id) {
    const { data: profileHits } = await ctx.supabase
      .from('profiles')
      .select('id, mobile')
      .eq('role', 'customer')
      .eq('mobile', digits)
      .neq('id', person.auth_user_id);

    const profileAuthIds = (profileHits ?? []).map((row) => row.id as string);
    if (profileAuthIds.length > 0) {
      const { data: byProfile } = await ctx.supabase
        .from('customers')
        .select('id, name, mobile, email, source, auth_user_id, is_active')
        .eq('business_id', ctx.businessId)
        .eq('is_active', true)
        .in('auth_user_id', profileAuthIds)
        .neq('id', customerId);

      const extra = (byProfile ?? [])
        .filter((row) => Boolean(row.auth_user_id))
        .map((row) => ({
          id: row.id as string,
          name: row.name as string | null,
          mobile: row.mobile as string | null,
          email: (row.email as string | null) ?? null,
          source: row.source as string,
          auth_user_id: (row.auth_user_id as string | null) ?? null,
          is_active: row.is_active !== false,
        }));

      const seen = new Set(googleConflicts.map((row) => row.id));
      for (const row of extra) {
        if (!seen.has(row.id)) {
          googleConflicts.push(row);
          seen.add(row.id);
        }
      }
    }
  }

  const [candidates, googlePhoneConflicts] = await Promise.all([
    withOrderCounts(ctx, mergePeers),
    withOrderCounts(ctx, googleConflicts),
  ]);

  return { error: null, role, candidates, googlePhoneConflicts };
}

/**
 * Two Google accounts share a phone: keeper keeps customers.mobile; other clears it.
 * Both stay active. No orders/addresses moved.
 */
export async function assignSharedMobileToGoogleCustomer(input: {
  keeperId: string;
  otherId: string;
}): Promise<{ error: string | null }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  if (input.keeperId === input.otherId) {
    return { error: 'Pick two different Google customers.' };
  }

  const [{ data: keeper }, { data: other }] = await Promise.all([
    ctx.supabase
      .from('customers')
      .select('id, name, mobile, notes, auth_user_id, is_active')
      .eq('id', input.keeperId)
      .eq('business_id', ctx.businessId)
      .maybeSingle(),
    ctx.supabase
      .from('customers')
      .select('id, name, mobile, notes, auth_user_id, is_active')
      .eq('id', input.otherId)
      .eq('business_id', ctx.businessId)
      .maybeSingle(),
  ]);

  if (!keeper || !other) {
    return { error: 'Customer not found.' };
  }
  if (!keeper.auth_user_id || !other.auth_user_id) {
    return { error: 'Both customers must be Google-linked.' };
  }
  if (keeper.is_active === false || other.is_active === false) {
    return { error: 'Both Google customers must be active.' };
  }

  const keeperMobile = normalizeMobile(keeper.mobile ?? '');
  const otherMobile = normalizeMobile(other.mobile ?? '');

  let shared = '';
  if (keeperMobile.length === 10 && otherMobile.length === 10 && keeperMobile === otherMobile) {
    shared = keeperMobile;
  } else if (keeperMobile.length === 10 && otherMobile.length !== 10) {
    shared = keeperMobile;
  } else if (otherMobile.length === 10 && keeperMobile.length !== 10) {
    shared = otherMobile;
  } else {
    // Fall back to profile mobiles when customer rows don't both hold the number.
    const [{ data: keeperProfile }, { data: otherProfile }] = await Promise.all([
      ctx.supabase.from('profiles').select('mobile').eq('id', keeper.auth_user_id).maybeSingle(),
      ctx.supabase.from('profiles').select('mobile').eq('id', other.auth_user_id).maybeSingle(),
    ]);
    const pm1 = normalizeMobile(keeperProfile?.mobile ?? '');
    const pm2 = normalizeMobile(otherProfile?.mobile ?? '');
    if (pm1.length === 10 && pm2.length === 10 && pm1 === pm2) {
      shared = pm1;
    } else if (pm1.length === 10) {
      shared = pm1;
    } else if (pm2.length === 10) {
      shared = pm2;
    }
  }

  if (shared.length !== 10) {
    return { error: 'Could not find a shared 10-digit mobile to assign.' };
  }

  if (keeperMobile !== shared) {
    const { error: keepError } = await ctx.supabase
      .from('customers')
      .update({ mobile: shared })
      .eq('id', keeper.id)
      .eq('business_id', ctx.businessId);
    if (keepError) {
      return { error: keepError.message };
    }
  }

  const { error: clearError } = await ctx.supabase
    .from('customers')
    .update({
      mobile: null,
      notes: [
        (other.notes as string | null)?.trim(),
        `Phone ${shared} assigned to Google customer ${keeper.id}.`,
      ]
        .filter(Boolean)
        .join('\n'),
    })
    .eq('id', other.id)
    .eq('business_id', ctx.businessId);
  if (clearError) {
    return { error: clearError.message };
  }

  await ctx.supabase
    .from('profiles')
    .update({ mobile: shared })
    .eq('id', keeper.auth_user_id)
    .eq('role', 'customer');

  const { data: otherProfile } = await ctx.supabase
    .from('profiles')
    .select('mobile')
    .eq('id', other.auth_user_id)
    .eq('role', 'customer')
    .maybeSingle();
  if (normalizeMobile(otherProfile?.mobile ?? '') === shared) {
    await ctx.supabase
      .from('profiles')
      .update({ mobile: null })
      .eq('id', other.auth_user_id)
      .eq('role', 'customer');
  }

  await logAdminAudit(auditCtx(ctx), {
    action: 'customer.assign_shared_mobile',
    entityType: 'customer',
    entityId: keeper.id as string,
    summary: `Assigned shared mobile ${shared} to ${keeper.name ?? keeper.id}; cleared from ${other.name ?? other.id}`,
    details: { keeper_id: keeper.id, other_id: other.id, mobile: shared },
  });
  revalidateCustomers(keeper.id as string);
  revalidateCustomers(other.id as string);
  return { error: null };
}

/**
 * Merge a phone/admin duplicate into the Google-linked survivor.
 * Moves orders + addresses, copies missing mobile/name fields, inactivates the duplicate.
 * Never deletes or inactivates the Google customer.
 */
export async function mergeIntoGoogleCustomer(input: {
  googleCustomerId: string;
  duplicateCustomerId: string;
}): Promise<{ error: string | null }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  if (input.googleCustomerId === input.duplicateCustomerId) {
    return { error: 'Pick two different customers to merge.' };
  }

  const [{ data: google }, { data: duplicate }] = await Promise.all([
    ctx.supabase
      .from('customers')
      .select('id, name, mobile, email, notes, auth_user_id, is_active, source')
      .eq('id', input.googleCustomerId)
      .eq('business_id', ctx.businessId)
      .maybeSingle(),
    ctx.supabase
      .from('customers')
      .select('id, name, mobile, email, notes, auth_user_id, is_active, source')
      .eq('id', input.duplicateCustomerId)
      .eq('business_id', ctx.businessId)
      .maybeSingle(),
  ]);

  if (!google || !duplicate) {
    return { error: 'Customer not found.' };
  }
  if (!google.auth_user_id) {
    return { error: 'The survivor must be the Google-linked customer.' };
  }
  if (google.is_active === false) {
    return { error: 'The Google customer is inactive. Reactivate them before merging.' };
  }
  if (duplicate.auth_user_id) {
    return {
      error:
        'Cannot merge two Google-linked customers. Use “Keep phone on this customer” to assign the shared number instead.',
    };
  }
  if (duplicate.is_active === false) {
    return { error: 'This admin customer is already inactive.' };
  }

  const googleMobile = normalizeMobile(google.mobile ?? '');
  const dupMobile = normalizeMobile(duplicate.mobile ?? '');
  if (dupMobile.length !== 10) {
    return { error: 'The admin customer must have a 10-digit mobile that matches the Google customer.' };
  }
  if (googleMobile.length === 10 && googleMobile !== dupMobile) {
    return { error: 'Mobiles do not match. Merge only when the admin and Google customers share the same number.' };
  }

  const patchGoogle: Record<string, string | null> = {};
  if (googleMobile.length !== 10) {
    patchGoogle.mobile = dupMobile;
  }
  if (!(google.name as string | null)?.trim() && (duplicate.name as string | null)?.trim()) {
    patchGoogle.name = (duplicate.name as string).trim();
  }
  if (!(google.email as string | null)?.trim() && (duplicate.email as string | null)?.trim()) {
    patchGoogle.email = (duplicate.email as string).trim();
  }
  const noteBits = [(google.notes as string | null)?.trim(), (duplicate.notes as string | null)?.trim()].filter(
    Boolean,
  );
  if (noteBits.length > 0) {
    patchGoogle.notes = noteBits.join('\n');
  }
  if (Object.keys(patchGoogle).length > 0) {
    const { error: googlePatchError } = await ctx.supabase
      .from('customers')
      .update(patchGoogle)
      .eq('id', google.id)
      .eq('business_id', ctx.businessId);
    if (googlePatchError) {
      return { error: googlePatchError.message };
    }
  }

  // Move orders onto the Google customer and attach the auth user when missing.
  const { error: orderMoveError } = await ctx.supabase
    .from('orders')
    .update({ customer_id: google.id, user_id: google.auth_user_id })
    .eq('customer_id', duplicate.id)
    .eq('business_id', ctx.businessId);
  if (orderMoveError) {
    return { error: orderMoveError.message };
  }

  // Move addresses: re-point to Google + auth user_id; keep at most 3 total.
  const [{ data: googleAddresses }, { data: dupAddresses }] = await Promise.all([
    ctx.supabase
      .from('customer_addresses')
      .select('id')
      .eq('business_id', ctx.businessId)
      .or(`customer_id.eq.${google.id},user_id.eq.${google.auth_user_id}`),
    ctx.supabase
      .from('customer_addresses')
      .select('id')
      .eq('business_id', ctx.businessId)
      .eq('customer_id', duplicate.id)
      .order('is_default', { ascending: false }),
  ]);

  const googleCount = (googleAddresses ?? []).length;
  const slots = Math.max(0, 3 - googleCount);
  const toMove = (dupAddresses ?? []).slice(0, slots);
  const toDrop = (dupAddresses ?? []).slice(slots);

  for (const row of toMove) {
    const { error: moveError } = await ctx.supabase
      .from('customer_addresses')
      .update({
        customer_id: google.id,
        user_id: google.auth_user_id,
        is_default: googleCount === 0 && row.id === toMove[0]?.id,
      })
      .eq('id', row.id)
      .eq('business_id', ctx.businessId);
    if (moveError) {
      return { error: moveError.message };
    }
  }
  for (const row of toDrop) {
    await ctx.supabase.from('customer_addresses').delete().eq('id', row.id).eq('business_id', ctx.businessId);
  }

  // Free the mobile unique key, then inactivate the duplicate (never delete Google).
  const { error: inactivateError } = await ctx.supabase
    .from('customers')
    .update({
      is_active: false,
      mobile: null,
      notes: [
        (duplicate.notes as string | null)?.trim(),
        `Merged into Google customer ${google.id}${dupMobile ? ` (was mobile ${dupMobile})` : ''}.`,
      ]
        .filter(Boolean)
        .join('\n'),
    })
    .eq('id', duplicate.id)
    .eq('business_id', ctx.businessId);
  if (inactivateError) {
    return { error: inactivateError.message };
  }

  await logAdminAudit(auditCtx(ctx), {
    action: 'customer.merge_into_google',
    entityType: 'customer',
    entityId: google.id as string,
    summary: `Merged ${duplicate.name ?? 'duplicate'} into Google customer ${google.name ?? google.id}`,
    details: { duplicate_id: duplicate.id, google_id: google.id },
  });
  revalidateCustomers(google.id as string);
  revalidateCustomers(duplicate.id as string);
  return { error: null };
}

function receiverKey(name: string, mobile: string) {
  return `${name.trim().toLowerCase().replace(/\s+/g, ' ')}|${normalizeMobile(mobile)}`;
}

const ADDRESS_SELECT =
  'id, user_id, customer_id, label, name, mobile, alt_mobile, house, locality, address, city, pincode, instructions, is_default, community_id';

export async function saveCustomerAddress(
  customerId: string,
  input: {
    id?: string;
    label: 'home' | 'work' | 'other';
    house: string;
    area?: string;
    landmark?: string;
    city?: string;
    pincode: string;
    name?: string;
    mobile?: string;
    instructions?: string;
    isDefault?: boolean;
  },
): Promise<{ error: string | null; address?: CustomerAddress }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const { data: customer } = await ctx.supabase
    .from('customers')
    .select('id, name, mobile, auth_user_id')
    .eq('id', customerId)
    .eq('business_id', ctx.businessId)
    .maybeSingle();

  if (!customer) {
    return { error: 'Customer not found.' };
  }
  if (customer.auth_user_id) {
    return {
      error:
        'This Google customer owns their address book. Ask them to add or edit addresses in the app — admin cannot change them.',
    };
  }

  const house = input.house.trim();
  const area = input.area?.trim() ?? '';
  const landmark = input.landmark?.trim() ?? '';
  const pincode = input.pincode.trim();
  if (house.length < 1) {
    return { error: 'Enter flat / house no. / building / block no.' };
  }
  if (area.length < 2) {
    return { error: 'Enter area / street / village.' };
  }
  if (!isValidPincode(pincode)) {
    return { error: 'Enter a 6-digit pincode.' };
  }

  const receiverName = input.name?.trim() || customer.name;
  const receiverMobile = normalizeMobile(input.mobile || customer.mobile);
  if (!receiverName || receiverName.length < 2) {
    return { error: 'Enter the receiver name.' };
  }
  if (receiverMobile.length !== 10) {
    return { error: 'Enter a 10-digit receiver phone number.' };
  }

  const { data: book } = await ctx.supabase
    .from('customer_addresses')
    .select('id, name, mobile')
    .eq('business_id', ctx.businessId)
    .eq('customer_id', customerId);
  const others = (book ?? []).filter((row) => row.id !== input.id);
  const duplicate = others.find(
    (row) => receiverKey(row.name ?? '', row.mobile ?? '') === receiverKey(receiverName, receiverMobile),
  );
  if (duplicate) {
    return {
      error: 'This receiver name and mobile already have an address. Edit that one instead of adding a duplicate.',
    };
  }

  // First address is always the default; receiver phone lives on the address row.
  const isDefault = others.length === 0 ? true : Boolean(input.isDefault);

  const row = {
    customer_id: customerId,
    user_id: customer.auth_user_id,
    business_id: ctx.businessId,
    label: input.label,
    name: receiverName,
    mobile: receiverMobile,
    house,
    locality: landmark || null,
    address: area,
    city: input.city?.trim() || null,
    pincode,
    instructions: input.instructions?.trim() || null,
    is_default: isDefault,
  };

  const result = input.id
    ? await ctx.supabase
        .from('customer_addresses')
        .update(row)
        .eq('id', input.id)
        .eq('customer_id', customerId)
        .eq('business_id', ctx.businessId)
        .select(ADDRESS_SELECT)
        .maybeSingle()
    : await ctx.supabase.from('customer_addresses').insert(row).select(ADDRESS_SELECT).maybeSingle();

  if (result.error || !result.data) {
    return { error: result.error?.message ?? 'Could not save the address.' };
  }

  await logAdminAudit(auditCtx(ctx), {
    action: input.id ? 'customer.address_update' : 'customer.address_create',
    entityType: 'customer',
    entityId: customerId,
    summary: input.id ? `Updated address for ${customer.name}` : `Added address for ${customer.name}`,
  });
  revalidateCustomers(customerId);
  return { error: null, address: result.data as CustomerAddress };
}

export async function deleteCustomerAddress(
  customerId: string,
  addressId: string,
): Promise<{ error: string | null }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const { data: customer } = await ctx.supabase
    .from('customers')
    .select('id, auth_user_id')
    .eq('id', customerId)
    .eq('business_id', ctx.businessId)
    .maybeSingle();

  if (!customer) {
    return { error: 'Customer not found.' };
  }
  if (customer.auth_user_id) {
    return {
      error:
        'This Google customer owns their address book. Ask them to manage addresses in the app.',
    };
  }

  const { error } = await ctx.supabase
    .from('customer_addresses')
    .delete()
    .eq('id', addressId)
    .eq('customer_id', customerId)
    .eq('business_id', ctx.businessId);

  if (error) {
    return { error: error.message };
  }

  await logAdminAudit(auditCtx(ctx), {
    action: 'customer.address_delete',
    entityType: 'customer',
    entityId: customerId,
    summary: 'Removed a customer address',
  });
  revalidateCustomers(customerId);
  return { error: null };
}

export async function createAdminOrder(input: {
  customerId: string;
  /** Delivery contact on the order (required). May differ from customers.mobile (email app sign-in). */
  contactName: string;
  contactMobile: string;
  addressId?: string;
  house?: string;
  area?: string;
  landmark?: string;
  city?: string;
  address?: string;
  pincode?: string;
  notes?: string;
  items: Array<{ productId: string; quantity: number; weightGrams?: number; volumeMl?: number; packOptionId?: string }>;
  paymentMethod?: PaymentMethod;
}): Promise<{ error: string | null; orderId?: string }> {
  const ctx = await requireAdmin();
  if ('error' in ctx) {
    return { error: ctx.error };
  }

  const { data: customer } = await ctx.supabase
    .from('customers')
    .select('id, name, mobile, auth_user_id, is_active')
    .eq('id', input.customerId)
    .eq('business_id', ctx.businessId)
    .maybeSingle();

  if (!customer) {
    return { error: 'Customer not found.' };
  }
  if (customer.is_active === false) {
    return { error: 'This customer was merged/inactivated. Use the Google-linked customer instead.' };
  }

  const orderContactName = input.contactName.trim();
  const orderMobile = normalizeMobile(input.contactMobile);
  if (orderContactName.length < 2) {
    return { error: 'Enter the receiver name for this delivery.' };
  }
  if (orderMobile.length !== 10) {
    return { error: 'Enter a 10-digit mobile number for this delivery.' };
  }

  const state = stateFromPincode(input.pincode ?? '');
  let deliveryAddress = composeAddressLine(
    input.house ?? '',
    input.area ?? input.address ?? '',
    input.landmark ?? '',
    input.city ?? '',
    state,
  );
  let pincode = input.pincode?.trim() ?? '';
  let communityId: string | undefined;

  const { data: books } = await ctx.supabase
    .from('customer_addresses')
    .select('id, house, locality, address, city, pincode, community_id, customer_id, user_id, name, mobile')
    .eq('business_id', ctx.businessId)
    .or(
      [
        `customer_id.eq.${customer.id}`,
        customer.auth_user_id ? `user_id.eq.${customer.auth_user_id}` : null,
      ]
        .filter(Boolean)
        .join(','),
    );

  const owned = (books ?? []).filter(
    (row) => row.customer_id === customer.id || (customer.auth_user_id && row.user_id === customer.auth_user_id),
  );

  // Google-linked customers own their address book: admin may only order to a saved address.
  if (customer.auth_user_id) {
    if (owned.length === 0) {
      return {
        error:
          'This Google customer has no saved address yet. Ask them to add one in the app before placing an admin order.',
      };
    }
    if (!input.addressId) {
      return {
        error: 'Choose one of this Google customer’s saved addresses. Admin cannot invent a new delivery address.',
      };
    }
  }

  const book = input.addressId
    ? owned.find((row) => row.id === input.addressId)
    : owned.find((row) => row.pincode === pincode && row.community_id) ?? owned.find((row) => row.community_id);

  if (input.addressId) {
    if (!book) {
      return { error: 'Choose a saved address or enter one.' };
    }
    deliveryAddress = composeAddressLine(
      book.house ?? '',
      book.address ?? '',
      book.locality ?? '',
      book.city ?? '',
      stateFromPincode(book.pincode),
    );
    pincode = book.pincode;
  }
  if (book?.community_id) {
    communityId = book.community_id as string;
  }

  if (deliveryAddress.length < 4 || pincode.length < 4) {
    return { error: 'Enter a delivery address and pincode.' };
  }

  const notes = input.notes?.trim();
  if (notes) {
    deliveryAddress = `${deliveryAddress}\n\nOrder notes: ${notes}`;
  }

  const usableItems = input.items.filter((item) => item.quantity >= 0.01);
  if (usableItems.length === 0) {
    return { error: 'Add at least one product.' };
  }

  const productIds = [...new Set(usableItems.map((item) => item.productId))];
  const { data: products } = await ctx.supabase
    .from('products')
    .select('id, name, price, selling_type, price_per_kg, price_per_liter, available, active')
    .eq('business_id', ctx.businessId)
    .in('id', productIds);

  if (!products || products.length !== productIds.length) {
    return { error: 'One of the products is missing.' };
  }

  const unavailable = products.find((product) => !product.available || product.active === false);
  if (unavailable) {
    return { error: `${unavailable.name} is not available.` };
  }

  const [{ data: packRows }, { data: weightRows }, { data: volumeRows }] = await Promise.all([
    ctx.supabase
      .from('product_pack_options')
      .select('id, product_id, weight_grams, selling_price, is_active')
      .in('product_id', productIds),
    ctx.supabase
      .from('product_weight_options')
      .select('product_id, weight_grams, is_active')
      .in('product_id', productIds),
    ctx.supabase
      .from('product_volume_options')
      .select('product_id, volume_ml, is_active')
      .in('product_id', productIds),
  ]);

  const lines: Array<{
    product_id: string;
    product_name: string;
    product_price: number;
    quantity: number;
    weight_grams: number | null;
    volume_ml: number | null;
    pack_option_id: string | null;
    subtotal: number;
  }> = [];
  for (const item of usableItems) {
    const product = products.find((row) => row.id === item.productId)!;
    const type =
      product.selling_type === 'kg' || product.selling_type === 'liter' || product.selling_type === 'fixed_pack'
        ? product.selling_type
        : 'quantity';
    if (type === 'kg') {
      const grams = item.weightGrams ?? 0;
      const validOption = (weightRows ?? []).some(
        (row) => row.product_id === product.id && row.is_active && row.weight_grams === grams,
      );
      if (!validOption) {
        return { error: `Choose a weight option for ${product.name}.` };
      }
      const qty = Math.round(item.quantity * 100) / 100;
      if (!Number.isFinite(qty) || qty < 0.01 || qty > 100 || Math.abs(qty - item.quantity) > 1e-9) {
        return { error: `Check the quantity for ${product.name} (up to 2 decimal places).` };
      }
      const perKg = Number(product.price_per_kg ?? product.price);
      lines.push({
        product_id: product.id,
        product_name: product.name,
        product_price: perKg,
        quantity: qty,
        weight_grams: grams,
        volume_ml: null,
        pack_option_id: null,
        subtotal: Math.round(perKg * (grams / 1000) * qty * 100) / 100,
      });
      continue;
    }
    if (type === 'liter') {
      const ml = item.volumeMl ?? 0;
      const validOption = (volumeRows ?? []).some(
        (row) => row.product_id === product.id && row.is_active && row.volume_ml === ml,
      );
      if (!validOption) {
        return { error: `Choose a volume option for ${product.name}.` };
      }
      const qty = Math.round(item.quantity * 100) / 100;
      if (!Number.isFinite(qty) || qty < 0.01 || qty > 100 || Math.abs(qty - item.quantity) > 1e-9) {
        return { error: `Check the quantity for ${product.name} (up to 2 decimal places).` };
      }
      const perL = Number(product.price_per_liter ?? product.price);
      lines.push({
        product_id: product.id,
        product_name: product.name,
        product_price: perL,
        quantity: qty,
        weight_grams: null,
        volume_ml: ml,
        pack_option_id: null,
        subtotal: Math.round(perL * (ml / 1000) * qty * 100) / 100,
      });
      continue;
    }
    if (type === 'fixed_pack') {
      const pack = (packRows ?? []).find((row) => row.id === item.packOptionId && row.is_active);
      if (!pack) {
        return { error: `Choose a pack size for ${product.name}.` };
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) {
        return { error: `Check the quantity for ${product.name}.` };
      }
      const unit = Number(pack.selling_price);
      lines.push({
        product_id: product.id,
        product_name: product.name,
        product_price: unit,
        quantity: item.quantity,
        weight_grams: null,
        volume_ml: null,
        pack_option_id: pack.id,
        subtotal: Math.round(unit * item.quantity * 100) / 100,
      });
      continue;
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) {
      return { error: `Check the quantity for ${product.name}.` };
    }
    lines.push({
      product_id: product.id,
      product_name: product.name,
      product_price: Number(product.price),
      quantity: item.quantity,
      weight_grams: null,
      volume_ml: null,
      pack_option_id: null,
      subtotal: Number(product.price) * item.quantity,
    });
  }
  const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
  const paymentMethod: PaymentMethod =
    input.paymentMethod === 'cash' || input.paymentMethod === 'upi' ? input.paymentMethod : 'pending';
  const seeded = await ctx.supabase.rpc('ensure_order_channels');
  if (seeded.error && seeded.error.code !== 'PGRST202') {
    return { error: seeded.error.message };
  }

  const { data: order, error: orderError } = await ctx.supabase
    .from('orders')
    .insert({
      business_id: ctx.businessId,
      user_id: customer.auth_user_id,
      customer_id: customer.id,
      customer_name: orderContactName,
      mobile: orderMobile,
      delivery_address: deliveryAddress,
      pincode,
      total_amount: total,
      status: 'new',
      channel: ADMIN_ORDER_CHANNEL,
      payment_method: paymentMethod,
      ...(communityId ? { community_id: communityId } : {}),
    })
    .select('id, order_number')
    .maybeSingle();

  if (orderError || !order) {
    if (orderError?.code === '23503') {
      const missingChannel = /order_channels/i.test(`${orderError.message} ${orderError.details ?? ''}`);
      if (missingChannel || seeded.error?.code === 'PGRST202') {
        return {
          error:
            'The Phone order channel is not in the database yet. Open the Supabase SQL editor, paste supabase/migrations/20260923000000_order_channels_sources.sql, run it, then create the order again.',
        };
      }
      return { error: orderError.details ?? orderError.message ?? 'Could not create the order.' };
    }
    return { error: orderError?.message ?? 'Could not create the order.' };
  }

  const { error: itemsError } = await ctx.supabase.from('order_items').insert(
    lines.map((line) => ({
      order_id: order.id,
      product_id: line.product_id,
      product_name: line.product_name,
      product_price: line.product_price,
      quantity: line.quantity,
      subtotal: line.subtotal,
      weight_grams: line.weight_grams,
      volume_ml: line.volume_ml,
      pack_option_id: line.pack_option_id,
    })),
  );

  if (itemsError) {
    await ctx.supabase.from('orders').delete().eq('id', order.id).eq('business_id', ctx.businessId);
    return { error: itemsError.message };
  }

  const { error: totalsError } = await ctx.supabase.rpc('order_apply_delivery_totals', {
    p_order_id: order.id,
  });
  if (totalsError) {
    await ctx.supabase.from('orders').delete().eq('id', order.id).eq('business_id', ctx.businessId);
    return { error: totalsError.message };
  }

  const orderId = order.id as string;
  const orderLabel = formatOrderNumber(order.order_number ?? 0);
  const customerName = customer.name as string;
  const customerId = customer.id as string;
  const itemCount = lines.length;
  const audit = auditCtx(ctx);
  after(async () => {
    await logAdminAudit(audit, {
      action: 'order.create_admin',
      entityType: 'order',
      entityId: orderId,
      summary: `Created order #${orderLabel} for ${customerName}`,
      details: { customer_id: customerId, item_count: itemCount },
    });
  });
  revalidatePath(`/orders/${orderId}`);
  revalidatePath('/orders');
  revalidatePath(`/customers/${customerId}`);
  return { error: null, orderId };
}
