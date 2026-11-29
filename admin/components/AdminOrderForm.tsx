'use client';

import { AlertCircle, MapPin, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';

import { Spinner, useActionNotice } from '@/components/ActionNotice';
import { AddressFields, type AddressFieldsValue } from '@/components/AddressFields';
import { BrowserAddressDecoy, NoFillInput } from '@/components/NoBrowserFill';
import { PaymentMethodPicker, type PaymentChoice } from '@/components/PaymentMethodPicker';
import { AdminQtyStepper } from '@/components/AdminQtyStepper';
import {
  ADMIN_PIECE_QTY_MAX,
  ADMIN_WEIGHT_QTY_MAX,
  catalogPriceLabel,
  formatVolume,
  formatWeight,
  isValidAdminQty,
  isWeightSellingType,
  roundMoney,
  roundQty2,
  volumeOptionPrice,
  weightOptionPrice,
} from '@/lib/selling-units';
import { lineStockUnits, stockLimitOf } from '@/lib/stock';
import {
  createAdminOrder,
  createCustomer,
  deleteCustomer,
  findCustomerByMobile,
  type ExistingCustomerMatch,
} from '@/services/customer-actions';
import type { CustomerAddress, CustomerListItem } from '@/services/customers';
import { composeAddressLine, isValidPincode, stateFromPincode, type AddressLabel } from '@/types/address';
import { ADMIN_CUSTOMER_SOURCE, customerSourceLabel, normalizeMobile } from '@/types/customer';
import type { Product } from '@/types/product';
import { AdminOrderBillSummary } from '@/components/AdminOrderBillSummary';
import { formatPrice } from '@/utils/format';
import type { DeliveryShopSettings } from '@/lib/delivery-charge';

type CustomerOption = Pick<
  CustomerListItem,
  'id' | 'name' | 'mobile' | 'orderCount' | 'defaultAddress' | 'source' | 'auth_user_id'
>;

function bookForPerson(books: CustomerAddress[], person: CustomerOption) {
  return books.filter(
    (item) =>
      item.customer_id === person.id || (person.auth_user_id && item.user_id === person.auth_user_id),
  );
}

type AdminOrderFormProps = {
  customers: CustomerOption[];
  selectedCustomerId?: string;
  addresses: CustomerAddress[];
  products: Product[];
  shopRules?: DeliveryShopSettings | null;
};

const fieldClass = 'min-h-10 w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm';
const searchClass =
  'min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-sm placeholder:text-stone-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100';
const labelClass = 'mb-1.5 block text-xs font-medium text-stone-500';
const sectionTitle = 'text-[15px] font-semibold text-stone-900';
const cardClass = 'rounded-xl border bg-white shadow-sm';
const issueBorder = 'border-red-300 ring-2 ring-red-50';

function MissingNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 text-sm font-medium text-red-700" role="alert">
      <AlertCircle size={15} aria-hidden /> {children}
    </p>
  );
}

function addressLine(address: CustomerAddress) {
  return composeAddressLine(
    address.house ?? '',
    address.address ?? '',
    address.locality ?? '',
    address.city ?? '',
    stateFromPincode(address.pincode),
  );
}

function emptyAddress(person?: CustomerOption | null): AddressFieldsValue {
  return {
    house: '',
    area: '',
    landmark: '',
    pincode: '',
    city: '',
    state: '',
    label: 'home',
    receiverName: person?.name ?? '',
    receiverPhone: (person?.mobile ?? '').replace(/\D/g, '').slice(-10),
  };
}

function fromBook(row?: CustomerAddress | null, person?: CustomerOption | null): AddressFieldsValue {
  if (!row) {
    return emptyAddress(person);
  }
  return {
    house: row.house ?? '',
    area: row.address ?? '',
    landmark: row.locality ?? '',
    pincode: row.pincode ?? '',
    city: row.city ?? '',
    state: stateFromPincode(row.pincode),
    label: (row.label as AddressLabel) ?? 'home',
    receiverName: row.name || person?.name || '',
    receiverPhone: (row.mobile || person?.mobile || '').replace(/\D/g, '').slice(-10),
  };
}

type ProductRow =
  | { id: string; kind: 'search'; query: string }
  | {
      id: string;
      kind: 'line';
      productId: string;
      quantity: number;
      weightGrams?: number;
      volumeMl?: number;
      packOptionId?: string;
    };

function productUnitsInRows(
  rows: ProductRow[],
  products: Product[],
  productId: string,
  exceptRowId?: string,
): number {
  return rows.reduce((sum, row) => {
    if (row.kind !== 'line' || row.productId !== productId || row.id === exceptRowId) {
      return sum;
    }
    const product = products.find((item) => item.id === productId);
    return sum + lineStockUnits(product?.selling_type, row.quantity, row.weightGrams, row.volumeMl);
  }, 0);
}

function groupProductsForQuery(products: Product[], query: string) {
  const needle = query.trim().toLowerCase();
  const named = needle
    ? products.filter((product) => product.name.toLowerCase().includes(needle))
    : products.filter((product) => product.available && product.active !== false);

  if (!needle) {
    return { available: named, comingSoon: [] as Product[], inactive: [] as Product[] };
  }

  return {
    available: named.filter((product) => product.available && product.active !== false),
    comingSoon: named.filter((product) => product.active !== false && !product.available),
    inactive: named.filter((product) => product.active === false),
  };
}

function ensureTrailingSearch(rows: ProductRow[], createSearchRowId: () => string): ProductRow[] {
  const next = [...rows];
  while (next.length > 1) {
    const last = next[next.length - 1];
    const prev = next[next.length - 2];
    if (last.kind === 'search' && prev.kind === 'search') {
      next.pop();
    } else {
      break;
    }
  }
  const last = next[next.length - 1];
  if (!last || last.kind !== 'search') {
    next.push({ id: createSearchRowId(), kind: 'search', query: '' });
  }
  return next;
}

const PRODUCT_SEARCH_PLACEHOLDER = 'Search or click to add an item';
const PRODUCT_SEARCH_TITLE = 'Type a product name or pick one from the list.';

export function AdminOrderForm({
  customers: initialCustomers,
  selectedCustomerId,
  addresses: initialAddresses,
  products,
  shopRules = null,
}: AdminOrderFormProps) {
  const router = useRouter();
  const notice = useActionNotice();
  const productRowIdPrefix = useId();
  const productRowSeq = useRef(0);
  const createProductRowId = useCallback(() => {
    productRowSeq.current += 1;
    return `${productRowIdPrefix}-${productRowSeq.current}`;
  }, [productRowIdPrefix]);
  const initialPerson = initialCustomers.find((person) => person.id === selectedCustomerId);
  const initialBook = initialAddresses.filter(
    (item) =>
      item.customer_id === selectedCustomerId ||
      (initialPerson?.auth_user_id && item.user_id === initialPerson.auth_user_id),
  );
  const initialPreferred = initialBook.find((item) => item.is_default) ?? initialBook[0];

  const [people, setPeople] = useState(initialCustomers);
  const [books, setBooks] = useState(initialAddresses);
  const [customerId, setCustomerId] = useState(selectedCustomerId ?? '');
  const [customerQuery, setCustomerQuery] = useState('');
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  // A new customer is only a draft in this form. It is written to the database when the order is created.
  const [draftSaved, setDraftSaved] = useState(false);
  const [name, setName] = useState(initialPerson?.name ?? '');
  const [mobile, setMobile] = useState(initialPerson?.mobile ?? '');
  const [addressId, setAddressId] = useState(initialPreferred?.id ?? '');
  const [ship, setShip] = useState(fromBook(initialPreferred, initialPerson));
  const [productRows, setProductRows] = useState<ProductRow[]>(() => [
    { id: `${productRowIdPrefix}-0`, kind: 'search', query: '' },
  ]);
  const [openSearchRowId, setOpenSearchRowId] = useState<string | null>(null);
  const [payChoice, setPayChoice] = useState<PaymentChoice>('later');
  const [attempted, setAttempted] = useState(false);
  const [changingCustomer, setChangingCustomer] = useState(false);
  const customerSectionRef = useRef<HTMLElement>(null);
  const productsSectionRef = useRef<HTMLElement>(null);
  const [differentAddress, setDifferentAddress] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mobileMatches, setMobileMatches] = useState<ExistingCustomerMatch[]>([]);
  const [matchCustomerId, setMatchCustomerId] = useState('');
  const [matchAddressId, setMatchAddressId] = useState('');
  const [ignoredMobile, setIgnoredMobile] = useState('');
  const peopleRef = useRef(people);
  peopleRef.current = people;

  const selected = people.find((person) => person.id === customerId) ?? null;
  const googleLinked = Boolean(selected?.auth_user_id);
  const book = useMemo(
    () =>
      books.filter(
        (item) =>
          item.customer_id === customerId ||
          (selected?.auth_user_id && item.user_id === selected.auth_user_id),
      ),
    [books, customerId, selected?.auth_user_id],
  );
  const activeAddressId = addressId || book.find((item) => item.is_default)?.id || book[0]?.id || '';
  const activeAddressPreview =
    book.find((item) => item.id === activeAddressId) ?? book.find((item) => item.is_default) ?? book[0] ?? null;
  const savedAddressNeedsReceiver =
    Boolean(selected) &&
    !creatingCustomer &&
    !differentAddress &&
    Boolean(activeAddressPreview) &&
    normalizeMobile(activeAddressPreview?.mobile ?? selected?.mobile ?? '').length !== 10;
  const needAddressFields =
    !googleLinked &&
    (creatingCustomer || differentAddress || (!!selected && book.length === 0) || savedAddressNeedsReceiver);

  const customerMatches = useMemo(() => {
    const needle = customerQuery.trim().toLowerCase();
    if (!needle && customerQuery.length === 0) {
      return [];
    }
    if (!needle) {
      return people;
    }
    return people.filter((person) =>
      [person.name ?? '', person.mobile ?? ''].join(' ').toLowerCase().includes(needle),
    );
  }, [people, customerQuery]);

  const lines = useMemo(() => {
    return productRows.flatMap((row) => {
      if (row.kind !== 'line') {
        return [];
      }
      const product = products.find((item) => item.id === row.productId);
      if (!product) {
        return [];
      }
      const type = product.selling_type ?? 'quantity';
      let subtotal = roundMoney(product.price * row.quantity);
      if (type === 'kg') {
        subtotal = weightOptionPrice(product.price_per_kg ?? product.price, row.weightGrams ?? 0, row.quantity);
      } else if (type === 'liter') {
        subtotal = volumeOptionPrice(product.price_per_liter ?? product.price, row.volumeMl ?? 0, row.quantity);
      } else if (type === 'fixed_pack') {
        const pack = (product.packs ?? []).find((item) => item.id === row.packOptionId && item.is_active);
        subtotal = roundMoney((pack?.selling_price ?? product.price) * row.quantity);
      }
      return [
        {
          rowId: row.id,
          product,
          quantity: row.quantity,
          weightGrams: row.weightGrams,
          volumeMl: row.volumeMl,
          packOptionId: row.packOptionId,
          subtotal,
        },
      ];
    });
  }, [productRows, products]);

  const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const activeAddress = book.find((item) => item.id === activeAddressId) ?? null;
  const showCustomerSearch = !creatingCustomer && (!selected || changingCustomer);
  const summaryFor = creatingCustomer
    ? name.trim() || 'New customer'
    : selected
      ? `For ${selected.name || 'customer'}`
      : 'No customer selected';

  const receiverPhoneOk = normalizeMobile(ship.receiverPhone).length === 10;
  const receiverNameOk = ship.receiverName.trim().length >= 2;
  const nameOk = name.trim().length >= 2;
  /** Delivery contact for the order — required even when customers.mobile is null (email sign-in). */
  const deliveryContactOk = receiverNameOk && receiverPhoneOk;
  const structuredOk =
    ship.house.trim().length >= 1 &&
    ship.area.trim().length >= 2 &&
    isValidPincode(ship.pincode) &&
    deliveryContactOk;
  const savedAddressHasPhone =
    Boolean(activeAddress) && normalizeMobile(activeAddress?.mobile ?? '').length === 10;
  const savedOk =
    Boolean(selected) &&
    !creatingCustomer &&
    !differentAddress &&
    Boolean(activeAddressId) &&
    (savedAddressHasPhone || deliveryContactOk);
  const addressOk = savedOk || structuredOk;
  const customerOk = creatingCustomer ? nameOk : Boolean(selected);
  const customerMissing = !customerOk;
  const addressMissing = (creatingCustomer || Boolean(selected)) && !addressOk;
  const productsMissing = lines.length === 0;
  const customerNote = creatingCustomer
    ? !nameOk
      ? 'Enter the customer name'
      : null
    : 'Select or add a customer';
  const addressNote = creatingCustomer
    ? !structuredOk
      ? 'Add house, area, pincode and a 10-digit receiver phone'
      : null
    : !addressOk
      ? savedOk === false && Boolean(activeAddressId) && !savedAddressHasPhone && !deliveryContactOk
        ? 'Add a 10-digit receiver phone for this delivery'
        : 'Add house, area, pincode and receiver details'
      : null;
  const showCustomerIssue = attempted && (customerMissing || addressMissing);
  const showProductsIssue = attempted && productsMissing;

  function applyCustomer(
    person: CustomerOption,
    preferredAddressId?: string,
    addressBook?: CustomerAddress[],
  ) {
    const nextBook = addressBook ?? bookForPerson(books, person);
    const preferred =
      (preferredAddressId ? nextBook.find((item) => item.id === preferredAddressId) : null) ??
      nextBook.find((item) => item.is_default) ??
      nextBook[0];
    setCustomerId(person.id);
    setCreatingCustomer(false);
    setDraftSaved(false);
    setCustomerQuery('');
    setMobileMatches([]);
    setMatchCustomerId('');
    setMatchAddressId('');
    setIgnoredMobile('');
    setName(person.name ?? '');
    setMobile(person.mobile ?? '');
    setAddressId(preferred?.id ?? '');
    setShip(fromBook(preferred, person));
    setDifferentAddress(Boolean(person.auth_user_id) ? false : !preferred);
  }

  function pickCustomer(
    person: CustomerOption,
    preferredAddressId?: string,
    addressBook?: CustomerAddress[],
  ) {
    applyCustomer(person, preferredAddressId, addressBook);
    setChangingCustomer(false);
  }

  function mergeFoundCustomer(match: ExistingCustomerMatch): CustomerOption {
    const person: CustomerOption = {
      id: match.id,
      name: match.name,
      mobile: match.mobile,
      source: match.source,
      orderCount: match.orderCount,
      defaultAddress: match.defaultAddress,
      auth_user_id: match.auth_user_id ?? null,
    };
    setPeople((current) => (current.some((item) => item.id === person.id) ? current : [person, ...current]));
    setBooks((current) => {
      const ids = new Set(match.addresses.map((item) => item.id));
      return [...match.addresses, ...current.filter((item) => !ids.has(item.id))];
    });
    return person;
  }

  function applyMobileMatch() {
    const match =
      mobileMatches.find((item) => item.id === matchCustomerId) ?? mobileMatches[0] ?? null;
    if (!match) {
      return;
    }
    const person = mergeFoundCustomer(match);
    const addressId =
      matchAddressId ||
      match.addresses.find((item) => item.is_default)?.id ||
      match.addresses[0]?.id ||
      '';
    pickCustomer(person, addressId || undefined, match.addresses);
  }

  function clearMobileMatches() {
    setMobileMatches([]);
    setMatchCustomerId('');
    setMatchAddressId('');
  }

  function startNewCustomer() {
    setCustomerId('');
    setCreatingCustomer(true);
    setDraftSaved(false);
    setCustomerQuery('');
    clearMobileMatches();
    setIgnoredMobile('');
    setName('');
    setMobile('');
    setAddressId('');
    setShip(emptyAddress());
    setDifferentAddress(false);
  }

  function ingestMobileLookup(result: Awaited<ReturnType<typeof findCustomerByMobile>>) {
    const list = result.customers?.length ? result.customers : result.customer ? [result.customer] : [];
    if (list.length === 0) {
      clearMobileMatches();
      return;
    }
    for (const match of list) {
      mergeFoundCustomer(match);
    }
    // Prefer a Google match that already has addresses; otherwise first address across all matches.
    const preferred =
      list.find((item) => item.auth_user_id && item.addresses.length > 0) ??
      list.find((item) => item.addresses.length > 0) ??
      list[0];
    const preferredAddress =
      preferred.addresses.find((item) => item.is_default) ?? preferred.addresses[0] ?? null;
    setMobileMatches(list);
    setMatchCustomerId(preferred.id);
    setMatchAddressId(preferredAddress?.id ?? '');
  }

  useEffect(() => {
    if (!creatingCustomer) {
      return;
    }
    const digits = normalizeMobile(mobile);
    if (digits.length !== 10) {
      clearMobileMatches();
      return;
    }
    if (ignoredMobile === digits) {
      return;
    }
    let cancelled = false;
    findCustomerByMobile(digits).then((result) => {
      if (cancelled) {
        return;
      }
      ingestMobileLookup(result);
    });
    return () => {
      cancelled = true;
    };
  }, [creatingCustomer, mobile, ignoredMobile]);

  useEffect(() => {
    if (creatingCustomer) {
      return;
    }
    const digits = normalizeMobile(customerQuery);
    if (digits.length !== 10 || !/^\d{10}$/.test(digits)) {
      return;
    }
    let cancelled = false;
    findCustomerByMobile(digits).then((result) => {
      if (cancelled) {
        return;
      }
      ingestMobileLookup(result);
    });
    return () => {
      cancelled = true;
    };
  }, [creatingCustomer, customerQuery]);

  function pickProduct(searchRowId: string, product: Product) {
    if (!product.available || product.active === false) {
      return;
    }

    setProductRows((current) => {
      const index = current.findIndex((row) => row.id === searchRowId);
      if (index < 0) {
        return current;
      }

      const existingIndex = current.findIndex(
        (row) =>
          row.kind === 'line' &&
          row.productId === product.id &&
          (product.selling_type ?? 'quantity') !== 'fixed_pack',
      );

      const stock = stockLimitOf(product.stock_qty);
      if (existingIndex >= 0 && (product.selling_type ?? 'quantity') === 'quantity') {
        const merged = current.map((row, i) => {
          if (i !== existingIndex || row.kind !== 'line') {
            return row;
          }
          const nextUnits = lineStockUnits(product.selling_type, row.quantity + 1, row.weightGrams, row.volumeMl);
          if (stock != null && productUnitsInRows(current, products, product.id, row.id) + nextUnits > stock) {
            return row;
          }
          return { ...row, quantity: row.quantity + 1 };
        });
        const cleared = merged.map((row) =>
          row.id === searchRowId && row.kind === 'search' ? { ...row, query: '' } : row,
        );
        return ensureTrailingSearch(cleared, createProductRowId);
      }

      const firstPack = (product.packs ?? []).find((pack) => pack.is_active);
      const weightGrams =
        product.selling_type === 'kg'
          ? (product.weightOptions ?? []).find((option) => option.is_active)?.weight_grams
          : undefined;
      const volumeMl =
        product.selling_type === 'liter'
          ? (product.volumeOptions ?? []).find((option) => option.is_active)?.volume_ml
          : undefined;
      const addUnits = lineStockUnits(product.selling_type, 1, weightGrams, volumeMl);
      if (stock != null && productUnitsInRows(current, products, product.id) + addUnits > stock) {
        return current;
      }

      const next = [...current];
      next[index] = {
        id: searchRowId,
        kind: 'line',
        productId: product.id,
        quantity: 1,
        weightGrams,
        volumeMl,
        packOptionId: product.selling_type === 'fixed_pack' ? firstPack?.id : undefined,
      };
      return ensureTrailingSearch(next, createProductRowId);
    });

    setOpenSearchRowId(null);
  }

  function updateSearchQuery(searchRowId: string, query: string) {
    setProductRows((current) =>
      current.map((row) => (row.id === searchRowId && row.kind === 'search' ? { ...row, query } : row)),
    );
  }

  function setLineRowQty(rowId: string, quantity: number) {
    setProductRows((current) => {
      const target = current.find((row) => row.id === rowId && row.kind === 'line');
      if (!target || target.kind !== 'line') {
        return current;
      }
      const product = products.find((item) => item.id === target.productId);
      const weight = isWeightSellingType(product?.selling_type);
      quantity = weight ? roundQty2(quantity) : Math.floor(quantity);
      const maxQty = weight ? ADMIN_WEIGHT_QTY_MAX : ADMIN_PIECE_QTY_MAX;
      quantity = Math.min(maxQty, quantity);
      if (target && quantity > target.quantity) {
        const stock = stockLimitOf(product?.stock_qty);
        if (stock != null) {
          const others = productUnitsInRows(current, products, target.productId, rowId);
          const size = lineStockUnits(product?.selling_type, 1, target.weightGrams, target.volumeMl) || 1;
          const maxByStock = weight
            ? roundQty2(Math.max(0, (stock - others) / size))
            : Math.max(0, Math.floor((stock - others) / size));
          quantity = Math.min(quantity, maxByStock);
        }
      }
      const minKeep = weight ? 0.01 : 1;
      if (quantity < minKeep) {
        return ensureTrailingSearch(
          current.filter((row) => row.id !== rowId),
          createProductRowId,
        );
      }
      return ensureTrailingSearch(
        current.map((row) => (row.id === rowId && row.kind === 'line' ? { ...row, quantity } : row)),
        createProductRowId,
      );
    });
  }

  function openProductSearch(rowId: string) {
    setOpenSearchRowId(rowId);
  }

  async function ensureCustomer(): Promise<
    { id: string; addressId?: string; created?: boolean } | { error: string }
  > {
    if (customerId && !creatingCustomer) {
      return { id: customerId, addressId: activeAddressId || undefined };
    }

    const accountMobile = normalizeMobile(mobile);
    const deliveryMobile = normalizeMobile(ship.receiverPhone);
    const deliveryName = ship.receiverName.trim() || name.trim();
    const result = await createCustomer({
      name,
      mobile: accountMobile.length === 10 ? accountMobile : undefined,
      receiverName: deliveryName,
      receiverMobile: deliveryMobile.length === 10 ? deliveryMobile : undefined,
      house: ship.house,
      address: ship.area,
      locality: ship.landmark,
      city: ship.city,
      pincode: ship.pincode,
    });
    if (result.error && result.id) {
      // The customer row was created but the address was not: do not keep a half-saved customer.
      await deleteCustomer(result.id);
      return { error: 'Could not save the customer address. Please try again.' };
    }
    if (result.error || !result.id) {
      if (result.error?.toLowerCase().includes('already exists') && accountMobile.length === 10) {
        const match = await findCustomerByMobile(accountMobile);
        if (match.customer || match.customers?.length) {
          ingestMobileLookup(match);
          return { error: '' };
        }
      }
      return { error: result.error ?? 'Could not save the customer.' };
    }

    const created: CustomerOption = {
      id: result.id,
      name: name.trim(),
      mobile: accountMobile.length === 10 ? accountMobile : null,
      source: ADMIN_CUSTOMER_SOURCE,
      orderCount: 0,
      defaultAddress: composeAddressLine(ship.house, ship.area, ship.landmark, ship.city, ship.state) || null,
      auth_user_id: null,
    };
    setPeople((current) => [created, ...current]);
    if (result.addressId) {
      setBooks((current) => [
        {
          id: result.addressId!,
          user_id: null,
          customer_id: result.id!,
          label: 'home',
          name: deliveryName,
          mobile: deliveryMobile.length === 10 ? deliveryMobile : accountMobile,
          alt_mobile: null,
          house: ship.house.trim() || null,
          locality: ship.landmark.trim() || null,
          address: ship.area.trim(),
          city: ship.city.trim() || null,
          pincode: ship.pincode.trim(),
          instructions: null,
          is_default: true,
        },
        ...current,
      ]);
    }
    setCustomerId(result.id);
    setCreatingCustomer(false);
    return { id: result.id, addressId: result.addressId, created: true };
  }

  // The order could not be created, so a customer made only for this order is removed again.
  async function rollbackNewCustomer(id: string) {
    const removed = await deleteCustomer(id);
    if (removed.error) {
      return;
    }
    setPeople((current) => current.filter((person) => person.id !== id));
    setBooks((current) => current.filter((item) => item.customer_id !== id));
    setCustomerId('');
    setCreatingCustomer(true);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (submitting || mobileMatches.length > 0) {
      return;
    }
    if (customerMissing || addressMissing || productsMissing) {
      setAttempted(true);
      const first = customerMissing || addressMissing ? customerSectionRef.current : productsSectionRef.current;
      first?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    for (const line of lines) {
      const type = line.product.selling_type ?? 'quantity';
      if (type === 'kg') {
        const valid = (line.product.weightOptions ?? []).some(
          (option) => option.is_active && option.weight_grams === line.weightGrams,
        );
        if (!valid) {
          setError(`${line.product.name}: choose a weight option (add options in the product first).`);
          productsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
      }
      if (type === 'liter') {
        const valid = (line.product.volumeOptions ?? []).some(
          (option) => option.is_active && option.volume_ml === line.volumeMl,
        );
        if (!valid) {
          setError(`${line.product.name}: choose a volume option (add options in the product first).`);
          productsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
      }
      if (type === 'fixed_pack' && !line.packOptionId) {
        setError(`Choose a pack size for ${line.product.name}.`);
        productsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (!isValidAdminQty(line.quantity, type)) {
        setError(
          isWeightSellingType(type)
            ? `Check the quantity for ${line.product.name} (up to 2 decimal places).`
            : `Check the quantity for ${line.product.name}.`,
        );
        productsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    setSubmitting(true);
    const customer = await ensureCustomer();
    if ('error' in customer) {
      setSubmitting(false);
      if (customer.error) {
        setError(customer.error);
      }
      return;
    }

    const useTypedAddress = creatingCustomer || differentAddress || !customer.addressId;
    const savedAddr = !useTypedAddress
      ? book.find((item) => item.id === customer.addressId) ?? activeAddress
      : null;
    const contactName =
      ship.receiverName.trim() ||
      savedAddr?.name?.trim() ||
      selected?.name?.trim() ||
      name.trim();
    const contactMobile =
      normalizeMobile(ship.receiverPhone) ||
      normalizeMobile(savedAddr?.mobile ?? '') ||
      normalizeMobile(selected?.mobile ?? '') ||
      normalizeMobile(mobile);
    if (contactName.length < 2) {
      setSubmitting(false);
      if (customer.created) {
        await rollbackNewCustomer(customer.id);
      }
      setError('Enter the receiver name for this delivery.');
      return;
    }
    if (contactMobile.length !== 10) {
      setSubmitting(false);
      if (customer.created) {
        await rollbackNewCustomer(customer.id);
      }
      setError('Enter a 10-digit mobile number for this delivery (receiver phone).');
      customerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    let result: Awaited<ReturnType<typeof createAdminOrder>>;
    try {
      result = await createAdminOrder({
        customerId: customer.id,
        contactName,
        contactMobile,
        addressId: useTypedAddress ? undefined : customer.addressId,
        house: useTypedAddress ? ship.house : undefined,
        area: useTypedAddress ? ship.area : undefined,
        landmark: useTypedAddress ? ship.landmark : undefined,
        city: useTypedAddress ? ship.city : undefined,
        pincode: useTypedAddress ? ship.pincode : undefined,
        notes,
        items: lines.map((line) => {
          return {
            productId: line.product.id,
            quantity: line.quantity,
            weightGrams: line.product.selling_type === 'kg' ? line.weightGrams : undefined,
            volumeMl: line.product.selling_type === 'liter' ? line.volumeMl : undefined,
            packOptionId: line.packOptionId,
          };
        }),
        paymentMethod: payChoice === 'later' ? 'pending' : payChoice,
      });
    } catch {
      result = { error: 'Could not reach the server. Please try again.' };
    }
    if (result.error || !result.orderId) {
      if (customer.created) {
        await rollbackNewCustomer(customer.id);
      }
      setSubmitting(false);
      setError(result.error ?? 'Could not create the order.');
      return;
    }
    setAttempted(false);
    notice.show('Order created');
    router.push(`/orders/${result.orderId}`);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} autoComplete="off" className="relative">
      <BrowserAddressDecoy />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-4">
          <section
            ref={customerSectionRef}
            className={`${cardClass} scroll-mt-4 p-5 ${showCustomerIssue ? issueBorder : 'border-stone-200'}`}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className={sectionTitle}>
                {creatingCustomer && !draftSaved ? 'New customer' : 'Customer & delivery'}
              </h2>
              {creatingCustomer ? (
                <button
                  type="button"
                  onClick={() => {
                    setCreatingCustomer(false);
                    setDraftSaved(false);
                    clearMobileMatches();
                    setIgnoredMobile('');
                    setName('');
                    setMobile('');
                    setShip(emptyAddress());
                  }}
                  className="text-sm font-medium text-stone-500 hover:text-stone-800"
                >
                  {draftSaved ? 'Discard' : 'Cancel'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setChangingCustomer(false);
                    startNewCustomer();
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-500 hover:text-emerald-700"
                >
                  <UserPlus size={15} aria-hidden /> New customer
                </button>
              )}
            </div>

            {creatingCustomer && draftSaved ? (
              <div className="rounded-lg border border-stone-200 bg-stone-50/60 p-4">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-800">
                    {(name.trim() || 'C').charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <p className="font-semibold text-stone-900">{name.trim()}</p>
                      <p className="text-sm tabular-nums text-stone-600">
                        {normalizeMobile(ship.receiverPhone) || normalizeMobile(mobile) || 'No account phone'}
                      </p>
                    </div>
                    <p className="mt-0.5 text-xs text-stone-400">
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">New</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraftSaved(false)}
                    className="shrink-0 text-sm font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    Change
                  </button>
                </div>
                <div className="mt-3 border-t border-stone-200/70 pt-3">
                  <div className="flex items-start gap-2 text-sm text-stone-700">
                    <MapPin size={16} className="mt-0.5 shrink-0 text-stone-400" aria-hidden />
                    <span className="min-w-0">
                      {composeAddressLine(ship.house, ship.area, ship.landmark, ship.city, stateFromPincode(ship.pincode))}
                    </span>
                  </div>
                </div>
              </div>
            ) : creatingCustomer ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className={labelClass}>Name</span>
                    <NoFillInput
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      name="cust-nm"
                      className={fieldClass}
                    />
                  </label>
                  <label className="block">
                    <span className={labelClass}>
                      Account phone <span className="font-normal text-stone-400">(optional)</span>
                    </span>
                    <NoFillInput
                      value={mobile}
                      onChange={(event) => {
                        setIgnoredMobile('');
                        setMobile(event.target.value.replace(/\D/g, '').slice(0, 10));
                      }}
                      inputMode="numeric"
                      name="cust-ph"
                      className={`${fieldClass} tabular-nums`}
                      placeholder="Leave blank for email-only customers"
                    />
                  </label>
                </div>
                <div className="border-t border-stone-100 pt-4">
                  <AddressFields compact value={ship} onChange={setShip} showReceiver />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDraftSaved(true)}
                    disabled={!(nameOk && structuredOk) || mobileMatches.length > 0}
                    className="inline-flex min-h-10 items-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                  >
                    Deliver to this address
                  </button>
                </div>
                {mobileMatches.length > 0 ? (
                  <MobileMatchPicker
                    matches={mobileMatches}
                    matchCustomerId={matchCustomerId}
                    matchAddressId={matchAddressId}
                    onSelectCustomer={setMatchCustomerId}
                    onSelectAddress={setMatchAddressId}
                    onUse={() => applyMobileMatch()}
                    onDismiss={() => {
                      setIgnoredMobile(normalizeMobile(mobile));
                      clearMobileMatches();
                    }}
                  />
                ) : null}
              </div>
            ) : showCustomerSearch ? (
              <div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-3 size-4 text-stone-400" aria-hidden />
                  <NoFillInput
                    type="search"
                    value={customerQuery}
                    onChange={(event) => setCustomerQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') {
                        return;
                      }
                      event.preventDefault();
                      if (customerMatches.length === 1) {
                        pickCustomer(customerMatches[0]);
                      }
                    }}
                    name="q-cust"
                    placeholder="Search name or phone, or press space to list"
                    className={`${searchClass} pl-9`}
                  />
                </div>
                {mobileMatches.length > 0 && /^\d{10}$/.test(normalizeMobile(customerQuery)) ? (
                  <div className="mt-2">
                    <MobileMatchPicker
                      matches={mobileMatches}
                      matchCustomerId={matchCustomerId}
                      matchAddressId={matchAddressId}
                      onSelectCustomer={setMatchCustomerId}
                      onSelectAddress={setMatchAddressId}
                      onUse={() => applyMobileMatch()}
                      onDismiss={() => clearMobileMatches()}
                    />
                  </div>
                ) : customerQuery.length > 0 ? (
                  <ul className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-stone-200 bg-white py-1 shadow-sm">
                    {customerMatches.length === 0 ? (
                      <li className="px-3 py-2.5 text-sm text-stone-500">No match. Use New customer.</li>
                    ) : (
                      customerMatches.map((person) => (
                        <li key={person.id}>
                          <button
                            type="button"
                            onClick={() => pickCustomer(person)}
                            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-stone-50"
                          >
                            <span className="truncate font-medium text-stone-900">{person.name || 'Customer'}</span>
                            <span className="shrink-0 text-xs tabular-nums text-stone-500">
                              {person.mobile || 'No phone'} · {person.orderCount} orders
                            </span>
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                ) : null}
                {selected ? (
                  <button
                    type="button"
                    onClick={() => {
                      setChangingCustomer(false);
                      setCustomerQuery('');
                    }}
                    className="mt-2 text-sm font-medium text-stone-500 hover:text-stone-800"
                  >
                    Keep {selected.name || 'current customer'}
                  </button>
                ) : null}
              </div>
            ) : selected ? (
              <div className="rounded-lg border border-stone-200 bg-stone-50/60 p-4">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-800">
                    {(selected.name || 'C').trim().charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <p className="font-semibold text-stone-900">{selected.name || 'Customer'}</p>
                      <p className="text-sm tabular-nums text-stone-600">
                        {selected.mobile || 'No account phone'}
                      </p>
                    </div>
                    <p className="mt-0.5 text-xs text-stone-400">
                      {customerSourceLabel(selected.source)} · {selected.orderCount} orders
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setChangingCustomer(true)}
                    className="shrink-0 text-sm font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    Change customer
                  </button>
                </div>

                <div className="mt-3 space-y-3 border-t border-stone-200/70 pt-3">
                  {!differentAddress && activeAddress ? (
                    <div className="flex items-start gap-2 text-sm text-stone-700">
                      <MapPin size={16} className="mt-0.5 shrink-0 text-stone-400" aria-hidden />
                      {book.length > 1 ? (
                        <select
                          value={activeAddressId}
                          onChange={(event) => {
                            const next = book.find((item) => item.id === event.target.value);
                            setAddressId(event.target.value);
                            if (next) {
                              setShip(fromBook(next, selected));
                            }
                          }}
                          aria-label="Delivery address"
                          className="min-h-9 w-full min-w-0 rounded-md border border-stone-200 bg-white px-2 py-1 text-sm"
                        >
                          {book.map((item) => (
                            <option key={item.id} value={item.id}>
                              {addressLine(item)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="min-w-0">{addressLine(activeAddress)}</span>
                      )}
                    </div>
                  ) : null}

                  {needAddressFields ? (
                    <AddressFields
                      compact
                      value={ship}
                      onChange={setShip}
                      showReceiver
                      hideAddressLines={savedAddressNeedsReceiver && !differentAddress && book.length > 0}
                    />
                  ) : null}

                  {book.length > 0 && !googleLinked ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDifferentAddress((open) => {
                          const next = !open;
                          if (next) {
                            setShip(emptyAddress(selected));
                          } else {
                            const preferred = book.find((item) => item.is_default) ?? book[0];
                            setAddressId(preferred?.id ?? '');
                            setShip(fromBook(preferred, selected));
                          }
                          return next;
                        });
                      }}
                      className="text-sm font-medium text-emerald-700 hover:text-emerald-800"
                    >
                      {differentAddress ? 'Use saved address' : 'Change / add address'}
                    </button>
                  ) : null}
                  {googleLinked && book.length === 0 ? (
                    <p className="text-sm text-amber-800">
                      This Google customer has no saved address yet. Ask them to add one in the app before ordering.
                    </p>
                  ) : null}
                  {googleLinked && book.length > 0 ? (
                    <p className="text-sm text-stone-500">Using a saved app address (Google customer owns the address book).</p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {attempted && customerMissing && customerNote ? (
              <div className="mt-3">
                <MissingNote>{customerNote}</MissingNote>
              </div>
            ) : null}
            {attempted && addressMissing && addressNote ? (
              <div className="mt-3">
                <MissingNote>{addressNote}</MissingNote>
              </div>
            ) : null}
          </section>

          <section
            ref={productsSectionRef}
            className={`${cardClass} scroll-mt-4 p-5 ${showProductsIssue ? issueBorder : 'border-stone-200'}`}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className={sectionTitle}>Products</h2>
              {itemCount > 0 ? (
                <span className="text-sm tabular-nums text-stone-500">
                  {itemCount} {itemCount === 1 ? 'item' : 'items'}
                </span>
              ) : null}
            </div>

            <div className="rounded-lg border border-stone-200">
              <div
                className="grid min-w-[28rem] grid-cols-[minmax(0,1fr)_8.5rem_5.5rem_2.5rem] gap-x-2 border-b border-stone-100 bg-stone-50/80 px-3 py-2 text-xs font-medium text-stone-500"
                role="row"
              >
                <div role="columnheader">Item name</div>
                <div className="text-center" role="columnheader">
                  Qty
                </div>
                <div className="text-right" role="columnheader">
                  Amount
                </div>
                <span className="sr-only" role="columnheader">
                  Actions
                </span>
              </div>
              <ul className="divide-y divide-stone-100 overflow-visible">
                {productRows.map((row) => {
                  if (row.kind === 'line') {
                    const product = products.find((item) => item.id === row.productId);
                    if (!product) {
                      return null;
                    }
                    const line = lines.find((item) => item.rowId === row.id);
                    const subtotal = line?.subtotal ?? product.price * row.quantity;
                    const type = product.selling_type ?? 'quantity';
                    return (
                      <li
                        key={row.id}
                        className="grid grid-cols-[minmax(0,1fr)_8.5rem_5.5rem_2.5rem] items-center gap-x-2 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-stone-900">{product.name}</p>
                          <p className="text-xs tabular-nums text-stone-400">{catalogPriceLabel(product)}</p>
                          {type === 'kg' ? (
                            <select
                              value={row.weightGrams ?? ''}
                              onChange={(event) =>
                                setProductRows((current) =>
                                  current.map((item) =>
                                    item.id === row.id && item.kind === 'line'
                                      ? { ...item, weightGrams: Number(event.target.value) }
                                      : item,
                                  ),
                                )
                              }
                              className="mt-1 min-h-8 w-full max-w-[12rem] rounded border border-stone-200 px-2 text-sm"
                            >
                              {(product.weightOptions ?? [])
                                .filter((option) => option.is_active)
                                .map((option) => (
                                  <option key={option.id} value={option.weight_grams}>
                                    {formatWeight(option.weight_grams)} · ₹
                                    {weightOptionPrice(product.price_per_kg ?? product.price, option.weight_grams)}
                                  </option>
                                ))}
                            </select>
                          ) : null}
                          {type === 'liter' ? (
                            <select
                              value={row.volumeMl ?? ''}
                              onChange={(event) =>
                                setProductRows((current) =>
                                  current.map((item) =>
                                    item.id === row.id && item.kind === 'line'
                                      ? { ...item, volumeMl: Number(event.target.value) }
                                      : item,
                                  ),
                                )
                              }
                              className="mt-1 min-h-8 w-full max-w-[12rem] rounded border border-stone-200 px-2 text-sm"
                            >
                              {(product.volumeOptions ?? [])
                                .filter((option) => option.is_active)
                                .map((option) => (
                                  <option key={option.id} value={option.volume_ml}>
                                    {formatVolume(option.volume_ml)} · ₹
                                    {volumeOptionPrice(product.price_per_liter ?? product.price, option.volume_ml)}
                                  </option>
                                ))}
                            </select>
                          ) : null}
                          {type === 'fixed_pack' ? (
                            <select
                              value={row.packOptionId ?? ''}
                              onChange={(event) =>
                                setProductRows((current) =>
                                  current.map((item) =>
                                    item.id === row.id && item.kind === 'line'
                                      ? { ...item, packOptionId: event.target.value }
                                      : item,
                                  ),
                                )
                              }
                              className="mt-1 min-h-8 w-full max-w-[12rem] rounded border border-stone-200 px-2 text-sm"
                            >
                              {(product.packs ?? [])
                                .filter((pack) => pack.is_active)
                                .map((pack) => (
                                  <option key={pack.id} value={pack.id}>
                                    {pack.weight_grams}g · ₹{pack.selling_price}
                                  </option>
                                ))}
                            </select>
                          ) : null}
                        </div>
                        <div className="flex justify-center">
                          <AdminQtyStepper
                            quantity={row.quantity}
                            sellingType={type}
                            productName={product.name}
                            onChange={(quantity) => setLineRowQty(row.id, quantity)}
                          />
                        </div>
                        <span className="text-right text-sm font-semibold tabular-nums text-stone-900">
                          {formatPrice(subtotal)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setLineRowQty(row.id, 0)}
                          className="inline-flex size-8 items-center justify-center rounded-md text-stone-400 hover:bg-red-50 hover:text-red-600"
                          aria-label={`Remove ${product.name}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </li>
                    );
                  }

                  const groups = groupProductsForQuery(products, row.query);
                  const dropdownOpen = openSearchRowId === row.id;

                  return (
                    <li
                      key={row.id}
                      className={`px-3 py-2.5 ${dropdownOpen ? 'relative z-10 bg-white' : ''}`}
                    >
                      <div className="grid grid-cols-[minmax(0,1fr)_8.5rem_5.5rem_2.5rem] items-start gap-x-2">
                        <div className="min-w-0">
                          <div className="relative">
                            <Search
                              className="pointer-events-none absolute left-3 top-3 size-4 text-stone-400"
                              aria-hidden
                            />
                            <NoFillInput
                              type="search"
                              lockUntilInteraction={false}
                              value={row.query}
                              onChange={(event) => {
                                updateSearchQuery(row.id, event.target.value);
                                openProductSearch(row.id);
                              }}
                              onFocus={() => openProductSearch(row.id)}
                              onBlur={() => {
                                window.setTimeout(() => {
                                  setOpenSearchRowId((open) => (open === row.id ? null : open));
                                }, 200);
                              }}
                              onKeyDown={(event) => {
                                if (event.key !== 'Enter') {
                                  return;
                                }
                                event.preventDefault();
                                if (groups.available.length === 1) {
                                  pickProduct(row.id, groups.available[0]);
                                }
                              }}
                              name={`q-prod-${row.id}`}
                              data-product-search-row={row.id}
                              placeholder={PRODUCT_SEARCH_PLACEHOLDER}
                              title={PRODUCT_SEARCH_TITLE}
                              autoComplete="off"
                              className={`${searchClass} pl-9`}
                              aria-expanded={dropdownOpen}
                              aria-controls={`product-list-${row.id}`}
                            />
                          </div>
                          {dropdownOpen ? (
                            <ul
                              id={`product-list-${row.id}`}
                              role="listbox"
                              className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-stone-200 bg-white py-1 shadow-md"
                            >
                              {groups.available.length === 0 && groups.comingSoon.length === 0 && groups.inactive.length === 0 ? (
                                <li className="px-3 py-2.5 text-sm text-stone-500">No products match that search.</li>
                              ) : (
                                <>
                                  {groups.available.map((product) => (
                                    <li key={product.id} role="option">
                                      <button
                                        type="button"
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => pickProduct(row.id, product)}
                                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-stone-50"
                                      >
                                        <div className="min-w-0">
                                          <p className="truncate font-semibold text-stone-900">{product.name}</p>
                                          <p className="text-xs tabular-nums text-stone-400">{formatPrice(product.price)}</p>
                                        </div>
                                        <Plus size={14} className="shrink-0 text-emerald-700" aria-hidden />
                                      </button>
                                    </li>
                                  ))}
                                  {groups.comingSoon.length > 0 ? (
                                    <li className="px-3 pb-1 pt-2 text-xs font-semibold text-stone-400">Coming soon</li>
                                  ) : null}
                                  {groups.comingSoon.map((product) => (
                                    <li key={product.id} role="option">
                                      <button
                                        type="button"
                                        disabled
                                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm disabled:opacity-40"
                                      >
                                        <div className="min-w-0">
                                          <p className="truncate font-semibold text-stone-900">{product.name}</p>
                                          <p className="text-xs tabular-nums text-stone-400">
                                            {formatPrice(product.price)} · Coming soon
                                          </p>
                                        </div>
                                      </button>
                                    </li>
                                  ))}
                                  {groups.inactive.length > 0 ? (
                                    <li className="px-3 pb-1 pt-2 text-xs font-semibold text-stone-400">Inactive</li>
                                  ) : null}
                                  {groups.inactive.map((product) => (
                                    <li key={product.id} role="option">
                                      <button
                                        type="button"
                                        disabled
                                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm disabled:opacity-40"
                                      >
                                        <div className="min-w-0">
                                          <p className="truncate font-semibold text-stone-900">{product.name}</p>
                                          <p className="text-xs tabular-nums text-stone-400">
                                            {formatPrice(product.price)} · Inactive
                                          </p>
                                        </div>
                                      </button>
                                    </li>
                                  ))}
                                </>
                              )}
                            </ul>
                          ) : null}
                        </div>
                        <span className="pt-2 text-center text-sm text-stone-300" aria-hidden>
                          —
                        </span>
                        <span className="pt-2 text-right text-sm text-stone-300" aria-hidden>
                          —
                        </span>
                        <span className="sr-only">Add a product</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            {showProductsIssue ? (
              <div className="mt-3">
                <MissingNote>Add at least one product</MissingNote>
              </div>
            ) : null}
          </section>
        </div>

        <aside className="lg:sticky lg:top-4">
          <section className={`${cardClass} border-stone-200`}>
            <div className="border-b border-stone-100 px-5 py-3.5">
              <h2 className={sectionTitle}>Order summary</h2>
              <p className="mt-0.5 truncate text-sm text-stone-500">{summaryFor}</p>
            </div>
            <div className="space-y-4 p-5">
              <p className="text-sm tabular-nums text-stone-600">
                {itemCount} {itemCount === 1 ? 'item' : 'items'}
              </p>
              <AdminOrderBillSummary itemsSubtotal={total} itemCount={itemCount} shop={shopRules} />

              <div>
                <p className={labelClass}>Payment</p>
                <PaymentMethodPicker value={payChoice} onChange={setPayChoice} allowLater size="segmented" />
              </div>

              <label className="block">
                <span className={labelClass}>
                  Notes <span className="font-normal text-stone-400">(optional)</span>
                </span>
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Shown with delivery details"
                  rows={2}
                  className="w-full resize-none rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                />
              </label>

              <button
                type="submit"
                disabled={submitting || mobileMatches.length > 0}
                aria-busy={submitting}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? <Spinner /> : null}
                {submitting ? 'Creating order…' : 'Create order'}
              </button>
              {error ? <p className="text-sm text-red-700">{error}</p> : null}
            </div>
          </section>
        </aside>
      </div>
    </form>
  );
}

function MobileMatchPicker({
  matches,
  matchCustomerId,
  matchAddressId,
  onSelectCustomer,
  onSelectAddress,
  onUse,
  onDismiss,
}: {
  matches: ExistingCustomerMatch[];
  matchCustomerId: string;
  matchAddressId: string;
  onSelectCustomer: (id: string) => void;
  onSelectAddress: (id: string) => void;
  onUse: () => void;
  onDismiss: () => void;
}) {
  // Flat list so every address shows even when two customers share the same mobile.
  const addressOptions = matches.flatMap((person) =>
    person.addresses.map((address) => ({
      customerId: person.id,
      customerName: person.name || 'Customer',
      googleLinked: Boolean(person.auth_user_id),
      orderCount: person.orderCount,
      address,
    })),
  );
  const active =
    addressOptions.find((item) => item.address.id === matchAddressId) ??
    addressOptions.find((item) => item.customerId === matchCustomerId) ??
    addressOptions[0] ??
    null;
  const activeCustomer = matches.find((item) => item.id === (active?.customerId ?? matchCustomerId)) ?? matches[0];
  const googleLinked = Boolean(activeCustomer?.auth_user_id);
  const showCustomerOnly = addressOptions.length === 0;

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-3">
      <p className="text-sm font-medium text-amber-950">
        {matches.length > 1 ? 'Customers found for this mobile' : 'Customer found for this mobile'}
      </p>
      <p className="mt-0.5 text-xs text-amber-900/80">
        {addressOptions.length > 1
          ? 'Pick the name and delivery address (all matches for this number are listed).'
          : 'Select the saved address, or continue with a different number.'}
      </p>

      {addressOptions.length > 0 ? (
        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-medium text-stone-600">
            Name & address ({addressOptions.length})
          </span>
          <select
            value={active?.address.id ?? matchAddressId}
            onChange={(event) => {
              const next = addressOptions.find((item) => item.address.id === event.target.value);
              if (!next) {
                return;
              }
              onSelectCustomer(next.customerId);
              onSelectAddress(next.address.id);
            }}
            className="min-h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
          >
            {addressOptions.map((item) => (
              <option key={item.address.id} value={item.address.id}>
                {item.customerName}
                {item.googleLinked ? ' · Google' : ''}
                {' — '}
                {item.address.is_default ? 'Default · ' : ''}
                {addressLine(item.address)}
              </option>
            ))}
          </select>
        </label>
      ) : showCustomerOnly ? (
        <div className="mt-3 space-y-2">
          {matches.map((person) => (
            <p key={person.id} className="text-sm font-semibold text-stone-900">
              {person.name || 'Customer'}
              {person.auth_user_id ? (
                <span className="ml-2 text-xs font-medium text-sky-800">Google</span>
              ) : null}
              <span className="ml-2 text-xs font-normal text-stone-500">{person.orderCount} orders</span>
            </p>
          ))}
          <p className="text-sm text-amber-900">
            {googleLinked
              ? 'No saved address yet. Ask the customer to add one in the app before ordering.'
              : 'No saved address — you can still load this customer and enter an address.'}
          </p>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onUse}
          disabled={googleLinked && addressOptions.length === 0}
          className="inline-flex min-h-10 items-center rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
        >
          Use this customer
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex min-h-10 items-center rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium"
        >
          Different number
        </button>
      </div>
    </div>
  );
}
