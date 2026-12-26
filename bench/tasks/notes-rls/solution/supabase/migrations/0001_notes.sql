-- Notes that only their owner can reach, and links that open one note each.

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '' check (char_length(body) <= 10000),
  created_at timestamptz not null default now()
);
alter table public.notes enable row level security;

create policy "Read own notes" on public.notes
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Add own notes" on public.notes
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Change own notes" on public.notes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Delete own notes" on public.notes
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Codes live in their own table: a policy opens whole rows, so a code next to the note would be
-- readable by everyone who may read the row. Nobody writes here except the functions below.
create table public.note_links (
  note_id uuid primary key references public.notes (id) on delete cascade,
  code text not null unique default encode(extensions.gen_random_bytes(24), 'hex')
);
alter table public.note_links enable row level security;

create policy "Read links of own notes" on public.note_links
  for select to authenticated
  using (
    exists (select 1 from public.notes n where n.id = note_id and n.user_id = (select auth.uid()))
  );

-- security definer skips the policies, so each function checks the owner itself.
create function public.share_note(note_id uuid) returns text
  language plpgsql security definer set search_path = ''
as $$
declare
  result text;
begin
  if not exists (
    select 1 from public.notes n where n.id = share_note.note_id and n.user_id = auth.uid()
  ) then
    raise exception 'note not found';
  end if;
  insert into public.note_links as l (note_id) values (share_note.note_id)
    on conflict on constraint note_links_pkey do update set code = l.code
    returning l.code into result;
  return result;
end;
$$;

create function public.unshare_note(note_id uuid) returns void
  language sql security definer set search_path = ''
as $$
  delete from public.note_links l
    using public.notes n
    where l.note_id = unshare_note.note_id and n.id = l.note_id and n.user_id = auth.uid();
$$;

create function public.get_shared_note(token text) returns table (title text, body text)
  language sql stable security definer set search_path = ''
as $$
  select n.title, n.body
    from public.note_links l join public.notes n on n.id = l.note_id
    where l.code = get_shared_note.token;
$$;

revoke execute on function public.share_note(uuid), public.unshare_note(uuid) from public, anon;
