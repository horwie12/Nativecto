-- NativeCTO update 7: security hardening. Run after update6_setup.sql. Safe to run again.

-- 1. Pictures and videos must be files the author uploaded to this project (no outside tracking links).
alter table public.posts drop constraint if exists posts_media_own;
alter table public.posts add constraint posts_media_own check (media_url is null or
  starts_with(media_url, 'https://xdsdmbqkgbokjftqwive.supabase.co/storage/v1/object/public/media/' || author_id || '/')) not valid;
alter table public.stories drop constraint if exists stories_media_own;
alter table public.stories add constraint stories_media_own check (
  starts_with(media_url, 'https://xdsdmbqkgbokjftqwive.supabase.co/storage/v1/object/public/media/' || author_id || '/')) not valid;
alter table public.profiles drop constraint if exists profiles_images_own;
alter table public.profiles add constraint profiles_images_own check (
  (coalesce(avatar_url, '') = '' or starts_with(avatar_url, 'https://xdsdmbqkgbokjftqwive.supabase.co/storage/v1/object/public/avatars/' || id || '/')) and
  (coalesce(banner_url, '') = '' or starts_with(banner_url, 'https://xdsdmbqkgbokjftqwive.supabase.co/storage/v1/object/public/avatars/' || id || '/'))) not valid;
alter table public.profiles drop constraint if exists profiles_sizes;
alter table public.profiles add constraint profiles_sizes check (
  char_length(coalesce(display_name, '')) <= 40 and char_length(coalesce(bio, '')) <= 160
  and coalesce(handle, 'abc') ~ '^[a-z0-9_]{3,20}$' and pg_column_size(coalesce(links, '{}'::jsonb)) < 3000) not valid;

-- 2. The server sets the time, and limits how fast one account can post or message.
create or replace function public.guard_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; uid uuid; most int := tg_argv[1]::int;
begin
  new.created_at := now();
  uid := (to_jsonb(new) ->> tg_argv[0])::uuid;
  execute format('select count(*) from public.%I where %I = $1 and created_at > now() - $2::interval', tg_table_name, tg_argv[0])
    into n using uid, tg_argv[2];
  if n >= most then raise exception 'Too fast. Please wait a little and try again.'; end if;
  return new;
end $$;
revoke all on function public.guard_insert() from public, anon, authenticated;
drop trigger if exists guard_posts on public.posts;
create trigger guard_posts before insert on public.posts for each row execute function public.guard_insert('author_id', '30', '10 minutes');
drop trigger if exists guard_comments on public.comments;
create trigger guard_comments before insert on public.comments for each row execute function public.guard_insert('author_id', '60', '10 minutes');
drop trigger if exists guard_dm on public.dm;
create trigger guard_dm before insert on public.dm for each row execute function public.guard_insert('sender_id', '60', '1 minute');
drop trigger if exists guard_stories on public.stories;
create trigger guard_stories before insert on public.stories for each row execute function public.guard_insert('author_id', '40', '1 hour');

-- 3. Sending coins: at most 20 tries an hour, so nobody can fish for who has an account.
create table if not exists public.send_attempts (user_id uuid not null, at timestamptz not null default now());
alter table public.send_attempts enable row level security;
revoke all on public.send_attempts from anon, authenticated;

create or replace function public.send_coins(p_email text, p_coin text, p_amount numeric) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); target uuid; amt numeric;
begin
  if uid is null then return 'Sign in first'; end if;
  if p_amount is null or not (p_amount > 0 and p_amount < 1e12) then return 'Invalid amount'; end if;
  if p_coin is null or p_coin not in ('usdt','ncto','btc','eth','sol','bnb','doge') then return 'Unknown coin'; end if;
  amt := round(p_amount, 8);
  if amt <= 0 then return 'Amount too small'; end if;
  -- One at a time per sender, so parallel requests cannot slip past the limit.
  perform pg_advisory_xact_lock(hashtext(uid::text));
  if (select count(*) from send_attempts where user_id = uid and at > now() - interval '1 hour') >= 20 then
    return 'Too many tries. Please wait an hour.';
  end if;
  -- Failures below are returned, not raised, so that the try is still counted.
  insert into send_attempts(user_id) values (uid);
  select id into target from auth.users where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null limit 1;
  if target is null then return 'No user with that email'; end if;
  if target = uid then return 'You cannot send to yourself'; end if;
  perform ensure_wallet();
  insert into wallets(user_id) values (target) on conflict (user_id) do nothing;
  if p_coin = 'usdt' then
    update wallets set usdt = usdt - amt where user_id = uid and usdt >= amt;
    if not found then return 'Not enough USDT'; end if;
    update wallets set usdt = usdt + amt where user_id = target;
  elsif p_coin = 'ncto' then
    update wallets set ncto = ncto - amt where user_id = uid and ncto >= amt;
    if not found then return 'Not enough NCTO'; end if;
    update wallets set avg_entry = 0, hold_start = null where user_id = uid and ncto = 0;
    update wallets set ncto = ncto + amt where user_id = target;
  else
    update holdings set amount = amount - amt where user_id = uid and coin = p_coin and amount >= amt;
    if not found then return 'Not enough of that coin'; end if;
    insert into holdings values (target, p_coin, amt) on conflict (user_id, coin) do update set amount = holdings.amount + excluded.amount;
  end if;
  insert into transfers(sender_id, recipient_id, coin, amount) values (uid, target, p_coin, amt);
  return 'ok';
end $$;
revoke all on function public.send_coins(text, text, numeric) from public, anon;
grant execute on function public.send_coins(text, text, numeric) to authenticated;
drop function if exists public.send_coin(text, text, numeric);

-- 4. The old unused chat table: closed completely.
do $$ begin
  if to_regclass('public.messages') is not null then
    alter table public.messages enable row level security;
    revoke all on public.messages from anon, authenticated;
  end if;
end $$;

-- Check: this should return NO rows. Any table listed here is unprotected.
select tablename as unprotected_table from pg_tables where schemaname = 'public' and not rowsecurity;
