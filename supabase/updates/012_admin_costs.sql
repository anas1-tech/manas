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
