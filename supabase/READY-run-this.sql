-- الصقه كله في Supabase ← SQL Editor ← Run (008 إلى 012، آمن لو انشغّل أكثر من مرة)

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
  select coalesce((select role from public.staff where lower(email) = lower(auth.jwt() ->> 'email')), 'none')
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

-- ───── إعدادات طلبات الزبائن (المدير فقط يعدلها من الإعدادات) ─────
alter table public.settings add column if not exists order_enabled boolean not null default true;
alter table public.settings add column if not exists order_min numeric not null default 0;
alter table public.settings add column if not exists order_max_open int not null default 5;
alter table public.settings add column if not exists order_start int not null default 1; -- رقم أول طلب باليوم، يرجع له بعد منتصف الليل
alter table public.settings add column if not exists order_min_label text not null default 'جلسة مباراة'; -- بند يكمّل الطلب للحد الأدنى
drop view if exists public.public_shop;
create view public.public_shop as
select shop_name, menu_note, vat_registered, menu_lang, order_enabled, order_min, order_min_label from public.settings where id = 1;
grant select on public.public_shop to anon, authenticated;

-- ───── الطاولات: كل طاولة لها رمز سري داخل الباركود ─────
-- num = 0 هو باركود «طلب من الكاشير» (بدون طاولة)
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
  ticket int, -- رقم الطلب المعروض: يبدأ من order_start ويتجدد كل يوم (بتوقيت الرياض)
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
alter table public.orders add column if not exists ticket int;
alter table public.orders enable row level security;
drop policy if exists "tables_read" on public.cafe_tables;
drop policy if exists "tables_admin" on public.cafe_tables;
create policy "tables_read" on public.cafe_tables for select to authenticated using (public.staff_role() <> 'none');
create policy "tables_admin" on public.cafe_tables for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "orders_read" on public.orders;
drop policy if exists "orders_update" on public.orders;
create policy "orders_read" on public.orders for select to authenticated using (public.staff_role() <> 'none');
create policy "orders_update" on public.orders for update to authenticated using (public.staff_role() <> 'none') with check (public.staff_role() <> 'none');
-- الموظف يغيّر الحالة بس. الإضافة والدفع عن طريق الدوال تحت
revoke insert, update, delete on public.orders from anon, authenticated;
grant update (status, updated_at) on public.orders to authenticated;

create or replace function public.table_info(p_token text) returns int
language sql stable security definer set search_path = public as $$
  select num from public.cafe_tables where token = p_token
$$;

-- طلب الزبون: الأسعار تنحسب هنا من المنيو، مو من جوال الزبون
-- بناء الطلب (داخلي): الأسعار من المنيو، يكمّل الحد الأدنى للزبائن فقط، ويعطي رقم الطلب
create or replace function public.build_order(p_table_num int, p_items jsonb, p_note text, p_fill boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st public.settings;
  line jsonb;
  m record;
  q numeric;
  v_sugar text;
  v_herb text;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_ticket int;
  o public.orders;
begin
  select * into st from public.settings where id = 1;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'الطلب فاضي'; end if;
  if jsonb_array_length(p_items) not between 1 and 30 then raise exception 'الطلب فاضي أو كبير جداً'; end if;
  for line in select * from jsonb_array_elements(p_items) loop
    q := (line ->> 'qty')::numeric;
    if q is null or q <> trunc(q) or q not between 1 and 20 then raise exception 'الكمية غير صحيحة'; end if;
    select * into m from public.public_menu where id = line ->> 'id';
    if not found then raise exception 'فيه صنف ما عاد متوفر، حدّث الصفحة'; end if;
    if m.stock_status = 'out' then raise exception 'غير متوفر: % %', m.name, coalesce(m.size, ''); end if;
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
  -- ما وصل للحد الأدنى: يضاف بند (مثل «جلسة مباراة») يكمّل السعر
  if p_fill and v_total < st.order_min then
    v_items := v_items || jsonb_build_object('id', 'min-fill', 'name', st.order_min_label, 'size', '', 'qty', 1, 'price', st.order_min - v_total,
      'sugar', '', 'herb', '', 'note', '', 'stock', '');
    v_total := st.order_min;
  end if;
  -- رقم الطلب: يكمل من آخر رقم اليوم (بتوقيت الرياض) أو يبدأ من الرقم اللي حدده المدير
  perform pg_advisory_xact_lock(8008);
  -- الطلب الملغي ما يُحسب: لو انلغى آخر طلب يرجع رقمه للطلب الجاي
  select greatest(st.order_start, coalesce(max(ticket) + 1, st.order_start)) into v_ticket from public.orders
  where (created_at at time zone 'Asia/Riyadh')::date = (now() at time zone 'Asia/Riyadh')::date and status <> 'cancelled';
  insert into public.orders (table_num, items, total, note, ticket)
  values (p_table_num, v_items, v_total, left(coalesce(p_note, ''), 200), v_ticket)
  returning * into o;
  return jsonb_build_object('num', o.ticket, 'table_num', o.table_num, 'total', o.total);
end $$;

-- طلب الزبون من الباركود
create or replace function public.place_order(p_token text, p_items jsonb, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t public.cafe_tables;
  st public.settings;
begin
  select * into st from public.settings where id = 1;
  if not st.order_enabled then raise exception 'الطلب من الجوال متوقف حالياً، تفضل عند الكاشير'; end if;
  -- قفل الطاولة عشان الحد ينحسب صح لو وصل أكثر من طلب بنفس اللحظة
  select * into t from public.cafe_tables where token = p_token for update;
  if not found then raise exception 'رمز الطاولة غير صالح'; end if;
  if (select count(*) from public.orders where table_num = t.num and paid_at is null and status <> 'cancelled'
        and created_at > now() - interval '3 hours') >= (case when t.num = 0 then 40 else st.order_max_open end) then
    raise exception 'فيه طلبات كثيرة، تفضل عند الكاشير';
  end if;
  return public.build_order(t.num, p_items, p_note, true);
end $$;

-- طلب يدخله الكاشير أو المدير (زبون ما استخدم الباركود): نفس الترقيم، بدون حد أدنى ولا حدود الطلبات
create or replace function public.staff_order(p_table int, p_items jsonb, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.staff_role() not in ('admin', 'cashier') then raise exception 'ما عندك صلاحية'; end if;
  if p_table is null or p_table < 0 or p_table > 999 then raise exception 'رقم الطاولة غير صحيح'; end if;
  return public.build_order(p_table, p_items, p_note, false);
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
  if not found then raise exception 'الطلب انلغى أو انسجل دفعه من قبل، حدّث الشاشة'; end if;
  select * into s from public.settings where id = 1;
  insert into public.sales (sale_date, product_id, product_name, qty, unit_price, unit_net, created_by)
  select (now() at time zone 'Asia/Riyadh')::date, i ->> 'id', trim((i ->> 'name') || ' ' || coalesce(i ->> 'size', '')),
    (i ->> 'qty')::numeric, (i ->> 'price')::numeric,
    case when s.vat_registered then round((i ->> 'price')::numeric / (1 + s.vat_rate / 100), 4) else (i ->> 'price')::numeric end,
    auth.jwt() ->> 'email'
  from jsonb_array_elements(o.items) i;
end $$;

revoke all on function public.table_info(text), public.place_order(text, jsonb, text), public.pay_order(text), public.build_order(int, jsonb, text, boolean), public.staff_order(int, jsonb, text) from public, anon, authenticated;
grant execute on function public.table_info(text), public.place_order(text, jsonb, text) to anon, authenticated;
grant execute on function public.pay_order(text), public.staff_order(int, jsonb, text) to authenticated;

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


-- تحديث 9: تعبئة السعرات ومسببات الحساسية لكل المنتجات (قيم تقديرية، راجعها وعدّلها من صفحة المنتجات)
-- ما يلمس إلا المنتجات اللي سعراتها فاضية. مسببات الحساسية اللي كتبتها بنفسك (مثل الحليب في كرك) تنحفظ،
-- ولو كانت فاضية أو [] تتعبّى. فلو شغّلته مرة ثانية ما يمسح أي تعديل سويته بنفسك.
-- خلطة مأنس وباشن جولد: زنجبيل وليمون وأناناس وتانج (بدون حليب).
-- الأحجام: السعرات للحصة الوحدة. '*' يعني كل أحجام المنتج.
update public.products p
set calories = v.cal,
    allergens = case when p.allergens is null or p.allergens = '[]'::jsonb then v.alg::jsonb else p.allergens end
from (values
    ('شاهي أحمر', 'ورق صغير', 35, '[]'),
    ('شاهي أحمر', 'ورق كبير', 70, '[]'),
    ('شاهي أحمر', 'زجاج كبير', 60, '[]'),
    ('شاهي أحمر', 'براد صغير', 120, '[]'),
    ('شاهي أحمر', 'براد وسط', 180, '[]'),
    ('شاهي أحمر', 'براد كبير', 270, '[]'),
    ('شاهي عراقي', 'ورق صغير', 35, '[]'),
    ('شاهي عراقي', 'ورق كبير', 70, '[]'),
    ('شاهي عراقي', 'زجاج كبير', 60, '[]'),
    ('شاهي عراقي', 'براد صغير', 120, '[]'),
    ('شاهي عراقي', 'براد وسط', 180, '[]'),
    ('شاهي عراقي', 'براد كبير', 270, '[]'),
    ('شاهي أحمر مدخن', 'ورق صغير', 35, '[]'),
    ('شاهي أحمر مدخن', 'ورق كبير', 70, '[]'),
    ('شاهي أحمر مدخن', 'زجاج كبير', 60, '[]'),
    ('شاهي أحمر مدخن', 'براد صغير', 120, '[]'),
    ('شاهي أحمر مدخن', 'براد وسط', 180, '[]'),
    ('شاهي أحمر مدخن', 'براد كبير', 270, '[]'),
    ('شاهي أخضر', 'ورق صغير', 35, '[]'),
    ('شاهي أخضر', 'ورق كبير', 70, '[]'),
    ('شاهي أخضر', 'زجاج كبير', 60, '[]'),
    ('شاهي أخضر', 'براد صغير', 120, '[]'),
    ('شاهي أخضر', 'براد وسط', 180, '[]'),
    ('شاهي أخضر', 'براد كبير', 270, '[]'),
    ('نعناع طائفي', 'ورق صغير', 35, '[]'),
    ('نعناع طائفي', 'ورق كبير', 70, '[]'),
    ('نعناع طائفي', 'زجاج كبير', 60, '[]'),
    ('نعناع طائفي', 'براد صغير', 120, '[]'),
    ('نعناع طائفي', 'براد وسط', 180, '[]'),
    ('نعناع طائفي', 'براد كبير', 270, '[]'),
    ('شاهي مغربي', 'ورق صغير', 35, '[]'),
    ('شاهي مغربي', 'ورق كبير', 70, '[]'),
    ('شاهي مغربي', 'زجاج كبير', 60, '[]'),
    ('شاهي مغربي', 'براد صغير', 120, '[]'),
    ('شاهي مغربي', 'براد وسط', 180, '[]'),
    ('شاهي مغربي', 'صغير', 270, '[]'),
    ('شاهي كرك', 'ورق صغير', 75, '["milk"]'),
    ('شاهي كرك', 'ورق كبير', 150, '["milk"]'),
    ('شاهي كرك', 'زجاج كبير', 125, '["milk"]'),
    ('شاهي كرك', 'براد صغير', 250, '["milk"]'),
    ('شاهي كرك', 'براد وسط', 375, '["milk"]'),
    ('شاهي كرك', 'براد كبير', 560, '["milk"]'),
    ('خلطة مأنس', 'ورق صغير', 55, '[]'),
    ('خلطة مأنس', 'ورق كبير', 110, '[]'),
    ('خلطة مأنس', 'زجاج كبير', 95, '[]'),
    ('خلطة مأنس', 'براد صغير', 190, '[]'),
    ('خلطة مأنس', 'براد وسط', 285, '[]'),
    ('خلطة مأنس', 'براد كبير', 430, '[]'),
    ('القهوة السعودية', 'ورق صغير', 5, '[]'),
    ('القهوة السعودية', 'دلة صغيرة', 10, '[]'),
    ('القهوة السعودية', 'دلة كبيرة', 20, '[]'),
    ('قهوة تركي', '*', 15, '[]'),
    ('قهوة اليوم حار', '*', 5, '[]'),
    ('قهوة اليوم بارد', '*', 5, '[]'),
    ('v60 حار', '*', 5, '[]'),
    ('v60 بارد', '*', 5, '[]'),
    ('كركديه الفخم حار', '*', 80, '[]'),
    ('كركديه الفخم بارد', '*', 90, '[]'),
    ('باشن جولد', 'ورق صغير', 55, '[]'),
    ('باشن جولد', 'ورق كبير', 110, '[]'),
    ('باشن جولد', 'زجاج كبير', 95, '[]'),
    ('اعادة تعبئه', 'زجاج كبير', 60, '[]'),
    ('اعادة تعبئه', 'براد كبير', 270, '[]'),
    ('آيس تي', '*', 120, '[]'),
    ('موهيتو سفن', '*', 160, '[]'),
    ('موهيتو كودرد', '*', 190, '[]'),
    ('ماء', '*', 0, '[]'),
    ('كوكيز كلاسيك', '*', 350, '["gluten", "milk", "eggs", "soy"]'),
    ('كوكيز كيندر', '*', 420, '["gluten", "milk", "eggs", "soy", "nuts"]'),
    ('تشيز كيك شوكليت', '*', 420, '["gluten", "milk", "eggs", "soy"]'),
    ('تراميسو', '*', 380, '["gluten", "milk", "eggs", "soy"]'),
    ('بودينج', '*', 300, '["milk", "eggs", "gluten"]'),
    ('كرانشي', '*', 400, '["gluten", "milk", "soy", "nuts"]'),
    ('مكسرات ياباني', '*', 200, '["peanuts", "gluten", "soy"]'),
    ('مكسرات مدخن', '*', 240, '["nuts", "peanuts"]'),
    ('دوار الشمس', '*', 130, '[]'),
    ('فصفص', '*', 130, '[]'),
    ('شابورة', '*', 150, '["gluten"]'),
    ('كروسان', '*', 230, '["gluten", "milk", "eggs"]'),
    ('كيك دخن', '*', 250, '["gluten", "milk", "eggs"]')
) as v(name, size, cal, alg)
where p.name = v.name
  and (v.size = '*' or coalesce(p.size, '') = v.size)
  and not p.is_component
  and p.calories is null;

-- السطر أسفل المنيو: نستبدل سطر إعادة التعبئة القديم (ما نلمسه لو كنت غيّرته بنفسك)
update public.settings
set menu_note = 'مسببات الحساسية والسعرات الحرارية تقريبية'
where id = 1 and menu_note = 'إعادة تعبئة الشاهي: اللتر 15 ريال · الكاسة 3 ريال';


-- تحديث 10: خيارات الكوب (السكر والحبق/النعناع) حسب المنتج، مو لكل المنتجات
-- السكر: الشاهي وقهوة تركي بس (القهوة السعودية وقهوة اليوم والكركديه وآيس تي وباشن جولد بدون سكر). الحبق/النعناع: الشاهي الأحمر والأخضر بس.
-- ما يلمس إلا المنتجات اللي ما حدّدت لها الخيار بنفسك من صفحة المنتجات (الخانة فاضية).
-- آمن لو انشغّل أكثر من مرة. عدّل الأسماء تحت لو عندك أصناف ثانية.
update public.products
set ask_sugar = name in (
      'شاهي أحمر', 'شاهي عراقي', 'شاهي أخضر', 'نعناع طائفي', 'شاهي كرك', 'شاهي أحمر مدخن', 'شاهي مغربي', 'خلطة مأنس',
      'قهوة تركي'),
    ask_herbs = name in ('شاهي أحمر', 'شاهي عراقي', 'شاهي أخضر', 'شاهي أحمر مدخن', 'شاهي مغربي')
where ask_sugar is null and ask_herbs is null;

-- لازم يطلع صف لكل صنف وقيمة السكر/الحبق له
select name, bool_or(ask_sugar) as sugar, bool_or(ask_herbs) as herbs
from public.products where on_menu and not is_component group by name order by name;


-- 011: أمان وصلاحيات (آمن لإعادة التشغيل)
-- 1) الحساب اللي مو في جدول الموظفين ما عنده أي صلاحية (كان يعتبر «موظف»)
-- 2) ما ينلغى طلب مدفوع
-- 3) «تم الدفع» يعطي خطأ لو الطلب انلغى أو اندفع من جهاز ثاني
-- 4) القراءة بس لمن له دور؛ المبيعات للمدير والكاشير والموظف (مو المطبخ)
-- 5) حذف مبيعات اليوم بتوقيت الرياض (كان UTC)

create or replace function public.staff_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.staff where lower(email) = lower(auth.jwt() ->> 'email')), 'none')
$$;

-- منع إلغاء طلب مدفوع
create or replace function public.orders_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' and old.paid_at is not null then
    raise exception 'ما ينفع تلغي طلب مدفوع';
  end if;
  return new;
end $$;
drop trigger if exists orders_guard on public.orders;
create trigger orders_guard before update on public.orders for each row execute function public.orders_guard();

-- دفع الطلب: خطأ واضح بدل نجاح وهمي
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
  if not found then raise exception 'الطلب انلغى أو انسجل دفعه من قبل، حدّث الشاشة'; end if;
  select * into s from public.settings where id = 1;
  insert into public.sales (sale_date, product_id, product_name, qty, unit_price, unit_net, created_by)
  select (now() at time zone 'Asia/Riyadh')::date, i ->> 'id', trim((i ->> 'name') || ' ' || coalesce(i ->> 'size', '')),
    (i ->> 'qty')::numeric, (i ->> 'price')::numeric,
    case when s.vat_registered then round((i ->> 'price')::numeric / (1 + s.vat_rate / 100), 4) else (i ->> 'price')::numeric end,
    auth.jwt() ->> 'email'
  from jsonb_array_elements(o.items) i;
end $$;
revoke all on function public.pay_order(text) from public, anon, authenticated;
grant execute on function public.pay_order(text) to authenticated;

-- القراءة لمن له دور فقط
drop policy if exists "orders_read" on public.orders;
drop policy if exists "orders_update" on public.orders;
create policy "orders_read" on public.orders for select to authenticated using (public.staff_role() <> 'none');
create policy "orders_update" on public.orders for update to authenticated using (public.staff_role() <> 'none') with check (public.staff_role() <> 'none');

drop policy if exists "tables_read" on public.cafe_tables;
create policy "tables_read" on public.cafe_tables for select to authenticated using (public.staff_role() <> 'none');

do $$
declare t text;
begin
  foreach t in array array['products','settings'] loop
    execute format('drop policy if exists "read_all" on public.%I', t);
    execute format('create policy "read_all" on public.%I for select to authenticated using (public.staff_role() <> ''none'')', t);
  end loop;
end $$;

drop policy if exists "sales_read" on public.sales;
create policy "sales_read" on public.sales for select to authenticated using (public.staff_role() in ('admin', 'staff', 'cashier'));

drop policy if exists "sales_own_delete" on public.sales;
create policy "sales_own_delete" on public.sales for delete to authenticated
  using (public.is_admin() or (lower(created_by) = lower(auth.jwt() ->> 'email') and sale_date = (now() at time zone 'Asia/Riyadh')::date));


-- 012: التكاليف والأرباح للمدير فقط (آمن لإعادة التشغيل؛ شغّله بعد 011 وبعد أي تغيير في أعمدة products/settings/sales)
-- غير المدير يقرأ عن طريق عروض (_safe) فيها سعر الشراء وتكلفة المبيعات والإعدادات المالية فاضية.

-- يبني العرض من أعمدة الجدول الحالية، ويفرّغ الأعمدة الحساسة لغير المدير
create or replace function public._make_safe_view(p_table text, p_view text, p_mask text[], p_where text) returns void
language plpgsql as $$
declare cols text;
begin
  select string_agg(case when column_name = any(p_mask) then format('case when public.is_admin() then t.%1$I end as %1$I', column_name) else format('t.%I', column_name) end, ', ' order by ordinal_position)
    into cols from information_schema.columns where table_schema = 'public' and table_name = p_table;
  execute format('drop view if exists public.%I', p_view);
  execute format('create view public.%I as select %s from public.%I t where %s', p_view, cols, p_table, p_where);
  execute format('revoke all on public.%I from public, anon', p_view);
  execute format('grant select on public.%I to authenticated', p_view);
end $$;
revoke all on function public._make_safe_view(text, text, text[], text) from public, anon, authenticated;

select public._make_safe_view('products', 'products_safe', array['buy_price'], 'public.staff_role() <> ''none''');
select public._make_safe_view('settings', 'settings_safe', array['biz'], 'public.staff_role() <> ''none''');
select public._make_safe_view('sales', 'sales_safe', array['unit_cost'], 'public.staff_role() in (''admin'', ''staff'', ''cashier'')');

-- الجداول نفسها: المدير فقط (غير المدير يقرأ من العروض). الكاشير يقرأ مبيعاته هو عشان يحذف خطأه.
drop policy if exists "read_all" on public.products;
drop policy if exists "read_all" on public.settings;
drop policy if exists "sales_read" on public.sales;
drop policy if exists "sales_own_read" on public.sales;
create policy "sales_read" on public.sales for select to authenticated using (public.is_admin());
create policy "sales_own_read" on public.sales for select to authenticated using (lower(created_by) = lower(auth.jwt() ->> 'email'));
