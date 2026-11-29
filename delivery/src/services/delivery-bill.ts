import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';

import { DEFAULT_PRINT_SETTINGS, type PrintSettings } from '@/lib/print-settings';
import { buildReceiptLines, type ReceiptLine, type ReceiptLineSnapshot } from '@/lib/receipt-lines';
import { getBusinessBillHeader, getBusinessPrintSettings } from '@/services/business';
import { getSupabaseClient } from '@/services/supabase';
import type { OrderWithItems, PaymentMethod } from '@/types/order';
import { withTimeout } from '@/utils/async';
import { formatOrderListDate, formatOrderNumber } from '@/utils/format';
import { sharePdfFile } from '@/utils/share-pdf';

const PRINT_PDF_MS = 45_000;
const SHOP_LOOKUP_MS = 12_000;
/** Print settings must not delay WhatsApp share — use defaults if slower than this. */
const PRINT_SETTINGS_BUDGET_MS = 1_200;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function paymentLabel(method: PaymentMethod): string {
  if (method === 'cash') {
    return 'Cash';
  }
  if (method === 'upi') {
    return 'UPI';
  }
  return 'Not yet paid';
}

const LOGO_FETCH_MS = 3000;
const LOGO_MAX_BYTES = 200_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

async function logoDataUri(url: string | null): Promise<string | null> {
  if (!url) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOGO_FETCH_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      return null;
    }
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > LOGO_MAX_BYTES) {
      return null;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > LOGO_MAX_BYTES) {
      return null;
    }
    const type = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
    return `data:${type};base64,${bytesToBase64(bytes)}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function formatInr(amount: number): string {
  const value = Number(amount);
  if (!Number.isFinite(value)) {
    return '₹0';
  }
  return `₹${value.toLocaleString('en-IN', {
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
  })}`;
}

function formatBillDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }).format(date);
  } catch {
    return formatOrderListDate(value);
  }
}

const ICON_PHONE =
  '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 006.6 6.6l2.2-2.2a1 1 0 011-.25 11.4 11.4 0 003.6.57 1 1 0 011 1V20a1 1 0 01-1 1A17 17 0 013 4a1 1 0 011-1h3.5a1 1 0 011 1 11.4 11.4 0 00.57 3.6 1 1 0 01-.25 1L6.6 10.8z"/></svg>';
const ICON_MAIL =
  '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M20 4H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V6a2 2 0 00-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>';
const ICON_PIN =
  '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M12 2a7 7 0 00-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1114.5 9 2.5 2.5 0 0112 11.5z"/></svg>';
const ICON_CAL =
  '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M7 2h2v2h6V2h2v2h3v18H4V4h3V2zm13 8H6v10h14V10z"/></svg>';
const ICON_USER =
  '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M12 12a4 4 0 10-4-4 4 4 0 004 4zm0 2c-4 0-8 2-8 4v2h16v-2c0-2-4-4-8-4z"/></svg>';
const ICON_GSTIN =
  '<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M4 4h16a1 1 0 011 1v14a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1zm2 3v2h12V7H6zm0 4v2h8v-2H6zm0 4v2h10v-2H6z"/></svg>';

async function loadPlacedItems(orderId: string, businessId: string): Promise<ReceiptLineSnapshot[]> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return [];
  }
  const { data, error } = await supabase
    .from('order_modifications')
    .select('previous_items, created_at')
    .eq('order_id', orderId)
    .eq('business_id', businessId)
    .order('created_at', { ascending: true })
    .limit(1);
  if (error || !data?.length) {
    return [];
  }
  const previous = data[0]?.previous_items;
  if (!Array.isArray(previous)) {
    return [];
  }
  return previous.filter(
    (line): line is ReceiptLineSnapshot =>
      Boolean(line && typeof line === 'object' && typeof (line as ReceiptLineSnapshot).product_name === 'string'),
  );
}

function itemHeaderCells(settings: PrintSettings): string {
  const cells: string[] = [];
  if (settings.items.itemName) {
    cells.push('<th>Item</th>');
  }
  if (settings.items.orderQty) {
    cells.push('<th class="num">Order qty</th>');
  }
  if (settings.items.recdQty) {
    cells.push('<th class="num">Recd qty</th>');
  }
  if (settings.items.rate) {
    cells.push('<th class="num">Rate</th>');
  }
  if (settings.items.amount) {
    cells.push('<th class="num">Amount</th>');
  }
  return cells.join('');
}

function itemRows(lines: ReceiptLine[], settings: PrintSettings): string {
  return lines
    .map((line) => {
      const cells: string[] = [];
      if (settings.items.itemName) {
        cells.push(`<td>${escapeHtml(line.productName)}</td>`);
      }
      if (settings.items.orderQty) {
        cells.push(`<td class="num">${escapeHtml(line.orderQtyLabel)}</td>`);
      }
      if (settings.items.recdQty) {
        cells.push(`<td class="num">${escapeHtml(line.recdQtyLabel)}</td>`);
      }
      if (settings.items.rate) {
        cells.push(`<td class="num">${escapeHtml(formatInr(line.rate))}</td>`);
      }
      if (settings.items.amount) {
        cells.push(`<td class="num">${escapeHtml(formatInr(line.amount))}</td>`);
      }
      return `<tr>${cells.join('')}</tr>`;
    })
    .join('');
}

function billTotalsHtml(order: OrderWithItems, lines: ReceiptLine[], settings: PrintSettings): string {
  if (!settings.payment.total) {
    return '';
  }
  const itemsSubtotal = lines.reduce((sum, line) => sum + Number(line.amount || 0), 0);
  const listed = Number(order.delivery_charge_listed ?? order.delivery_charge ?? 0);
  const charged = Number(order.delivery_charge ?? 0);
  const showDelivery = listed > 0 || charged > 0 || Boolean(order.delivery_charge_waived);
  const freeDelivery = showDelivery && charged <= 0;
  const deliveryCell = freeDelivery
    ? `<span class="delivery-free">${
        listed > 0 ? `<span class="struck">${escapeHtml(formatInr(listed))}</span>` : ''
      }<span class="free-label">Free</span></span>`
    : escapeHtml(formatInr(charged));

  return `<div class="bill-totals">
    <div class="bill-row"><span>Item total</span><span>${escapeHtml(formatInr(itemsSubtotal))}</span></div>
    ${
      showDelivery
        ? `<div class="bill-row"><span>Delivery charges</span><span>${deliveryCell}</span></div>`
        : ''
    }
    <div class="paybar"><span>To Pay</span><strong>${escapeHtml(formatInr(order.total_amount))}</strong></div>
  </div>`;
}

/** Delivery always prints A4; only admin field toggles / additions apply. */
function billHtml(
  order: OrderWithItems,
  shop: {
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    gstin?: string | null;
  },
  paymentMethod: PaymentMethod,
  logoSrc: string | null,
  placedItems: ReceiptLineSnapshot[],
  settings: PrintSettings,
): string {
  const lines = buildReceiptLines(order.order_items, placedItems);

  const shopLines = [
    settings.shop.phone && shop.phone
      ? `<div class="shop-line">${ICON_PHONE}<span>${escapeHtml(shop.phone)}</span></div>`
      : '',
    settings.shop.email && shop.email
      ? `<div class="shop-line">${ICON_MAIL}<span>${escapeHtml(shop.email)}</span></div>`
      : '',
    settings.shop.address && shop.address
      ? `<div class="shop-line">${ICON_PIN}<span>${escapeHtml(shop.address)}</span></div>`
      : '',
    settings.shop.gstin && shop.gstin
      ? `<div class="shop-line">${ICON_GSTIN}<span>GSTIN: ${escapeHtml(shop.gstin)}</span></div>`
      : '',
  ].join('');

  const customerAddress = `${order.delivery_address}${order.pincode ? `, ${order.pincode}` : ''}`;
  const showLogo = settings.shop.logo;
  const logo = showLogo
    ? logoSrc
      ? `<img class="logo" src="${logoSrc}" alt="" />`
      : `<div class="logo logo-fallback">${escapeHtml(shop.name.slice(0, 1))}</div>`
    : '';

  const customerLines = [
    settings.customer.name
      ? `<div class="customer-line">${ICON_USER}<strong>${escapeHtml(order.customer_name)}</strong></div>`
      : '',
    settings.customer.phone
      ? `<div class="customer-line">${ICON_PHONE}<span>${escapeHtml(order.mobile)}</span></div>`
      : '',
    settings.customer.address
      ? `<div class="customer-line">${ICON_PIN}<span>${escapeHtml(customerAddress)}</span></div>`
      : '',
  ].join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=595, initial-scale=1" />
  <title>${escapeHtml(`${shop.name} - ${formatOrderNumber(order.order_number)}`)}</title>
  <style>
    @page { margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; width: 595px; background: #fff; }
    body { font-family: Helvetica, Arial, sans-serif; color: #1a1a1a; }
    .sheet { border: 1px solid #d7e8d4; border-radius: 18px; overflow: hidden; margin: 12px; }
    .banner {
      background-color: #eef9ea;
      background-image: linear-gradient(180deg, #f4fbf1 0%, #e2f5dc 100%);
      color: #166534;
    }
    .banner-top { display: flex; justify-content: space-between; align-items: flex-start; padding: 18px 18px 8px; }
    .brand { display: flex; gap: 12px; align-items: center; }
    .logo { width: 72px; height: 72px; border-radius: 36px; object-fit: cover; border: 3px solid #fff; background: #fff; }
    .logo-fallback { display: flex; align-items: center; justify-content: center; font-size: 28px; font-weight: 700; color: #3d9a45; background: #fff; }
    .shop-name { font-size: 26px; font-weight: 800; margin: 0 0 6px; letter-spacing: -0.3px; color: #166534; }
    .shop-line { display: flex; align-items: flex-start; gap: 6px; font-size: 12px; line-height: 16px; margin-top: 2px; color: #3f6b47; }
    .shop-line svg { flex: none; margin-top: 1px; color: #3d9a45; }
    .leaves { flex: none; opacity: 0.95; }
    .wave { display: block; width: 100%; height: 16px; margin-bottom: -1px; }
    .body { padding: 8px 16px 0; }
    .title-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    h1 { margin: 0; font-size: 28px; color: #166534; letter-spacing: -0.4px; }
    .date { display: flex; align-items: center; gap: 6px; margin-top: 6px; color: #52525b; font-size: 13px; }
    .pill { background: #e8f8e4; color: #166534; font-weight: 800; font-size: 16px; padding: 8px 14px; border-radius: 10px; }
    .customer { margin-top: 14px; border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px 14px; background: #fbfefb; }
    .customer-line { display: flex; align-items: flex-start; gap: 8px; margin-top: 6px; font-size: 13px; color: #3f3f46; }
    .customer-line strong { color: #18181b; }
    .customer-line svg { flex: none; margin-top: 1px; color: #3f3f46; }
    table { width: 100%; border-collapse: collapse; margin-top: 14px; }
    th { background: #e8f8e4; color: #166534; font-size: 12px; text-align: left; padding: 8px 8px; }
    th.num, td.num { text-align: right; white-space: nowrap; }
    td { padding: 9px 8px; border-bottom: 1px solid #e5e7eb; font-size: 13px; }
    .bill-totals { margin-top: 14px; }
    .bill-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 6px 4px; font-size: 14px; color: #3f3f46; font-weight: 600; }
    .bill-row span:last-child { color: #18181b; font-weight: 700; }
    .delivery-free { display: inline-flex; align-items: center; gap: 8px; }
    .struck { color: #a1a1aa; text-decoration: line-through; font-weight: 600; }
    .free-label { color: #15803d; font-weight: 800; }
    .paybar { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; background: #eef9ea; border-radius: 10px; padding: 12px 14px; color: #166534; font-weight: 800; font-size: 18px; }
    .paybar strong { font-size: 22px; }
    .method { display: flex; align-items: center; gap: 8px; margin-top: 10px; border: 1px solid #e5e7eb; border-radius: 10px; padding: 10px 12px; font-size: 14px; }
    .thanks { text-align: center; color: #3d9a45; font-weight: 800; font-size: 16px; margin: 16px 0 4px; }
    .scene { display: block; width: 100%; height: 78px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="banner">
      <div class="banner-top">
        <div class="brand">
          ${logo}
          <div>
            ${settings.shop.name ? `<div class="shop-name">${escapeHtml(shop.name)}</div>` : ''}
            ${shopLines}
          </div>
        </div>
        <svg class="leaves" width="72" height="56" viewBox="0 0 72 56" aria-hidden="true">
          <path fill="#c8ebc0" d="M58 8c8 6 12 16 8 24-8-2-16-8-20-16 6-2 10-6 12-8z"/>
          <path fill="#b7e7a8" d="M40 18c10 2 18 10 20 18-10 0-18-6-22-14 2-2 2-4 2-4z"/>
          <path fill="#dff6d8" d="M62 28c6 8 4 16-2 20-4-8-6-16-4-22 2 0 4 1 6 2z"/>
        </svg>
      </div>
      <svg class="wave" viewBox="0 0 595 16" preserveAspectRatio="none" aria-hidden="true">
        <path fill="#ffffff" d="M0 16h595V8C520 16 420 0 297 6 170 12 80 0 0 8z"/>
      </svg>
    </div>
    <div class="body">
      <div class="title-row">
        <div>
          <h1>Bill</h1>
          ${
            settings.customer.date
              ? `<div class="date">${ICON_CAL}<span>${escapeHtml(formatBillDate(order.created_at))}</span></div>`
              : ''
          }
        </div>
        ${
          settings.customer.orderNumber
            ? `<div class="pill">#${escapeHtml(formatOrderNumber(order.order_number))}</div>`
            : ''
        }
      </div>
      ${customerLines ? `<div class="customer">${customerLines}</div>` : ''}
      <table>
        <thead>
          <tr>${itemHeaderCells(settings)}</tr>
        </thead>
        <tbody>${itemRows(lines, settings)}</tbody>
      </table>
      ${billTotalsHtml(order, lines, settings)}
      ${
        settings.payment.method
          ? `<div class="method">${ICON_CAL}<span>Payment Method: ${escapeHtml(paymentLabel(paymentMethod))}</span></div>`
          : ''
      }
      ${settings.payment.thanks ? `<div class="thanks">Thank you for your order!</div>` : ''}
      <svg class="scene" viewBox="0 0 600 90" aria-hidden="true">
        <path fill="#dff6d8" d="M0 50c40-20 80-8 120-18s80-6 120 8 90 10 140-8 90-4 140 10 60 8 80 6v42H0z"/>
        <path fill="#c8ebc0" d="M0 64c50-12 90 4 140-6s100 2 150-10 110 6 160-4 90 8 150 2v44H0z"/>
        <path fill="#b7e7a8" d="M0 76c60-8 100 6 160-2s120 4 180-8 140 10 260 0v24H0z"/>
        <circle cx="70" cy="58" r="10" fill="#8fd184"/>
        <rect x="66" y="66" width="8" height="10" fill="#6fbf62"/>
        <circle cx="150" cy="62" r="8" fill="#8fd184"/>
        <rect x="147" y="68" width="6" height="8" fill="#6fbf62"/>
        <path fill="#f3f0e4" d="M250 58h28v16h-28z"/>
        <path fill="#d7d0b8" d="M248 58l16-12 16 12z"/>
        <rect x="260" y="64" width="6" height="10" fill="#8d6e4c"/>
        <circle cx="500" cy="60" r="9" fill="#8fd184"/>
        <rect x="497" y="67" width="6" height="8" fill="#6fbf62"/>
        <path fill="#eef9ea" d="M430 48h4v22h-4z"/>
        <path fill="#e2f5dc" d="M418 50h28v4H418z"/>
      </svg>
    </div>
  </div>
</body>
</html>`;
}

/** Build a one-page PDF and open the share sheet (WhatsApp, and other apps). */
export type ShareDeliveryBillHooks = {
  onPdfReady?: () => void;
};

export async function shareDeliveryBill(
  order: OrderWithItems,
  businessId: string,
  paymentMethod: PaymentMethod = order.payment_method,
  hooks?: ShareDeliveryBillHooks,
): Promise<void> {
  let shop = {
    name: 'Farm2Flavours',
    phone: null as string | null,
    email: null as string | null,
    address: null as string | null,
    gstin: null as string | null,
    logoUrl: null as string | null,
  };
  try {
    shop = await withTimeout(
      getBusinessBillHeader(businessId),
      SHOP_LOOKUP_MS,
      'Could not load shop details for the bill. Check your connection and try again.',
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.startsWith('Could not load shop details')) {
      throw error;
    }
    // Offline shop row: fall back to default header.
  }

  // Print settings, logo, and placed items run in parallel. Settings are budgeted so a
  // slow/admin settings fetch never adds wait time to WhatsApp share.
  const printSettingsPromise = getBusinessPrintSettings(businessId)
    .then((settings) => settings)
    .catch(() => DEFAULT_PRINT_SETTINGS);

  const [printSettings, placedItems, logoCandidate] = await Promise.all([
    Promise.race([
      printSettingsPromise,
      new Promise<PrintSettings>((resolve) => {
        setTimeout(() => resolve(DEFAULT_PRINT_SETTINGS), PRINT_SETTINGS_BUDGET_MS);
      }),
    ]),
    loadPlacedItems(order.id, businessId),
    // Prefetch logo while settings resolve; drop it if logo toggle is off.
    logoDataUri(shop.logoUrl),
  ]);

  const logoSrc = printSettings.shop.logo ? logoCandidate : null;

  const pageHeight = 760 + Math.max(order.order_items.length, placedItems.length, 1) * 40;
  let uri: string | undefined;
  try {
    ({ uri } = await withTimeout(
      Print.printToFileAsync({
        html: billHtml(order, shop, paymentMethod, logoSrc, placedItems, printSettings),
        width: 595,
        height: pageHeight,
        textZoom: 100,
      }),
      PRINT_PDF_MS,
      'Creating the bill PDF took too long. Try again, or use a smaller logo under Admin → Profile.',
    ));
  } catch (error) {
    const base = error instanceof Error ? error.message : 'Could not create the bill PDF.';
    throw new Error(base);
  }
  if (!uri) {
    throw new Error('Could not create the bill PDF.');
  }

  const safeName = shop.name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'Farm2Flavours';
  let shareUri = uri;
  try {
    const printed = new File(uri);
    const named = new File(Paths.cache, `${safeName}-${formatOrderNumber(order.order_number)}.pdf`);
    if (named.exists) {
      named.delete();
    }
    await printed.copy(named);
    shareUri = named.uri;
  } catch {
    // Temp print URI is still shareable if rename/copy fails.
  }

  hooks?.onPdfReady?.();

  await sharePdfFile(shareUri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Share bill',
    UTI: 'com.adobe.pdf',
  });
}
