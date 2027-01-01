-- NativeCTO update 4: status, banner, themes, seen, typing. Run after update3_setup.sql. Safe to run again.
alter table public.profiles add column if not exists banner_url text default '';
alter table public.profiles add column if not exists theme text default 'ocean';
alter table public.profiles add column if not exists status_text text default '';
alter table public.profiles add column if not exists status_at timestamptz;
alter table public.profiles drop constraint if exists profiles_status_length;
alter table public.profiles add constraint profiles_status_length check (char_length(status_text) <= 60) not valid;

-- Seen receipts. Messages sent before this update are marked as already seen.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'dm' and column_name = 'read_at') then
    alter table public.dm add column read_at timestamptz;
    update public.dm set read_at = now();
  end if;
end $$;
revoke update on public.dm from anon, authenticated;
drop policy if exists "dm_send" on public.dm;
create policy "dm_send" on public.dm for insert to authenticated
  with check (auth.uid() = sender_id and sender_id <> recipient_id and read_at is null);

create or replace function public.mark_read(p_sender uuid) returns void
language sql security definer set search_path = public as $$
  update dm set read_at = now() where recipient_id = auth.uid() and sender_id = p_sender and read_at is null;
$$;

-- "typing…": reachable only through the two functions below.
create table if not exists public.typing (
  user_id uuid not null references auth.users(id) on delete cascade,
  peer_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null,
  primary key (user_id, peer_id)
);
alter table public.typing enable row level security;
revoke all on public.typing from anon, authenticated;
create or replace function public.set_typing(p_peer uuid, p_on boolean) returns void
language sql security definer set search_path = public as $$
  insert into typing select auth.uid(), p_peer, case when p_on then now() else 'epoch'::timestamptz end where auth.uid() is not null
  on conflict (user_id, peer_id) do update set at = excluded.at;
$$;
create or replace function public.peer_typing(p_peer uuid) returns boolean
language sql security definer set search_path = public as $$
  select exists (select 1 from typing where user_id = p_peer and peer_id = auth.uid() and at > now() - interval '5 seconds');
$$;
revoke all on function public.mark_read(uuid), public.set_typing(uuid, boolean), public.peer_typing(uuid) from public, anon;
grant execute on function public.mark_read(uuid), public.set_typing(uuid, boolean), public.peer_typing(uuid) to authenticated;

-- One design per conversation, shared by both people.
create table if not exists public.chat_themes (
  a uuid not null references auth.users(id) on delete cascade,
  b uuid not null references auth.users(id) on delete cascade,
  theme text not null,
  primary key (a, b), check (a < b)
);
alter table public.chat_themes enable row level security;
drop policy if exists "chat_themes_members" on public.chat_themes;
create policy "chat_themes_members" on public.chat_themes for all to authenticated
  using (auth.uid() in (a, b)) with check (auth.uid() in (a, b));
grant select, insert, update on public.chat_themes to authenticated;
