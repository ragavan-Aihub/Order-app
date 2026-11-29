'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Spinner, useActionNotice } from '@/components/ActionNotice';
import {
  assignSharedMobileToGoogleCustomer,
  listMergeCandidates,
  mergeIntoGoogleCustomer,
  type MergeCandidate,
} from '@/services/customer-actions';
import { customerSourceLabel } from '@/types/customer';

export function CustomerMergePanel({
  customerId,
  isGoogleLinked,
}: {
  customerId: string;
  isGoogleLinked: boolean;
}) {
  const router = useRouter();
  const notice = useActionNotice();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<'google' | 'duplicate' | null>(null);
  const [candidates, setCandidates] = useState<MergeCandidate[]>([]);
  const [googleConflicts, setGoogleConflicts] = useState<MergeCandidate[]>([]);

  async function load() {
    setLoading(true);
    setError(null);
    const result = await listMergeCandidates(customerId);
    setLoading(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setRole(result.role ?? null);
    setCandidates(result.candidates ?? []);
    setGoogleConflicts(result.googlePhoneConflicts ?? []);
    setOpen(true);
  }

  async function mergeWith(otherId: string) {
    const googleCustomerId = isGoogleLinked ? customerId : otherId;
    const duplicateCustomerId = isGoogleLinked ? otherId : customerId;
    if (
      !window.confirm(
        'Merge the admin/phone duplicate into the Google customer? Orders and addresses move to Google; the duplicate becomes inactive (not deleted). Only when mobiles match.',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    const result = await mergeIntoGoogleCustomer({ googleCustomerId, duplicateCustomerId });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    notice.show('Merged into Google customer');
    router.push(`/customers/${googleCustomerId}`);
    router.refresh();
  }

  async function keepPhoneHere(otherId: string) {
    if (
      !window.confirm(
        'Keep this phone number on this Google customer and clear it from the other Google account? Both stay active; orders and addresses are not moved.',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    const result = await assignSharedMobileToGoogleCustomer({
      keeperId: customerId,
      otherId,
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    notice.show('Phone kept on this Google customer');
    router.refresh();
    void load();
  }

  async function givePhoneToOther(otherId: string) {
    if (
      !window.confirm(
        'Assign this phone number to the other Google customer and clear it here? Both stay active; orders and addresses are not moved.',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    const result = await assignSharedMobileToGoogleCustomer({
      keeperId: otherId,
      otherId: customerId,
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    notice.show('Phone assigned to the other Google customer');
    router.refresh();
    void load();
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          void load();
        }}
        disabled={loading}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-4 text-sm font-medium"
      >
        {loading ? <Spinner /> : null}
        {open
          ? 'Hide merge / phone'
          : isGoogleLinked
            ? 'Merge / shared phone…'
            : 'Merge into Google…'}
      </button>

      {open ? (
        <div className="max-w-xl space-y-4 rounded-xl border border-stone-200 bg-white p-4">
          <div>
            <p className="text-sm font-medium text-stone-800">Merge admin duplicate into Google</p>
            <p className="mt-1 text-sm text-stone-600">
              {role === 'google'
                ? 'Only admin/phone customers with the exact same mobile can merge into this Google account. The Google customer is never deleted.'
                : 'Only if a Google-linked customer has the exact same mobile. This admin contact becomes inactive; Google is never deleted.'}
            </p>
            {candidates.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">No admin↔Google match with the same mobile.</p>
            ) : (
              <ul className="mt-3 divide-y divide-stone-100">
                {candidates.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <Link href={`/customers/${item.id}`} className="font-medium text-emerald-800">
                        {item.name || 'No name'}
                      </Link>
                      <p className="text-sm text-stone-500">
                        {item.mobile || '—'} · {customerSourceLabel(item.source)} · {item.orderCount} orders
                        {item.auth_user_id ? ' · Google' : ' · Admin/phone'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void mergeWith(item.id)}
                      className="inline-flex min-h-9 items-center rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {busy ? 'Merging…' : 'Merge'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {isGoogleLinked ? (
            <div className="border-t border-stone-100 pt-4">
              <p className="text-sm font-medium text-stone-800">Another Google account uses this mobile</p>
              <p className="mt-1 text-sm text-stone-600">
                Both Google accounts stay active. Choose who keeps the phone number — orders and addresses are not
                moved.
              </p>
              {googleConflicts.length === 0 ? (
                <p className="mt-3 text-sm text-stone-500">No other Google customer shares this mobile.</p>
              ) : (
                <ul className="mt-3 divide-y divide-stone-100">
                  {googleConflicts.map((item) => (
                    <li key={item.id} className="space-y-2 py-3">
                      <div>
                        <Link href={`/customers/${item.id}`} className="font-medium text-emerald-800">
                          {item.name || 'No name'}
                        </Link>
                        <p className="text-sm text-stone-500">
                          {item.mobile || 'No mobile on row'} · {item.email || '—'} · {item.orderCount} orders
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void keepPhoneHere(item.id)}
                          className="inline-flex min-h-9 items-center rounded-lg bg-sky-700 px-3 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                        >
                          Keep phone here
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void givePhoneToOther(item.id)}
                          className="inline-flex min-h-9 items-center rounded-lg border border-stone-300 px-3 text-sm font-medium disabled:opacity-50"
                        >
                          Give phone to them
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

        </div>
      ) : null}

      {error ? <p className="text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
