-- Hunt Log database: one private key-value table per user, locked with row-level security.
create table if not exists public.docs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  path text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, path)
);
alter table public.docs enable row level security;
drop policy if exists "own rows: read" on public.docs;
drop policy if exists "own rows: insert" on public.docs;
drop policy if exists "own rows: update" on public.docs;
drop policy if exists "own rows: delete" on public.docs;
create policy "own rows: read"   on public.docs for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.docs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.docs for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.docs for delete to authenticated using ((select auth.uid()) = user_id);
create index if not exists docs_user_path_prefix on public.docs (user_id, path text_pattern_ops);
revoke all on public.docs from anon;
grant select, insert, update, delete on public.docs to authenticated;

-- Shared app settings readable by signed-in users only (keeps the Mapbox key out of the public code).
create table if not exists public.app_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_config enable row level security;
drop policy if exists "signed-in users read config" on public.app_config;
create policy "signed-in users read config" on public.app_config for select to authenticated using (true);
revoke all on public.app_config from anon;
grant select on public.app_config to authenticated;
-- Then: insert into public.app_config (key, value) values ('mapbox_token', 'pk.your-url-restricted-token');
