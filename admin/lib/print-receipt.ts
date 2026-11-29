import {
  buildOrderReceiptHtml,
  receiptDocumentTitle,
  type ReceiptFormat,
  type ReceiptOrder,
  type ReceiptShop,
} from '@/lib/order-receipt-html';
import type { CrossCheckOrder } from '@/lib/orders-cross-check';
import {
  buildOrdersCrossCheckHtml,
  ordersCrossCheckDocumentTitle,
} from '@/lib/orders-cross-check-html';
import { thermalWidthLabel, type PrintSettings } from '@/lib/print-settings';
import type { OrderModificationItemSnapshot } from '@/types/order';

export type PrintReceiptInput = {
  order: ReceiptOrder;
  shop: ReceiptShop;
  placedItems?: OrderModificationItemSnapshot[];
  format: ReceiptFormat;
  logoSrc?: string | null;
  settings?: PrintSettings | null;
};

export function thermalPrinterNotReadyMessage(settings?: PrintSettings | null): string {
  const width = settings?.thermalWidthInch === 2 || settings?.thermalWidthInch === 3
    ? thermalWidthLabel(settings.thermalWidthInch)
    : 'thermal';
  return (
    `Thermal printer (${width}) is not connected or not ready. ` +
    'Power it on, check the cable or Bluetooth, set it as the system default printer, then try again.'
  );
}

export function printerNotReadyMessage(format: ReceiptFormat, settings?: PrintSettings | null): string {
  if (format === 'thermal') {
    return thermalPrinterNotReadyMessage(settings);
  }
  return 'Printer is not available. Check that a printer is connected and try again.';
}

/** Open a hidden iframe, print HTML, then clean up. */
export function printHtml(html: string, saveAsName: string, notReadyMessage?: string): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Printing is only available in the browser.'));
  }

  const failMessage = notReadyMessage ?? 'Printer is not available. Check that a printer is connected and try again.';

  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    const frameWindow = iframe.contentWindow;
    const frameDocument = frameWindow?.document;
    if (!frameWindow || !frameDocument) {
      iframe.remove();
      reject(new Error(failMessage));
      return;
    }

    // Chrome/Safari "Save as PDF" often uses the top-level page title, not the iframe title.
    const previousTitle = document.title;
    document.title = saveAsName;

    let settled = false;
    const finish = (error?: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      frameWindow.removeEventListener('afterprint', onAfterPrint);
      document.title = previousTitle;
      window.setTimeout(() => iframe.remove(), 400);
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };

    const onAfterPrint = () => finish();

    try {
      frameDocument.open();
      frameDocument.write(html);
      frameDocument.close();
      frameDocument.title = saveAsName;
    } catch {
      finish(new Error(failMessage));
      return;
    }

    frameWindow.addEventListener('afterprint', onAfterPrint);

    window.setTimeout(() => {
      try {
        frameWindow.focus();
        frameWindow.print();
        // Most browsers fire afterprint even if the user cancels.
        // If print() itself throws (no printer / blocked), surface a clear error.
        window.setTimeout(() => {
          if (!settled) {
            finish();
          }
        }, 1500);
      } catch {
        finish(new Error(failMessage));
      }
    }, 250);
  });
}

/** Open a hidden iframe, print the receipt HTML, then clean up. */
export function printOrderReceipt(input: PrintReceiptInput): Promise<void> {
  const format = input.format;
  const saveAsName = receiptDocumentTitle(input.shop, input.order);
  const html = buildOrderReceiptHtml(input.order, input.shop, {
    format,
    placedItems: input.placedItems,
    logoSrc: input.logoSrc,
    settings: input.settings,
  });
  return printHtml(html, saveAsName, printerNotReadyMessage(format, input.settings));
}

export function printOrdersCrossCheck(
  orders: CrossCheckOrder[],
  options?: { businessName?: string },
): Promise<void> {
  if (!orders.length) {
    return Promise.reject(new Error('No pending-delivery orders to print.'));
  }
  return printHtml(
    buildOrdersCrossCheckHtml(orders, { businessName: options?.businessName }),
    ordersCrossCheckDocumentTitle(orders),
  );
}
