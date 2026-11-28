import { TableScroll } from '@/components/TableScroll';
import {
  buildOrderDiffTableRowsFromSnapshots,
  orderDiffHasChanges,
  snapshotsFromOrderItems,
  type OrderDiffRowKind,
  type OrderDiffTableRow,
} from '@/lib/order-modification-diff';
import type { OrderItem, OrderModificationItemSnapshot } from '@/types/order';
import { formatOrderItemPackLabel, formatOrderItemQty } from '@/lib/selling-units';
import { formatPrice } from '@/utils/format';

function liveItemForName(items: OrderItem[], productName: string, rowKey: string): OrderItem | undefined {
  return items.find(
    (item) =>
      (item.product_id != null && item.product_id === rowKey) ||
      item.product_name === productName ||
      item.product_name.trim().toLowerCase() === rowKey,
  );
}

function ItemNameCell({ name, item }: { name: string; item?: OrderItem }) {
  const pack = item ? formatOrderItemPackLabel(item) : null;
  return (
    <div>
      <p className="font-medium text-stone-900">{name}</p>
      {pack ? <p className="text-sm font-normal text-stone-500">{pack}</p> : null}
    </div>
  );
}
function qtyWithUnit(quantity: number | null | undefined, item?: OrderItem): string {
  if (quantity == null) {
    return '—';
  }
  if (!item) {
    return formatOrderItemQty({ quantity });
  }
  return formatOrderItemQty({ ...item, quantity });
}

const STATUS_LABEL: Record<OrderDiffRowKind, string> = {
  unchanged: '—',
  added: 'New',
  removed: 'Removed',
  qty_changed: 'Qty updated',
};

function rowTone(kind: OrderDiffRowKind): string {
  switch (kind) {
    case 'added':
      return 'border-l-4 border-l-emerald-500 bg-emerald-50/70';
    case 'removed':
      return 'border-l-4 border-l-stone-400 bg-stone-100/90';
    case 'qty_changed':
      return 'border-l-4 border-l-amber-500 bg-amber-50/80';
    default:
      return 'border-l-4 border-l-transparent';
  }
}

function statusBadgeClass(kind: OrderDiffRowKind): string {
  switch (kind) {
    case 'added':
      return 'bg-emerald-100 text-emerald-900 ring-emerald-200';
    case 'removed':
      return 'bg-stone-200 text-stone-700 ring-stone-300';
    case 'qty_changed':
      return 'bg-amber-100 text-amber-950 ring-amber-200';
    default:
      return 'text-stone-400';
  }
}

function lineKey(line: OrderModificationItemSnapshot): string {
  return line.product_id ?? line.product_name.trim().toLowerCase();
}

function expandDiffWithCurrentLines(diffRows: OrderDiffTableRow[], items: OrderItem[]): OrderDiffTableRow[] {
  const byKey = new Map(diffRows.map((row) => [row.rowKey, row]));
  for (const line of snapshotsFromOrderItems(items)) {
    const key = lineKey(line);
    if (byKey.has(key)) {
      continue;
    }
    byKey.set(key, {
      rowKey: key,
      kind: 'unchanged',
      productName: line.product_name,
      quantity: line.quantity,
      placedQuantity: null,
      unitPrice: line.product_price,
      subtotal: line.subtotal,
      placedSubtotal: null,
    });
  }
  return [...byKey.values()].sort((a, b) => a.productName.localeCompare(b.productName));
}

function mergeDiffWithLiveItems(
  diffRows: OrderDiffTableRow[],
  items: OrderItem[],
): Array<OrderDiffTableRow & { displayQty: number; displaySubtotal: number }> {
  const liveByKey = new Map(snapshotsFromOrderItems(items).map((line) => [lineKey(line), line]));
  return diffRows.map((row) => {
    const live = liveByKey.get(row.rowKey);
    const removed = row.kind === 'removed';
    return {
      ...row,
      displayQty: removed ? row.quantity : (live?.quantity ?? row.quantity),
      displaySubtotal: removed ? (row.placedSubtotal ?? row.subtotal) : (live?.subtotal ?? row.subtotal),
    };
  });
}

export function OrderTotalsFooter({
  itemsSubtotal,
  total,
  deliveryCharge,
  deliveryChargeListed,
  deliveryWaived = false,
  compareTotal,
  onWaiveDelivery,
  onRestoreDelivery,
  deliveryActionDisabled = false,
}: {
  itemsSubtotal: number;
  total: number;
  deliveryCharge?: number | null;
  deliveryChargeListed?: number | null;
  deliveryWaived?: boolean;
  compareTotal?: number;
  onWaiveDelivery?: () => void;
  onRestoreDelivery?: () => void;
  deliveryActionDisabled?: boolean;
}) {
  const charged = Number(deliveryCharge ?? 0);
  const listed = Number(deliveryChargeListed ?? 0);
  const showDelivery = charged > 0 || listed > 0 || deliveryWaived;
  const freeDelivery = showDelivery && charged <= 0;
  const showWaive = Boolean(onWaiveDelivery) && !deliveryWaived && (charged > 0 || listed > 0);
  const showRestore = Boolean(onRestoreDelivery) && deliveryWaived;

  return (
    <div className="space-y-2 border-t border-stone-200 px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-base text-stone-600">
        <span className="font-medium">Item total</span>
        <span className="tabular-nums font-medium text-stone-900">{formatPrice(itemsSubtotal)}</span>
      </div>
      {showDelivery ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-base text-stone-600">
          <span className="font-medium">Delivery</span>
          <span className="inline-flex flex-wrap items-center justify-end gap-2">
            {freeDelivery ? (
              <span className="inline-flex items-center gap-2 tabular-nums font-medium">
                {listed > 0 ? <span className="text-stone-400 line-through">{formatPrice(listed)}</span> : null}
                <span className="font-semibold text-emerald-700">
                  {deliveryWaived ? 'Made free' : 'Free'}
                </span>
              </span>
            ) : (
              <span className="tabular-nums font-medium text-stone-900">{formatPrice(charged)}</span>
            )}
            {showWaive ? (
              <button
                type="button"
                disabled={deliveryActionDisabled}
                onClick={onWaiveDelivery}
                className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
              >
                Make free
              </button>
            ) : null}
            {showRestore ? (
              <button
                type="button"
                disabled={deliveryActionDisabled}
                onClick={onRestoreDelivery}
                className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
              >
                Restore
              </button>
            ) : null}
          </span>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-base font-semibold text-stone-900">Total</span>
        <div className="text-right">
          {typeof compareTotal === 'number' && compareTotal !== total ? (
            <p className="text-sm text-stone-500 line-through">{formatPrice(compareTotal)}</p>
          ) : null}
          <p className="text-lg font-semibold tabular-nums">{formatPrice(total)}</p>
        </div>
      </div>
    </div>
  );
}

function DiffItemsTable({
  rows,
  items,
  total,
  compareTotal,
  legendTitle,
  legendCompareLabel,
  secondaryCompareTotal,
  secondaryCompareLabel,
  deliveryCharge,
  deliveryChargeListed,
  deliveryWaived = false,
  onWaiveDelivery,
  onRestoreDelivery,
  deliveryActionDisabled = false,
}: {
  rows: Array<OrderDiffTableRow & { displayQty: number; displaySubtotal: number }>;
  items: OrderItem[];
  total: number;
  compareTotal?: number;
  legendTitle: string;
  legendCompareLabel: string;
  secondaryCompareTotal?: number;
  secondaryCompareLabel?: string;
  deliveryCharge?: number | null;
  deliveryChargeListed?: number | null;
  deliveryWaived?: boolean;
  onWaiveDelivery?: () => void;
  onRestoreDelivery?: () => void;
  deliveryActionDisabled?: boolean;
}) {
  const itemsSubtotal = rows
    .filter((row) => row.kind !== 'removed')
    .reduce((sum, row) => sum + row.displaySubtotal, 0);
  const compareParts: string[] = [];
  if (typeof compareTotal === 'number' && compareTotal !== total) {
    compareParts.push(`${legendCompareLabel} ${formatPrice(compareTotal)}`);
  }
  if (
    typeof secondaryCompareTotal === 'number' &&
    secondaryCompareLabel &&
    secondaryCompareTotal !== total &&
    secondaryCompareTotal !== compareTotal
  ) {
    compareParts.push(`${secondaryCompareLabel} ${formatPrice(secondaryCompareTotal)}`);
  }
  if (compareParts.length > 0) {
    compareParts.push(`Current ${formatPrice(total)}`);
  }
  return (
    <>
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-600"
        role="note"
        aria-label="Change legend"
      >
        <span className="font-semibold text-stone-800">{legendTitle}</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" aria-hidden />
          New line
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" aria-hidden />
          Qty updated
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-stone-400" aria-hidden />
          Removed
        </span>
        {compareParts.length > 0 ? (
          <span className="ml-auto font-medium text-stone-800">{compareParts.join(' · ')}</span>
        ) : null}
      </div>

      <TableScroll>
        <table className="w-full min-w-[32rem] text-left text-base">
          <thead className="bg-stone-50 text-sm uppercase tracking-wide text-stone-500">
            <tr>
              <th className="w-28 px-3 py-2.5 font-medium">Change</th>
              <th className="px-3 py-2.5 font-medium">Item</th>
              <th className="px-3 py-2.5 font-medium">Ordered qty</th>
              <th className="px-3 py-2.5 font-medium">Invoiced qty</th>
              <th className="px-3 py-2.5 font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const removed = row.kind === 'removed';
              const live = liveItemForName(items, row.productName, row.rowKey);
              const removedRowClass =
                'text-stone-500 line-through decoration-stone-400 decoration-2 [&_*]:line-through [&_*]:decoration-stone-400';
              const cellClass = removed ? removedRowClass : '';
              return (
                <tr
                  key={row.rowKey}
                  className={`border-t border-stone-200 ${rowTone(row.kind)} ${removed ? removedRowClass : ''}`}
                >
                  <td className={`px-3 py-2.5 ${cellClass}`}>
                    {row.kind === 'unchanged' ? (
                      <span className="text-stone-400">—</span>
                    ) : (
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold uppercase tracking-wide ring-1 ring-inset ${statusBadgeClass(row.kind)}`}
                      >
                        {STATUS_LABEL[row.kind]}
                      </span>
                    )}
                  </td>
                  <td className={`px-3 py-2.5 ${cellClass}`}>
                    <ItemNameCell name={row.productName} item={live} />
                  </td>
                  <td className={`px-3 py-2.5 tabular-nums ${cellClass}`}>
                    {qtyWithUnit(
                      row.kind === 'added' ? null : (row.placedQuantity ?? row.displayQty),
                      live,
                    )}
                  </td>
                  <td className={`px-3 py-2.5 tabular-nums font-semibold ${cellClass}`}>
                    {row.kind === 'removed' ? '—' : qtyWithUnit(row.displayQty, live)}
                  </td>
                  <td className={`px-3 py-2.5 tabular-nums font-medium ${cellClass}`}>
                    {formatPrice(row.displaySubtotal)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <OrderTotalsFooter
          itemsSubtotal={itemsSubtotal}
          total={total}
          compareTotal={compareTotal}
          deliveryCharge={deliveryCharge}
          deliveryChargeListed={deliveryChargeListed}
          deliveryWaived={deliveryWaived}
          onWaiveDelivery={onWaiveDelivery}
          onRestoreDelivery={onRestoreDelivery}
          deliveryActionDisabled={deliveryActionDisabled}
        />
      </TableScroll>
    </>
  );
}

export function AdminOrderItemsTable({
  items,
  placedItems = [],
  shopDiffBaselineItems = [],
  adminCompareItems = [],
  customerDiffBaselineItems = [],
  total,
  placedTotal,
  confirmBaselineTotal,
  showDiff = false,
  showCustomerDiff = false,
  deliveryCharge = null,
  deliveryChargeListed = null,
  deliveryWaived = false,
  onWaiveDelivery,
  onRestoreDelivery,
  deliveryActionDisabled = false,
}: {
  items: OrderItem[];
  placedItems?: OrderModificationItemSnapshot[];
  /** Order lines immediately before the first shop edit (includes prior customer edits). */
  shopDiffBaselineItems?: OrderModificationItemSnapshot[];
  /** Lines after all shop edits (customer edits after shop are not part of this snapshot). */
  adminCompareItems?: OrderModificationItemSnapshot[];
  /** Lines when the shop confirmed — baseline for post-confirm customer edits. */
  customerDiffBaselineItems?: OrderModificationItemSnapshot[];
  total: number;
  placedTotal?: number;
  confirmBaselineTotal?: number;
  showDiff?: boolean;
  showCustomerDiff?: boolean;
  deliveryCharge?: number | null;
  deliveryChargeListed?: number | null;
  deliveryWaived?: boolean;
  onWaiveDelivery?: () => void;
  onRestoreDelivery?: () => void;
  deliveryActionDisabled?: boolean;
}) {
  const itemsSubtotal = items.reduce((sum, item) => sum + Number(item.subtotal ?? 0), 0);
  const diffBaseline =
    shopDiffBaselineItems.length > 0 ? shopDiffBaselineItems : placedItems;
  const diffRows = buildOrderDiffTableRowsFromSnapshots(diffBaseline, adminCompareItems);
  const useDiff =
    showDiff &&
    diffBaseline.length > 0 &&
    adminCompareItems.length > 0 &&
    orderDiffHasChanges(diffRows);
  const shopRows = useDiff
    ? mergeDiffWithLiveItems(expandDiffWithCurrentLines(diffRows, items), items)
    : [];

  const customerCompare = snapshotsFromOrderItems(items);
  const customerDiffRows = buildOrderDiffTableRowsFromSnapshots(
    customerDiffBaselineItems,
    customerCompare,
  );
  const useCustomerDiff =
    showCustomerDiff &&
    customerDiffBaselineItems.length > 0 &&
    orderDiffHasChanges(customerDiffRows);
  const customerRows = useCustomerDiff
    ? mergeDiffWithLiveItems(expandDiffWithCurrentLines(customerDiffRows, items), items)
    : [];

  // One grid + one totals footer. Prefer shop invoice diff; otherwise customer-after-confirm; else plain.
  const showPlain = !useDiff && !useCustomerDiff;

  return (
    <div className="space-y-3">
      {useDiff ? (
        <DiffItemsTable
          rows={shopRows}
          items={items}
          total={total}
          compareTotal={placedTotal}
          legendTitle="Invoice vs order"
          legendCompareLabel="Ordered total"
          secondaryCompareTotal={useCustomerDiff ? confirmBaselineTotal : undefined}
          secondaryCompareLabel={useCustomerDiff ? 'At confirm' : undefined}
          deliveryCharge={deliveryCharge}
          deliveryChargeListed={deliveryChargeListed}
          deliveryWaived={deliveryWaived}
          onWaiveDelivery={onWaiveDelivery}
          onRestoreDelivery={onRestoreDelivery}
          deliveryActionDisabled={deliveryActionDisabled}
        />
      ) : null}

      {!useDiff && useCustomerDiff ? (
        <DiffItemsTable
          rows={customerRows}
          items={items}
          total={total}
          compareTotal={confirmBaselineTotal}
          legendTitle="Customer changes after confirm"
          legendCompareLabel="At confirm"
          deliveryCharge={deliveryCharge}
          deliveryChargeListed={deliveryChargeListed}
          deliveryWaived={deliveryWaived}
          onWaiveDelivery={onWaiveDelivery}
          onRestoreDelivery={onRestoreDelivery}
          deliveryActionDisabled={deliveryActionDisabled}
        />
      ) : null}

      {showPlain ? (
        <TableScroll>
          <table className="w-full min-w-[32rem] text-left text-base">
            <thead className="bg-stone-50 text-sm uppercase tracking-wide text-stone-500">
              <tr>
                <th className="px-3 py-2.5 font-medium">Item</th>
                <th className="px-3 py-2.5 font-medium">Ordered qty</th>
                <th className="px-3 py-2.5 font-medium">Invoiced qty</th>
                <th className="px-3 py-2.5 font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const ordered = placedItems.find(
                  (line) =>
                    (item.product_id && line.product_id === item.product_id) ||
                    line.product_name === item.product_name,
                );
                const orderedQty = ordered?.quantity ?? item.quantity;
                return (
                  <tr key={item.id} className="border-t border-stone-200">
                    <td className="px-3 py-2.5">
                      <ItemNameCell name={item.product_name} item={item} />
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{qtyWithUnit(orderedQty, item)}</td>
                    <td className="px-3 py-2.5 tabular-nums font-semibold">{qtyWithUnit(item.quantity, item)}</td>
                    <td className="px-3 py-2.5 tabular-nums">{formatPrice(item.subtotal)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <OrderTotalsFooter
            itemsSubtotal={itemsSubtotal}
            total={total}
            deliveryCharge={deliveryCharge}
            deliveryChargeListed={deliveryChargeListed}
            deliveryWaived={deliveryWaived}
            onWaiveDelivery={onWaiveDelivery}
            onRestoreDelivery={onRestoreDelivery}
            deliveryActionDisabled={deliveryActionDisabled}
          />
        </TableScroll>
      ) : null}
    </div>
  );
}
