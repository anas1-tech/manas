-- فصفص مدخن: صنف جديد بنفس سعر الفصفص (وبنفس تصنيفه وإعداداته)
-- الصقه في Supabase ← SQL Editor ← Run (آمن لو انشغّل أكثر من مرة)
insert into public.products (id, name, size, category, sell_price, price_includes_vat, on_menu, sort, items, waste_pct, serving_ml, serving_unit, buy_price)
select 'smoked-' || r.id, 'فصفص مدخن', r.size, r.category, r.sell_price, r.price_includes_vat, r.on_menu, r.sort + 0.05,
  r.items, r.waste_pct, r.serving_ml, r.serving_unit, r.buy_price
from public.products r
where r.name = 'فصفص' and not r.is_component
  and not exists (select 1 from public.products x where x.name = 'فصفص مدخن' and x.size is not distinct from r.size);

-- للتأكد: لازم الصنفين بنفس السعر
select name, size, sell_price, on_menu from public.products where name in ('فصفص', 'فصفص مدخن') order by name;
