-- تحديث 8: السعرات الحرارية ومسببات الحساسية لكل منتج
alter table public.products add column if not exists calories numeric;   -- للحصة الوحدة (سعرة)
alter table public.products add column if not exists allergens jsonb;    -- null = ما انحدد، [] = ما فيه مسببات، ["milk","gluten"] = فيه

-- المنيو العام يعرض السعرات والمسببات (أسماء وأسعار وتغذية فقط، بدون تكاليف)
drop view if exists public.public_menu;
create view public.public_menu as
select p.id, p.name, p.size, p.category, p.description, p.serving_ml, p.sort,
  p.kind, p.name_en, p.description_en, p.image_url,
  case when s.vat_registered and not p.price_includes_vat
       then round(p.sell_price * (1 + s.vat_rate / 100), 2)
       else p.sell_price end as shelf_price,
  p.calories, p.allergens
from public.products p
cross join public.settings s
where s.id = 1 and p.on_menu and not p.is_component and p.sell_price > 0;
grant select on public.public_menu to anon, authenticated;
notify pgrst, 'reload schema';
