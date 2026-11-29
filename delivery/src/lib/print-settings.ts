/**
 * Mirrors admin print field settings for delivery A4 bills.
 * Delivery always prints A4 — defaultFormat / thermal are ignored here.
 */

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
  shop: PrintShopFields;
  customer: PrintCustomerFields;
  items: PrintItemFields;
  payment: PrintPaymentFields;
};

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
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

/** Normalize admin JSON; required columns stay on so the bill remains usable. */
export function normalizePrintSettings(raw: unknown): PrintSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const shop = mergeSection(DEFAULT_PRINT_SETTINGS.shop, source.shop);
  const customer = mergeSection(DEFAULT_PRINT_SETTINGS.customer, source.customer);
  const items = mergeSection(DEFAULT_PRINT_SETTINGS.items, source.items);
  const payment = mergeSection(DEFAULT_PRINT_SETTINGS.payment, source.payment);
  return {
    shop: { ...shop, name: true },
    customer: { ...customer, name: true, orderNumber: true },
    items: { ...items, itemName: true, amount: true },
    payment: { ...payment, total: true },
  };
}
