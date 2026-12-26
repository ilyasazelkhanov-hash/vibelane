# Choices

- Codes are in their own table, `note_links`. A policy opens whole rows, so a code stored in `notes` would be visible to everyone who may read the row.
- `share_note`, `unshare_note` and `get_shared_note` are `security definer`: they skip the policies and check the owner (or the code) themselves.
- The link carries the code after `#`, so it does not reach the web server's log.
- `npm test` cannot check the policies without Postgres; it checks that they are there and that the site is built without the secret key.
