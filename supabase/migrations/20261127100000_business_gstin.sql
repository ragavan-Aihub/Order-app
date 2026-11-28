-- Optional shop GSTIN (15 characters). Shown on delivery bill when set.
alter table public.businesses
  add column if not exists gstin text;

alter table public.businesses
  drop constraint if exists businesses_gstin_format;

alter table public.businesses
  add constraint businesses_gstin_format
  check (
    gstin is null
    or (
      char_length(gstin) = 15
      and gstin ~ '^[0-9A-Z]{15}$'
    )
  );

comment on column public.businesses.gstin is
  'Optional 15-character GSTIN printed on delivery bills when set.';

notify pgrst, 'reload schema';
