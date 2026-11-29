import type { CrossCheckOrder } from '@/lib/orders-cross-check';
import { formatOrderItemQty } from '@/lib/selling-units';
import { orderStatusLabel, type OrderItem } from '@/types/order';
import { normalizeStatus } from '@/types/order-workflow';
import { formatOrderNumber } from '@/utils/format';

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function addressLine(order: CrossCheckOrder): string {
  const base = order.delivery_address.trim();
  if (order.pincode && !base.includes(order.pincode)) {
    return `${base}, ${order.pincode}`;
  }
  return base;
}

/** Packed / out for delivery count as packed for summary + packed qty. */
function isPackedStatus(status: string): boolean {
  const normalized = normalizeStatus(status);
  return normalized === 'packed' || normalized === 'out_for_delivery';
}

function formatSignedDiff(value: number): string {
  if (value === 0) {
    return '0';
  }
  return value > 0 ? `+${value}` : String(value);
}

type ItemAgg = {
  name: string;
  ordered: number;
  packed: number;
};

function buildItemSummary(orders: CrossCheckOrder[]): ItemAgg[] {
  const map = new Map<string, ItemAgg>();
  for (const order of orders) {
    const packed = isPackedStatus(order.status);
    for (const item of order.order_items) {
      if (item.quantity <= 0) {
        continue;
      }
      const key = `${item.product_id ?? ''}|${item.product_name.trim().toLowerCase()}`;
      const prev = map.get(key);
      const ordered = Number(item.quantity) || 0;
      const packedQty = packed ? ordered : 0;
      if (prev) {
        prev.ordered += ordered;
        prev.packed += packedQty;
      } else {
        map.set(key, { name: item.product_name, ordered, packed: packedQty });
      }
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function qtyCell(item: OrderItem): string {
  return escapeHtml(formatOrderItemQty(item));
}

function orderItemRows(order: CrossCheckOrder): string {
  const items = order.order_items.filter((item) => item.quantity > 0);
  const orderNo = `#${formatOrderNumber(order.order_number)}`;
  const customer = `${order.customer_name}${order.mobile ? ` · ${order.mobile}` : ''}`;
  const address = addressLine(order);
  const status = orderStatusLabel(order.status);
  const packed = isPackedStatus(order.status);

  if (!items.length) {
    return `<tbody class="order-group">
      <tr>
        <td class="order-no">${escapeHtml(orderNo)}</td>
        <td>${escapeHtml(customer)}</td>
        <td class="addr">${escapeHtml(address)}</td>
        <td class="muted">No items</td>
        <td class="num">—</td>
        <td class="num">—</td>
        <td class="num">—</td>
        <td class="status">${escapeHtml(status)}</td>
      </tr>
    </tbody>`;
  }

  const rows = items
    .map((item) => {
      const ordered = Number(item.quantity) || 0;
      const packedQty = packed ? ordered : 0;
      const diff = ordered - packedQty;
      return `<tr>
        <td class="order-no">${escapeHtml(orderNo)}</td>
        <td>${escapeHtml(customer)}</td>
        <td class="addr">${escapeHtml(address)}</td>
        <td class="item">${escapeHtml(item.product_name)}</td>
        <td class="num">${qtyCell(item)}</td>
        <td class="num">${packed ? qtyCell(item) : '0'}</td>
        <td class="num ${diff !== 0 ? 'diff' : ''}">${escapeHtml(formatSignedDiff(diff))}</td>
        <td class="status">${escapeHtml(status)}</td>
      </tr>`;
    })
    .join('');

  return `<tbody class="order-group">${rows}</tbody>`;
}

export type CrossCheckHtmlOptions = {
  businessName?: string;
};

/** Landscape A4 cross-check sheet (not a customer bill). */
export function buildOrdersCrossCheckHtml(
  orders: CrossCheckOrder[],
  options?: CrossCheckHtmlOptions,
): string {
  const businessName = (options?.businessName ?? 'Shop').trim() || 'Shop';
  const generatedAt = new Date();
  const printedAt = generatedAt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const reportDate = generatedAt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const totalOrders = orders.length;
  const packedOrders = orders.filter((order) => isPackedStatus(order.status)).length;
  const pendingOrders = totalOrders - packedOrders;
  const itemSummary = buildItemSummary(orders);
  const tableBody = orders.map(orderItemRows).join('');

  const summaryRows = itemSummary.length
    ? itemSummary
        .map((row) => {
          const diff = row.ordered - row.packed;
          return `<tr>
            <td class="item">${escapeHtml(row.name)}</td>
            <td class="num">${row.ordered}</td>
            <td class="num">${row.packed}</td>
            <td class="num ${diff !== 0 ? 'diff' : ''}">${escapeHtml(formatSignedDiff(diff))}</td>
          </tr>`;
        })
        .join('')
    : `<tr><td class="muted" colspan="4">No items</td></tr>`;

  const cssSafePrintedAt = printedAt.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Orders cross-check</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 12mm 10mm 14mm;
      @bottom-left {
        content: "Generated ${cssSafePrintedAt}";
        font-size: 8pt;
        color: #78716c;
      }
      @bottom-right {
        content: "Page " counter(page);
        font-size: 8pt;
        color: #78716c;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: #1c1917;
      font: 10px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    }
    .report-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 8px;
      margin-bottom: 8px;
      border-bottom: 1.5px solid #292524;
    }
    .brand {
      font-size: 15px;
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .title {
      margin: 2px 0 0;
      font-size: 12px;
      font-weight: 700;
      color: #44403c;
    }
    .meta {
      text-align: right;
      color: #57534e;
      font-size: 10px;
      line-height: 1.45;
      white-space: nowrap;
    }
    .summary {
      display: flex;
      gap: 8px;
      margin: 0 0 10px;
    }
    .summary-card {
      flex: 1;
      padding: 6px 10px;
      border: 1px solid #e7e5e4;
      border-radius: 6px;
      background: #fafaf9;
    }
    .summary-label {
      display: block;
      font-size: 8px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #78716c;
    }
    .summary-value {
      display: block;
      margin-top: 1px;
      font-size: 16px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }
    table.main {
      width: 100%;
      border-collapse: collapse;
    }
    table.main thead {
      display: table-header-group;
    }
    table.main th {
      text-align: left;
      font-size: 8px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #57534e;
      background: #f5f5f4;
      border-bottom: 1px solid #d6d3d1;
      padding: 5px 6px;
    }
    table.main td {
      padding: 4px 6px;
      border-bottom: 1px solid #e7e5e4;
      vertical-align: top;
    }
    tbody.order-group {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    td.order-no {
      font-weight: 700;
      white-space: nowrap;
      width: 7%;
    }
    td.addr {
      color: #57534e;
      width: 18%;
    }
    td.item { width: 22%; }
    td.status {
      white-space: nowrap;
      width: 11%;
      color: #44403c;
      font-weight: 600;
    }
    td.num, th.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      width: 8%;
    }
    td.diff { font-weight: 700; color: #b45309; }
    td.muted { color: #a8a29e; font-style: italic; }
    .section {
      margin-top: 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .section-title {
      margin: 0 0 6px;
      font-size: 11px;
      font-weight: 800;
    }
    table.summary-table {
      width: 100%;
      max-width: 520px;
      border-collapse: collapse;
    }
    table.summary-table th {
      text-align: left;
      font-size: 8px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #57534e;
      background: #f5f5f4;
      border-bottom: 1px solid #d6d3d1;
      padding: 5px 6px;
    }
    table.summary-table td {
      padding: 4px 6px;
      border-bottom: 1px solid #e7e5e4;
    }
    table.summary-table td.num,
    table.summary-table th.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  </style>
</head>
<body>
  <header class="report-header">
    <div>
      <div class="brand">${escapeHtml(businessName)}</div>
      <div class="title">Orders cross-check</div>
    </div>
    <div class="meta">
      <div>Date: ${escapeHtml(reportDate)}</div>
      <div>Orders: ${totalOrders}</div>
      <div>Generated: ${escapeHtml(printedAt)}</div>
    </div>
  </header>

  <div class="summary">
    <div class="summary-card">
      <span class="summary-label">Total orders</span>
      <span class="summary-value">${totalOrders}</span>
    </div>
    <div class="summary-card">
      <span class="summary-label">Packed</span>
      <span class="summary-value">${packedOrders}</span>
    </div>
    <div class="summary-card">
      <span class="summary-label">Pending</span>
      <span class="summary-value">${pendingOrders}</span>
    </div>
  </div>

  <table class="main">
    <thead>
      <tr>
        <th>Order</th>
        <th>Customer</th>
        <th>Address</th>
        <th>Item</th>
        <th class="num">Ordered</th>
        <th class="num">Packed</th>
        <th class="num">Diff</th>
        <th>Status</th>
      </tr>
    </thead>
    ${tableBody}
  </table>

  <section class="section">
    <h2 class="section-title">Item-wise packing summary</h2>
    <table class="summary-table">
      <thead>
        <tr>
          <th>Item</th>
          <th class="num">Ordered</th>
          <th class="num">Packed</th>
          <th class="num">Diff</th>
        </tr>
      </thead>
      <tbody>
        ${summaryRows}
      </tbody>
    </table>
  </section>
</body>
</html>`;
}

export function ordersCrossCheckDocumentTitle(orders: CrossCheckOrder[]): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `Orders-cross-check-${orders.length}-${stamp}`;
}
