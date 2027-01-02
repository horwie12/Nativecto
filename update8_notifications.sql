-- $Native update 8: notifications. Run after update7_security.sql. Safe to run again.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('like','comment','message','story')),
  post_id uuid references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_user on public.notifications (user_id, created_at desc);
-- Unliking and liking again does not notify twice.
create unique index if not exists notifications_one_like on public.notifications (user_id, actor_id, post_id) where kind = 'like';
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
drop policy if exists "notifications_read_own" on public.notifications;
drop policy if exists "notifications_mark_own" on public.notifications;
create policy "notifications_read_own" on public.notifications for select to authenticated using (auth.uid() = user_id);
create policy "notifications_mark_own" on public.notifications for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Only these triggers create notifications. A problem here never blocks the like or message itself.
create or replace function public.notify_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_table_name = 'post_likes' then
      insert into notifications(user_id, actor_id, kind, post_id)
        select author_id, new.user_id, 'like', id from posts where id = new.post_id and author_id <> new.user_id
        on conflict do nothing;
    elsif tg_table_name = 'comments' then
      insert into notifications(user_id, actor_id, kind, post_id)
        select author_id, new.author_id, 'comment', id from posts where id = new.post_id and author_id <> new.author_id;
    elsif tg_table_name = 'dm' then
      insert into notifications(user_id, actor_id, kind) values (new.recipient_id, new.sender_id, 'message');
    elsif tg_table_name = 'stories' then
      -- Several pictures added together count as one notification.
      insert into notifications(user_id, actor_id, kind)
        select f.follower_id, new.author_id, 'story' from follows f
        where f.following_id = new.author_id and not exists (
          select 1 from notifications n where n.user_id = f.follower_id and n.actor_id = new.author_id
            and n.kind = 'story' and n.created_at > now() - interval '10 minutes');
    end if;
  exception when others then raise warning 'notification skipped: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.notify_event() from public, anon, authenticated;
drop trigger if exists notify_like on public.post_likes;
create trigger notify_like after insert on public.post_likes for each row execute function public.notify_event();
drop trigger if exists notify_comment on public.comments;
create trigger notify_comment after insert on public.comments for each row execute function public.notify_event();
drop trigger if exists notify_dm on public.dm;
create trigger notify_dm after insert on public.dm for each row execute function public.notify_event();
drop trigger if exists notify_story on public.stories;
create trigger notify_story after insert on public.stories for each row execute function public.notify_event();

-- Devices that asked for notifications. Only real Apple, Google, Mozilla and Microsoft push services are accepted.
create table if not exists public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) <= 1000 and endpoint ~
    '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into push_subscriptions(endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  -- Keep the ten newest devices.
  delete from push_subscriptions where user_id = auth.uid() and endpoint not in (
    select endpoint from push_subscriptions where user_id = auth.uid() order by created_at desc limit 10);
end $$;
revoke all on function public.save_push(text, text, text) from public, anon;
grant execute on function public.save_push(text, text, text) to authenticated;

-- Keys for the "push" Edge Function. Nobody using the website can read this table.
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  public_key text, private_jwk jsonb,
  hook_secret text not null default (gen_random_uuid()::text || gen_random_uuid()::text)
);
insert into public.push_config(id) values (1) on conflict do nothing;
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;

grant select, update on public.push_config to service_role;
grant select, delete on public.push_subscriptions to service_role;
grant select on public.notifications, public.profiles to service_role;

-- Tell the Edge Function about each new notification.
create extension if not exists pg_net;
create or replace function public.send_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if exists (select 1 from push_subscriptions where user_id = new.user_id) then
      perform net.http_post(
        url := 'https://xdsdmbqkgbokjftqwive.supabase.co/functions/v1/push',
        body := jsonb_build_object('id', new.id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', (select hook_secret from push_config where id = 1)));
    end if;
  exception when others then raise warning 'push skipped: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.send_push() from public, anon, authenticated;
drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications for each row execute function public.send_push();

-- Check: this should return NO rows. Any table listed here is unprotected.
select tablename as unprotected_table from pg_tables where schemaname = 'public' and not rowsecurity;
