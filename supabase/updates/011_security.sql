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
