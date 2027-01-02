-- NativeCTO update 6: verification badges. Run after update5_setup.sql. Safe to run again.
-- None of these tables can be written to for your own badge: only the functions and the owner can.
create table if not exists public.admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table if not exists public.verified (
  user_id uuid primary key references auth.users(id) on delete cascade,
  since timestamptz not null default now()
);
create table if not exists public.verify_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 80),
  social_link text not null check (social_link like 'https://%' and char_length(social_link) <= 200),
  payment_ref text not null check (char_length(payment_ref) between 3 and 100),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
create table if not exists public.verify_settings (
  id int primary key default 1 check (id = 1),
  price text not null default '',
  pay_url text not null default '' check (pay_url = '' or pay_url like 'https://%')
);
insert into public.verify_settings(id) values (1) on conflict do nothing;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

alter table public.admins enable row level security;
alter table public.verified enable row level security;
alter table public.verify_requests enable row level security;
alter table public.verify_settings enable row level security;
revoke all on public.admins, public.verified, public.verify_requests, public.verify_settings from anon, authenticated;
grant select on public.verified to anon, authenticated;
grant select, insert, update on public.verify_requests to authenticated;
grant select, update on public.verify_settings to authenticated;

drop policy if exists "verified_read" on public.verified;
drop policy if exists "requests_read" on public.verify_requests;
drop policy if exists "requests_insert" on public.verify_requests;
drop policy if exists "requests_resend" on public.verify_requests;
drop policy if exists "settings_read" on public.verify_settings;
drop policy if exists "settings_admin" on public.verify_settings;
create policy "verified_read" on public.verified for select using (true);
create policy "requests_read" on public.verify_requests for select to authenticated using (auth.uid() = user_id or public.is_admin());
create policy "requests_insert" on public.verify_requests for insert to authenticated with check (auth.uid() = user_id and status = 'pending');
create policy "requests_resend" on public.verify_requests for update to authenticated
  using (auth.uid() = user_id and status <> 'approved') with check (auth.uid() = user_id and status = 'pending');
create policy "settings_read" on public.verify_settings for select to authenticated using (true);
create policy "settings_admin" on public.verify_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.review_verification(p_user uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only the owner can do this'; end if;
  update verify_requests set status = case when p_approve then 'approved' else 'rejected' end where user_id = p_user;
  if p_approve then insert into verified(user_id) values (p_user) on conflict do nothing;
  else delete from verified where user_id = p_user; end if;
end $$;
revoke all on function public.review_verification(uuid, boolean) from public, anon;
grant execute on function public.review_verification(uuid, boolean), public.is_admin() to authenticated;

-- A badge proves who someone is, so changing the name or handle removes it (not for the owner).
create or replace function public.drop_badge_on_rename() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.handle is distinct from old.handle or new.display_name is distinct from old.display_name)
     and not exists (select 1 from admins where user_id = new.id) then
    delete from verified where user_id = new.id;
    update verify_requests set status = 'rejected' where user_id = new.id and status = 'approved';
  end if;
  return new;
end $$;
drop trigger if exists profiles_rename_badge on public.profiles;
create trigger profiles_rename_badge after update on public.profiles for each row execute function public.drop_badge_on_rename();

-- The owner account: @horwie. Runs only while there is no owner yet.
insert into public.admins(user_id)
  select id from public.profiles where lower(handle) = 'horwie' and not exists (select 1 from public.admins);
insert into public.verified(user_id) select user_id from public.admins on conflict do nothing;

-- Check this result: it should show your account.
select p.handle as verified_owner, u.email from public.admins a
  join public.profiles p on p.id = a.user_id join auth.users u on u.id = a.user_id;
