-- تحديث 8: منتجات بالحبة، السعرات ومسببات الحساسية، الطاولات وطلبات الزباين
-- الصقه في Supabase ← SQL Editor ← Run (آمن لو انشغّل أكثر من مرة)

alter table public.products add column if not exists buy_price numeric;        -- منتج جاهز: سعر شراء الحبة (فاضي = له وصفة)
alter table public.products add column if not exists calories numeric;         -- سعرات الحبة/الكوب
alter table public.products add column if not exists allergens jsonb default '[]'::jsonb;

-- الزبون يختار السكر / الحبق والنعناع لهالصنف؟ (فاضي = تلقائي: المشروبات اللي لها وصفة)
alter table public.products add column if not exists ask_sugar boolean;
alter table public.products add column if not exists ask_herbs boolean;
-- حالة الصنف: ok متوفر · out نفد · hidden مخفي من المنيو · note يُباع مع ملاحظة للزبون
alter table public.products add column if not exists stock_status text default 'ok';
alter table public.products add column if not exists stock_note text default '';

-- أدوار جديدة: كاشير ومطبخ
alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('admin','staff','cashier','kitchen'));
create or replace function public.staff_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.staff where lower(email) = lower(auth.jwt() ->> 'email')), 'staff')
$$;

-- المنيو العام (سعر الشراء ما يطلع للزبون)
drop view if exists public.public_menu;
create view public.public_menu as
select p.id, p.name, p.size, p.category, p.description, p.serving_ml, p.sort,
  p.kind, p.name_en, p.description_en, p.image_url, p.calories, p.allergens,
  coalesce(p.ask_sugar, p.buy_price is null and p.kind = 'product') as ask_sugar,
  coalesce(p.ask_herbs, p.buy_price is null and p.kind = 'product') as ask_herbs,
  coalesce(p.stock_status, 'ok') as stock_status, coalesce(p.stock_note, '') as stock_note,
  case when s.vat_registered and not p.price_includes_vat
       then round(p.sell_price * (1 + s.vat_rate / 100), 2)
       else p.sell_price end as shelf_price
from public.products p
cross join public.settings s
where s.id = 1 and p.on_menu and not p.is_component and p.sell_price > 0 and coalesce(p.stock_status, 'ok') <> 'hidden';
revoke all on public.public_menu from anon;
grant select on public.public_menu to anon, authenticated;

-- ───── الطاولات: كل طاولة لها رمز سري داخل الباركود ─────
create table if not exists public.cafe_tables (
  id text primary key default gen_random_uuid()::text,
  num int not null unique,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.orders (
  id text primary key default gen_random_uuid()::text,
  num bigint generated always as identity,
  table_num int not null,
  items jsonb not null,              -- [{id, name, size, qty, price, sugar, herb, note}]
  total numeric not null,
  note text default '',
  status text not null default 'new' check (status in ('new','ready','cancelled')),
  paid_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists orders_created_idx on public.orders(created_at);

alter table public.cafe_tables enable row level security;
alter table public.orders enable row level security;
drop policy if exists "tables_read" on public.cafe_tables;
drop policy if exists "tables_admin" on public.cafe_tables;
create policy "tables_read" on public.cafe_tables for select to authenticated using (true);
create policy "tables_admin" on public.cafe_tables for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "orders_read" on public.orders;
drop policy if exists "orders_update" on public.orders;
create policy "orders_read" on public.orders for select to authenticated using (true);
create policy "orders_update" on public.orders for update to authenticated using (true) with check (true);
-- الموظف يغيّر الحالة بس. الإضافة والدفع عن طريق الدوال تحت
revoke insert, update, delete on public.orders from anon, authenticated;
grant update (status, updated_at) on public.orders to authenticated;

create or replace function public.table_info(p_token text) returns int
language sql stable security definer set search_path = public as $$
  select num from public.cafe_tables where token = p_token
$$;

-- طلب الزبون: الأسعار تنحسب هنا من المنيو، مو من جوال الزبون
create or replace function public.place_order(p_token text, p_items jsonb, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t public.cafe_tables;
  line jsonb;
  m record;
  q numeric;
  v_sugar text;
  v_herb text;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  o public.orders;
begin
  -- قفل الطاولة عشان الحد ينحسب صح لو وصل أكثر من طلب بنفس اللحظة
  select * into t from public.cafe_tables where token = p_token for update;
  if not found then raise exception 'رمز الطاولة غير صالح'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'الطلب فاضي'; end if;
  if jsonb_array_length(p_items) not between 1 and 30 then raise exception 'الطلب فاضي أو كبير جداً'; end if;
  if (select count(*) from public.orders where table_num = t.num and paid_at is null and status <> 'cancelled'
        and created_at > now() - interval '3 hours') >= 5 then
    raise exception 'فيه طلبات كثيرة على هالطاولة، تفضل عند الكاشير';
  end if;
  for line in select * from jsonb_array_elements(p_items) loop
    q := (line ->> 'qty')::numeric;
    if q is null or q <> trunc(q) or q not between 1 and 20 then raise exception 'الكمية غير صحيحة'; end if;
    select * into m from public.public_menu where id = line ->> 'id';
    if not found then raise exception 'فيه صنف ما عاد متوفر، حدّث الصفحة'; end if;
    if m.stock_status = 'out' then raise exception 'نفد: % %', m.name, coalesce(m.size, ''); end if;
    v_sugar := case when m.ask_sugar then coalesce(line ->> 'sugar', 'مضبوط') else '' end;
    v_herb := case when m.ask_herbs then coalesce(line ->> 'herb', 'بدون') else '' end;
    if v_sugar not in ('', 'بدون', 'خفيف', 'مضبوط', 'زيادة') or v_herb not in ('', 'بدون', 'حبق', 'نعناع', 'مخلوط') then
      raise exception 'اختيار غير صحيح';
    end if;
    v_items := v_items || jsonb_build_object('id', m.id, 'name', m.name, 'size', coalesce(m.size, ''), 'qty', q, 'price', m.shelf_price,
      'sugar', v_sugar, 'herb', v_herb, 'note', left(coalesce(line ->> 'note', ''), 100),
      'stock', case when m.stock_status = 'note' then m.stock_note else '' end);
    v_total := v_total + m.shelf_price * q;
  end loop;
  insert into public.orders (table_num, items, total, note)
  values (t.num, v_items, v_total, left(coalesce(p_note, ''), 200))
  returning * into o;
  return jsonb_build_object('num', o.num, 'table_num', o.table_num, 'total', o.total);
end $$;

-- الكاشير: يعلّم الطلب مدفوع ويسجله في المبيعات مرة وحدة
create or replace function public.pay_order(p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  s public.settings;
begin
  if public.staff_role() not in ('admin', 'staff', 'cashier') then raise exception 'ما عندك صلاحية الكاشير'; end if;
  update public.orders set paid_at = now(), updated_at = now()
  where id = p_id and paid_at is null and status <> 'cancelled'
  returning * into o;
  if not found then return; end if;
  select * into s from public.settings where id = 1;
  insert into public.sales (sale_date, product_id, product_name, qty, unit_price, unit_net, created_by)
  select (now() at time zone 'Asia/Riyadh')::date, i ->> 'id', trim((i ->> 'name') || ' ' || coalesce(i ->> 'size', '')),
    (i ->> 'qty')::numeric, (i ->> 'price')::numeric,
    case when s.vat_registered then round((i ->> 'price')::numeric / (1 + s.vat_rate / 100), 4) else (i ->> 'price')::numeric end,
    auth.jwt() ->> 'email'
  from jsonb_array_elements(o.items) i;
end $$;

revoke all on function public.table_info(text), public.place_order(text, jsonb, text), public.pay_order(text) from public, anon, authenticated;
grant execute on function public.table_info(text), public.place_order(text, jsonb, text) to anon, authenticated;
grant execute on function public.pay_order(text) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then null;
end $$;

-- الكاشير والمدير يوقفون صنف أو حجم («نفد») ويرجعونه
create or replace function public.set_stock(p_ids text[], p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.staff_role() not in ('admin', 'cashier') then raise exception 'ما عندك صلاحية'; end if;
  if p_status not in ('ok', 'out', 'hidden', 'note') then raise exception 'حالة غير صحيحة'; end if;
  update public.products set stock_status = p_status, stock_note = case when p_status = 'ok' then '' else left(coalesce(p_note, ''), 120) end, updated_at = now()
  where id = any(p_ids);
end $$;
revoke all on function public.set_stock(text[], text, text), public.staff_role() from public, anon, authenticated;
grant execute on function public.set_stock(text[], text, text), public.staff_role() to authenticated;

-- المطبخ ما يسجل مبيعات
drop policy if exists "sales_insert" on public.sales;
create policy "sales_insert" on public.sales for insert to authenticated with check (public.staff_role() in ('admin', 'staff', 'cashier'));

notify pgrst, 'reload schema';
