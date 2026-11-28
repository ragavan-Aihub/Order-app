import type { PrintSettings } from '@/lib/print-settings';

export type Business = {
  id: string;
  business_name: string;
  logo_url: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  /** Optional 15-character GSTIN for receipts and delivery bills. */
  gstin?: string | null;
  description: string | null;
  banner_url: string | null;
  app_icon_url?: string | null;
  notification_icon_url?: string | null;
  shop_closed: boolean;
  shop_closed_message: string | null;
  min_order_amount?: number | null;
  delivery_charge?: number | null;
  free_delivery_min_order?: number | null;
  announcement_active: boolean;
  announcement_title: string | null;
  announcement_body: string | null;
  announcement_image_url: string | null;
  /** Raw JSON from businesses.print_settings; normalize with normalizePrintSettings. */
  print_settings?: PrintSettings | Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};
