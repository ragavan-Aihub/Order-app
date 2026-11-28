-- Admin may waive delivery on an order (charged = 0, listed kept for Free UI).
-- Persisted flag so order_apply_delivery_totals / invoice edits do not restore the fee.

alter table public.orders
  add column if not exists delivery_charge_waived boolean not null default false;

create or replace function public.order_apply_delivery_totals(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.orders;
  items numeric(10, 2);
  listed numeric(10, 2);
  charged numeric(10, 2);
  free_qualified boolean := false;
begin
  select * into rec from public.orders where id = p_order_id;
  if rec.id is null then
    return;
  end if;

  select coalesce(sum(subtotal), 0)::numeric(10, 2)
    into items
  from public.order_items
  where order_id = p_order_id;

  select d.listed, d.charged
    into listed, charged
  from public.order_delivery_amount(rec.business_id, items) d;

  -- Shop threshold already makes delivery free — clear any prior admin "make free"
  -- so dropping below the threshold later re-applies the charge.
  free_qualified := coalesce(listed, 0) > 0 and coalesce(charged, 0) = 0;

  if free_qualified then
    charged := 0;
  elsif coalesce(rec.delivery_charge_waived, false) then
    charged := 0;
  end if;

  update public.orders
  set
    delivery_charge_listed = coalesce(listed, 0),
    delivery_charge = coalesce(charged, 0),
    total_amount = round(items + coalesce(charged, 0), 2),
    delivery_charge_waived = case
      when free_qualified then false
      else coalesce(delivery_charge_waived, false)
    end
  where id = p_order_id;
end;
$$;

create or replace function public.admin_waive_order_delivery(
  p_order_id uuid,
  p_reason text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.orders;
  items numeric(10, 2);
  prev_total numeric(10, 2);
  snap jsonb;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'You are not signed in as an admin.';
  end if;

  select *
    into rec
  from public.orders
  where id = p_order_id
    and business_id = public.current_admin_business_id()
  for update;

  if rec.id is null then
    raise exception 'This order cannot be changed.';
  end if;

  if rec.status = 'cancelled' then
    raise exception 'Delivery cannot be waived on a cancelled order.';
  end if;

  if coalesce(rec.delivery_charge_waived, false) then
    raise exception 'Delivery is already waived on this order.';
  end if;

  if coalesce(rec.delivery_charge, 0) <= 0 and coalesce(rec.delivery_charge_listed, 0) <= 0 then
    raise exception 'This order has no delivery charge to waive.';
  end if;

  select coalesce(sum(subtotal), 0)::numeric(10, 2)
    into items
  from public.order_items
  where order_id = rec.id;

  prev_total := rec.total_amount;
  snap := public.order_items_snapshot(rec.id);

  update public.orders
  set
    delivery_charge_waived = true,
    delivery_charge = 0,
    total_amount = round(items, 2),
    items_revision = rec.items_revision + 1
  where id = rec.id
  returning * into rec;

  insert into public.order_modifications (
    order_id,
    business_id,
    actor_type,
    actor_id,
    reason,
    previous_items,
    new_items,
    previous_total,
    new_total,
    payment_method
  )
  values (
    rec.id,
    rec.business_id,
    'admin',
    auth.uid(),
    coalesce(v_reason, 'Delivery waived'),
    snap,
    snap,
    prev_total,
    rec.total_amount,
    rec.payment_method
  );

  return rec;
end;
$$;

create or replace function public.admin_restore_order_delivery(
  p_order_id uuid,
  p_reason text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.orders;
  prev_total numeric(10, 2);
  snap jsonb;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'You are not signed in as an admin.';
  end if;

  select *
    into rec
  from public.orders
  where id = p_order_id
    and business_id = public.current_admin_business_id()
  for update;

  if rec.id is null then
    raise exception 'This order cannot be changed.';
  end if;

  if rec.status = 'cancelled' then
    raise exception 'Delivery cannot be changed on a cancelled order.';
  end if;

  if not coalesce(rec.delivery_charge_waived, false) then
    raise exception 'Delivery was not waived on this order.';
  end if;

  prev_total := rec.total_amount;
  snap := public.order_items_snapshot(rec.id);

  update public.orders
  set
    delivery_charge_waived = false,
    items_revision = rec.items_revision + 1
  where id = rec.id;

  perform public.order_apply_delivery_totals(rec.id);
  select * into rec from public.orders where id = p_order_id;

  insert into public.order_modifications (
    order_id,
    business_id,
    actor_type,
    actor_id,
    reason,
    previous_items,
    new_items,
    previous_total,
    new_total,
    payment_method
  )
  values (
    rec.id,
    rec.business_id,
    'admin',
    auth.uid(),
    coalesce(v_reason, 'Delivery restored'),
    snap,
    snap,
    prev_total,
    rec.total_amount,
    rec.payment_method
  );

  return rec;
end;
$$;

revoke all on function public.admin_waive_order_delivery(uuid, text) from public, anon;
grant execute on function public.admin_waive_order_delivery(uuid, text) to authenticated;

revoke all on function public.admin_restore_order_delivery(uuid, text) from public, anon;
grant execute on function public.admin_restore_order_delivery(uuid, text) to authenticated;

grant execute on function public.order_apply_delivery_totals(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
