-- =====================================================================
--  Dhivehi Vaahaka - Supabase setup for Account & sync
--  Paste into Supabase > SQL Editor > New query > Run. Safe to run again on an empty project.
--  Each account's rows are keyed by (user_id, id) and private to it (row-level security).
-- =====================================================================

create table if not exists public.stories (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id          text not null,
  title       text not null default '',
  pages       int  not null default 1,
  size        bigint not null default 0,          -- PDF size in bytes
  added_at    timestamptz not null default now(),
  last_page   int  not null default 1,            -- where the reader stopped
  last_opened timestamptz,
  dir         text check (dir in ('rtl','ltr')), -- page turning: rtl = Dhivehi, ltr = English
  updated_at  timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.stories add column if not exists category text check (category is null or char_length(category) between 1 and 40); -- e.g. Basthoora

create table if not exists public.story_bookmarks (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  story_id   text not null,
  page       int  not null,
  note       text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, story_id) references public.stories(user_id, id) on delete cascade
);

-- The log keeps the title so entries still make sense after a story is deleted (no foreign key on purpose).
create table if not exists public.story_log (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id           text not null,
  story_id     text not null,
  title        text not null default '',
  started_at   timestamptz not null,
  ended_at     timestamptz not null,
  from_page    int not null default 1,
  to_page      int not null default 1,
  pages_viewed int not null default 1,
  primary key (user_id, id)
);
create index if not exists story_log_user_idx on public.story_log(user_id, started_at desc);

grant usage on schema public to authenticated;
revoke all on public.stories, public.story_bookmarks, public.story_log from anon;
grant select, insert, update, delete on public.stories, public.story_bookmarks, public.story_log to authenticated;

alter table public.stories         enable row level security;
alter table public.story_bookmarks enable row level security;
alter table public.story_log       enable row level security;
drop policy if exists "own stories" on public.stories;
create policy "own stories" on public.stories for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own bookmarks" on public.story_bookmarks;
create policy "own bookmarks" on public.story_bookmarks for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "own log" on public.story_log;
create policy "own log" on public.story_log for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Files: private bucket, each account's files under "<user id>/"
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('stories', 'stories', false, array['application/pdf', 'image/jpeg'])
on conflict (id) do nothing;
-- Recorded readings (one audio file per page, "<story>.a<page>.<ext>") and their list ("<story>.audio.json").
update storage.buckets set allowed_mime_types = array['application/pdf', 'image/jpeg', 'audio/webm', 'audio/mp4', 'audio/ogg', 'application/json']
where id = 'stories';
drop policy if exists "stories files read" on storage.objects;
create policy "stories files read" on storage.objects for select to authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "stories files add" on storage.objects;
create policy "stories files add" on storage.objects for insert to authenticated
  with check (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "stories files change" on storage.objects;
create policy "stories files change" on storage.objects for update to authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "stories files delete" on storage.objects;
create policy "stories files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------- Readers: other accounts the owner lets read their library (read-only) ----------
create table if not exists public.library_readers (
  owner_id     uuid not null references auth.users(id) on delete cascade,
  reader_id    uuid not null references auth.users(id) on delete cascade,
  reader_email text not null,
  owner_email  text not null,
  added_at     timestamptz not null default now(),
  primary key (owner_id, reader_id)
);
create index if not exists library_readers_reader_idx on public.library_readers(reader_id);
alter table public.library_readers enable row level security;
revoke all on public.library_readers from anon;
grant select, delete on public.library_readers to authenticated;
drop policy if exists "see own sharing" on public.library_readers;
create policy "see own sharing" on public.library_readers for select to authenticated
  using ((select auth.uid()) = owner_id or (select auth.uid()) = reader_id);
drop policy if exists "owner removes readers" on public.library_readers;
create policy "owner removes readers" on public.library_readers for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- The owner adds a reader by email (the reader must already have an account). It runs with elevated
-- rights only to look the email up, and always shares the caller's own library.
create or replace function public.add_reader(reader_email text)
returns json language plpgsql security definer set search_path = '' as $$
declare rid uuid; oemail text; e text := lower(trim(reader_email));
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  if exists (select 1 from public.library_readers where reader_id = auth.uid()) then raise exception 'readers cannot share'; end if;
  select id into rid from auth.users where lower(email) = e;
  if rid is null then raise exception 'no account with that email'; end if;
  if rid = auth.uid() then raise exception 'that is your own email'; end if;
  if exists (select 1 from public.stories where user_id = rid) then raise exception 'that account has its own library'; end if;
  select email into oemail from auth.users where id = auth.uid();
  insert into public.library_readers (owner_id, reader_id, reader_email, owner_email)
  values (auth.uid(), rid, e, lower(oemail)) on conflict do nothing;
  return json_build_object('email', e);
end $$;
revoke execute on function public.add_reader(text) from public, anon;
grant execute on function public.add_reader(text) to authenticated;

-- Readers may read (never change) the stories and files of the libraries shared with them.
drop policy if exists "shared stories read" on public.stories;
create policy "shared stories read" on public.stories for select to authenticated
  using (user_id in (select owner_id from public.library_readers where reader_id = (select auth.uid())));
drop policy if exists "shared story files read" on storage.objects;
create policy "shared story files read" on storage.objects for select to authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] in (select owner_id::text from public.library_readers where reader_id = (select auth.uid())));

-- Digu online friend tables (used only by the "digu" edge function with the service key; no policies on purpose)
create table if not exists public.digu_tables (
  code text primary key check (code ~ '^[0-9]{6}$'),
  v integer not null default 0,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists digu_tables_updated_idx on public.digu_tables (updated_at);
alter table public.digu_tables enable row level security;
revoke all on public.digu_tables from anon, authenticated;

-- Shai Digu friends: guest profiles (name + friend code; only a SHA-256 of the phone's key is stored),
-- friend links and table invites. Locked like digu_tables: only the digu edge function reads or writes them.
create table if not exists public.digu_players (
  id uuid primary key,
  h text not null,
  name text not null,
  tag text not null unique,
  seen timestamptz not null default now(),
  stats jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.digu_friends (
  a uuid not null references public.digu_players(id) on delete cascade,
  b uuid not null references public.digu_players(id) on delete cascade,
  status text not null check (status in ('pending','accepted')),
  by_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index if not exists digu_friends_b_idx on public.digu_friends (b);
create table if not exists public.digu_invites (
  id uuid primary key,
  to_id uuid not null references public.digu_players(id) on delete cascade,
  from_id uuid not null references public.digu_players(id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now()
);
create index if not exists digu_invites_to_idx on public.digu_invites (to_id);
alter table public.digu_players enable row level security;
alter table public.digu_friends enable row level security;
alter table public.digu_invites enable row level security;
revoke all on public.digu_players, public.digu_friends, public.digu_invites from anon, authenticated;

-- Public library (1.96): the library owner's stories and files are open to everyone, read only, with or without a login.
drop policy if exists "public library read" on public.stories;
create policy "public library read" on public.stories for select to anon, authenticated
  using (user_id = '1710f1ec-9b66-461b-9ad5-efc45b4aab1c'::uuid);
grant select on public.stories to anon;
drop policy if exists "public library files read" on storage.objects;
create policy "public library files read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = '1710f1ec-9b66-461b-9ad5-efc45b4aab1c');

-- Dhivehi titles (1.98): titles are shown in Thaana; the earlier English-letter title is kept for searching.
alter table public.stories add column if not exists title_en text;
