create table if not exists public.user_account_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_account_data enable row level security;

drop policy if exists "Users can read own account data" on public.user_account_data;
create policy "Users can read own account data"
  on public.user_account_data
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own account data" on public.user_account_data;
create policy "Users can insert own account data"
  on public.user_account_data
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own account data" on public.user_account_data;
create policy "Users can update own account data"
  on public.user_account_data
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.user_account_data to authenticated;
grant all on public.user_account_data to service_role;
