-- NativeCTO social setup. Safe to run more than once.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text, display_name text, handle text, wallet_address text,
  seed_backed_up boolean default false, updated_at timestamptz default now()
);
alter table public.profiles add column if not exists bio text default '';
alter table public.profiles add column if not exists avatar_url text default '';
create unique index if not exists profiles_handle_unique on public.profiles (lower(handle));

-- Coins are private: only the owner can read or change them.
create table if not exists public.wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  usdt numeric not null default 10000, ncto numeric not null default 0,
  avg_entry numeric not null default 0, hold_start bigint,
  updated_at timestamptz default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null, likes integer not null default 0,
  created_at timestamptz default now()
);
alter table public.posts add column if not exists repost_of uuid references public.posts(id) on delete cascade;
create unique index if not exists posts_one_reshare on public.posts (author_id, repost_of) where repost_of is not null;
alter table public.posts drop constraint if exists posts_body_length;
alter table public.posts add constraint posts_body_length check (char_length(body) <= 500 and (repost_of is not null or char_length(body) > 0)) not valid;

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (post_id, user_id)
);
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz default now()
);
create table if not exists public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  following_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (follower_id, following_id)
);

alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.comments enable row level security;
alter table public.follows enable row level security;

drop policy if exists "profiles_read" on public.profiles;
drop policy if exists "profiles_write_own" on public.profiles;
create policy "profiles_read" on public.profiles for select using (true);
create policy "profiles_write_own" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "wallets_own" on public.wallets;
create policy "wallets_own" on public.wallets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "posts_read" on public.posts;
drop policy if exists "posts_insert_own" on public.posts;
drop policy if exists "posts_delete_own" on public.posts;
create policy "posts_read" on public.posts for select using (true);
create policy "posts_insert_own" on public.posts for insert with check (auth.uid() = author_id);
create policy "posts_delete_own" on public.posts for delete using (auth.uid() = author_id);

drop policy if exists "likes_read" on public.post_likes;
drop policy if exists "likes_own" on public.post_likes;
create policy "likes_read" on public.post_likes for select using (true);
create policy "likes_own" on public.post_likes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "comments_read" on public.comments;
drop policy if exists "comments_insert_own" on public.comments;
drop policy if exists "comments_delete_own" on public.comments;
create policy "comments_read" on public.comments for select using (true);
create policy "comments_insert_own" on public.comments for insert with check (auth.uid() = author_id);
create policy "comments_delete_own" on public.comments for delete using (auth.uid() = author_id);

drop policy if exists "follows_read" on public.follows;
drop policy if exists "follows_own" on public.follows;
create policy "follows_read" on public.follows for select using (true);
create policy "follows_own" on public.follows for all using (auth.uid() = follower_id) with check (auth.uid() = follower_id and follower_id <> following_id);

grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.posts, public.post_likes, public.comments, public.follows to anon, authenticated;
grant insert, update, delete on public.profiles, public.posts, public.post_likes, public.comments, public.follows to authenticated;
grant select, insert, update on public.wallets to authenticated;

-- Profile pictures: anyone can view, you can only upload into your own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists "avatars_insert_own" on storage.objects;
create policy "avatars_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Private messages: only the sender and recipient can read them.
do $$ begin
  if to_regclass('public.messages') is not null then
    drop policy if exists "messages_auth_rw" on public.messages;
    drop policy if exists "messages_read" on public.messages;
    drop policy if exists "messages_send_own" on public.messages;
    create policy "messages_read" on public.messages for select to authenticated using (thread_id = 'global' or thread_id = auth.uid()::text or sender_id = auth.uid());
    create policy "messages_send_own" on public.messages for insert to authenticated with check (auth.uid() = sender_id);
  end if;
end $$;
