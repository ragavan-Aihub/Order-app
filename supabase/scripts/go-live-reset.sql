-- Wipe QA / practice data for ONE business before real go-live.
-- Run in Supabase SQL editor (service_role REST cannot DELETE these tables).
-- v_business_id is set for Farm2Flavours production — change only for another shop.
--
-- KEEPS: businesses row (name, branding, logo, banner, upi_qr_url), admin auth user(s),
--        admin profiles, schema/migrations, api_keys (optional delete at bottom).
--
-- AFTER THIS SCRIPT (see docs/go-live-checklist.md §3):
--   1. Storage: node --env-file=admin/.env supabase/scripts/go-live-clear-product-images.mjs --apply
--   2. Auth: node --env-file=admin/.env supabase/scripts/go-live-delete-customer-auth.mjs --apply
--   3. Remove Supabase SMS test OTP pairs if any; Phone provider stays off for this go-live.
--   4. Re-import products (admin CSV) and re-create communities if used.
--   5. Test phones: clear app storage or reinstall APK.
--   6. Confirm next order number is 100001.

do $$
declare
  -- Farm2Flavours production (EXPO_PUBLIC_BUSINESS_ID). Change only for another shop.
  v_business_id uuid := '5edd83fc-c18f-4043-a028-c777be88f30d';
begin
  delete from public.delivery_run_orders
  where run_id in (select id from public.delivery_runs where business_id = v_business_id);

  delete from public.delivery_runs where business_id = v_business_id;

  delete from public.orders where business_id = v_business_id;

  delete from public.customer_inbox where business_id = v_business_id;

  delete from public.inbox_broadcasts where business_id = v_business_id;

  delete from public.product_notify_interests where business_id = v_business_id;

  delete from public.product_favorites where business_id = v_business_id;

  delete from public.product_info_requests where business_id = v_business_id;

  delete from public.customer_addresses where business_id = v_business_id;

  delete from public.customers where business_id = v_business_id;

  delete from public.products where business_id = v_business_id;

  delete from public.product_categories where business_id = v_business_id;

  delete from public.communities where business_id = v_business_id;

  delete from public.profiles
  where business_id = v_business_id
    and role = 'customer';

  insert into public.order_counters (business_id, last_number)
  values (v_business_id, 100000)
  on conflict (business_id) do update set last_number = 100000;
end $$;

-- Optional: delete partner test keys
-- delete from public.api_keys where business_id = '5edd83fc-c18f-4043-a028-c777be88f30d';

-- After this script:
--   node --env-file=admin/.env supabase/scripts/go-live-delete-customer-auth.mjs --apply
--   node --env-file=admin/.env supabase/scripts/go-live-clear-product-images.mjs --apply
--   re-import real catalog; confirm next order_number is 100001
