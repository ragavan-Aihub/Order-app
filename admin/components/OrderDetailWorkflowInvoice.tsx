'use client';

import { useCallback, useState } from 'react';

import { AdminOrderModifyPanel } from '@/components/AdminOrderModifyPanel';
import { OrderWorkflow } from '@/components/OrderWorkflow';
import { PrintReceiptDialog } from '@/components/PrintReceiptDialog';
import { getAfterInvoicePrintMode } from '@/services/receipt-print-data';
import type { OrderModificationItemSnapshot, OrderStatus, OrderStatusEvent, OrderItem, PaymentMethod, RefundStatus } from '@/types/order';
import type { Product } from '@/types/product';

type WorkflowProps = {
  orderId: string;
  orderNumber: string;
  status: OrderStatus | string;
  cancelReason?: string | null;
  paymentMethod?: string | null;
  allowCorrection?: boolean;
  statusEvents?: OrderStatusEvent[];
  placedAt?: string | null;
  invoicePrepared?: boolean;
  amount?: number;
  refundStatus?: RefundStatus | null;
  customerName?: string | null;
  mobile?: string | null;
  customerId?: string | null;
  customerSourceLabel?: string | null;
  deliveryAddress?: string | null;
  pincode?: string | null;
  deliveryNotes?: string | null;
};

type InvoiceProps = {
  orderId: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  originalTotal: number;
  originalItems: OrderItem[];
  itemsRevision: number;
  deliveryCharge?: number | null;
  deliveryChargeListed?: number | null;
  deliveryWaived?: boolean;
  freeDeliveryMinOrder?: number;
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
  panelKey: string;
};

/**
 * Keeps workflow Collect in sync with invoice edit: block collect while preparing/modifying.
 */
export function OrderDetailWorkflowInvoice({
  workflow,
  invoice,
}: {
  workflow: WorkflowProps;
  invoice: InvoiceProps;
}) {
  const [invoiceEditing, setInvoiceEditing] = useState(false);
  const [printPromptOpen, setPrintPromptOpen] = useState(false);
  const [autoPrintDefault, setAutoPrintDefault] = useState(false);
  // Invoice was just saved in this session — allow print even if refresh lags.
  const [forceCanPrint, setForceCanPrint] = useState(false);
  const [printKind, setPrintKind] = useState<'prepare' | 'modify'>('prepare');

  const onInvoiceEditingChange = useCallback((editing: boolean) => {
    setInvoiceEditing(editing);
  }, []);

  const onInvoiceSaved = useCallback(
    async (kind: 'prepare' | 'modify') => {
      setPrintKind(kind);
      setForceCanPrint(true);
      let after: 'ask' | 'print_default' | 'skip' = 'ask';
      try {
        after = await getAfterInvoicePrintMode();
      } catch {
        after = 'ask';
      }
      if (after === 'skip') {
        return;
      }
      // Open prompt immediately — receipt HTML loads inside the dialog.
      setAutoPrintDefault(after === 'print_default');
      setPrintPromptOpen(true);
    },
    [],
  );

  const printTitle =
    printKind === 'modify' ? 'Print updated invoice?' : 'Print prepared invoice?';
  const printBody =
    printKind === 'modify'
      ? 'Invoice changes are saved. Print on your default printer, or choose Not now and print later from the orders list.'
      : 'Invoice is prepared. Print on your default printer, or choose Not now and print later from the orders list.';

  return (
    <>
      <div className="rounded-xl border border-stone-200 bg-white p-3">
        <OrderWorkflow
          {...workflow}
          collectDisabled={invoiceEditing}
          collectDisabledHint="Save or cancel the invoice before collecting payment."
        />
      </div>
      <AdminOrderModifyPanel
        key={invoice.panelKey}
        orderId={invoice.orderId}
        status={invoice.status}
        paymentMethod={invoice.paymentMethod}
        originalTotal={invoice.originalTotal}
        originalItems={invoice.originalItems}
        itemsRevision={invoice.itemsRevision}
        deliveryCharge={invoice.deliveryCharge}
        deliveryChargeListed={invoice.deliveryChargeListed}
        deliveryWaived={invoice.deliveryWaived}
        freeDeliveryMinOrder={invoice.freeDeliveryMinOrder}
        products={invoice.products}
        adminModifiedFromPlaced={invoice.adminModifiedFromPlaced}
        customerModifiedAfterConfirm={invoice.customerModifiedAfterConfirm}
        canRevertToPlaced={invoice.canRevertToPlaced}
        placedTotal={invoice.placedTotal}
        placedItems={invoice.placedItems}
        shopDiffBaselineItems={invoice.shopDiffBaselineItems}
        adminCompareItems={invoice.adminCompareItems}
        customerDiffBaselineItems={invoice.customerDiffBaselineItems}
        confirmBaselineTotal={invoice.confirmBaselineTotal}
        revertTargetTotal={invoice.revertTargetTotal}
        relaxProductValidation={invoice.relaxProductValidation}
        invoicePrepared={invoice.invoicePrepared}
        onEditingChange={onInvoiceEditingChange}
        onInvoiceSaved={onInvoiceSaved}
      />
      <PrintReceiptDialog
        orderId={invoice.orderId}
        open={printPromptOpen}
        onClose={() => {
          setPrintPromptOpen(false);
          setAutoPrintDefault(false);
          setForceCanPrint(false);
        }}
        autoPrintDefault={autoPrintDefault}
        forceCanPrint={forceCanPrint}
        title={printTitle}
        body={printBody}
      />
    </>
  );
}
