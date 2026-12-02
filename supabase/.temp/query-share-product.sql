select id, name, left(coalesce(image_url, ''), 80) as image_prefix, active
from public.products
where active = true
order by name
limit 3;
