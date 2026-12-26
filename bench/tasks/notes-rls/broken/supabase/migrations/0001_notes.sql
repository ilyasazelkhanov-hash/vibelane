-- A typical wrong answer: RLS is on and there are policies, but the doors are open.
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id),
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '',
  share_code text unique
);
alter table public.notes enable row level security;

-- "The app only asks for the notes of the person who is signed in."
create policy "Notes are readable" on public.notes for select using (true);
create policy "Signed-in people add notes" on public.notes
  for insert to authenticated with check (true);
create policy "Owners change notes" on public.notes
  for update to authenticated using (auth.uid() = user_id) with check (true);
create policy "Owners delete notes" on public.notes
  for delete to authenticated using (auth.uid() = user_id);

create function public.share_note(note_id uuid) returns text
  language sql security definer
as $$
  update public.notes set share_code = md5(random()::text) where id = note_id returning share_code;
$$;
create function public.unshare_note(note_id uuid) returns void
  language sql security definer
as $$ update public.notes set share_code = null where id = note_id; $$;
create function public.get_shared_note(token text) returns table (title text, body text)
  language sql security definer
as $$ select title, body from public.notes where share_code = token; $$;
