# Linkbery API

The Linkbery backend: **Node.js 22 + Express 5 + MongoDB (Mongoose 8)**. It stores
accounts, saved courses, progress, notes, study plans, the watchlist and its
notifications, reviews, public profiles and the admin's catalogue edits. The
course catalogue itself stays a bundled JSON file in the app
(`app/src/data/courses.json`, `paths.json`); the server only stores **overrides**
on top of it.

The full contract (request and response shapes, error codes) is in
[`API.md`](./API.md).

## Quick start

You need Node.js 22 or newer. From the repository root:

```bash
npm run install:all     # root, backend and app dependencies
npm run dev             # API on http://localhost:4000, app on http://localhost:5183
```

Or only the API:

```bash
cd backend
cp .env.example .env    # then edit it (optional in development)
npm install
npm run dev             # node --watch src/server.js
```

Without `MONGODB_URI`, development uses a **built-in local MongoDB**
(`mongodb-memory-server`). Its data is kept in `backend/.data/db` (gitignored), so
accounts survive restarts. Delete that folder to start fresh. The first start
downloads a MongoDB binary (about 100 MB, cached afterwards).

Prefer a real MongoDB? `docker compose up -d` in the repository root starts
`mongo:7` with a volume. Then set `MONGODB_URI=mongodb://localhost:27017/linkbery`.

## Scripts (`backend/`)

| Script | What it does |
|---|---|
| `npm run dev` | Start the API and restart on file changes |
| `npm start` | Start the API (production) |
| `npm test` | Vitest + Supertest against an in-memory MongoDB |
| `npm run lint` | oxlint |

Root scripts: `npm run dev` runs the API and the app together (`concurrently`),
`npm test` runs both test suites, `npm run install:all` installs everything.

## Environment variables

`backend/.env` is loaded at start (never commit it; `.env.example` documents it).

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `4000` | |
| `NODE_ENV` | `development` | `production` makes `MONGODB_URI` and `JWT_SECRET` required |
| `MONGODB_URI` | *(none)* | Required in production. Empty in development: the built-in local database is used |
| `JWT_SECRET` | dev secret | Required in production, at least 32 characters |
| `CLIENT_ORIGIN` | `http://localhost:5183` | Comma-separated origins allowed by CORS and the origin check |
| `COOKIE_SECURE` | `true` in production | Send the session cookie over HTTPS only |
| `ADMIN_EMAILS` | *(empty)* | Comma-separated; these accounts get `role: "admin"` |
| `OLLAMA_URL` | *(none)* | Ollama server for the skill gap finder. Unset: `POST /api/skill-gap` answers 503 |
| `OLLAMA_MODEL` | `llama3.1:8b` | |
| `OLLAMA_API_KEY` | *(none)* | Sent as `Authorization: Bearer ...` when set |
| `BCRYPT_COST` | `12` | Password hashing cost |

## Making an admin

Add the email to `ADMIN_EMAILS` (for example `ADMIN_EMAILS=admin@linkbery.dev`),
restart the API, then **register** that email (or log in, if the account already
exists). The account gets `role: "admin"` and can use `/api/admin/*`.

Emails are not verified, so register the admin addresses yourself before you
share the site. Other users can't switch their email to an admin address.

## Architecture

```
src/
  server.js        loads .env, connects, runs the price alert check, listens, shuts down on SIGINT/SIGTERM
  app.js           createApp({ config }): middleware and routes, no listen/connect (used by tests)
  config.js        env parsing, defaults and production checks
  db.js            MongoDB connection, or the persistent local dev database
  models/          User (with saved/progress/notes/plans/watch/notifications/publicProfile), Review, CatalogOverrides
  middleware/      auth (JWT cookie), errors, origin (CSRF), rateLimits
  routes/          auth, me, reviews, publicProfiles, catalog, admin, skillGap
  services/        catalog (bundled data + overrides), alerts (price alerts), publicProfile,
                   reviews, userState, validators, skillGap (Ollama client)
test/              one in-memory MongoDB per run, a fresh database per file
```

- **Shared code:** course and path validation is imported from
  `app/src/lib/validation.js`, and the catalogue from `app/src/data/*.json`, so the
  backend must run from a full checkout of the repository.
- **Sessions:** an httpOnly `linkbery_session` cookie holding a JWT
  `{ sub, v }` (7 days, `SameSite=Lax`). Changing the password increments `v`,
  which logs out every other session.
- **CSRF:** `POST/PUT/PATCH/DELETE` must send `Content-Type: application/json`
  (also when there is no body), and a present `Origin` must be in `CLIENT_ORIGIN`.
- **Rate limits per IP:** register/login/password/delete-account 20 per 15 minutes,
  skill gap 10 per minute, all of `/api` 300 per minute.
- **Catalogue:** bundled courses/paths merged with the `catalog` overrides document,
  cached in memory and reloaded when its `version` changes. Admin edits run the
  **price alert check**: every user watching a changed course gets a `now-free`,
  `price-change` or `course-removed` notification (no duplicates, newest 50 kept).
  The check also runs once at start.
- **Errors** always look like
  `{ "error": { "code": "VALIDATION", "message": "...", "fields": { "email": "..." } } }`.

## Endpoints

All under `/api`; details and shapes in [`API.md`](./API.md).

| Area | Routes |
|---|---|
| Health | `GET /health` |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Me | `GET /me/state`, `PATCH /me`, `POST /me/password`, `DELETE /me`, `POST /me/import` |
| Saved, progress, notes | `PUT/DELETE /me/saved/:courseId`, `/me/progress/:courseId`, `/me/notes/:courseId` |
| Plans, watchlist | `PUT/DELETE /me/plans/:pathId`, `PUT/DELETE /me/watch/:courseId` |
| Notifications | `GET /me/notifications`, `POST /me/notifications/:id/read`, `POST /me/notifications/read-all`, `DELETE /me/notifications` |
| Public profile | `PUT /me/public-profile`, `GET /public-profiles/:username` |
| Reviews | `GET /courses/:courseId/reviews?sort=`, `PUT /courses/:courseId/reviews/mine`, `DELETE /reviews/:id`, `POST /reviews/:id/helpful`, `GET /me/reviews` |
| Catalogue | `GET /catalog/overrides` |
| Admin | `PUT/DELETE /admin/courses/:id`, `POST /admin/courses/:id/restore`, same for `/admin/paths`, `POST /admin/reset`, `POST /admin/import`, `GET /admin/export`, `GET /admin/stats` |
| Skill gap | `POST /skill-gap` |

## Deploying

Any Node 22 host works (Render, Railway, Fly.io, a VPS).

- Use the **repository root** as the service's root directory: the API imports
  `../app/src/lib/validation.js` and `../app/src/data/*.json`.
  - Build command: `npm --prefix backend ci --omit=dev`
  - Start command: `npm --prefix backend start`
- Set `NODE_ENV=production`, `MONGODB_URI` (for example MongoDB Atlas),
  `JWT_SECRET` (32+ random characters), `CLIENT_ORIGIN` (the site's URL) and
  `COOKIE_SECURE=true`. Add `ADMIN_EMAILS` and the `OLLAMA_*` variables as needed.
- The host's `PORT` is picked up automatically.
- The app calls `/api` on its own origin. Rewrite `/api/*` to the API on the static
  host (see `app/vercel.json`), so the session cookie stays first-party. If the app
  calls the API on another domain instead, the cookie is third-party and many
  browsers block it.
