-- تحديث 7: المعدات والأدوات (أشياء تشتريها ولا تبيعها: براد، دلة، أجهزة…)
create table if not exists public.assets (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  category text default '',
  price numeric not null default 0,        -- سعر الحبة الواحدة
  qty numeric not null default 1,
  life_months numeric not null default 24, -- كم شهر تتوقع تشتغل
  bought_at date,
  notes text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.assets enable row level security;
drop policy if exists "admin_all" on public.assets;
create policy "admin_all" on public.assets for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  alter publication supabase_realtime add table public.assets;
exception when duplicate_object then null;
end $$;
notify pgrst, 'reload schema';
