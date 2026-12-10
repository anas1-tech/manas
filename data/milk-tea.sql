  -- شاهي حليب بنفس أسعار الشاهي الأحمر (كل الأحجام)، فيه مسبب حليب ويسأل الزبون عن السكر
  -- الوصفة تنتسخ من الأحمر. أضف الحليب لوصفته من صفحة المنتجات عشان تنحسب التكلفة صح.
  -- الصقه في Supabase ← SQL Editor ← Run (آمن لو انشغّل أكثر من مرة)
  
  insert into public.products (id, name, size, category, sell_price, price_includes_vat, on_menu, sort, items, waste_pct, serving_ml, serving_unit,
    calories, allergens, ask_sugar, ask_herbs)
  select 'milk-' || r.id, 'شاهي حليب', r.size, r.category, r.sell_price, r.price_includes_vat, r.on_menu, r.sort + 0.07,
    r.items, r.waste_pct, r.serving_ml, r.serving_unit,
    case when r.calories is not null then round(r.calories * 1.8) end, '["milk"]'::jsonb, true, false
  from public.products r
  where r.name = 'شاهي أحمر' and not r.is_component
    and not exists (select 1 from public.products x where x.name = 'شاهي حليب' and x.size is not distinct from r.size);
  
  -- للتأكد: الأسعار لازم تطابق الأحمر
  select name, size, sell_price, calories, allergens, on_menu from public.products where name in ('شاهي أحمر', 'شاهي حليب') order by size, name;
