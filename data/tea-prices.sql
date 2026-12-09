-- الشاهي الأحمر: ورق صغير 3، ورق كبير 5، زجاج 6 (البراد ما يتغير)
-- ويضيف الشاهي العراقي بنفس أسعار الأحمر
-- الصقه في Supabase ← SQL Editor ← Run (آمن لو انشغّل أكثر من مرة)

update public.products
set sell_price = case size when 'ورق صغير' then 3 when 'ورق كبير' then 5 else 6 end, updated_at = now()
where name = 'شاهي أحمر' and size in ('ورق صغير', 'ورق كبير', 'زجاج كبير') and not is_component;

insert into public.products (id, name, size, category, sell_price, price_includes_vat, on_menu, sort, items, waste_pct, serving_ml, serving_unit)
select 'iraqi-' || r.id, 'شاهي عراقي', r.size, r.category, r.sell_price, r.price_includes_vat, r.on_menu, r.sort + 0.05,
  r.items, r.waste_pct, r.serving_ml, r.serving_unit
from public.products r
where r.name = 'شاهي أحمر' and not r.is_component
  and not exists (select 1 from public.products x where x.name = 'شاهي عراقي' and x.size is not distinct from r.size);

-- للتأكد
select name, size, sell_price, on_menu from public.products where name in ('شاهي أحمر', 'شاهي عراقي') order by name, sort;
