'use client';

import { ChevronDown, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

import { Spinner, useActionComplete } from '@/components/ActionNotice';
import { AdminOrderItemsTable, OrderTotalsFooter } from '@/components/AdminOrderItemsTable';
import { AdminQtyStepper } from '@/components/AdminQtyStepper';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { TableScroll } from '@/components/TableScroll';
import { VariantOptionCard, VariantOptionRow } from '@/components/VariantOptionCard';
import {
  ADMIN_PIECE_QTY_MAX,
  ADMIN_WEIGHT_QTY_MAX,
  formatLineMultiplier,
  formatOrderItemPackLabel,
  formatPackWeight,
  formatVolume,
  formatWeight,
  isValidAdminQty,
  isWeightSellingType,
  roundQty2,
  volumeOptionPrice,
  weightOptionPrice,
} from '@/lib/selling-units';
import { computeDeliveryBreakdown } from '@/lib/delivery-charge';
import {
  markAdminInvoicePrepared,
  replaceAdminOrderItems,
  restoreOrderDelivery,
  revertAdminOrderToPlaced,
  waiveOrderDelivery,
} from '@/services/order-actions';
import {
  isPaymentCollected,
  type OrderItem,
  type OrderModificationItemSnapshot,
  type OrderStatus,
  type PaymentMethod,
} from '@/types/order';
import type { Product } from '@/types/product';
import { formatPrice } from '@/utils/format';

type Line = {
  rowId: string;
  productId: string;
  quantity: number;
  weightGrams?: number;
  volumeMl?: number;
  packOptionId?: string;
};

function newRowId() {
  return crypto.randomUUID();
}

function lineMissingSize(line: {
  sellingType?: string | null;
  weightOptions: { id: string }[];
  volumeOptions: { id: string }[];
  packOptions: { id: string }[];
  weightGrams?: number;
  volumeMl?: number;
  packOptionId?: string;
}): boolean {
  if (line.sellingType === 'kg' && line.weightOptions.length > 1 && line.weightGrams == null) {
    return true;
  }
  if (line.sellingType === 'liter' && line.volumeOptions.length > 1 && line.volumeMl == null) {
    return true;
  }
  if (line.sellingType === 'fixed_pack' && line.packOptions.length > 1 && !line.packOptionId) {
    return true;
  }
  return false;
}

const searchClass =
  'min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-sm placeholder:text-stone-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100';

/** Desktop column alignment for invoice line editor (matches header). */
const invoiceEditGrid =
  'md:grid md:grid-cols-[minmax(0,1fr)_5rem_9rem_5.5rem_2.5rem] md:items-center md:gap-x-2';

function linesFromOrderItems(items: OrderItem[]): Line[] {
  return items
    .filter((item) => item.product_id)
    .map((item) => ({
      rowId: item.id || newRowId(),
      productId: item.product_id as string,
      quantity: item.quantity,
      weightGrams: item.weight_grams ?? undefined,
      volumeMl: item.volume_ml ?? undefined,
      packOptionId: item.pack_option_id ?? undefined,
    }));
}

function linesEqual(a: Line[], b: Line[]) {
  if (a.length !== b.length) {
    return false;
  }
  const sortKey = (lines: Line[]) =>
    [...lines]
      .sort((x, y) => x.productId.localeCompare(y.productId) || x.rowId.localeCompare(y.rowId))
      .map(
        (l) =>
          `${l.productId}:${l.quantity}:${l.weightGrams ?? ''}:${l.volumeMl ?? ''}:${l.packOptionId ?? ''}`,
      );
  const sa = sortKey(a);
  const sb = sortKey(b);
  return sa.every((value, index) => value === sb[index]);
}

export function AdminOrderModifyPanel({
  orderId,
  status,
  paymentMethod,
  originalTotal,
  originalItems,
  itemsRevision,
  products,
  adminModifiedFromPlaced = false,
  customerModifiedAfterConfirm = false,
  canRevertToPlaced = false,
  placedTotal,
  placedItems = [],
  shopDiffBaselineItems = [],
  adminCompareItems = [],
  customerDiffBaselineItems = [],
  confirmBaselineTotal,
  revertTargetTotal,
  relaxProductValidation = false,
  invoicePrepared = false,
  deliveryCharge = null,
  deliveryChargeListed = null,
  deliveryWaived = false,
  freeDeliveryMinOrder = 0,
  onEditingChange,
  onInvoiceSaved,
}: {
  orderId: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  originalTotal: number;
  originalItems: OrderItem[];
  itemsRevision: number;
  products: Product[];
  adminModifiedFromPlaced?: boolean;
  customerModifiedAfterConfirm?: boolean;
  canRevertToPlaced?: boolean;
  placedTotal?: number;
  placedItems?: OrderModificationItemSnapshot[];
  shopDiffBaselineItems?: OrderModificationItemSnapshot[];
  adminCompareItems?: OrderModificationItemSnapshot[];
  customerDiffBaselineItems?: OrderModificationItemSnapshot[];
  confirmBaselineTotal?: number;
  revertTargetTotal?: number;
  relaxProductValidation?: boolean;
  invoicePrepared?: boolean;
  deliveryCharge?: number | null;
  deliveryChargeListed?: number | null;
  deliveryWaived?: boolean;
  freeDeliveryMinOrder?: number;
  onEditingChange?: (editing: boolean) => void;
  /** Parent owns the print dialog so it survives panel remount after refresh. */
  onInvoiceSaved?: (kind: 'prepare' | 'modify') => void | Promise<void>;
}) {
  const router = useRouter();
  const { complete, refreshing } = useActionComplete();
  const canInvoice = status === 'confirmed';
  const invoiceSaved = invoicePrepared || adminModifiedFromPlaced;
  const invoiceActionLabel = invoiceSaved ? 'Modify invoice' : 'Prepare invoice';
  const baseline = useMemo(() => linesFromOrderItems(originalItems), [originalItems]);
  const [editing, setEditing] = useState(false);
  const [lines, setLines] = useState<Line[]>(() => linesFromOrderItems(originalItems));

  useEffect(() => {
    onEditingChange?.(editing);
    return () => onEditingChange?.(false);
  }, [editing, onEditingChange]);
  const [query, setQuery] = useState('');
  const [reason, setReason] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [modifyEntryOpen, setModifyEntryOpen] = useState(false);
  const [revertOpen, setRevertOpen] = useState(false);
  const [waiveOpen, setWaiveOpen] = useState(false);
  const [restoreDeliveryOpen, setRestoreDeliveryOpen] = useState(false);
  const [deliveryReason, setDeliveryReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(itemsRevision);
  const [variantRowId, setVariantRowId] = useState<string | null>(null);
  const working = busy || refreshing;

  // Keep optimistic lock in sync after refresh / remount. Prepare-invoice does not bump
  // items_revision on the server — never invent a higher local revision.
  useEffect(() => {
    setRevision(itemsRevision);
  }, [itemsRevision]);

  useEffect(() => {
    if (!editing) {
      setLines(linesFromOrderItems(originalItems));
    }
  }, [editing, originalItems]);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const orderItemByProductId = useMemo(() => {
    const map = new Map<string, OrderItem>();
    for (const item of originalItems) {
      if (item.product_id) {
        map.set(item.product_id, item);
      }
    }
    return map;
  }, [originalItems]);

  const resolved = useMemo(() => {
    return lines
      .map((line) => {
        const product = productById.get(line.productId);
        const onOrder = orderItemByProductId.get(line.productId);
        if (!product && !onOrder) {
          return null;
        }
        const name = product?.name ?? onOrder?.product_name ?? 'Item';
        const sellingType = product?.selling_type ?? onOrder?.selling_type;
        const catalogAvailable = product ? product.available !== false && product.active !== false : false;
        const available = relaxProductValidation ? Boolean(product ?? onOrder) : catalogAvailable;
        const placed = originalItems.find((item) => item.id === line.rowId);
        const grams = line.weightGrams ?? placed?.weight_grams ?? null;
        const ml = line.volumeMl ?? placed?.volume_ml ?? null;
        const packs = (product?.packs ?? []).filter((option) => option.is_active);
        const pack =
          packs.find((option) => option.id === line.packOptionId) ??
          packs.find((option) => option.id === placed?.pack_option_id) ??
          packs.find((option) => option.weight_grams === placed?.pack_weight_grams) ??
          null;
        const perKg = Number(product?.price_per_kg ?? onOrder?.product_price ?? product?.price ?? 0);
        const perL = Number(product?.price_per_liter ?? onOrder?.product_price ?? product?.price ?? 0);
        const unit =
          sellingType === 'kg'
            ? perKg
            : sellingType === 'liter'
              ? perL
              : Number(pack?.selling_price ?? onOrder?.product_price ?? product?.price ?? 0);
        const subtotal =
          sellingType === 'kg' && grams
            ? weightOptionPrice(perKg, grams, line.quantity)
            : sellingType === 'liter' && ml
              ? volumeOptionPrice(perL, ml, line.quantity)
              : unit * line.quantity;
        return {
          ...line,
          name,
          unit,
          sellingType,
          subtotal,
          available,
          grams,
          ml,
          packId: pack?.id ?? line.packOptionId ?? null,
          weightOptions: (product?.weightOptions ?? []).filter((option) => option.is_active),
          volumeOptions: (product?.volumeOptions ?? []).filter((option) => option.is_active),
          packOptions: packs,
          perKg,
          perL,
        };
      })
      .filter(Boolean) as Array<
      Line & {
        name: string;
        unit: number;
        subtotal: number;
        available: boolean;
        sellingType?: string | null;
        grams: number | null;
        ml: number | null;
        packId: string | null;
        weightOptions: NonNullable<Product['weightOptions']>;
        volumeOptions: NonNullable<Product['volumeOptions']>;
        packOptions: NonNullable<Product['packs']>;
        perKg: number;
        perL: number;
      }
    >;
  }, [lines, originalItems, orderItemByProductId, productById, relaxProductValidation]);

  const removedLines = useMemo(() => {
    const active = new Set(lines.map((line) => line.rowId));
    return baseline
      .filter((line) => !active.has(line.rowId))
      .map((line) => {
        const onOrder = originalItems.find((item) => item.id === line.rowId) ?? orderItemByProductId.get(line.productId);
        const product = productById.get(line.productId);
        const name = product?.name ?? onOrder?.product_name ?? 'Item';
        const unit = product?.price ?? Number(onOrder?.product_price ?? 0);
        return {
          ...line,
          name,
          unit,
          subtotal: unit * line.quantity,
        };
      });
  }, [baseline, lines, orderItemByProductId, originalItems, productById]);

  const pendingSize = resolved.find(lineMissingSize) ?? null;
  const previewItemsSubtotal = resolved.reduce((sum, line) => sum + line.subtotal, 0);
  const previewDelivery = computeDeliveryBreakdown(previewItemsSubtotal, {
    delivery_charge: deliveryChargeListed ?? deliveryCharge,
    free_delivery_min_order: freeDeliveryMinOrder,
  });
  // Above threshold → free from shop rules. Below → charge, unless admin made free.
  const previewDeliveryWaived = deliveryWaived && !previewDelivery.freeQualified;
  const deliveryCharged = previewDeliveryWaived ? 0 : previewDelivery.charged;
  const previewTotal = previewItemsSubtotal + deliveryCharged;
  const hasChanges = !linesEqual(lines, baseline);
  const paid = isPaymentCollected(paymentMethod);
  const delta = previewTotal - originalTotal;

  const suggestions = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) {
      return [];
    }
    return products
      .filter(
        (p) =>
          p.available !== false &&
          p.active !== false &&
          p.name.toLowerCase().includes(term),
      )
      .slice(0, 8);
  }, [lines, products, query]);

  function startEditing() {
    setLines(linesFromOrderItems(originalItems));
    setQuery('');
    setError(null);
    setEditing(true);
  }

  function requestStartEditing() {
    if (invoiceSaved) {
      setModifyEntryOpen(true);
      return;
    }
    startEditing();
  }

  function confirmModifyEntry() {
    setModifyEntryOpen(false);
    startEditing();
  }

  function cancelEditing() {
    setLines(linesFromOrderItems(originalItems));
    setQuery('');
    setReason('');
    setError(null);
    setConfirmOpen(false);
    setEditing(false);
  }

  function sellingTypeOf(productId: string) {
    return productById.get(productId)?.selling_type ?? orderItemByProductId.get(productId)?.selling_type;
  }

  function orderedQtyOf(line: Line): number | null {
    const live = originalItems.find(
      (item) =>
        item.id === line.rowId ||
        (item.product_id === line.productId &&
          (item.weight_grams ?? undefined) === line.weightGrams &&
          (item.volume_ml ?? undefined) === line.volumeMl &&
          (item.pack_option_id ?? undefined) === line.packOptionId),
    );
    if (live) {
      return live.quantity;
    }
    const placed = placedItems.find((item) => item.product_id === line.productId);
    return placed?.quantity ?? null;
  }

  function setQty(rowId: string, quantity: number, productId?: string) {
    const id = productId ?? lines.find((line) => line.rowId === rowId)?.productId;
    const sellingType = id ? sellingTypeOf(id) : undefined;
    const weight = isWeightSellingType(sellingType);
    const max = weight ? ADMIN_WEIGHT_QTY_MAX : ADMIN_PIECE_QTY_MAX;
    const minKeep = weight ? 0.01 : 1;
    const next = Math.min(max, Math.max(minKeep, weight ? roundQty2(quantity) : Math.floor(quantity)));
    if (pendingSize) {
      setError(`Choose a size for ${pendingSize.name} before changing quantity.`);
      setVariantRowId(pendingSize.rowId);
      return;
    }
    setLines((current) =>
      current.map((line) => (line.rowId === rowId ? { ...line, quantity: next } : line)),
    );
    setVariantRowId((open) => (open && open !== rowId ? null : open));
  }

  function restoreLine(line: Line) {
    setLines((current) => (current.some((item) => item.rowId === line.rowId) ? current : [...current, line]));
  }

  function removeLine(rowId: string) {
    setLines((current) => current.filter((line) => line.rowId !== rowId));
  }

  function patchLine(rowId: string, patch: Partial<Line>) {
    setLines((current) => current.map((line) => (line.rowId === rowId ? { ...line, ...patch } : line)));
    setVariantRowId(null);
  }

  function addProduct(product: Product) {
    if (pendingSize) {
      setError(`Choose a size for ${pendingSize.name} before adding another item.`);
      setVariantRowId(pendingSize.rowId);
      setQuery('');
      return;
    }
    if (lines.length >= 15) {
      setError('You can add up to 15 items in one order.');
      return;
    }
    const rowId = newRowId();
    const weights = (product.weightOptions ?? []).filter((option) => option.is_active);
    const volumes = (product.volumeOptions ?? []).filter((option) => option.is_active);
    const packs = (product.packs ?? []).filter((pack) => pack.is_active);
    const needsPick =
      (product.selling_type === 'kg' && weights.length > 1) ||
      (product.selling_type === 'liter' && volumes.length > 1) ||
      (product.selling_type === 'fixed_pack' && packs.length > 1);
    setError(null);
    setLines((current) => [
      ...current,
      {
        rowId,
        productId: product.id,
        quantity: 1,
        weightGrams: product.selling_type === 'kg' && weights.length === 1 ? weights[0].weight_grams : undefined,
        volumeMl: product.selling_type === 'liter' && volumes.length === 1 ? volumes[0].volume_ml : undefined,
        packOptionId: product.selling_type === 'fixed_pack' && packs.length === 1 ? packs[0].id : undefined,
      },
    ]);
    setVariantRowId(needsPick ? rowId : null);
    setQuery('');
  }

  async function applyChanges() {
    if (!canInvoice) {
      setError('Confirm the order before preparing the invoice.');
      return;
    }
    const invalid = lines.find((line) => !isValidAdminQty(line.quantity, sellingTypeOf(line.productId)));
    if (invalid) {
      setError('Check item quantities. Kg and liter can use up to 2 decimal places.');
      return;
    }
    if (pendingSize) {
      setError(`Choose a size for ${pendingSize.name}.`);
      setVariantRowId(pendingSize.rowId);
      return;
    }
    setBusy(true);
    setError(null);
    const result = hasChanges
      ? await replaceAdminOrderItems(
          orderId,
          lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            weightGrams: line.weightGrams ?? null,
            volumeMl: line.volumeMl ?? null,
            packOptionId: line.packOptionId ?? null,
          })),
          { reason, expectedRevision: revision, relaxedValidation: relaxProductValidation },
        )
      : await markAdminInvoicePrepared(orderId, revision);
    if (result.error) {
      setBusy(false);
      setError(result.error);
      if (result.conflict) {
        setConfirmOpen(false);
        setEditing(false);
        router.refresh();
      }
      return;
    }
    setReason('');
    // replaceAdminOrderItems bumps items_revision; markAdminInvoicePrepared does not.
    if (hasChanges) {
      setRevision((value) => value + 1);
    }
    setEditing(false);
    setConfirmOpen(false);
    setBusy(false);
    const kind = hasChanges ? 'modify' : 'prepare';
    // Open print before refresh so prepare + modify both keep the dialog (panel remounts via panelKey).
    try {
      await onInvoiceSaved?.(kind);
    } catch {
      // Print prompt is best-effort; invoice save already succeeded.
    }
    complete(
      kind === 'modify'
        ? `Invoice updated · ${formatPrice(previewTotal)}`
        : 'Invoice prepared — ready for out for delivery',
    );
  }

  async function applyRevert() {
    setBusy(true);
    setError(null);
    const result = await revertAdminOrderToPlaced(orderId, revision);
    if (result.error) {
      setBusy(false);
      setError(result.error);
      if (result.conflict) {
        setRevertOpen(false);
        router.refresh();
      }
      return;
    }
    setRevertOpen(false);
    setRevision((value) => value + 1);
    setBusy(false);
    complete('Invoice reset to the original order');
  }

  async function applyWaiveDelivery() {
    setBusy(true);
    setError(null);
    const result = await waiveOrderDelivery(orderId, deliveryReason);
    if (result.error) {
      setBusy(false);
      setError(result.error);
      return;
    }
    setWaiveOpen(false);
    setDeliveryReason('');
    setRevision((value) => value + 1);
    setBusy(false);
    complete('Delivery made free');
  }

  async function applyRestoreDelivery() {
    setBusy(true);
    setError(null);
    const result = await restoreOrderDelivery(orderId, deliveryReason);
    if (result.error) {
      setBusy(false);
      setError(result.error);
      return;
    }
    setRestoreDeliveryOpen(false);
    setDeliveryReason('');
    setRevision((value) => value + 1);
    setBusy(false);
    complete('Delivery restored');
  }

  const canAdjustDelivery = status !== 'cancelled';
  const listedDeliveryFee = Number(deliveryChargeListed ?? deliveryCharge ?? 0);
  const hasDeliveryFee = listedDeliveryFee > 0;
  const viewItemsSubtotal = originalItems.reduce(
    (sum, item) => sum + Number(item.subtotal ?? 0),
    0,
  );
  const viewDelivery = computeDeliveryBreakdown(viewItemsSubtotal, {
    delivery_charge: deliveryChargeListed ?? deliveryCharge,
    free_delivery_min_order: freeDeliveryMinOrder,
  });
  const activeDelivery = editing ? previewDelivery : viewDelivery;
  /** Make free / Restore only when item total is below free-delivery threshold. */
  const belowFreeDeliveryThreshold = !activeDelivery.freeQualified;
  const activeWaived = editing ? previewDeliveryWaived : deliveryWaived && belowFreeDeliveryThreshold;
  const canWaiveDelivery =
    canAdjustDelivery && !activeWaived && hasDeliveryFee && belowFreeDeliveryThreshold;
  const canRestoreDelivery =
    canAdjustDelivery && activeWaived && belowFreeDeliveryThreshold;

  const panelClass = adminModifiedFromPlaced
    ? 'rounded-xl border border-amber-300 bg-amber-50/40 p-4 shadow-sm ring-1 ring-amber-100'
    : customerModifiedAfterConfirm
      ? 'rounded-xl border border-sky-300 bg-sky-50/40 p-4 shadow-sm ring-1 ring-sky-100'
      : 'rounded-xl border border-stone-200 bg-white p-4 shadow-sm';

  if (!editing || !canInvoice) {
    return (
      <div className={`${panelClass} min-w-0`}>
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-stone-900">Invoice</h2>
            {adminModifiedFromPlaced ? (
              <p className="mt-1 text-base text-amber-900">
                Invoice differs from the original order
                {typeof placedTotal === 'number' ? ` · Ordered total ${formatPrice(placedTotal)}` : ''}
              </p>
            ) : null}
            {!adminModifiedFromPlaced && customerModifiedAfterConfirm ? (
              <p className="mt-1 text-base text-sky-900">
                Customer changed this order after you confirmed it
                {typeof confirmBaselineTotal === 'number'
                  ? ` · At confirm ${formatPrice(confirmBaselineTotal)}`
                  : ''}
              </p>
            ) : null}
            {adminModifiedFromPlaced && customerModifiedAfterConfirm ? (
              <p className="mt-1 text-base text-sky-900">
                Customer also changed lines after confirm
                {typeof confirmBaselineTotal === 'number'
                  ? ` · At confirm ${formatPrice(confirmBaselineTotal)}`
                  : ''}
              </p>
            ) : null}
          </div>
          <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
            {canInvoice && canRevertToPlaced ? (
              <button
                type="button"
                disabled={working}
                onClick={() => setRevertOpen(true)}
                className="min-h-11 w-full rounded-lg border border-amber-400 bg-white px-4 text-base font-semibold text-amber-950 shadow-sm hover:bg-amber-50 disabled:opacity-50 sm:w-auto"
              >
                Reset to original order
              </button>
            ) : null}
            {canInvoice ? (
              <button
                type="button"
                onClick={requestStartEditing}
                className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-4 text-base font-semibold text-stone-800 shadow-sm hover:bg-stone-50 sm:w-auto"
              >
                {invoiceActionLabel}
              </button>
            ) : status === 'new' ? (
              <p className="text-base font-medium text-amber-900">Confirm the order before preparing the invoice.</p>
            ) : null}
          </div>
        </div>
        {error ? (
          <p className="mb-3 text-sm font-medium text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        <AdminOrderItemsTable
          items={originalItems}
          placedItems={placedItems}
          shopDiffBaselineItems={shopDiffBaselineItems}
          adminCompareItems={adminCompareItems}
          customerDiffBaselineItems={customerDiffBaselineItems}
          total={originalTotal}
          placedTotal={placedTotal}
          confirmBaselineTotal={confirmBaselineTotal}
          showDiff={adminModifiedFromPlaced}
          showCustomerDiff={customerModifiedAfterConfirm}
          deliveryCharge={
            deliveryWaived && !viewDelivery.freeQualified ? 0 : viewDelivery.charged
          }
          deliveryChargeListed={viewDelivery.listedCharge || deliveryChargeListed}
          deliveryWaived={deliveryWaived && !viewDelivery.freeQualified}
          onWaiveDelivery={
            canWaiveDelivery
              ? () => {
                  setDeliveryReason('');
                  setWaiveOpen(true);
                }
              : undefined
          }
          onRestoreDelivery={
            canRestoreDelivery
              ? () => {
                  setDeliveryReason('');
                  setRestoreDeliveryOpen(true);
                }
              : undefined
          }
          deliveryActionDisabled={working}
        />
        {modifyEntryOpen ? (
          <ConfirmDialog
            title="Modify invoice?"
            body="The invoice is already saved. Only continue if you need to change billed quantities or lines. The customer can see invoice changes in the app."
            confirmLabel="Modify invoice"
            onCancel={() => setModifyEntryOpen(false)}
            onConfirm={confirmModifyEntry}
          />
        ) : null}
        {revertOpen ? (
          <ConfirmDialog
            title="Reset to original order?"
            body="Restores invoice lines to the original order (including any customer edits from before the shop invoice). The original order stays on record."
            confirmLabel="Reset to original order"
            busy={working}
            onCancel={() => {
              if (!working) {
                setRevertOpen(false);
              }
            }}
            onConfirm={() => void applyRevert()}
          >
            <div className="space-y-2 text-sm text-stone-700">
              <div className="flex justify-between">
                <span>Current total</span>
                <span>{formatPrice(originalTotal)}</span>
              </div>
              {typeof revertTargetTotal === 'number' ? (
                <div className="flex justify-between font-semibold text-stone-900">
                  <span>After undo (preview)</span>
                  <span>{formatPrice(revertTargetTotal)}</span>
                </div>
              ) : null}
            </div>
          </ConfirmDialog>
        ) : null}
        {waiveOpen ? (
          <ConfirmDialog
            title="Make delivery free?"
            body={
              Number(deliveryCharge ?? 0) > 0
                ? 'Removes the delivery charge from this order total. Invoice edits will keep delivery free until you restore it.'
                : 'Keeps delivery free on this order. If you later reduce items below the free-delivery threshold, delivery stays free until you restore it.'
            }
            confirmLabel="Make free"
            busy={working}
            onCancel={() => {
              if (!working) {
                setWaiveOpen(false);
                setDeliveryReason('');
              }
            }}
            onConfirm={() => void applyWaiveDelivery()}
          >
            <div className="space-y-3 text-sm text-stone-700">
              <div className="flex justify-between font-medium">
                <span>Delivery now</span>
                <span>
                  {Number(deliveryCharge ?? 0) > 0
                    ? formatPrice(Number(deliveryCharge ?? 0))
                    : 'Free'}
                </span>
              </div>
              {Number(deliveryCharge ?? 0) > 0 ? (
                <div className="flex justify-between font-semibold text-stone-900">
                  <span>New total</span>
                  <span>{formatPrice(originalTotal - Number(deliveryCharge ?? 0))}</span>
                </div>
              ) : null}
              {paid && Number(deliveryCharge ?? 0) > 0 ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                  Customer already paid {formatPrice(originalTotal)}. Adjust or refund{' '}
                  {formatPrice(Number(deliveryCharge ?? 0))} manually if needed.
                </p>
              ) : null}
              <label className="block">
                <span className="text-xs font-medium text-stone-500">Reason (optional, shown to customer)</span>
                <textarea
                  value={deliveryReason}
                  onChange={(event) => setDeliveryReason(event.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                  placeholder="e.g. Item unavailable · close to free delivery"
                />
              </label>
            </div>
          </ConfirmDialog>
        ) : null}
        {restoreDeliveryOpen ? (
          <ConfirmDialog
            title="Restore delivery?"
            body="Puts the delivery charge back using current shop delivery settings and this order’s item total (including free-delivery threshold)."
            confirmLabel="Restore delivery"
            busy={working}
            onCancel={() => {
              if (!working) {
                setRestoreDeliveryOpen(false);
                setDeliveryReason('');
              }
            }}
            onConfirm={() => void applyRestoreDelivery()}
          >
            <div className="space-y-3 text-sm text-stone-700">
              <div className="flex justify-between font-medium">
                <span>Current total</span>
                <span>{formatPrice(originalTotal)}</span>
              </div>
              <label className="block">
                <span className="text-xs font-medium text-stone-500">Reason (optional)</span>
                <textarea
                  value={deliveryReason}
                  onChange={(event) => setDeliveryReason(event.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                  placeholder="e.g. Made free by mistake"
                />
              </label>
            </div>
          </ConfirmDialog>
        ) : null}
      </div>
    );
  }

  return (
    <div className="min-w-0 rounded-xl border border-emerald-200 bg-white p-4 shadow-sm ring-1 ring-emerald-100">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-stone-900">{invoiceActionLabel}</h2>
          <p className="mt-1 text-sm text-stone-600 sm:text-base">
            Invoice total {formatPrice(originalTotal)} · Preview {formatPrice(previewTotal)}
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <button
            type="button"
            disabled={working}
            onClick={cancelEditing}
            className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-4 text-base font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50 sm:w-auto"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={
              (!hasChanges && invoicePrepared) || resolved.some((line) => !line.available) || working
            }
            onClick={() => setConfirmOpen(true)}
            aria-busy={working}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-base font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 sm:w-auto"
          >
            {working ? <Spinner size={18} /> : null}
            {working ? 'Saving…' : 'Save invoice'}
          </button>
        </div>
      </div>

      {error ? (
        <p className="mt-3 text-sm font-medium text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      <TableScroll>
        <div className="min-w-0 md:min-w-[34rem]">
          <div
            className={`${invoiceEditGrid} hidden border-b border-stone-100 bg-stone-50/90 px-3 py-2 text-xs font-medium uppercase tracking-wide text-stone-500 md:grid`}
          >
            <span>Item</span>
            <span className="text-center">Ordered qty</span>
            <span className="text-center">Invoiced qty</span>
            <span className="text-right">Amount</span>
            <span className="sr-only">Actions</span>
          </div>
          <ul className="space-y-2 p-1 md:space-y-2 md:p-0">
        {removedLines.map((line) => {
          const struck = 'text-stone-500 line-through decoration-stone-400 decoration-2';
          const packLabel = formatOrderItemPackLabel(orderItemByProductId.get(line.productId) ?? {});
          const orderedLabel = formatLineMultiplier(orderedQtyOf(line) ?? line.quantity);
          return (
            <li
              key={`removed-${line.rowId}`}
              className="rounded-lg border border-stone-300 bg-stone-100/90 text-sm"
            >
              <div className="space-y-2 p-3 md:hidden">
                <div className="flex items-start justify-between gap-2">
                  <span className={`min-w-0 font-medium ${struck}`}>
                    {line.name}
                    {packLabel ? <span className="mt-0.5 block text-xs font-normal">{packLabel}</span> : null}
                  </span>
                  <button
                    type="button"
                    aria-label={`Restore ${line.name}`}
                    onClick={() => restoreLine(line)}
                    className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-md text-stone-600 hover:bg-stone-200/80"
                    title="Restore line"
                  >
                    <Plus size={16} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Ordered qty</p>
                    <p className={`mt-0.5 font-semibold tabular-nums ${struck}`}>{orderedLabel}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Invoiced qty</p>
                    <p className={`mt-0.5 text-xs font-bold uppercase tracking-wide text-stone-600 ${struck}`}>
                      Removed
                    </p>
                  </div>
                </div>
                <div className={`flex items-center justify-between border-t border-stone-200 pt-2 ${struck}`}>
                  <span className="text-sm text-stone-600">Amount</span>
                  <span className="font-semibold tabular-nums">{formatPrice(line.subtotal)}</span>
                </div>
              </div>
              <div className={`hidden px-3 py-2 md:grid ${invoiceEditGrid}`}>
                <span className={`min-w-0 font-medium ${struck}`}>
                  {line.name}
                  {packLabel ? <span className="mt-0.5 block text-xs font-normal">{packLabel}</span> : null}
                </span>
                <span className={`text-center font-semibold tabular-nums ${struck}`}>{orderedLabel}</span>
                <span className={`text-center text-xs font-bold uppercase tracking-wide text-stone-600 ${struck}`}>
                  Removed
                </span>
                <span className={`text-right font-semibold tabular-nums ${struck}`}>
                  {formatPrice(line.subtotal)}
                </span>
                <button
                  type="button"
                  aria-label={`Restore ${line.name}`}
                  onClick={() => restoreLine(line)}
                  className="inline-flex min-h-9 min-w-9 items-center justify-center justify-self-center rounded-md text-stone-600 hover:bg-stone-200/80"
                  title="Restore line"
                >
                  <Plus size={16} />
                </button>
              </div>
            </li>
          );
        })}
        {resolved.map((line) => {
          const orderedQty = orderedQtyOf(line);
          const packLabel = formatOrderItemPackLabel({
            selling_type: line.sellingType,
            pack_weight_grams: line.packOptions.find((pack) => pack.id === line.packId)?.weight_grams,
            weight_grams: line.grams,
            volume_ml: line.ml,
          });
          const showWeights = line.sellingType === 'kg' && line.weightOptions.length > 1;
          const showVolumes = line.sellingType === 'liter' && line.volumeOptions.length > 1;
          const showPacks = line.sellingType === 'fixed_pack' && line.packOptions.length > 1;
          const canChangeVariant = showWeights || showVolumes || showPacks;
          const sizePending = lineMissingSize(line);
          const variantOpen = (pendingSize?.rowId ?? variantRowId) === line.rowId;
          const selectedPackGrams = line.packOptions.find((pack) => pack.id === line.packId)?.weight_grams;
          const selectedLabel = showWeights
            ? line.grams != null
              ? formatWeight(line.grams)
              : null
            : showVolumes
              ? line.ml != null
                ? formatVolume(line.ml)
                : null
              : showPacks
                ? selectedPackGrams != null
                  ? formatPackWeight(selectedPackGrams)
                  : packLabel
                : packLabel;
          const itemBlock = (
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <p className="min-w-0 font-medium text-stone-900 md:truncate">{line.name}</p>
                {canChangeVariant ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (pendingSize && pendingSize.rowId !== line.rowId) {
                        setError(`Choose a size for ${pendingSize.name} first.`);
                        setVariantRowId(pendingSize.rowId);
                        return;
                      }
                      if (variantOpen && sizePending) {
                        return;
                      }
                      setVariantRowId(variantOpen ? null : line.rowId);
                    }}
                    aria-expanded={variantOpen}
                    aria-label={selectedLabel ? `Change size, ${selectedLabel}` : `Choose size for ${line.name}`}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full"
                  >
                    {selectedLabel ? (
                      <span className="inline-flex items-center rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white">
                        {selectedLabel}
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full border border-dashed border-stone-300 px-2 py-0.5 text-xs font-medium text-stone-500">
                        Choose size
                      </span>
                    )}
                    <ChevronDown
                      size={14}
                      className={`text-stone-400 transition ${variantOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                ) : packLabel ? (
                  <p className="shrink-0 text-xs font-normal text-stone-500">{packLabel}</p>
                ) : null}
              </div>
              {variantOpen && showWeights ? (
                <div className="mt-1.5">
                  <VariantOptionRow>
                    {line.weightOptions.map((option) => (
                      <VariantOptionCard
                        key={option.id}
                        label={formatWeight(option.weight_grams)}
                        price={formatPrice(weightOptionPrice(line.perKg, option.weight_grams))}
                        on={line.grams === option.weight_grams}
                        onClick={() => patchLine(line.rowId, { weightGrams: option.weight_grams })}
                      />
                    ))}
                  </VariantOptionRow>
                </div>
              ) : null}
              {variantOpen && showVolumes ? (
                <div className="mt-1.5">
                  <VariantOptionRow>
                    {line.volumeOptions.map((option) => (
                      <VariantOptionCard
                        key={option.id}
                        label={formatVolume(option.volume_ml)}
                        price={formatPrice(volumeOptionPrice(line.perL, option.volume_ml))}
                        on={line.ml === option.volume_ml}
                        onClick={() => patchLine(line.rowId, { volumeMl: option.volume_ml })}
                      />
                    ))}
                  </VariantOptionRow>
                </div>
              ) : null}
              {variantOpen && showPacks ? (
                <div className="mt-1.5">
                  <VariantOptionRow>
                    {line.packOptions.map((pack) => (
                      <VariantOptionCard
                        key={pack.id}
                        label={formatPackWeight(pack.weight_grams)}
                        price={formatPrice(pack.selling_price)}
                        on={line.packId === pack.id}
                        onClick={() => patchLine(line.rowId, { packOptionId: pack.id })}
                      />
                    ))}
                  </VariantOptionRow>
                </div>
              ) : null}
              {!line.available ? <p className="mt-0.5 text-xs font-medium text-amber-700">Unavailable</p> : null}
            </div>
          );

          return (
            <li key={line.rowId} className="rounded-lg border border-stone-200 bg-white text-sm">
              <div className="space-y-2 p-3 md:hidden">
                <div className="flex items-start justify-between gap-2">
                  {itemBlock}
                  <button
                    type="button"
                    aria-label={`Remove ${line.name}`}
                    onClick={() => removeLine(line.rowId)}
                    className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-md text-stone-500 hover:bg-stone-100"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="grid grid-cols-2 items-end gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Ordered qty</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-stone-700">
                      {orderedQty == null ? '—' : formatLineMultiplier(orderedQty)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Invoiced qty</p>
                    <div className={`mt-1 ${pendingSize ? 'pointer-events-none opacity-40' : ''}`}>
                      <AdminQtyStepper
                        quantity={line.quantity}
                        sellingType={line.sellingType}
                        productName={line.name}
                        onChange={(quantity) => setQty(line.rowId, quantity, line.productId)}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-stone-100 pt-2">
                  <span className="text-sm text-stone-600">Amount</span>
                  <span className="font-semibold tabular-nums text-stone-900">{formatPrice(line.subtotal)}</span>
                </div>
              </div>
              <div className={`hidden px-3 py-2 md:grid ${invoiceEditGrid}`}>
                {itemBlock}
                <span className="text-center font-semibold tabular-nums text-stone-700">
                  {orderedQty == null ? '—' : formatLineMultiplier(orderedQty)}
                </span>
                <div className={`flex justify-center ${pendingSize ? 'pointer-events-none opacity-40' : ''}`}>
                  <AdminQtyStepper
                    quantity={line.quantity}
                    sellingType={line.sellingType}
                    productName={line.name}
                    onChange={(quantity) => setQty(line.rowId, quantity, line.productId)}
                  />
                </div>
                <span className="text-right font-semibold tabular-nums text-stone-900">
                  {formatPrice(line.subtotal)}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${line.name}`}
                  onClick={() => removeLine(line.rowId)}
                  className="inline-flex min-h-9 min-w-9 items-center justify-center justify-self-center rounded-md text-stone-500 hover:bg-stone-100"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </li>
          );
        })}
          </ul>
          <OrderTotalsFooter
            itemsSubtotal={previewItemsSubtotal}
            total={previewTotal}
            compareTotal={originalTotal}
            deliveryCharge={deliveryCharged}
            deliveryChargeListed={previewDelivery.listedCharge || deliveryChargeListed}
            deliveryWaived={previewDeliveryWaived}
            onWaiveDelivery={
              canWaiveDelivery
                ? () => {
                    setDeliveryReason('');
                    setWaiveOpen(true);
                  }
                : undefined
            }
            onRestoreDelivery={
              canRestoreDelivery
                ? () => {
                    setDeliveryReason('');
                    setRestoreDeliveryOpen(true);
                  }
                : undefined
            }
            deliveryActionDisabled={working}
          />
        </div>
      </TableScroll>

      <div className="relative mt-4 min-w-0">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={
            pendingSize ? `Choose a size for ${pendingSize.name} first` : 'Search products to add'
          }
          disabled={Boolean(pendingSize)}
          className={`${searchClass} pl-9 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-400`}
        />
        {suggestions.length > 0 ? (
          <ul className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-stone-200 bg-white py-1 shadow-md">
            {suggestions.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() => addProduct(product)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-stone-50"
                >
                  <span>{product.name}</span>
                  <span className="text-stone-500">{formatPrice(product.price)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {confirmOpen ? (
        <ConfirmDialog
          title="Save invoice?"
          body={
            hasChanges
              ? 'Billed quantities and totals are saved on this order. The original order stays in the change history so you and the customer can see the difference.'
              : 'Quantities match the order. Saving marks this invoice as prepared so the order can go out for delivery.'
          }
          confirmLabel="Save invoice"
          busy={working}
          confirmDisabled={resolved.length === 0 || resolved.some((line) => !line.available)}
          onCancel={() => {
            if (!working) {
              setConfirmOpen(false);
            }
          }}
          onConfirm={() => void applyChanges()}
        >
          <div className="space-y-3 text-sm text-stone-700">
            <div className="flex justify-between font-medium">
              <span>Item total</span>
              <span>{formatPrice(previewItemsSubtotal)}</span>
            </div>
            {Number(deliveryCharge ?? 0) > 0 || Number(deliveryChargeListed ?? 0) > 0 ? (
              <div className="flex justify-between font-medium">
                <span>Delivery</span>
                {Number(deliveryCharge ?? 0) <= 0 ? (
                  <span className="inline-flex items-center gap-2">
                    {Number(deliveryChargeListed ?? 0) > 0 ? (
                      <span className="text-stone-400 line-through">
                        {formatPrice(Number(deliveryChargeListed))}
                      </span>
                    ) : null}
                    <span className="font-semibold text-emerald-700">Free</span>
                  </span>
                ) : (
                  <span>{formatPrice(Number(deliveryCharge))}</span>
                )}
              </div>
            ) : null}
            <div className="flex justify-between font-medium">
              <span>Current total</span>
              <span>{formatPrice(originalTotal)}</span>
            </div>
            <div className="flex justify-between font-semibold text-stone-900">
              <span>Invoice total (preview)</span>
              <span>{formatPrice(previewTotal)}</span>
            </div>
            {paid && delta !== 0 ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                {delta > 0
                  ? `Customer already paid ${formatPrice(originalTotal)}. New total ${formatPrice(previewTotal)} — collect ${formatPrice(delta)} manually. Payment status will not change automatically.`
                  : `Total reduced from ${formatPrice(originalTotal)} to ${formatPrice(previewTotal)}. Adjust or refund ${formatPrice(Math.abs(delta))} manually if needed.`}
              </p>
            ) : null}
            <label className="block">
              <span className="text-xs font-medium text-stone-500">Reason (optional, shown to customer)</span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                placeholder="e.g. Customer requested extra item"
              />
            </label>
          </div>
        </ConfirmDialog>
      ) : null}
      {waiveOpen ? (
        <ConfirmDialog
          title="Make delivery free?"
          body={
            Number(deliveryCharge ?? 0) > 0
              ? 'Removes the delivery charge from this order total. Invoice edits will keep delivery free until you restore it.'
              : 'Keeps delivery free on this order. If you later reduce items below the free-delivery threshold, delivery stays free until you restore it.'
          }
          confirmLabel="Make free"
          busy={working}
          onCancel={() => {
            if (!working) {
              setWaiveOpen(false);
              setDeliveryReason('');
            }
          }}
          onConfirm={() => void applyWaiveDelivery()}
        >
          <div className="space-y-3 text-sm text-stone-700">
            <div className="flex justify-between font-medium">
              <span>Delivery now</span>
              <span>
                {Number(deliveryCharge ?? 0) > 0 ? formatPrice(Number(deliveryCharge ?? 0)) : 'Free'}
              </span>
            </div>
            {Number(deliveryCharge ?? 0) > 0 ? (
              <div className="flex justify-between font-semibold text-stone-900">
                <span>New total</span>
                <span>{formatPrice(originalTotal - Number(deliveryCharge ?? 0))}</span>
              </div>
            ) : null}
            {paid && Number(deliveryCharge ?? 0) > 0 ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                Customer already paid {formatPrice(originalTotal)}. Adjust or refund{' '}
                {formatPrice(Number(deliveryCharge ?? 0))} manually if needed.
              </p>
            ) : null}
            <label className="block">
              <span className="text-xs font-medium text-stone-500">Reason (optional, shown to customer)</span>
              <textarea
                value={deliveryReason}
                onChange={(event) => setDeliveryReason(event.target.value)}
                rows={2}
                className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                placeholder="e.g. Item unavailable · close to free delivery"
              />
            </label>
          </div>
        </ConfirmDialog>
      ) : null}
      {restoreDeliveryOpen ? (
        <ConfirmDialog
          title="Restore delivery?"
          body="Puts the delivery charge back using current shop delivery settings and this order’s item total (including free-delivery threshold)."
          confirmLabel="Restore delivery"
          busy={working}
          onCancel={() => {
            if (!working) {
              setRestoreDeliveryOpen(false);
              setDeliveryReason('');
            }
          }}
          onConfirm={() => void applyRestoreDelivery()}
        >
          <div className="space-y-3 text-sm text-stone-700">
            <div className="flex justify-between font-medium">
              <span>Current total</span>
              <span>{formatPrice(originalTotal)}</span>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-stone-500">Reason (optional)</span>
              <textarea
                value={deliveryReason}
                onChange={(event) => setDeliveryReason(event.target.value)}
                rows={2}
                className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
                placeholder="e.g. Made free by mistake"
              />
            </label>
          </div>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
