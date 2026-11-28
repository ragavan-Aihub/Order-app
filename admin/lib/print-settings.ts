/**
 * Print settings defaults follow common POS / grocery billing patterns
 * (Square, Toast, Petpooja, BillingBaba, and packing-slip invoices):
 *
 * 1. Shop — name always; logo/phone/address/email/GSTIN usual on invoices
 * 2. Customer — name + order # always; phone/address/date usual for delivery
 * 3. Items — grocery packing slips often show Order qty vs Recd qty; rate + amount standard
 * 4. Payment — total always; method + thank-you usual
 */

export type ReceiptFormat = 'a4' | 'thermal';
/** Thermal paper width in inches (2" ≈ 58mm, 3" ≈ 80mm). */
export type ThermalWidthInch = 2 | 3;
export type AfterInvoiceSavePrint = 'ask' | 'print_default' | 'skip';

/** @deprecated Use ThermalWidthInch. Kept for reading older saved settings. */
export type ThermalWidthMm = 58 | 80;

export type PrintShopFields = {
  logo: boolean;
  name: boolean;
  phone: boolean;
  email: boolean;
  address: boolean;
  gstin: boolean;
};

export type PrintCustomerFields = {
  name: boolean;
  phone: boolean;
  address: boolean;
  orderNumber: boolean;
  date: boolean;
};

export type PrintItemFields = {
  itemName: boolean;
  orderQty: boolean;
  recdQty: boolean;
  rate: boolean;
  amount: boolean;
};

export type PrintPaymentFields = {
  total: boolean;
  method: boolean;
  thanks: boolean;
};

export type PrintSettings = {
  defaultFormat: ReceiptFormat;
  afterInvoiceSave: AfterInvoiceSavePrint;
  thermalWidthInch: ThermalWidthInch;
  shop: PrintShopFields;
  customer: PrintCustomerFields;
  items: PrintItemFields;
  payment: PrintPaymentFields;
};

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  defaultFormat: 'a4',
  afterInvoiceSave: 'ask',
  thermalWidthInch: 3,
  shop: {
    logo: true,
    name: true,
    phone: true,
    email: true,
    address: true,
    gstin: true,
  },
  customer: {
    name: true,
    phone: true,
    address: true,
    orderNumber: true,
    date: true,
  },
  items: {
    itemName: true,
    orderQty: true,
    recdQty: true,
    rate: true,
    amount: true,
  },
  payment: {
    total: true,
    method: true,
    thanks: true,
  },
};

export function thermalWidthLabel(inches: ThermalWidthInch): string {
  return inches === 2 ? '2 inch' : '3 inch';
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function mergeSection<T extends Record<string, boolean>>(defaults: T, raw: unknown): T {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const next = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    next[key] = asBool(source[key as string], defaults[key]) as T[keyof T];
  }
  return next;
}

function normalizeThermalWidthInch(source: Record<string, unknown>): ThermalWidthInch {
  if (source.thermalWidthInch === 2 || source.thermalWidthInch === '2') {
    return 2;
  }
  if (source.thermalWidthInch === 3 || source.thermalWidthInch === '3') {
    return 3;
  }
  // Older saves used mm (58 ≈ 2", 80 ≈ 3").
  if (source.thermalWidthMm === 58 || source.thermalWidthMm === '58') {
    return 2;
  }
  return 3;
}

export function normalizePrintSettings(raw: unknown): PrintSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const defaultFormat = source.defaultFormat === 'thermal' ? 'thermal' : 'a4';
  // Prefer explicit saved value; default to ask so prepare/modify always prompts unless configured.
  const afterInvoiceSave =
    source.afterInvoiceSave === 'print_default' ||
    source.afterInvoiceSave === 'skip' ||
    source.afterInvoiceSave === 'ask'
      ? source.afterInvoiceSave
      : 'ask';

  return {
    defaultFormat,
    afterInvoiceSave,
    thermalWidthInch: normalizeThermalWidthInch(source),
    shop: mergeSection(DEFAULT_PRINT_SETTINGS.shop, source.shop),
    customer: mergeSection(DEFAULT_PRINT_SETTINGS.customer, source.customer),
    items: mergeSection(DEFAULT_PRINT_SETTINGS.items, source.items),
    payment: mergeSection(DEFAULT_PRINT_SETTINGS.payment, source.payment),
  };
}

/** Ensure required columns stay on so a receipt always remains usable. */
export function sanitizePrintSettingsForSave(input: PrintSettings): PrintSettings {
  const normalized = normalizePrintSettings(input);
  return {
    ...normalized,
    shop: { ...normalized.shop, name: true },
    customer: { ...normalized.customer, name: true, orderNumber: true },
    items: { ...normalized.items, itemName: true, amount: true },
    payment: { ...normalized.payment, total: true },
  };
}

export const PRINT_SETTINGS_MARKET_NOTES = {
  shop:
    'Most POS invoices (Square, Petpooja, BillingBaba) always print the shop name; logo, contact lines, and GSTIN are usual on A4 invoices and optional on narrow thermal slips. GSTIN prints only when set under Business info.',
  customer:
    'Delivery and grocery bills usually show customer name, phone, and address with the order number and date so packing and handover stay clear.',
  items:
    'Restaurant POS often prints Item / Qty / Rate / Amount. Grocery packing slips commonly add Order qty vs Recd qty when billed quantity can differ.',
  payment:
    'Total is always required. Payment method and a short thank-you line are standard on both A4 invoices and thermal receipts.',
} as const;
