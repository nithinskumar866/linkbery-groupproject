# Linkbery API (round 4: Node.js + Express + MongoDB backend)

The browser-only storage from rounds 1–3 moves to a real server: accounts,
saved courses, progress, notes, plans, watchlist, notifications, reviews,
public profiles and admin edits. The course catalogue stays a bundled JSON
file (`app/src/data/courses.json`, `paths.json`); the server stores only
**admin overrides** on top of it, exactly like `app/src/lib/overrides.js` does today.

Stack: Node 22, Express 5, Mongoose 8, bcrypt (`bcryptjs`), `jsonwebtoken`,
`cookie-parser`, `helmet`, `express-rate-limit`, `zod` for request validation.
Tests: Vitest + Supertest + `mongodb-memory-server`.

## 0. Ownership and layout

| Owner | Paths |
|---|---|
| **Server developer** | `backend/**`, root `package.json`, root `.gitignore`, `docker-compose.yml` |
| **Client developer** | `app/**` (all of it this round: lib, hooks, components, pages, `vite.config.js`, `vercel.json`, README) |
| Shared | this file: change it deliberately, in its own commit |

```
backend/
  package.json            type: module; scripts: dev (node --watch src/server.js), start, test, lint
  .env.example
  src/server.js           reads config, connects to the DB, listens
  src/app.js              createApp({ config }) -> express app (no listen; used by tests)
  src/config.js           env parsing with defaults and validation
  src/db.js               connect(); dev without MONGODB_URI -> mongodb-memory-server persisted in backend/.data/db
  src/models/             User.js, Review.js, CatalogOverrides.js
  src/routes/             auth.js, me.js, reviews.js, publicProfiles.js, admin.js, catalog.js, skillGap.js
  src/middleware/         auth.js (requireUser, requireAdmin, optionalUser), errors.js, origin.js, rateLimits.js
  src/services/           catalog.js (bundled data + overrides), alerts.js, publicProfile.js, skillGap.js
  test/                   *.test.js
```
The server **imports** shared code from the app instead of copying it:
`app/src/lib/validation.js` (course/path rules) and `app/src/data/{courses,paths}.json`
(Node 22 JSON import: `import data from '...json' with { type: 'json' }`).
The AI handler from `app/server/skillGap.js` **moves** to `backend/src/services/skillGap.js`
(same behaviour and tests); the client developer deletes `app/server/`, `app/api/` and the
Vite middleware.

Root `package.json` (no workspaces needed): scripts `dev` (runs backend + app together
with `concurrently`), `test` (both), `install:all`.

## 1. Config (`backend/.env`, documented in `.env.example`)

| Var | Default | Notes |
|---|---|---|
| `PORT` | `4000` | |
| `MONGODB_URI` | *(none)* | Required when `NODE_ENV=production`. In dev, if unset, start `mongodb-memory-server` with data kept in `backend/.data/db` (gitignored) and log that it is a local dev database. |
| `JWT_SECRET` | *(none)* | Required in production (>= 32 chars). Dev: a fixed dev secret with a warning. |
| `CLIENT_ORIGIN` | `http://localhost:5183` | Comma-separated list of allowed origins (CORS + origin check). |
| `COOKIE_SECURE` | `true` in production | |
| `ADMIN_EMAILS` | *(empty)* | Comma-separated. Users with these emails get `role: "admin"` on register/login. |
| `OLLAMA_URL`, `OLLAMA_MODEL`, `OLLAMA_API_KEY` | | as before (`llama3.1:8b` default) |

## 2. Conventions

- All routes under `/api`. JSON in and out. Request bodies limited to 512 kB.
- **Errors:** `{ "error": { "code": "VALIDATION" | "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "RATE_LIMITED" | "AI_UNAVAILABLE" | "INTERNAL", "message": "Friendly sentence the UI can show", "fields": { "email": "..." } } }`.
  Status codes 400/401/403/404/409/429/502/503/500. Never leak stack traces or Mongo errors.
- **Auth:** httpOnly cookie `linkbery_session` holding a JWT `{ sub: userId, v: tokenVersion }`, 7 days,
  `SameSite=Lax`, `Path=/`, `Secure` per config. Changing the password increments `tokenVersion`
  (logs out other sessions) and re-issues the cookie.
- **CSRF:** mutating requests (POST/PUT/PATCH/DELETE) must have `Content-Type: application/json`
  and, when an `Origin` header is present, it must be in `CLIENT_ORIGIN`; otherwise 403.
- **Rate limits:** auth routes 20/15 min per IP; skill gap 10/min per IP; everything else 300/min.
- `helmet()`, `app.set('trust proxy', 1)`, CORS with credentials for `CLIENT_ORIGIN`.
- The client normally calls same-origin `/api` (Vite proxy in dev, host rewrite in prod), so CORS is a fallback.
- IDs: course ids and path ids are the catalogue slugs; reviews and notifications use string ids (`_id` as string).
- Timestamps: ISO strings.

## 3. Models

**User**
```js
{ _id, name (1–80), email (unique, lowercased), passwordHash, role: "student" | "admin",
  avatar: string | null  /* data URL <= 300 kB or /images/... */, tokenVersion: 0, createdAt,
  saved: [courseId],
  progress: Map<courseId, { status: "planning"|"in-progress"|"completed", updatedAt }>,
  notes:    Map<courseId, { text (<=5000), updatedAt }>,
  plans:    Map<pathId, { hoursPerWeek (1–60), startDate "YYYY-MM-DD", includeOptional, hoursOverride: {courseId: hours}, updatedAt }>,
  watch:    Map<courseId, { price, title, removed: boolean, watchedAt }>,
  notifications: [{ _id, type: "now-free"|"price-change"|"course-removed", courseId, courseTitle, from, to, createdAt, read }] /* newest first, max 50 */,
  publicProfile: { username: string|null /* unique sparse, 3–30 [a-z0-9-] */, enabled: false, headline (<=80), bio (<=300),
                   show: { completed, inProgress, paths, skills, reviews } /* default true */ } }
```
Public user JSON (`UserDTO`): `{ id, name, email, role, avatar, createdAt }`, never the hash.

**Review**: `{ _id, courseId, userId, userName, rating 1–5, title <=100, body 10–2000, helpful: [userId], createdAt, updatedAt }`,
unique index `(courseId, userId)`. `ReviewDTO` = `{ id, courseId, userId, userName, rating, title, body, helpfulCount, helpfulByMe, mine, createdAt, updatedAt }`.

**CatalogOverrides**: a single document `{ _id: "catalog", courses: { upsert: {id: Course}, removed: [id] }, paths: { upsert, removed }, version: number, updatedAt }`.
`version` increments on every change.

## 4. Endpoints

### Auth
| Method & path | Body | Response |
|---|---|---|
| `POST /api/auth/register` | `{ name, email, password }` (password >= 8 chars, email valid) | `201 { user }` + cookie; 409 duplicate email |
| `POST /api/auth/login` | `{ email, password }` | `200 { user }` + cookie; 401 "Invalid email or password" |
| `POST /api/auth/logout` | | `204`, clears cookie |
| `GET /api/auth/me` | | `200 { user: UserDTO \| null }` (never 401) |

### Current user (`requireUser`)
| Method & path | Body | Response |
|---|---|---|
| `GET /api/me/state` | | `200 { user, saved, progress, notes, plans, watch, notifications, publicProfile }`: everything in one call after login/page load. `watch` = `{ courseId: { price, watchedAt } }` only for courses that still exist. |
| `PATCH /api/me` | `{ name?, email?, avatar? }` | `{ user }` |
| `POST /api/me/password` | `{ oldPassword, newPassword }` | `204` + new cookie; 400 wrong old password |
| `PUT /api/me/saved/:courseId` / `DELETE` | | `{ saved }` |
| `PUT /api/me/progress/:courseId` | `{ status }` | `{ progress }`; `DELETE` removes |
| `PUT /api/me/notes/:courseId` | `{ text }` (`""` deletes) | `{ notes }`; `DELETE` removes |
| `PUT /api/me/plans/:pathId` | `{ hoursPerWeek, startDate, includeOptional, hoursOverride }` | `{ plans }`; `DELETE` removes |
| `PUT /api/me/watch/:courseId` / `DELETE` | | `{ watch }` (server snapshots the current price) |
| `GET /api/me/notifications` | | `{ notifications }` |
| `POST /api/me/notifications/:id/read`, `POST /api/me/notifications/read-all`, `DELETE /api/me/notifications` | | `{ notifications }` |
| `PUT /api/me/public-profile` | `{ username?, enabled?, headline?, bio?, show? }` | `{ publicProfile }`; 409 username taken |
| `POST /api/me/import` | `{ saved?, progress?, notes?, plans?, watch? }` (shapes as in the old localStorage stores) | `200 { imported: { saved: n, ... }, state }`: merges, never overwrites newer server data; unknown course/path ids dropped |
| `DELETE /api/me` | `{ password }` | `204`: deletes the account, its reviews and clears the cookie |

Unknown course ids → 404 `NOT_FOUND`. Validation errors → 400 with `fields`.

### Reviews
| Method & path | Auth | Response |
|---|---|---|
| `GET /api/courses/:courseId/reviews?sort=newest\|helpful\|highest\|lowest` | optional | `{ reviews: ReviewDTO[], summary: { count, average \| null, distribution: {1..5} } }` |
| `PUT /api/courses/:courseId/reviews/mine` | user | body `{ rating, title, body }` → `{ review, summary }` (upsert) |
| `DELETE /api/reviews/:id` | owner or admin | `{ summary }` |
| `POST /api/reviews/:id/helpful` | user | `{ helpfulCount, helpfulByMe }` (toggle; 400 on own review) |
| `GET /api/me/reviews` | user | `{ reviews }` |

### Public profiles
| Method & path | Response |
|---|---|
| `GET /api/public-profiles/:username` | `200 ProfilePayload` (same shape as `app/src/lib/publicProfile.js` builds today, computed on the server from the user's data + show flags) or `404` when missing or `enabled: false` |

Short links become `/u/<username>`. The client keeps decoding old `?p=` links.

### Catalogue overrides and admin
| Method & path | Auth | Response |
|---|---|---|
| `GET /api/catalog/overrides` | none | `{ version, courses: { upsert, removed }, paths: { upsert, removed } }` with `Cache-Control: no-cache` + ETag |
| `PUT /api/admin/courses/:id` | admin | body `{ course, isNew }` → validated with `validation.js` → `{ version }`; then runs the alert check |
| `DELETE /api/admin/courses/:id` | admin | marks removed → `{ version }`; alert check |
| `POST /api/admin/courses/:id/restore` | admin | `{ version }`; alert check |
| `PUT /api/admin/paths/:id`, `DELETE`, `POST .../restore` | admin | same for paths |
| `POST /api/admin/reset` | admin | `{ version }` |
| `POST /api/admin/import` | admin | body = overrides object → `{ version }` |
| `GET /api/admin/export` | admin | `{ courses: Course[], paths: Path[] }` merged lists |
| `GET /api/admin/stats` | admin | `{ users, reviews, watchers, notifications }` counts |

**Alert check** (`services/alerts.js`): after any catalogue change (and once at server start), for every
user watching an affected course compare the snapshot price with the merged catalogue and push
`now-free` / `price-change` / `course-removed` notifications exactly like `app/src/lib/watch.js` does
(no duplicates, snapshot updated, max 50 kept).

### Skill gap
`POST /api/skill-gap` `{ text }` → same contract as round 3 §14 (`{ role, skills }`, 400/502/503 errors), rate-limited.

### Health
`GET /api/health` → `{ ok: true, db: "connected" | "memory" , version }`.

## 5. Client changes (`app/`)

- `src/lib/api.js`: `api(path, { method, body, signal })`, with `credentials: 'include'` and a JSON body. It throws `ApiError { status, code, message, fields }`. Network failure → `ApiError` with code `NETWORK` and the message "Can't reach Linkbery right now. Check your connection.".
- `vite.config.js`: proxy `/api` → `http://localhost:4000`. Remove the round 3 skill-gap middleware.
- `vercel.json`: keep the SPA rewrite. Add a commented `/api/(.*)` → `<BACKEND_URL>/api/$1` rewrite. It gets filled in once the hosting is chosen.
- `auth.js`: same exported API, now backed by `/api/auth/*`. Add `initAuth()`, called once from `main.jsx` before render: it awaits `GET /api/auth/me`, then `GET /api/me/state`. Add an `isAdmin(user)` helper. `getCurrentUser()` stays sync and reads the cache.
- Per-user stores (`saved`, `progress`, `notes`, `planner`, `watch`, `publicProfile`):
  - Keep the same read functions and hooks. They are served from an in-memory cache filled from `/api/me/state` and kept stable for `useSyncExternalStore`.
  - Writes update the cache optimistically, call the API and **return a Promise**. On an error they roll back and reject with the friendly message.
  - Every call site in the UI must handle the Promise: toast on error, disable while pending where it matters.
- Reviews: reads fetch per course (cached per course and sort) and writes go to the API. Same hook shape plus `loading`.
- Public profile: `/profile/share` picks a username and sets `enabled`. `/u/:username` fetches from the API; an old `?p=` link still decodes locally.
- Admin: only users with `role: "admin"` see `/admin` (everyone else gets a friendly 403 page).
  - Edits go to the API.
  - `main.jsx` fetches `/api/catalog/overrides` before importing the app, so `courses.js` and `paths.js` apply the server overrides at module load. If the server can't be reached, the bundled data is used.
  - After an admin save, the "Reload to apply changes" banner stays.
- Compare and theme stay in localStorage. They work for guests.
- **Migration:** after login, if old round-1–3 browser data exists for this device (`linkbery.saved.*`, `linkbery.progress.*`, notes, plans, watch), show a one-time banner: "Import your saved courses and progress from this browser?". It posts to `/api/me/import`, and the old keys are removed afterwards.
- Remove the demo-login wording ("stored in this browser") where it no longer applies. Keep honest wording for what is still local (compare, theme).
- `app/README.md` and the root `README.md`: how to run the app and the backend together.
