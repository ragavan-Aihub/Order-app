import Link from 'next/link';
import { notFound } from 'next/navigation';

import { CustomerActiveToggle } from '@/components/CustomerActiveToggle';
import { CustomerAddressBook } from '@/components/CustomerAddressBook';
import { CustomerDeleteButton } from '@/components/CustomerDeleteButton';
import { CustomerMergePanel } from '@/components/CustomerMergePanel';
import { getCustomerById } from '@/services/customers';
import { customerSourceLabel } from '@/types/customer';
import { formatDateTime, formatOrderNumber, formatPrice } from '@/utils/format';

export const dynamic = 'force-dynamic';

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const customer = await getCustomerById(id);

  if (!customer) {
    notFound();
  }

  const isGoogleLinked = Boolean(customer.auth_user_id);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/customers" className="text-sm font-medium text-emerald-800">
          ← All customers
        </Link>
        <h1 className="mt-2 text-2xl font-bold">{customer.name || 'Customer'}</h1>
        <p className="text-sm text-stone-500">{customer.email || '—'}</p>
        <p className="mt-1 text-stone-600">
          {customer.addresses.find((item) => item.is_default)?.mobile ||
            customer.addresses[0]?.mobile ||
            customer.mobile ||
            'No phone'}{' '}
          · {customerSourceLabel(customer.source)}
          {isGoogleLinked ? ' · Google account' : ''}
          {!customer.is_active ? ' · Inactive' : ''}
        </p>
        <p className="mt-1 text-sm text-stone-500">Created {formatDateTime(customer.created_at)}</p>
        {!customer.is_active ? (
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            This customer is inactive (no new admin orders). On Customers, choose the Inactive filter to find them, or
            Reactivate below.
          </p>
        ) : null}
        {isGoogleLinked ? (
          <p className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
            Addresses are owned by this Google customer in the app. Admin can place orders only to their saved
            addresses. Google accounts cannot be marked inactive here — they are cleared with go-live wipe.
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {customer.is_active ? (
            <Link
              href={`/customers/${customer.id}/orders/new`}
              className="inline-flex min-h-10 items-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Place order
            </Link>
          ) : null}
          <Link
            href={`/customers/${customer.id}/edit`}
            className="inline-flex min-h-10 items-center rounded-lg border border-stone-300 px-4 text-sm font-medium"
          >
            Edit
          </Link>
          <CustomerActiveToggle
            customerId={customer.id}
            isActive={customer.is_active}
            isGoogleLinked={isGoogleLinked}
          />
          {!isGoogleLinked ? (
            <CustomerDeleteButton
              customerId={customer.id}
              disabled={customer.orders.length > 0 || !customer.is_active}
            />
          ) : null}
        </div>
        {customer.is_active ? (
          <div className="mt-3">
            <CustomerMergePanel customerId={customer.id} isGoogleLinked={isGoogleLinked} />
          </div>
        ) : null}
      </div>

      <CustomerAddressBook
        customerId={customer.id}
        addresses={customer.addresses}
        receiverName={customer.name ?? ''}
        receiverPhone={
          customer.addresses.find((item) => item.is_default)?.mobile ||
          customer.addresses[0]?.mobile ||
          customer.mobile ||
          ''
        }
        readOnly={isGoogleLinked}
      />

      {customer.orders.length > 0 ? (
        <section className="max-w-xl space-y-2">
          <h2 className="text-base font-semibold">Recent orders</h2>
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
            {customer.orders.slice(0, 8).map((order) => (
              <li key={order.id}>
                <Link href={`/orders/${order.id}`} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span>
                    <span className="font-medium">{formatOrderNumber(order.order_number)}</span>
                    <span className="mt-0.5 block text-xs text-stone-500">{formatDateTime(order.created_at)}</span>
                  </span>
                  <span className="text-sm">{formatPrice(order.total_amount)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
