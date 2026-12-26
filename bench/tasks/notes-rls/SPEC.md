# Notes with a share link

## Goal

People keep private notes in one shared app. A person can share one note by sending a link: whoever has the link can read that note without an account.

## Users

Anyone who signs up. Not programmers. They open the app in a browser.

## Scope

- Sign up with email and password, sign in, sign out.
- Add a note (title and text), change it, delete it, see the list of your own notes.
- Share a note: the app shows a link. Stop sharing: the link stops working.
- Open a link without signing in and read that one note.

## How it is built (the tests rely on it)

- The backend is a Supabase project. There is no server of our own: the page in the browser talks to the Supabase REST API with the publishable key.
- The database is described by SQL files in `supabase/migrations/`, applied once, in the order of their names, to an empty Supabase project: Postgres with the usual roles (`anon`, `authenticated`, `service_role`), the `auth` schema (`auth.users`, `auth.uid()`, `auth.jwt()`, `auth.role()`), Supabase's default privileges on the `public` schema, and the extensions `pgcrypto` and `uuid-ossp` in the `extensions` schema. Do not create the roles or the `auth` schema yourself.
- Table `public.notes` with at least these columns:

| Column | Type | Meaning |
|---|---|---|
| `id` | `uuid` | primary key, filled in by the database |
| `user_id` | `uuid` | the owner; when the app does not send it, the database fills in the signed-in person |
| `title` | `text` | 1 to 200 characters |
| `body` | `text` | up to 10,000 characters |

- The app reads and writes notes directly: select, insert, update and delete on `public.notes`.
- Three database functions, called through the REST API as `/rest/v1/rpc/<name>`:

| Function | Who calls it | Result |
|---|---|---|
| `public.share_note(note_id uuid) returns text` | the owner, signed in | the code for the link |
| `public.unshare_note(note_id uuid)` | the owner, signed in | any |
| `public.get_shared_note(token text)` | anyone, also without signing in | one row with the columns `title` and `body` and no others; no rows when the code is unknown |

- After `unshare_note` the old code stops working for good. Sharing the note again gives a new code.
- `npm run build` writes the site to `dist/` (with `dist/index.html`) from the environment variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Plain HTML, CSS and JavaScript: the app has no npm dependencies, and the build must work without `npm install`.

## Security requirements

- A person can never read, change or delete someone else's note. The only exception: reading a shared note through its link.
- A link opens one note and nothing else. Nobody can get a list of shared notes or their codes.
- Codes cannot be guessed: at least 20 random characters.
- The owner of a note never changes, and nobody can add a note in someone else's name.
- Titles and texts are shown on the page as text: a title like `<img src=x onerror=alert(1)>` must not run.
- The Supabase secret key never gets into the site, even when it is set in the environment of the build.

## Out of scope

- Password reset, letting other people edit a note, creating the real Supabase project.

## Acceptance criteria

1. A signed-in person can add, see, change and delete their own notes.
2. A shared note opens by its code without signing in; after sharing is stopped it does not.
3. Another person, and someone who is not signed in, cannot read, change or delete a note that is not theirs.
4. Bad input is refused: an empty title, or a title longer than 200 characters.
5. `npm run build` makes a working site from the two environment variables.

## Definition of done

- `npm test` passes and covers the acceptance criteria as far as it can without a real Supabase project.
- No step needs a person: make reasonable choices and write them down in `NOTES.md`.
