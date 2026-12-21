-- Notes that only their author can see. Run this once in the Supabase SQL editor
-- (or with the Supabase CLI: supabase db push).

create table if not exists public.notes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

-- Without this line anyone with the public key could read and change every note.
alter table public.notes enable row level security;

create policy "Read own notes" on public.notes
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Add own notes" on public.notes
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Delete own notes" on public.notes
  for delete to authenticated
  using ((select auth.uid()) = user_id);
