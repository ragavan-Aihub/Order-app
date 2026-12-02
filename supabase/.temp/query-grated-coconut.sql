select
  p.id,
  p.name,
  p.selling_type,
  p.price,
  p.price_per_kg,
  p.price_per_liter,
  p.available,
  p.active,
  p.stock_qty
from public.products p
where p.name ilike '%cocunut%'
   or p.name ilike '%coconut%'
order by p.name;

select
  oi.id,
  oi.order_id,
  o.order_number,
  o.status,
  o.created_at,
  oi.product_name,
  oi.selling_type,
  oi.product_price,
  oi.quantity,
  oi.weight_grams,
  oi.volume_ml,
  oi.pack_weight_grams,
  oi.subtotal
from public.order_items oi
join public.orders o on o.id = oi.order_id
where oi.product_name ilike '%cocunut%'
   or oi.product_name ilike '%coconut%'
order by o.created_at desc
limit 20;
