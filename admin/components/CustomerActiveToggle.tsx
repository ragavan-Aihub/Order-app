'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Spinner, useActionNotice } from '@/components/ActionNotice';
import { setCustomerActive } from '@/services/customer-actions';

export function CustomerActiveToggle({
  customerId,
  isActive,
  isGoogleLinked,
}: {
  customerId: string;
  isActive: boolean;
  isGoogleLinked: boolean;
}) {
  const router = useRouter();
  const notice = useActionNotice();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (isGoogleLinked) {
    return null;
  }

  async function onToggle() {
    const next = !isActive;
    if (
      !window.confirm(
        next
          ? 'Reactivate this customer? They will appear in the default customers list again.'
          : 'Mark this customer inactive? They will be hidden from the default list and blocked from new admin orders. The mobile number is cleared so it can be reused.',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    const result = await setCustomerActive(customerId, next);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    notice.show(next ? 'Customer reactivated' : 'Customer marked inactive');
    router.refresh();
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void onToggle()}
        disabled={busy}
        aria-busy={busy}
        className={
          isActive
            ? 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-amber-300 px-4 text-sm font-medium text-amber-900 disabled:opacity-50'
            : 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-300 px-4 text-sm font-medium text-emerald-900 disabled:opacity-50'
        }
      >
        {busy ? <Spinner /> : null}
        {busy ? 'Saving…' : isActive ? 'Mark inactive' : 'Reactivate'}
      </button>
      {error ? <p className="mt-1 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
