-- تحديث 6: التسعير الآمن (رسوم البطاقة والتوصيل، الاحتياطي، هدف الربح) والعروض الترويجية
alter table public.settings add column if not exists biz jsonb not null default '{}'::jsonb;
alter table public.products add column if not exists expected_units numeric; -- كم تبيع منه بالشهر (تقدير)

create table if not exists public.promos (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  type text not null default 'pct' check (type in ('pct','amt','bogo','b3p2','bundle','coupon')),
  value numeric not null default 0,          -- نسبة أو مبلغ أو سعر الباقة
  value_kind text default 'pct',             -- للكوبون: pct | amt
  items jsonb not null default '[]'::jsonb,  -- [{id, units, base, waste, qty}]
  units numeric default 0,                   -- للباقات: كم باقة متوقع
  base numeric default 0,                    -- للباقات: كم باقة تبيع عادةً بنفس المدة
  date_from date,
  date_to date,
  expense numeric not null default 0,        -- إعلان وعمولات خاصة بالعرض
  max_units numeric,                         -- سقف الكمية
  near_expiry boolean not null default false,
  restored boolean not null default false,   -- رجّعت الأسعار بعد الانتهاء
  notes text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.promos enable row level security;
drop policy if exists "admin_all" on public.promos;
create policy "admin_all" on public.promos for all to authenticated using (public.is_admin()) with check (public.is_admin());
notify pgrst, 'reload schema';

do $$
begin
  alter publication supabase_realtime add table public.promos;
exception when duplicate_object then null;
end $$;
