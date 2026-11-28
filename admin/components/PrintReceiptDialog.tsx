'use client';

import { useEffect, useState } from 'react';

import { Spinner } from '@/components/ActionNotice';
import {
  DEFAULT_PRINT_SETTINGS,
  thermalWidthLabel,
  type PrintSettings,
} from '@/lib/print-settings';
import { printOrderReceipt, thermalPrinterNotReadyMessage } from '@/lib/print-receipt';
import { getOrderReceiptPrintData } from '@/services/receipt-print-data';

export function PrintReceiptDialog({
  orderId,
  open,
  onClose,
  title = 'Print receipt?',
  body = 'Print this invoice on your default printer, or choose Not now and print later from the orders list.',
  /** When true, print the saved default printer layout as soon as data loads (no format picker). */
  autoPrintDefault = false,
  /** When true, allow print even if invoice_prepared_at is not visible yet (just saved). */
  forceCanPrint = false,
}: {
  orderId: string;
  open: boolean;
  onClose: () => void;
  title?: string;
  body?: string;
  autoPrintDefault?: boolean;
  forceCanPrint?: boolean;
}) {
  const [busy, setBusy] = useState<'load' | 'print' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<PrintSettings>(DEFAULT_PRINT_SETTINGS);
  const [printPayload, setPrintPayload] = useState<Awaited<
    ReturnType<typeof getOrderReceiptPrintData>
  >['data']>(null);

  useEffect(() => {
    if (!open) {
      setBusy(null);
      setError(null);
      setPrintPayload(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) {
        onClose();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose, open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setBusy('load');
    void (async () => {
      const result = await getOrderReceiptPrintData(orderId);
      if (cancelled) {
        return;
      }
      if (result.error || !result.data) {
        setError(result.error || 'Could not load the receipt.');
        setBusy(null);
        return;
      }
      setSettings(result.data.settings);
      setPrintPayload(result.data);
      if (autoPrintDefault) {
        if (!result.data.canPrint && !forceCanPrint) {
          setError('Save the invoice before printing this order.');
          setBusy(null);
          return;
        }
        setBusy('print');
        try {
          await printOrderReceipt({
            order: result.data.order,
            shop: result.data.shop,
            placedItems: result.data.placedItems,
            format: result.data.settings.defaultFormat,
            logoSrc: result.data.shop.logoUrl,
            settings: result.data.settings,
          });
          if (!cancelled) {
            setBusy(null);
            onClose();
          }
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Could not print the receipt.');
            setBusy(null);
          }
        }
        return;
      }
      setBusy(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [autoPrintDefault, forceCanPrint, onClose, open, orderId]);

  if (!open) {
    return null;
  }

  async function handlePrint() {
    setBusy('print');
    setError(null);
    try {
      const result = printPayload
        ? { error: null as string | null, data: printPayload }
        : await getOrderReceiptPrintData(orderId);
      if (result.error || !result.data) {
        setError(result.error || 'Could not load the receipt.');
        setBusy(null);
        return;
      }
      if (!result.data.canPrint && !forceCanPrint) {
        setError('Save the invoice before printing this order.');
        setBusy(null);
        return;
      }
      setPrintPayload(result.data);
      setSettings(result.data.settings);
      await printOrderReceipt({
        order: result.data.order,
        shop: result.data.shop,
        placedItems: result.data.placedItems,
        format: result.data.settings.defaultFormat,
        logoSrc: result.data.shop.logoUrl,
        settings: result.data.settings,
      });
      setBusy(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not print the receipt.');
      setBusy(null);
    }
  }

  const disabled = Boolean(busy);
  const isThermal = settings.defaultFormat === 'thermal';
  const printerLabel = isThermal
    ? `Thermal ${thermalWidthLabel(settings.thermalWidthInch)}`
    : 'A4';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={() => {
        if (!disabled) {
          onClose();
        }
      }}
    >
      <div
        className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
        <p className="mt-1.5 text-sm text-stone-600">{body}</p>
        {isThermal && !error ? (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            Thermal {thermalWidthLabel(settings.thermalWidthInch)} is selected. Make sure the printer is
            powered on, connected, and chosen as the system printer in the print dialog.
          </p>
        ) : null}
        {error ? (
          <div className="mt-3 space-y-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            <p>{error}</p>
            {isThermal && !error.startsWith('Thermal printer') ? (
              <p className="text-red-700">{thermalPrinterNotReadyMessage(settings)}</p>
            ) : null}
          </div>
        ) : null}
        <div className="mt-5 flex flex-col gap-2">
          {autoPrintDefault && busy && !error ? (
            <p className="inline-flex min-h-11 items-center justify-center gap-2 text-sm text-stone-600">
              <Spinner size={18} />{' '}
              {busy === 'load' ? 'Preparing print…' : `Sending to ${printerLabel}…`}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => void handlePrint()}
              disabled={disabled || busy === 'load'}
              aria-busy={busy === 'print'}
              autoFocus
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busy === 'load' || busy === 'print' ? <Spinner size={18} /> : null}
              {busy === 'load'
                ? 'Loading…'
                : busy === 'print'
                  ? 'Preparing…'
                  : error
                    ? `Retry print (${printerLabel})`
                    : `Print (${printerLabel})`}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busy) && autoPrintDefault && !error}
            className="min-h-11 w-full rounded-lg border border-stone-300 px-4 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            {autoPrintDefault && busy && !error ? 'Cancel' : 'Not now'}
          </button>
        </div>
      </div>
    </div>
  );
}
