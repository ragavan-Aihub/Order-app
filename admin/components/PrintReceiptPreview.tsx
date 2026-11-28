'use client';

import { useEffect, useRef, useState } from 'react';

import {
  buildOrderReceiptHtml,
  type ReceiptFormat,
  type ReceiptOrder,
  type ReceiptShop,
} from '@/lib/order-receipt-html';
import { thermalWidthLabel, type PrintSettings } from '@/lib/print-settings';
import type { OrderModificationItemSnapshot } from '@/types/order';

const SAMPLE_ORDER: ReceiptOrder = {
  order_number: 1042,
  customer_name: 'Priya Sharma',
  mobile: '98765 43210',
  delivery_address: '12, Gandhi Road, Ward 3',
  pincode: '600001',
  // Items 80+72+90 = 242; listed delivery ₹40 made free (strikethrough like the app).
  total_amount: 242,
  delivery_charge: 0,
  delivery_charge_listed: 40,
  delivery_charge_waived: false,
  payment_method: 'upi',
  created_at: '2026-11-28T10:30:00+05:30',
  order_items: [
    {
      id: 'preview-1',
      order_id: 'preview',
      product_id: 'p1',
      product_name: 'Tomato',
      product_price: 40,
      quantity: 2,
      subtotal: 80,
      selling_unit: 'kg',
      created_at: '2026-11-28T10:30:00+05:30',
    },
    {
      id: 'preview-2',
      order_id: 'preview',
      product_id: 'p2',
      product_name: 'Farm eggs (6 pcs)',
      product_price: 72,
      quantity: 1,
      subtotal: 72,
      selling_unit: 'pack',
      created_at: '2026-11-28T10:30:00+05:30',
    },
    {
      id: 'preview-3',
      order_id: 'preview',
      product_id: 'p3',
      product_name: 'Curd 500 ml',
      product_price: 45,
      quantity: 2,
      subtotal: 90,
      selling_unit: 'pack',
      created_at: '2026-11-28T10:30:00+05:30',
    },
  ],
};

/** Original placed qty differs slightly so Order qty vs Recd qty is visible in preview. */
const SAMPLE_PLACED: OrderModificationItemSnapshot[] = [
  {
    product_id: 'p1',
    product_name: 'Tomato',
    product_price: 40,
    quantity: 2.5,
    subtotal: 100,
  },
  {
    product_id: 'p2',
    product_name: 'Farm eggs (6 pcs)',
    product_price: 72,
    quantity: 1,
    subtotal: 72,
  },
  {
    product_id: 'p3',
    product_name: 'Curd 500 ml',
    product_price: 45,
    quantity: 2,
    subtotal: 90,
  },
];

/** Screen-only zoom so thermal text is readable; print HTML stays unchanged. */
function withPreviewZoom(html: string, zoom: number): string {
  if (zoom <= 1) {
    return html;
  }
  const tag = `<style id="preview-zoom">html { zoom: ${zoom}; }</style>`;
  if (html.includes('</head>')) {
    return html.replace('</head>', `${tag}</head>`);
  }
  return `${tag}${html}`;
}

export function PrintReceiptPreview({
  settings,
  shop,
}: {
  settings: PrintSettings;
  shop: ReceiptShop;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [previewFormat, setPreviewFormat] = useState<ReceiptFormat>(settings.defaultFormat);

  useEffect(() => {
    setPreviewFormat(settings.defaultFormat);
  }, [settings.defaultFormat]);

  const isThermal = previewFormat === 'thermal';
  // Enlarge thermal on screen (2"→~2x, 3"→~1.7x) so the full slip fills the preview pane.
  const previewZoom = isThermal ? (settings.thermalWidthInch === 2 ? 2.1 : 1.7) : 1;

  const html = withPreviewZoom(
    buildOrderReceiptHtml(SAMPLE_ORDER, shop, {
      format: previewFormat,
      placedItems: SAMPLE_PLACED,
      logoSrc: shop.logoUrl,
      settings,
    }),
    previewZoom,
  );

  // After zoom, slip displays at roughly this width inside the pane.
  const displayWidth = isThermal
    ? `${Math.round(settings.thermalWidthInch * 96 * previewZoom)}px`
    : '100%';

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) {
      return;
    }

    function resize() {
      const doc = iframe?.contentDocument;
      if (!doc?.body || !iframe) {
        return;
      }
      // scrollHeight already reflects CSS zoom in Chromium; pad so nothing is clipped.
      const height = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight, 480);
      iframe.style.height = `${height + 24}px`;
    }

    iframe.addEventListener('load', resize);
    resize();
    const timers = [window.setTimeout(resize, 50), window.setTimeout(resize, 200)];
    return () => {
      iframe.removeEventListener('load', resize);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [html]);

  return (
    <aside className="flex min-h-[calc(100vh-6rem)] flex-col rounded-2xl border border-stone-200 bg-stone-100 p-4 shadow-sm sm:p-5 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Live preview</h2>
          <p className="mt-1 text-sm leading-6 text-stone-600">
            Full receipt — scroll to see every section.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-stone-300 bg-white p-1 text-sm">
          <button
            type="button"
            onClick={() => setPreviewFormat('a4')}
            className={`min-h-9 rounded-lg px-3 font-medium ${
              previewFormat === 'a4' ? 'bg-emerald-600 text-white' : 'text-stone-700 hover:bg-stone-50'
            }`}
          >
            A4
          </button>
          <button
            type="button"
            onClick={() => setPreviewFormat('thermal')}
            className={`min-h-9 rounded-lg px-3 font-medium ${
              previewFormat === 'thermal' ? 'bg-emerald-600 text-white' : 'text-stone-700 hover:bg-stone-50'
            }`}
          >
            Thermal {thermalWidthLabel(settings.thermalWidthInch)}
          </button>
        </div>
      </div>

      <div className="mt-4 min-h-0 flex-1 overflow-auto rounded-xl border border-stone-200 bg-white p-4">
        {isThermal ? (
          <p className="mb-3 text-center text-xs font-medium text-stone-500">
            {thermalWidthLabel(settings.thermalWidthInch)} slip preview (enlarged on screen)
          </p>
        ) : null}
        <div className="mx-auto" style={{ width: displayWidth, maxWidth: '100%' }}>
          <iframe
            ref={iframeRef}
            title="Receipt print preview"
            srcDoc={html}
            sandbox="allow-same-origin"
            className="block w-full border-0 bg-white"
            style={{ minHeight: isThermal ? 560 : 640, width: '100%' }}
          />
        </div>
      </div>
    </aside>
  );
}
