import { normalizePrintSettings, type PrintSettings } from '@/lib/print-settings';
import { getSupabaseClient } from '@/services/supabase';
import { withTimeout } from '@/utils/async';
import { bytesFromBase64, imageMetaFromBytes, readImageBytesFromUri } from '@/utils/image-upload';
import { prepareUpiQrBytes } from '@/utils/upi-qr-image';

const UPI_UPLOAD_MS = 90_000;

function friendlyUploadError(message: string): string {
  if (/row-level security|violates.*policy|JWT|not authorized/i.test(message)) {
    return 'Upload not allowed for this login. Use an admin delivery account, or add the QR in Admin → Profile.';
  }
  if (/network|fetch failed|timeout/i.test(message)) {
    return 'Network error while uploading the QR. Check connection and try again.';
  }
  return message;
}

const BUCKET = 'business-logos';

export type BusinessBillHeader = {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  logoUrl: string | null;
};

/** In-memory cache so WhatsApp share does not re-fetch print settings every time. */
const printSettingsCache = new Map<string, { settings: PrintSettings; at: number }>();
const PRINT_SETTINGS_CACHE_MS = 5 * 60_000;

export async function getBusinessBillHeader(businessId: string): Promise<BusinessBillHeader> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  // Keep the critical path lean — no print_settings (avoids extra payload / fallback round-trips).
  const { data, error } = await supabase
    .from('businesses')
    .select('business_name, phone, email, address, gstin, logo_url')
    .eq('id', businessId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  const gstin = data?.gstin?.trim().toUpperCase() || null;

  return {
    name: data?.business_name?.trim() || 'Farm2Flavours',
    phone: data?.phone?.trim() || null,
    email: data?.email?.trim() || null,
    address: data?.address?.trim() || null,
    gstin: gstin && gstin.length === 15 ? gstin : null,
    logoUrl: data?.logo_url?.trim() || null,
  };
}

/**
 * Optional admin field toggles for delivery A4 bills.
 * Failures/timeouts must never block WhatsApp share — callers should race with a short budget.
 */
export async function getBusinessPrintSettings(businessId: string): Promise<PrintSettings> {
  const cached = printSettingsCache.get(businessId);
  if (cached && Date.now() - cached.at < PRINT_SETTINGS_CACHE_MS) {
    return cached.settings;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return normalizePrintSettings(null);
  }

  const { data, error } = await supabase
    .from('businesses')
    .select('print_settings')
    .eq('id', businessId)
    .maybeSingle();

  if (error) {
    return normalizePrintSettings(null);
  }

  const settings = normalizePrintSettings(
    data && typeof data === 'object' && 'print_settings' in data
      ? (data as { print_settings?: unknown }).print_settings
      : null,
  );
  printSettingsCache.set(businessId, { settings, at: Date.now() });
  return settings;
}

export async function getBusinessUpiQrUrl(businessId: string): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const { data, error } = await supabase
    .from('businesses')
    .select('upi_qr_url')
    .eq('id', businessId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  const url = data?.upi_qr_url?.trim();
  return url || null;
}

export async function uploadBusinessUpiQrFromUri(businessId: string, localUri: string): Promise<string> {
  const bytes = await readImageBytesFromUri(localUri);
  return uploadBusinessUpiQrBytes(businessId, bytes);
}

export async function uploadBusinessUpiQrFromBase64(businessId: string, base64: string): Promise<string> {
  const bytes = bytesFromBase64(base64);
  return uploadBusinessUpiQrBytes(businessId, bytes);
}

export async function uploadBusinessUpiQrFromPickerAsset(
  businessId: string,
  asset: { uri: string; width?: number; height?: number; base64?: string | null },
): Promise<string> {
  return withTimeout(
    (async () => {
      const bytes = await prepareUpiQrBytes(asset);
      return uploadBusinessUpiQrBytes(businessId, bytes);
    })(),
    UPI_UPLOAD_MS,
    'Uploading the UPI QR took too long. Try a smaller photo or check your connection.',
  );
}

export async function uploadBusinessUpiQrBytes(businessId: string, bytes: Uint8Array): Promise<string> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const { contentType, extension, bytes: payload } = imageMetaFromBytes(bytes);
  const objectPath = `${businessId}/upi-qr/qr.${extension}`;

  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(objectPath, payload, {
    contentType,
    cacheControl: '3600',
    upsert: true,
  });

  if (uploadError) {
    throw new Error(friendlyUploadError(uploadError.message || 'Could not upload the QR image.'));
  }

  const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(objectPath);
  const publicUrl = `${urlData.publicUrl}?v=${Date.now()}`;

  const { error: updateError } = await supabase
    .from('businesses')
    .update({ upi_qr_url: publicUrl })
    .eq('id', businessId);

  if (updateError) {
    throw new Error(friendlyUploadError(updateError.message));
  }

  return publicUrl;
}
