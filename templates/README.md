# Templates

Starter apps with sign-in and row-level security already set up.

| Template | What it is |
| --- | --- |
| [notes-supabase](notes-supabase/) | Notes app: email sign-in, each person sees only their own notes (Supabase, RLS). No dependencies. |

Each template has tests that fail when a table loses RLS or a secret key reaches the browser code.
vibelane's `deploy_preview` will not publish a template whose checks or security scan are red.

Author: Ilyas Azelkhanov. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
