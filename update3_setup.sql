-- NativeCTO update 3: photos/videos, encrypted chat, coins. Run after social_setup.sql. Safe to run again.

-- ---------- Photo and video posts ----------
alter table public.posts add column if not exists media_url text;
alter table public.posts add column if not exists media_type text;
alter table public.posts drop constraint if exists posts_body_length;
alter table public.posts add constraint posts_body_length check (
  char_length(body) <= 500 and (repost_of is not null or media_url is not null or char_length(body) > 0)) not valid;
alter table public.posts drop constraint if exists posts_media_ok;
alter table public.posts add constraint posts_media_ok check (
  media_url is null or (media_url like 'https://%' and media_type in ('image','video'))) not valid;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 52428800, array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'])
on conflict (id) do nothing;
drop policy if exists "media_insert_own" on storage.objects;
drop policy if exists "media_select_own" on storage.objects;
drop policy if exists "media_delete_own" on storage.objects;
create policy "media_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- End-to-end encrypted chat ----------
create table if not exists public.chat_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_key jsonb not null
);
create table if not exists public.chat_private (
  user_id uuid primary key references auth.users(id) on delete cascade,
  salt text not null, iv text not null, wrapped text not null
);
create table if not exists public.dm (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  iv text not null,
  ciphertext text not null check (char_length(ciphertext) <= 8000),
  created_at timestamptz default now()
);
alter table public.chat_keys enable row level security;
alter table public.chat_private enable row level security;
alter table public.dm enable row level security;
drop policy if exists "chat_keys_read" on public.chat_keys;
drop policy if exists "chat_keys_own" on public.chat_keys;
drop policy if exists "chat_private_own" on public.chat_private;
drop policy if exists "dm_read" on public.dm;
drop policy if exists "dm_send" on public.dm;
create policy "chat_keys_read" on public.chat_keys for select to authenticated using (true);
create policy "chat_keys_own" on public.chat_keys for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "chat_private_own" on public.chat_private for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "dm_read" on public.dm for select to authenticated using (auth.uid() in (sender_id, recipient_id));
create policy "dm_send" on public.dm for insert to authenticated with check (auth.uid() = sender_id and sender_id <> recipient_id);
grant select, insert, update on public.chat_keys, public.chat_private to authenticated;
grant select, insert on public.dm to authenticated;

-- ---------- Practice coins ----------
create table if not exists public.holdings (
  user_id uuid not null references auth.users(id) on delete cascade,
  coin text not null check (coin in ('btc','eth','sol','bnb','doge')),
  amount numeric not null default 0 check (amount >= 0),
  primary key (user_id, coin)
);
create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  coin text not null, amount numeric not null,
  created_at timestamptz default now()
);
alter table public.holdings enable row level security;
alter table public.transfers enable row level security;
drop policy if exists "holdings_read_own" on public.holdings;
drop policy if exists "transfers_read_own" on public.transfers;
create policy "holdings_read_own" on public.holdings for select to authenticated using (auth.uid() = user_id);
create policy "transfers_read_own" on public.transfers for select to authenticated using (auth.uid() in (sender_id, recipient_id));
grant select on public.holdings, public.transfers to authenticated;

-- Balances can now only change through the functions below.
revoke insert, update, delete on public.wallets from anon, authenticated;
revoke insert, update, delete on public.holdings, public.transfers from anon, authenticated;

create or replace function public.ensure_wallet() returns public.wallets
language plpgsql security definer set search_path = public as $$
declare w wallets;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into wallets(user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select * into w from wallets where user_id = auth.uid();
  return w;
end $$;

create or replace function public.trade(p_coin text, p_side text, p_qty numeric, p_price numeric) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); qty numeric; cost numeric;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  -- 'NaN' and 'Infinity' are valid numerics, so bound both ends.
  if p_qty is null or p_price is null or not (p_qty > 0 and p_qty < 1e12 and p_price > 0 and p_price < 1e9) then raise exception 'Invalid amount'; end if;
  if p_coin not in ('ncto','btc','eth','sol','bnb','doge') or p_side not in ('buy','sell') then raise exception 'Unknown trade'; end if;
  qty := round(p_qty, 8); cost := round(qty * p_price, 8);
  if qty <= 0 or cost <= 0 then raise exception 'Amount too small'; end if;
  perform ensure_wallet();
  if p_side = 'buy' then
    update wallets set usdt = usdt - cost where user_id = uid and usdt >= cost;
    if not found then raise exception 'Not enough USDT'; end if;
    if p_coin = 'ncto' then
      update wallets set avg_entry = (ncto * avg_entry + cost) / (ncto + qty), ncto = ncto + qty,
        hold_start = coalesce(hold_start, (extract(epoch from now()) * 1000)::bigint) where user_id = uid;
    else
      insert into holdings values (uid, p_coin, qty) on conflict (user_id, coin) do update set amount = holdings.amount + excluded.amount;
    end if;
  else
    if p_coin = 'ncto' then
      update wallets set ncto = ncto - qty where user_id = uid and ncto >= qty;
      if not found then raise exception 'Not enough NCTO'; end if;
      update wallets set avg_entry = 0, hold_start = null where user_id = uid and ncto = 0;
    else
      update holdings set amount = amount - qty where user_id = uid and coin = p_coin and amount >= qty;
      if not found then raise exception 'Not enough of that coin'; end if;
    end if;
    update wallets set usdt = usdt + cost where user_id = uid;
  end if;
end $$;

create or replace function public.send_coin(p_email text, p_coin text, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); target uuid; amt numeric;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if p_amount is null or not (p_amount > 0 and p_amount < 1e12) then raise exception 'Invalid amount'; end if;
  if p_coin not in ('usdt','ncto','btc','eth','sol','bnb','doge') then raise exception 'Unknown coin'; end if;
  amt := round(p_amount, 8);
  if amt <= 0 then raise exception 'Amount too small'; end if;
  select id into target from auth.users where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null limit 1;
  if target is null then raise exception 'No user with that email'; end if;
  if target = uid then raise exception 'You cannot send to yourself'; end if;
  perform ensure_wallet();
  insert into wallets(user_id) values (target) on conflict (user_id) do nothing;
  if p_coin = 'usdt' then
    update wallets set usdt = usdt - amt where user_id = uid and usdt >= amt;
    if not found then raise exception 'Not enough USDT'; end if;
    update wallets set usdt = usdt + amt where user_id = target;
  elsif p_coin = 'ncto' then
    update wallets set ncto = ncto - amt where user_id = uid and ncto >= amt;
    if not found then raise exception 'Not enough NCTO'; end if;
    update wallets set avg_entry = 0, hold_start = null where user_id = uid and ncto = 0;
    update wallets set ncto = ncto + amt where user_id = target;
  else
    update holdings set amount = amount - amt where user_id = uid and coin = p_coin and amount >= amt;
    if not found then raise exception 'Not enough of that coin'; end if;
    insert into holdings values (target, p_coin, amt) on conflict (user_id, coin) do update set amount = holdings.amount + excluded.amount;
  end if;
  insert into transfers(sender_id, recipient_id, coin, amount) values (uid, target, p_coin, amt);
end $$;

revoke all on function public.ensure_wallet(), public.trade(text,text,numeric,numeric), public.send_coin(text,text,numeric) from public, anon;
grant execute on function public.ensure_wallet(), public.trade(text,text,numeric,numeric), public.send_coin(text,text,numeric) to authenticated;
