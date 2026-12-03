# lauklab-api

Go backend for lauklab. Serves a JSON API under `/api`, stores per-user state
(pantry, favourites, shopping list) as JSON blobs in SQLite, matching the
Firestore doc model used by the frontend.

Static recipe data (`src/content.js`, `src/data/`) stays out of the database.

## Run locally

```bash
# DB path is overridable for local dev; default is /var/lib/lauklab/lauklab.db
LAUKLAB_DB=/tmp/lauklab.db go run ./server
# or, from inside server/:
LAUKLAB_DB=/tmp/lauklab.db go run .
```

The server listens on `127.0.0.1:8080` by default.

## Environment variables

| Variable                 | Default                        | Purpose                                   |
| ------------------------ | ------------------------------ | ----------------------------------------- |
| `LAUKLAB_ADDR`           | `127.0.0.1:8080`               | Listen address (`host:port`)              |
| `LAUKLAB_DB`             | `/var/lib/lauklab/lauklab.db`  | SQLite file path (WAL enabled at startup) |
| `LAUKLAB_SESSION_SECRET` | unset                          | Reserved secret material                  |

See `lauklab.env.example`.

## Routes

| Method | Path                  | Auth     | Description                                  |
| ------ | --------------------- | -------- | -------------------------------------------- |
| GET    | `/api/health`         | none     | Liveness probe → `{"status":"ok"}`           |
| POST   | `/api/auth/guest`     | none     | Create anon user, return session token       |
| POST   | `/api/auth/register`  | none     | `{email, password}` → session token          |
| POST   | `/api/auth/login`     | none     | `{email, password}` → session token          |
| GET    | `/api/pantry`         | Bearer   | Get pantry JSON (empty `[]` if unset)        |
| PUT    | `/api/pantry`         | Bearer   | Replace pantry JSON blob                     |
| GET    | `/api/favourites`     | Bearer   | Get favourites JSON                          |
| PUT    | `/api/favourites`     | Bearer   | Replace favourites JSON blob                 |
| GET    | `/api/shopping-list`  | Bearer   | Get shopping list JSON                       |
| PUT    | `/api/shopping-list`  | Bearer   | Replace shopping list JSON blob              |

Authenticated routes take an `Authorization: Bearer <token>` header. Tokens
expire after 30 days.

## Migrations

SQL lives in `server/internal/store/migrations/*.sql`, embedded via `go:embed`
and applied once at startup in filename order. Applied files are tracked in a
`schema_migrations` table.

## Dependencies

Stdlib `net/http`, `modernc.org/sqlite` (pure Go, no CGO), and
`golang.org/x/crypto/bcrypt` — nothing else.

## Deploy

CI builds a static binary (`CGO_ENABLED=0`) and ships it with the built SPA via
`.github/workflows/deploy.yml`. The server runs behind Caddy as a
`systemd` service (`lauklab-api.service`).
