-- NativeCTO update 5: stories and social links. Run after update4_setup.sql. Safe to run again.
alter table public.profiles add column if not exists links jsonb default '{}'::jsonb;

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  media_url text not null check (media_url like 'https://%'),
  media_type text not null check (media_type in ('image','video')),
  created_at timestamptz not null default now()
);
alter table public.stories enable row level security;
drop policy if exists "stories_read" on public.stories;
drop policy if exists "stories_insert_own" on public.stories;
drop policy if exists "stories_delete_own" on public.stories;
-- Stories disappear from view after 24 hours.
create policy "stories_read" on public.stories for select using (created_at > now() - interval '24 hours' or auth.uid() = author_id);
create policy "stories_insert_own" on public.stories for insert to authenticated
  with check (auth.uid() = author_id and created_at <= now() + interval '1 minute');
create policy "stories_delete_own" on public.stories for delete to authenticated using (auth.uid() = author_id);
grant select on public.stories to anon, authenticated;
grant insert, delete on public.stories to authenticated;
