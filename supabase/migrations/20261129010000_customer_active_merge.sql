-- Active flag for customers. Phone/admin duplicates merged into a Google-linked
-- survivor are inactivated (never deleted). Clear mobile on the inactive row so
-- customers_business_mobile_key stays unique and existing ON CONFLICT RPCs keep working.

alter table public.customers
  add column if not exists is_active boolean not null default true;

comment on column public.customers.is_active is
  'Inactive customers are hidden from default admin lists after merge/dedupe. Google-linked survivors stay active.';

create index if not exists customers_business_active_idx
  on public.customers (business_id, is_active);
