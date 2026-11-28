import { buildReceiptLines, formatReceiptQty, type ReceiptLine } from '@/lib/receipt-lines';
import {
  DEFAULT_PRINT_SETTINGS,
  normalizePrintSettings,
  type PrintSettings,
  type ReceiptFormat,
} from '@/lib/print-settings';
import type { OrderItem, OrderModificationItemSnapshot, PaymentMethod } from '@/types/order';
import { formatOrderNumber } from '@/utils/format';

export type ReceiptShop = {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin?: string | null;
  logoUrl?: string | null;
};

export type ReceiptOrder = {
  order_number: number;
  customer_name: string;
  mobile: string;
  delivery_address: string;
  pincode: string;
  total_amount: number;
  /** Charged delivery (0 when free / waived). */
  delivery_charge?: number | null;
  /** Listed delivery before free threshold / waive (for strikethrough). */
  delivery_charge_listed?: number | null;
  delivery_charge_waived?: boolean | null;
  payment_method: PaymentMethod;
  created_at: string;
  order_items: OrderItem[];
};

type BillTotals = {
  itemsSubtotal: number;
  listedDelivery: number;
  chargedDelivery: number;
  showDelivery: boolean;
  freeDelivery: boolean;
  total: number;
};

function billTotals(order: ReceiptOrder, lines: ReceiptLine[]): BillTotals {
  const itemsSubtotal = lines.reduce((sum, line) => sum + Number(line.amount || 0), 0);
  const listedDelivery = Number(order.delivery_charge_listed ?? order.delivery_charge ?? 0);
  const chargedDelivery = Number(order.delivery_charge ?? 0);
  const showDelivery =
    listedDelivery > 0 || chargedDelivery > 0 || Boolean(order.delivery_charge_waived);
  const freeDelivery = showDelivery && chargedDelivery <= 0;
  const total = Number.isFinite(Number(order.total_amount))
    ? Number(order.total_amount)
    : itemsSubtotal + chargedDelivery;
  return {
    itemsSubtotal,
    listedDelivery,
    chargedDelivery,
    showDelivery,
    freeDelivery,
    total,
  };
}

function deliveryAmountHtml(totals: BillTotals): string {
  if (totals.freeDelivery) {
    const struck =
      totals.listedDelivery > 0
        ? `<span class="struck">${escapeHtml(formatInr(totals.listedDelivery))}</span>`
        : '';
    return `<span class="delivery-free">${struck}<span class="free-label">Free</span></span>`;
  }
  return escapeHtml(formatInr(totals.chargedDelivery));
}

export type { ReceiptFormat };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Browser "Save as PDF" uses document title as the default filename. */
export function receiptDocumentTitle(shop: ReceiptShop, order: ReceiptOrder): string {
  const shopName = (shop.name || 'Shop').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const orderNo = formatOrderNumber(order.order_number);
  return `${shopName} - ${orderNo}`;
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
    return value;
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

function thermalItemHeaderCells(settings: PrintSettings): string {
  const cells: string[] = [];
  if (settings.items.itemName) {
    cells.push('<th>Item</th>');
  }
  if (settings.items.orderQty) {
    cells.push('<th class="num">Ord</th>');
  }
  if (settings.items.recdQty) {
    cells.push('<th class="num">Recd</th>');
  }
  if (settings.items.rate) {
    cells.push('<th class="num">Rate</th>');
  }
  if (settings.items.amount) {
    cells.push('<th class="num">Amt</th>');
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
        cells.push(`<td class="num">${escapeHtml(formatReceiptQty(line.orderQty))}</td>`);
      }
      if (settings.items.recdQty) {
        cells.push(`<td class="num">${escapeHtml(formatReceiptQty(line.recdQty))}</td>`);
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

function a4Html(
  order: ReceiptOrder,
  shop: ReceiptShop,
  lines: ReceiptLine[],
  logoSrc: string | null,
  settings: PrintSettings,
): string {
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
      ? `<img class="logo" src="${escapeHtml(logoSrc)}" alt="" />`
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

  const totals = billTotals(order, lines);
  const billBlock = settings.payment.total
    ? `<div class="bill-totals">
        <div class="bill-row"><span>Item total</span><span>${escapeHtml(formatInr(totals.itemsSubtotal))}</span></div>
        ${
          totals.showDelivery
            ? `<div class="bill-row"><span>Delivery charges</span><span>${deliveryAmountHtml(totals)}</span></div>`
            : ''
        }
        <div class="paybar"><span>To Pay</span><strong>${escapeHtml(formatInr(totals.total))}</strong></div>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receiptDocumentTitle(shop, order))}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body { font-family: Helvetica, Arial, sans-serif; color: #1a1a1a; }
    .sheet { border: 1px solid #d7e8d4; border-radius: 18px; overflow: hidden; }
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
    .wave { display: block; width: 100%; height: 16px; margin-bottom: -1px; }
    .body { padding: 8px 16px 16px; }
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
      ${billBlock}
      ${
        settings.payment.method
          ? `<div class="method">${ICON_CAL}<span>Payment Method: ${escapeHtml(paymentLabel(order.payment_method))}</span></div>`
          : ''
      }
      ${settings.payment.thanks ? `<div class="thanks">Thank you for your order!</div>` : ''}
    </div>
  </div>
</body>
</html>`;
}

function thermalHtml(
  order: ReceiptOrder,
  shop: ReceiptShop,
  lines: ReceiptLine[],
  settings: PrintSettings,
): string {
  const widthInch = settings.thermalWidthInch;
  const isTwoInch = widthInch === 2;
  const bodyWidth = isTwoInch ? '1.85in' : '2.8in';
  const bodySize = isTwoInch ? '12px' : '14px';
  const shopSize = isTwoInch ? '16px' : '18px';
  const headSize = isTwoInch ? '11px' : '12px';
  const totalSize = isTwoInch ? '15px' : '17px';
  const customerAddress = `${order.delivery_address}${order.pincode ? `, ${order.pincode}` : ''}`;
  const shopBlock = [
    settings.shop.phone && shop.phone ? `<div>${escapeHtml(shop.phone)}</div>` : '',
    settings.shop.email && shop.email ? `<div>${escapeHtml(shop.email)}</div>` : '',
    settings.shop.address && shop.address ? `<div>${escapeHtml(shop.address)}</div>` : '',
    settings.shop.gstin && shop.gstin ? `<div>GSTIN: ${escapeHtml(shop.gstin)}</div>` : '',
  ].join('');

  const customerBlock = [
    settings.customer.name ? `<div><strong>${escapeHtml(order.customer_name)}</strong></div>` : '',
    settings.customer.phone ? `<div>${escapeHtml(order.mobile)}</div>` : '',
    settings.customer.address ? `<div>${escapeHtml(customerAddress)}</div>` : '',
    settings.customer.orderNumber || settings.customer.date
      ? `<div class="muted">${[
          settings.customer.orderNumber ? `Order #${escapeHtml(formatOrderNumber(order.order_number))}` : '',
          settings.customer.date ? escapeHtml(formatBillDate(order.created_at)) : '',
        ]
          .filter(Boolean)
          .join(' · ')}</div>`
      : '',
  ].join('');

  const totals = billTotals(order, lines);
  const billRows = settings.payment.total
    ? `<div class="bill-row"><span>Item total</span><span>${escapeHtml(formatInr(totals.itemsSubtotal))}</span></div>
      ${
        totals.showDelivery
          ? `<div class="bill-row"><span>Delivery</span><span>${deliveryAmountHtml(totals)}</span></div>`
          : ''
      }
      <div class="total-row"><span>To Pay</span><span>${escapeHtml(formatInr(totals.total))}</span></div>`
    : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receiptDocumentTitle(shop, order))}</title>
  <style>
    @page { size: ${widthInch}in auto; margin: 0.08in; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body {
      font-family: "Courier New", Courier, monospace;
      color: #111;
      font-size: ${bodySize};
      line-height: 1.4;
      width: ${bodyWidth};
      margin: 0 auto;
      padding: 0.08in;
    }
    .section { margin: 0 0 12px; padding-bottom: 10px; border-bottom: 1px dashed #999; }
    .section:last-child { border-bottom: 0; margin-bottom: 0; }
    .shop-name { font-size: ${shopSize}; font-weight: 700; margin: 0 0 6px; text-align: center; line-height: 1.25; }
    .center { text-align: center; }
    .center div, .section > div { margin-top: 2px; }
    .muted { color: #333; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 5px 2px; vertical-align: top; font-size: ${bodySize}; line-height: 1.35; }
    th { font-size: ${headSize}; text-align: left; border-bottom: 1px solid #111; font-weight: 700; }
    th.num, td.num { text-align: right; white-space: nowrap; }
    td.item { width: 34%; word-break: break-word; }
    .bill-row { display: flex; justify-content: space-between; gap: 8px; margin-top: 4px; }
    .delivery-free { display: inline-flex; align-items: center; gap: 6px; }
    .struck { text-decoration: line-through; color: #666; }
    .free-label { font-weight: 700; }
    .total-row { display: flex; justify-content: space-between; font-weight: 700; font-size: ${totalSize}; margin-top: 8px; padding-top: 6px; border-top: 1px dashed #999; }
    .thanks { text-align: center; margin-top: 10px; font-weight: 700; font-size: ${bodySize}; }
  </style>
</head>
<body>
  <div class="section">
    ${settings.shop.name ? `<div class="shop-name">${escapeHtml(shop.name)}</div>` : ''}
    <div class="center muted">${shopBlock}</div>
  </div>
  <div class="section">
    ${customerBlock}
  </div>
  <div class="section">
    <table>
      <thead>
        <tr>${thermalItemHeaderCells(settings)}</tr>
      </thead>
      <tbody>${itemRows(lines, settings)}</tbody>
    </table>
  </div>
  <div class="section">
    ${billRows}
    ${settings.payment.method ? `<div>Payment: ${escapeHtml(paymentLabel(order.payment_method))}</div>` : ''}
    ${settings.payment.thanks ? `<div class="thanks">Thank you!</div>` : ''}
  </div>
</body>
</html>`;
}

export function buildOrderReceiptHtml(
  order: ReceiptOrder,
  shop: ReceiptShop,
  options: {
    format: ReceiptFormat;
    placedItems?: OrderModificationItemSnapshot[];
    logoSrc?: string | null;
    settings?: PrintSettings | Record<string, unknown> | null;
  },
): string {
  const settings = normalizePrintSettings(options.settings ?? DEFAULT_PRINT_SETTINGS);
  const lines = buildReceiptLines(order.order_items, options.placedItems ?? []);
  if (options.format === 'thermal') {
    return thermalHtml(order, shop, lines, settings);
  }
  return a4Html(order, shop, lines, options.logoSrc ?? null, settings);
}
