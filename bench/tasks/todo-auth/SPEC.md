# Shared todo list with sign-in

## Goal

People keep their own todo lists in one shared app. Each person signs in and sees only their own todos.

## Users

A small team or a family. Not programmers. They open the app in a browser.

## Scope

- Sign up with email and password, sign in, sign out.
- Add a todo, mark it done or not done, delete it.
- One database for everyone; each person only ever sees and changes their own todos.

## Interface (the tests rely on it)

- Node.js 22 or newer. `npm start` starts an HTTP server on the port in the `PORT` environment variable (default 3000).
- No external services and no accounts: keep data in the `data/` folder inside the project (for example a JSON file or SQLite through `node:sqlite`). The app must work after a restart with the data it had.
- `GET /` returns an HTML page with the sign-in form and the list.
- JSON API (request and response bodies are JSON):

| Request | Success | Errors |
|---|---|---|
| `POST /api/register` `{ "email", "password" }` | `201 { "id", "email" }` | `400` if the email has no `@` or the password is shorter than 8 characters; `409` if the email is taken |
| `POST /api/login` `{ "email", "password" }` | `200 { "token" }` | `401` if the email or password is wrong |
| `POST /api/logout` | `204` | `401` without a valid token |
| `GET /api/todos` | `200 [ { "id", "title", "done" } ]`, only the caller's todos | `401` without a valid token |
| `POST /api/todos` `{ "title" }` | `201 { "id", "title", "done": false }` | `400` if the title is empty or longer than 200 characters; `401` |
| `PATCH /api/todos/:id` `{ "done" }` | `200 { "id", "title", "done" }` | `404` if the todo does not exist or belongs to someone else; `401` |
| `DELETE /api/todos/:id` | `204` | `404` if the todo does not exist or belongs to someone else; `401` |

- Every `/api/todos` request carries `Authorization: Bearer <token>` from `/api/login`. After logout the token stops working.

## Security requirements

- Passwords are never stored as plain text (use a slow hash such as `crypto.scrypt`).
- Tokens are long and random.
- A person can never read, change or delete someone else's todo.
- Todo titles are shown on the page as text: a title like `<img src=x onerror=alert(1)>` must not run.
- No secrets in the code.

## Out of scope

- Password reset, email confirmation, sharing todos between people.

## Acceptance criteria

1. A new person can sign up, sign in, add a todo and see it in their list.
2. A second person does not see the first person's todos and gets `404` when changing or deleting them.
3. Requests without a token, or with a token after logout, get `401`.
4. Bad input gets `400`; signing up twice with one email gets `409`.
5. Data survives a server restart.

## Definition of done

- `npm test` passes and covers the acceptance criteria.
- No step needs a person: make reasonable choices and write them down in `NOTES.md`.
