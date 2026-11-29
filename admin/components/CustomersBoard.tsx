'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import { TableScroll } from '@/components/TableScroll';
import type { CustomerListItem } from '@/services/customers';
import { customerSourceLabel } from '@/types/customer';
import { formatDateTime } from '@/utils/format';

type StatusFilter = 'all' | 'active' | 'inactive';

const statusFilters: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
];

export function CustomersBoard({ customers }: { customers: CustomerListItem[] }) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');

  const filtered = useMemo(() => {
    const byStatus =
      statusFilter === 'all'
        ? customers
        : customers.filter((customer) =>
            statusFilter === 'active' ? customer.is_active : !customer.is_active,
          );
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return byStatus;
    }
    return byStatus.filter((customer) =>
      [
        customer.name ?? '',
        customer.mobile ?? '',
        customer.phone ?? '',
        customer.email ?? '',
        customer.defaultAddress ?? '',
        customer.source ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [customers, query, statusFilter]);

  return (
    <div className="space-y-4">
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search name, phone, or email"
        className="min-h-11 w-full max-w-md rounded-lg border border-stone-300 bg-white px-3 py-2"
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Customer status">
        {statusFilters.map((item) => {
          const selected = statusFilter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              aria-pressed={selected}
              className={
                selected
                  ? 'min-h-9 rounded-lg bg-stone-900 px-3 text-sm font-medium text-white'
                  : 'min-h-9 rounded-lg border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 hover:bg-stone-50'
              }
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-stone-200 bg-white p-6 text-stone-600">
          No customers match this filter.
        </div>
      ) : (
        <div>
          <div className="space-y-3 md:hidden">
            {filtered.map((customer) => (
              <Link
                key={customer.id}
                href={`/customers/${customer.id}`}
                className="block rounded-xl border border-stone-200 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{customer.name || 'No name'}</p>
                    <p className="text-sm text-stone-500">{customer.email || '—'}</p>
                  </div>
                  <p className="text-sm font-medium text-emerald-800">View</p>
                </div>
                <p className="mt-2 text-sm text-stone-700">Phone: {customer.phone || '—'}</p>
                <p className="mt-1 text-sm text-emerald-800">
                  {customerSourceLabel(customer.source)}
                  {customer.auth_user_id ? ' · Google' : ''}
                  {!customer.is_active ? ' · Inactive' : ''}
                </p>
                <p className="mt-2 text-sm text-stone-700">
                  {customer.defaultAddress ? (
                    <>
                      <span className="font-medium text-emerald-800">Default · </span>
                      {customer.defaultAddress}
                    </>
                  ) : (
                    'No saved address'
                  )}
                </p>
                <p className="mt-1 text-sm text-stone-500">
                  Created {formatDateTime(customer.created_at)}
                </p>
                <p className="mt-1 text-sm text-stone-500">
                  {customer.addressCount}/3 addresses · {customer.orderCount} orders
                  {customer.lastOrderAt ? ` · Last order ${formatDateTime(customer.lastOrderAt)}` : ''}
                </p>
              </Link>
            ))}
          </div>
          <div className="hidden md:block">
            <TableScroll>
              <table className="w-full min-w-[52rem] text-left text-base">
                <thead className="bg-stone-50 text-stone-600">
                  <tr>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Phone</th>
                    <th className="px-4 py-3 font-medium">Source</th>
                    <th className="px-4 py-3 font-medium">Default address</th>
                    <th className="px-4 py-3 font-medium">Saved</th>
                    <th className="px-4 py-3 font-medium">Orders</th>
                    <th className="px-4 py-3 font-medium">Created</th>
                    <th className="px-4 py-3 font-medium">Last order</th>
                    <th className="px-4 py-3 font-medium"> </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((customer) => (
                    <tr key={customer.id} className="border-t border-stone-200 align-top">
                      <td className="px-4 py-3">
                        <p className={`font-medium ${customer.is_active ? '' : 'text-stone-400'}`}>
                          {customer.name || 'No name'}
                          {!customer.is_active ? (
                            <span className="ml-2 text-xs font-medium uppercase tracking-wide text-amber-700">
                              Inactive
                            </span>
                          ) : null}
                        </p>
                        <p className="text-sm text-stone-500">{customer.email || '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-stone-700">{customer.phone || '—'}</td>
                      <td className="px-4 py-3 text-stone-700">
                        {customerSourceLabel(customer.source)}
                        {customer.auth_user_id ? (
                          <span className="mt-0.5 block text-xs text-sky-800">Google</span>
                        ) : null}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-stone-700">
                        {customer.defaultAddress ? (
                          <>
                            <span className="mb-0.5 block text-xs font-medium uppercase tracking-wide text-emerald-800">
                              Default
                            </span>
                            {customer.defaultAddress}
                          </>
                        ) : (
                          'No saved address'
                        )}
                      </td>
                      <td className="px-4 py-3">{customer.addressCount}/3</td>
                      <td className="px-4 py-3">{customer.orderCount}</td>
                      <td className="px-4 py-3 text-stone-600">{formatDateTime(customer.created_at)}</td>
                      <td className="px-4 py-3 text-stone-600">
                        {customer.lastOrderAt ? formatDateTime(customer.lastOrderAt) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Link href={`/customers/${customer.id}`} className="font-medium text-emerald-800">
                          View
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </div>
        </div>
      )}
    </div>
  );
}
