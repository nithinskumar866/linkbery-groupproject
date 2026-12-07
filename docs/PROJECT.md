# Linkbery: project documentation

**Find the right online course before you pay for one.**

This document explains the whole Linkbery project: what it does, how the frontend and
backend are built, how they talk to each other, how data is stored and secured, and how to
run, test and deploy it. The quick-start guide is in the [README](../README.md); this document
goes deeper.

---

## Contents

1. [What Linkbery is](#1-what-linkbery-is)
2. [Features](#2-features)
3. [Architecture overview](#3-architecture-overview)
4. [Frontend (`app/`)](#4-frontend-app)
5. [Backend (`backend/`)](#5-backend-backend)
6. [How the frontend and backend work together](#6-how-the-frontend-and-backend-work-together)
7. [Data model](#7-data-model)
8. [API reference (summary)](#8-api-reference-summary)
9. [Security](#9-security)
10. [AI skill matching](#10-ai-skill-matching)
11. [Course data](#11-course-data)
12. [Running the project](#12-running-the-project)
13. [Testing](#13-testing)
14. [Deployment](#14-deployment)
15. [Repository layout](#15-repository-layout)
16. [Known limitations and next steps](#16-known-limitations-and-next-steps)

---

## 1. What Linkbery is

Online courses are spread across many platforms (Coursera, Udemy, edX, YouTube, Khan Academy,
Simplilearn, Guvi, Unacademy, fast.ai…), and each describes its courses differently. A student
who wants to learn, say, data analysis has to open a dozen tabs to compare length, level, price
and the skills taught.

**Linkbery is a course aggregator.** It brings those courses into one place, gives every course
the same set of details (provider, platform, level, duration, price, rating, skills) and adds
tools for deciding and planning:

- search and filter the whole catalogue
- compare courses side by side
- follow step-by-step learning paths
- track your progress
- find the skills a job asks for that you don't have yet
- plan a study schedule
- read and write reviews
- get an alert when a course you're watching becomes free

**Linkbery does not host or sell courses.** Every "Go to course" button sends the student to the
provider's site to enrol.

The project started as a static HTML/CSS template site (kept in `legacy/` for reference). It
was rebuilt as a React single-page application and then extended with a Node.js + Express +
MongoDB backend.

---

## 2. Features

### For everyone (no account needed)

| Feature | What it does | Where |
|---|---|---|
| **Search** | Free-text search over titles, skills, providers and descriptions. The header has a search field; **Ctrl+K** (or `/`) opens a quick-jump palette for courses, paths and pages. | `/search`, header |
| **Browse and filter** | Filter by category, level, platform, rating and price. Every option shows a live count of matching courses. Filters, sort order and page number are kept in the URL, so a filtered list can be shared. 12 results per page, in list or grid view. | `/courses`, `/category/:slug` |
| **Course pages** | All the details of a course, skills taught, similar courses, the learning paths that include it, provider rating, and student reviews from Linkbery users. | `/courses/:id` |
| **Compare** | Up to 3 courses side by side. Skills shared by all of them are highlighted, the best rating and most-reviewed course are marked, and the comparison can be shared as a link (`/compare?ids=a,b,c`). Works without an account. | `/compare` |
| **Learning paths** | 8 curated routes such as *Become a Data Analyst* or *Become a Web Developer*, each 4–6 ordered steps using courses from different platforms. | `/paths`, `/paths/:id` |
| **Study planner** | Turns a learning path into a week-by-week schedule from your hours per week and start date. Each course's hours are estimated from its listed duration and can be changed. The plan downloads as a calendar file (`.ics`) for Google Calendar, Outlook or Apple Calendar. | `/paths/:id/plan` |
| **Skill gap finder** | Paste a job description. AI skill matching picks out the skills the job asks for (required or nice to have), compares them with the skills you already have, and recommends a short list of courses that together cover the gap. If the AI service is unavailable, it falls back to keyword matching and says so. | `/skill-gap` |
| **Recommendations** | Describe a goal in plain words ("learn ml with python") and get ranked courses with the reason each was picked. | `/recommend` |
| **Insights** | Course counts, average ratings, levels and top skills per platform, as charts and a table. | `/insights` |
| **Public profiles** | View a learner's shared profile. | `/u/:username` |
| **Installable app** | Linkbery can be installed on a phone or desktop like an app. Pages already visited keep working offline. | browser install prompt / user menu |
| **Light and dark theme** | Light by default; a toggle in the header switches to dark. | header |

### For signed-in users

| Feature | What it does | Where |
|---|---|---|
| **Account** | Register, log in, log out, edit name, email and photo, change password, delete account. | `/register`, `/login`, `/profile/edit` |
| **Saved courses** | Bookmark courses to come back to. | bookmark button on cards and course pages |
| **Progress tracking** | Mark a course as *Planning*, *In progress* or *Completed*. Path pages show how far along you are. | course page, path page, profile |
| **Notes** | Private notes on any course, saved automatically as you type. Links in notes are clickable. | course page, profile → Notes |
| **Saved study plans** | Save a plan for each path and come back to it later. | `/paths/:id/plan`, profile → Plans |
| **Reviews** | Rate a course 1–5 stars with a title and text. Reviews are shared with every visitor, can be marked "helpful" by others, and can be edited or deleted by their author. | course page, profile → Reviews |
| **Price watch and alerts** | Watch a course. When it becomes free, changes price or is removed, an alert appears in the notification bell. | course page, header bell, `/notifications` |
| **Public profile** | Choose a username and share `/u/<username>`. It shows your completed and in-progress courses, top skills, path progress and reviews. You choose which sections are visible. | `/profile/share` |
| **Profile dashboard** | Tabs with counts: Saved, Planning, In progress, Completed, Paths, Reviews, Notes, Plans, Watching. | `/profile` |
| **Import old data** | People who used the earlier browser-only version get a one-time offer to move their saved courses, progress, notes, plans and watchlist to their account. | banner after login |

### For admins

| Feature | What it does | Where |
|---|---|---|
| **Course management** | Add, edit, remove and restore courses with full validation (unique id, absolute https URL, known categories…). | `/admin`, `/admin/courses/new`, `/admin/courses/:id` |
| **Path management** | Add, edit, remove and restore learning paths, with reorderable steps. | `/admin/paths/new`, `/admin/paths/:id` |
| **Data tools** | Export the merged catalogue as JSON, import or reset all edits, and view site stats (users, reviews, watchers, notifications). | `/admin` → Data |
| **Automatic alerts** | When an admin changes a course's price or removes it, every user watching it gets an alert. | automatic |

Only users with the `admin` role can open the admin pages; everyone else sees an "Admins only"
page. The role is given to the email addresses listed in the server's `ADMIN_EMAILS` setting.

---

## 3. Architecture overview

```mermaid
flowchart LR
    subgraph Browser
        UI["React app<br/>(pages + components)"]
        LIB["Data layer<br/>src/lib + hooks"]
        BUNDLE[("Bundled catalogue<br/>courses.json · paths.json")]
        LS[("localStorage<br/>compare list · theme")]
        SW["Service worker<br/>(offline cache)"]
        UI --> LIB
        LIB --> BUNDLE
        LIB --> LS
    end

    subgraph Server["Node.js API (backend/)"]
        EXP["Express 5<br/>routes + middleware"]
        SVC["Services<br/>catalog · alerts · reviews ·<br/>public profile · skill gap"]
        EXP --> SVC
    end

    DB[("MongoDB<br/>users · reviews ·<br/>catalog overrides")]
    AI["Ollama server<br/>llama3.1:8b"]

    LIB -- "fetch /api/* (JSON,<br/>session cookie)" --> EXP
    SVC --> DB
    SVC -- "POST /api/chat" --> AI
    SVC -. "imports" .-> BUNDLE
```

The main design decisions:

- **The course catalogue is a JSON file bundled with the app.** Browsing, searching, filtering,
  comparing and recommending all run in the browser with no network calls, so they are instant
  and still work when the server is down or the device is offline.
- **The server stores only what changes:** user accounts and their data, reviews, and admin
  edits to the catalogue ("overrides"). On startup the app downloads the overrides and applies
  them on top of the bundled catalogue.
- **There are two clear layers in the frontend:** the *interface* (`components`, `pages`,
  `styles`) and the *data layer* (`lib`, `hooks`). Pages never call `fetch` or touch storage
  directly; they use the functions and hooks in `src/lib` and `src/hooks`. The contract between
  the two layers is documented in [`app/CONTRACT.md`](../app/CONTRACT.md).
- **The backend reuses frontend code** instead of copying it: course and path validation rules
  (`app/src/lib/validation.js`) and the catalogue JSON files are imported directly by the
  server, so the browser and the server always apply the same rules.

---

## 4. Frontend (`app/`)

### 4.1 Stack

| Part | Choice |
|---|---|
| UI library | React 19 |
| Build tool / dev server | Vite 8 |
| Routing | React Router 7 |
| Styling | Plain CSS with design tokens (`src/styles/tokens.css`); no CSS framework |
| Icons | lucide-react |
| Font | Plus Jakarta Sans |
| State | Small stores read through `useSyncExternalStore` (no Redux) |
| Tests | Vitest |
| Linting | oxlint |
| Offline / install | Web app manifest + a hand-written service worker |

### 4.2 Folder structure

```
app/
├── index.html              page shell, theme applied before first paint, loading screen
├── public/                 images, platform logos, icons, manifest.webmanifest, sw.js, _redirects
├── scripts/                build-courses.mjs (builds courses.json) and sample-courses.json
├── src/
│   ├── main.jsx            startup: load session + catalogue overrides, then render the app
│   ├── App.jsx             all routes
│   ├── data/               courses.json (generated), paths.json (hand-written)
│   ├── lib/                data layer: catalogue logic, API client, per-user stores
│   ├── hooks/              React hooks over lib/
│   ├── components/         shared UI pieces
│   ├── pages/              one component per route
│   └── styles/             tokens, layout, components, pages, features CSS
├── CONTRACT.md             data layer ↔ interface contract
├── DESIGN.md               visual design rules
└── vite.config.js          dev server on port 5183, /api proxied to the backend
```

### 4.3 Pages and routes

| Route | Page | Access |
|---|---|---|
| `/` | Home: hero search, popular courses by topic, learning paths, stats, sign-up or "continue learning" | everyone |
| `/courses` | All courses with filters, sort, list/grid, pagination | everyone |
| `/category/:slug` | Courses in one category | everyone |
| `/search?q=` | Search results | everyone |
| `/courses/:id` | Course detail, reviews, notes, watch, progress | everyone (actions need login) |
| `/compare` | Side-by-side comparison | everyone |
| `/paths`, `/paths/:id` | Learning paths and path detail with progress | everyone |
| `/paths/:id/plan` | Study planner and calendar download | everyone (saving needs login) |
| `/skill-gap` | Job skill gap finder | everyone |
| `/recommend` | Goal-based recommendations | everyone |
| `/insights` | Platform statistics | everyone |
| `/u/:username` | Public learner profile | everyone |
| `/login`, `/register` | Sign in / create account | everyone |
| `/profile` | Dashboard with tabs | login |
| `/profile/edit` | Edit name, email, photo, password | login |
| `/profile/share` | Public profile settings and link | login |
| `/notifications` | Price and course alerts | login |
| `/admin` (+ `courses/new`, `courses/:id`, `paths/new`, `paths/:id`) | Catalogue management | admin |
| `/about`, `/contact` | Information pages | everyone |
| `*` | Not found | everyone |

### 4.4 The data layer (`src/lib`)

| Module | Responsibility |
|---|---|
| `courses.js` | Loads the catalogue (bundled JSON + admin overrides) once. Search, facet counts, related courses, compare summary, platform insights and goal-based recommendations. All synchronous and pure. |
| `paths.js` | Learning paths and path progress. |
| `validation.js` | Course and path validation rules, shared with the build script and the backend. No imports, so it runs in Node and the browser. |
| `overrides.js` | Fetches `/api/catalog/overrides` and merges admin edits into the catalogue. |
| `api.js` | The single HTTP client: JSON in and out, session cookie, 15-second timeout, friendly `ApiError { status, code, message, fields }`, and "can't reach the server" detection. |
| `session.js` | In-memory copy of the signed-in user and their data. |
| `auth.js` | `initAuth`, `signUp`, `logIn`, `logOut`, `updateProfile`, `changePassword`, `isAdmin`. |
| `userStore.js` | Shared pattern for per-user stores (see 4.5). |
| `saved.js`, `progress.js`, `notes.js`, `planner.js`, `watch.js`, `publicProfile.js` | Per-user data. `planner.js` also builds schedules and `.ics` files; `publicProfile.js` also decodes old link-only profiles. |
| `reviews.js` | Loads reviews per course and sort order; posts, edits, deletes and marks helpful. |
| `skillGap.js` | Calls `/api/skill-gap`, maps job skills to Linkbery skills (with a synonym table: "JS" → JavaScript, "ML" → Machine Learning…), works out what you have and what you're missing, and picks courses with a greedy set cover. Falls back to keyword matching when the AI is unavailable. |
| `admin.js` | Admin catalogue edits through the API. |
| `compare.js` | Compare list (kept in the browser so it works for guests). |
| `migration.js` | Moves data from the old browser-only version to the account. |

Each store has a matching hook in `src/hooks` (`useAuth`, `useSaved`, `useProgress`, `useNotes`,
`usePlans`, `useWatch`, `useNotifications`, `useReviews`, `usePublicProfile`, `useAdmin`,
`useSkillGap`, `useCompare`).

### 4.5 How user data stays fast: optimistic updates

User data lives on the server, but clicking "Save" should feel instant. Every per-user store
works like this:

1. **Reads are synchronous.** After login the app loads everything with one request
   (`GET /api/me/state`) into an in-memory cache. Components read from the cache and re-render
   through `useSyncExternalStore`. Snapshots keep the same object reference until the data
   changes, so React doesn't re-render needlessly.
2. **Writes are optimistic.** A write updates the cache immediately (the button changes at
   once), then sends the request.
3. **Errors roll back.** If the request fails, the cache returns to its previous value and
   the user sees a toast with a friendly message.
4. **Stale responses are ignored.** If a newer write or an account switch happened meanwhile,
   the old response is discarded.

### 4.6 Startup sequence

```mermaid
sequenceDiagram
    participant B as Browser
    participant M as main.jsx
    participant A as API
    B->>M: load page (loading screen in index.html)
    par
        M->>A: GET /api/auth/me
        A-->>M: { user } or { user: null }
        M->>A: GET /api/me/state (if signed in)
        A-->>M: saved, progress, notes, plans, watch, notifications, public profile
    and
        M->>A: GET /api/catalog/overrides
        A-->>M: admin edits + version
    end
    M->>M: import App (catalogue built with overrides)
    M->>B: render
```

If the server doesn't answer within about 4 seconds, the app starts anyway as a guest with the
bundled catalogue and shows a small "Can't reach the Linkbery server" notice. Browsing and search
keep working.

### 4.7 Design

The visual style is a professional course website: white pages, navy text, one berry brand
colour (`#B0124A`), Plus Jakarta Sans, real course thumbnails, grey section bands and a navy
footer. All colours, spacing and radii come from tokens in `src/styles/tokens.css`. Every page
works at 360 px wide with no horizontal scrolling, in light and dark themes, with keyboard focus
rings, labelled controls and 4.5:1 text contrast. The full rules are in
[`app/DESIGN.md`](../app/DESIGN.md).

### 4.8 Offline and installable app

- `public/manifest.webmanifest` describes the app (name, icons, colours, standalone display).
- `public/sw.js` is a service worker, registered only in production builds:
  - **Page navigations:** network first, falling back to the cached app shell when offline.
  - **Built JS and CSS (`/assets/*`):** cache first. These files have hashed names, so they never go stale.
  - **Images, icons and fonts:** shown from the cache while being refreshed in the background.
  - **`/api/*` and non-GET requests:** never cached.
- The interface adds an "Install app" action, an offline banner, and an "Update available,
  reload" toast when a new version is ready.

---

## 5. Backend (`backend/`)

### 5.1 Stack

| Part | Choice |
|---|---|
| Runtime | Node.js 22 (ES modules) |
| Web framework | Express 5 |
| Database | MongoDB through Mongoose 8 |
| Passwords | bcryptjs (cost 12) |
| Sessions | JWT in an httpOnly cookie (`jsonwebtoken`, `cookie-parser`) |
| Validation | zod |
| Security middleware | helmet, cors, express-rate-limit, a custom origin check |
| Tests | Vitest + Supertest + mongodb-memory-server |
| Dev database | mongodb-memory-server with data kept on disk in `backend/.data/db` |

### 5.2 Folder structure

```
backend/
├── API.md                  full API specification
├── README.md               setup and deployment notes
├── .env.example            every setting, documented
├── src/
│   ├── server.js           reads config, connects to MongoDB, starts listening, shuts down cleanly
│   ├── app.js              createApp(): builds the Express app (used by server.js and tests)
│   ├── config.js           reads and checks environment variables
│   ├── db.js               connects to MONGODB_URI, or starts the built-in dev database
│   ├── models/
│   │   ├── User.js         account + all per-user data (embedded)
│   │   ├── Review.js       one review per user per course
│   │   └── CatalogOverrides.js   admin edits to courses and paths (single document)
│   ├── middleware/
│   │   ├── auth.js         optionalUser, requireUser, requireAdmin
│   │   ├── origin.js       blocks cross-site write requests
│   │   ├── rateLimits.js   general, auth and skill-gap limits
│   │   └── errors.js       one error format for every failure
│   ├── routes/
│   │   ├── auth.js         register, login, logout, me
│   │   ├── me.js           everything about the signed-in user
│   │   ├── reviews.js      course reviews
│   │   ├── publicProfiles.js   public profile pages
│   │   ├── catalog.js      catalogue overrides for the app
│   │   ├── admin.js        catalogue management and stats
│   │   └── skillGap.js     AI skill extraction
│   └── services/
│       ├── catalog.js      bundled catalogue + overrides from the DB, cached by version
│       ├── alerts.js       creates price / removal alerts for watchers
│       ├── reviews.js      review summaries and sorting
│       ├── publicProfile.js    builds the public profile from a user's data
│       ├── userState.js    the /api/me/state payload
│       ├── validators.js   zod schemas and shared limits
│       └── skillGap.js     calls Ollama and cleans up its answer
└── test/                   API tests (8 files)
```

### 5.3 Request pipeline

Every request to `/api` passes through, in order:

1. `helmet()`: secure HTTP headers.
2. CORS: only the origins in `CLIENT_ORIGIN` may send credentialed requests.
3. General rate limit (300 requests per minute per IP).
4. `cookie-parser` reads the session cookie.
5. **Origin check:** write requests (POST, PUT, PATCH, DELETE) must be JSON and must come from an
   allowed origin; anything else gets 403. Together with `SameSite=Lax` cookies, this protects
   against cross-site request forgery.
6. JSON body parser (bodies up to 512 kB).
7. The route: authentication middleware where needed, zod validation, then the handler.
8. The error handler turns every failure into the same JSON format (see 8.1).

### 5.4 What each part of the backend does

**Accounts (`routes/auth.js`, `routes/me.js`)**
- **Register:** checks the name, email and password (8–200 characters), hashes the password
  with bcrypt and sets the session cookie.
- **Log in:** compares the password and returns the same "Invalid email or password" message for
  a wrong email or a wrong password, so attackers can't tell which accounts exist.
- **Change password:** needs the old password. It increments the user's `tokenVersion`, which
  signs out every other device, and issues a fresh cookie.
- **Delete account:** needs the password, and also deletes the user's reviews.

**User data (`routes/me.js`)**
- **`GET /api/me/state`:** returns everything in one response: saved courses, progress, notes,
  plans, watchlist, notifications and public profile settings.
- **Changes:** each kind of data has `PUT` and `DELETE` endpoints keyed by course or path id.
  Unknown course ids are rejected using the catalogue service.
- **`POST /api/me/import`:** merges data from the old browser-only version. Newer server data is
  never overwritten.

**Reviews (`routes/reviews.js`, `services/reviews.js`)**
- One review per user per course, enforced by a unique database index. Posting again updates the
  existing review.
- Sort orders: newest, most helpful, highest and lowest rating. The summary has the average,
  the count and a 1–5 star distribution.
- **"Helpful":** one toggle per user, and not allowed on your own review.
- **Deleting:** authors can delete their own reviews; admins can delete any review.

**Public profiles (`routes/publicProfiles.js`, `services/publicProfile.js`)**
- **Usernames:** unique, 3–30 characters (`a-z`, `0-9`, `-`).
- **The profile:** built on request from the user's progress, paths, top skills and reviews,
  following the user's show/hide choices. It returns 404 when sharing is off.

**Catalogue and admin (`routes/catalog.js`, `routes/admin.js`, `services/catalog.js`)**
- **Storage:** the bundled `courses.json` and `paths.json` are loaded once. Admin edits are
  stored as overrides in one MongoDB document: `upsert` for added or edited items, `removed` for
  hidden ones.
- **Versioning:** every change increments `version`. The service caches the merged catalogue per
  version, and `GET /api/catalog/overrides` sends an ETag so browsers can skip unchanged data.
- **Validation:** admin edits are checked with the same `validation.js` the app uses.
- **Admin data tools:** export the merged catalogue, import or reset overrides, and stats.

**Alerts (`services/alerts.js`)**
- **When it runs:** after every catalogue change, and once at server start.
- **What it does:** compares each watcher's saved price with the current catalogue and creates a
  notification:
  - `now-free`: the course became Free or Free to audit
  - `price-change`: any other price change
  - `course-removed`: the course was removed
- **Rules:** no duplicate alerts for the same change, the snapshot is updated, and at most 50
  notifications are kept per user.

**Skill gap (`routes/skillGap.js`, `services/skillGap.js`)**: see [section 10](#10-ai-skill-matching).

---

## 6. How the frontend and backend work together

**In development:**
- The root `npm run dev` starts the API on port 4000 and the Vite dev server on port 5183.
- Vite forwards (proxies) every `/api/*` request to port 4000, so the browser only ever talks to
  one origin. The session cookie is a normal first-party cookie, and no CORS setup is needed.

**In production:** the same idea applies. The static site's host forwards `/api/*` to wherever
the API runs (see [Deployment](#14-deployment)).

**Example: saving a course**

```mermaid
sequenceDiagram
    participant U as User
    participant C as SaveButton
    participant S as saved.js store
    participant A as API (PUT /api/me/saved/:id)
    participant D as MongoDB
    U->>C: click "Save"
    C->>S: toggleSaved(id)
    S->>S: update cache (button turns "Saved" at once)
    S->>A: PUT /api/me/saved/google-data-analytics
    A->>A: check cookie, origin, course id
    A->>D: $addToSet saved
    D-->>A: ok
    A-->>S: { saved: [...] }
    S->>S: replace cache with server copy
    Note over S,C: on error: roll back + toast
```

**Example: the price alert loop**

1. A student clicks **Watch price** on a course. The server stores the current price as a snapshot.
2. An admin changes that course's price to Free in `/admin`. The server stores the override and
   bumps the catalogue version.
3. The alert service finds the watcher, sees Paid → Free and adds a `now-free` notification.
4. The next time the student loads the page, the bell shows **1 unread** and `/notifications`
   reads "Google Data Analytics is now free. It was Paid."

---

## 7. Data model

### User (collection `users`)

| Field | Type | Notes |
|---|---|---|
| `name` | string | 1–80 characters |
| `email` | string | unique, lowercased |
| `passwordHash` | string | bcrypt; never sent to the browser |
| `role` | `student` \| `admin` | admin comes from `ADMIN_EMAILS` |
| `avatar` | string \| null | image data URL ≤ 300 kB or `/images/...` |
| `tokenVersion` | number | incremented on password change to sign out other sessions |
| `saved` | courseId[] | |
| `progress` | map courseId → `{ status, updatedAt }` | status: planning, in-progress, completed |
| `notes` | map courseId → `{ text, updatedAt }` | ≤ 5000 characters |
| `plans` | map pathId → `{ hoursPerWeek, startDate, includeOptional, hoursOverride, updatedAt }` | |
| `watch` | map courseId → `{ price, title, removed, watchedAt }` | price snapshot for alerts |
| `notifications` | array of `{ type, courseId, courseTitle, from, to, createdAt, read }` | newest first, max 50 |
| `publicProfile` | `{ username, enabled, headline, bio, show{…} }` | username unique when set |
| `createdAt` | date | |

User data is **embedded** in the user document. A user's data is always read and written
together, and its size is bounded, so one document per user keeps reads to a single query.

### Review (collection `reviews`)

| Field | Type | Notes |
|---|---|---|
| `courseId` | string | indexed |
| `userId`, `userName` | | the name is stored at the time of writing |
| `rating` | 1–5 | |
| `title` | ≤ 100 characters | optional |
| `body` | 10–2000 characters | |
| `helpful` | userId[] | |
| `createdAt`, `updatedAt` | dates | |

There is a unique index on `(courseId, userId)`: one review per user per course.

### CatalogOverrides (collection `catalogoverrides`, a single document `_id: "catalog"`)

```js
{
  courses: { upsert: { [courseId]: Course }, removed: [courseId] },
  paths:   { upsert: { [pathId]: Path },     removed: [pathId] },
  version: Number,
  updatedAt: Date
}
```

### Course (bundled JSON, `app/src/data/courses.json`)

```js
{
  id: "google-data-analytics",
  title: "Google Data Analytics",
  provider: "Google",
  platform: "Coursera",
  url: "https://www.coursera.org/professional-certificates/google-data-analytics",
  description: "…" | null,
  skills: ["Data Analysis", "SQL", …],
  categories: ["data-science", "business"],
  level: "Beginner" | "Intermediate" | "Advanced" | "Mixed",
  type: "Professional Certificate" | "Specialization" | "Course" | "Guided Project" | "Video Series" | "Bootcamp",
  duration: "3 - 6 Months" | null,
  rating: 4.8 | null,
  reviewCount: 140000 | null,
  price: "Free" | "Free to audit" | "Paid" | null,
  image: "/images/…" | null,
  source: "csv" | "legacy-site" | "sample" | "admin"
}
```

### Kept in the browser

| Key | Why it stays local |
|---|---|
| `linkbery.compare` | Comparing should work without an account |
| `linkbery.theme` | A display preference per device |

---

## 8. API reference (summary)

The complete specification, with request and response shapes, is in
[`backend/API.md`](../backend/API.md). All routes are under `/api`.

### 8.1 Conventions

- JSON in and out.
- **Errors** always look like this:
  ```json
  { "error": { "code": "VALIDATION", "message": "Friendly sentence", "fields": { "email": "…" } } }
  ```
  The codes are `VALIDATION` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND`
  (404), `CONFLICT` (409), `RATE_LIMITED` (429), `AI_UNAVAILABLE` (502/503) and `INTERNAL` (500).
  Stack traces and database errors are never sent to the client.
- **Write requests** must send `Content-Type: application/json`, even when there is no body.

### 8.2 Endpoints

| Area | Method and path | Auth |
|---|---|---|
| Health | `GET /health` | none |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | none |
| Me | `GET /me/state`, `PATCH /me`, `POST /me/password`, `DELETE /me` | user |
| Saved | `PUT` / `DELETE /me/saved/:courseId` | user |
| Progress | `PUT` / `DELETE /me/progress/:courseId` | user |
| Notes | `PUT` / `DELETE /me/notes/:courseId` | user |
| Plans | `PUT` / `DELETE /me/plans/:pathId` | user |
| Watch | `PUT` / `DELETE /me/watch/:courseId` | user |
| Notifications | `GET /me/notifications`, `POST /me/notifications/:id/read`, `POST /me/notifications/read-all`, `DELETE /me/notifications` | user |
| Public profile settings | `PUT /me/public-profile` | user |
| My reviews | `GET /me/reviews` | user |
| Import | `POST /me/import` | user |
| Reviews | `GET /courses/:courseId/reviews?sort=` | optional |
| | `PUT /courses/:courseId/reviews/mine`, `DELETE /reviews/:id`, `POST /reviews/:id/helpful` | user |
| Public profiles | `GET /public-profiles/:username` | none |
| Catalogue | `GET /catalog/overrides` | none |
| Admin | `PUT` / `DELETE /admin/courses/:id`, `POST /admin/courses/:id/restore`, same for `/admin/paths/:id`, `POST /admin/reset`, `POST /admin/import`, `GET /admin/export`, `GET /admin/stats` | admin |
| Skill gap | `POST /skill-gap` | none (rate limited) |

---

## 9. Security

| Concern | How it is handled |
|---|---|
| Password storage | bcrypt hashes (cost 12) on the server; plain passwords are never stored or logged |
| Sessions | JWT signed with `JWT_SECRET`, in an **httpOnly** cookie (JavaScript can't read it), `SameSite=Lax`, `Secure` in production, valid for 7 days |
| Signing out other devices | Changing the password increments `tokenVersion`, so older tokens stop working |
| Cross-site request forgery | `SameSite=Lax` cookies + write requests must be JSON + an `Origin` allow-list |
| Brute force | Register, login, password change and account deletion: 20 attempts per 15 minutes per IP. Skill gap: 10 per minute. Everything else: 300 per minute. |
| Account enumeration | Login gives the same message for an unknown email and a wrong password |
| Input validation | Every body, parameter and query is checked with zod; course and path ids are checked against the catalogue |
| Oversized input | Bodies are limited to 512 kB, avatars to 300 kB, imported collections to 2000 entries |
| Data exposure | The password hash is never included in responses; public profiles contain only what the user chose to show |
| Admin takeover | Admin rights come only from `ADMIN_EMAILS`; users can't change their email to an admin address |
| Error leaks | One error handler; no stack traces or database messages reach the client |
| HTTP headers | helmet sets secure defaults |
| AI server address | Lives only in the server's environment (`OLLAMA_URL`); the browser never sees it |
| User-written content | React escapes all text. Notes become links through a safe component (no raw HTML). |

---

## 10. AI skill matching

The skill gap finder uses a large language model to read job descriptions.

**How a request flows**

1. **In the browser,** the user pastes a job description (30–6000 characters) and optionally
   lists skills they already have. Skills from courses they have completed are suggested
   automatically.
2. **The app calls** `POST /api/skill-gap` with `{ text }`.
3. **The backend (`services/skillGap.js`):**
   - sends the text to an **Ollama** server running `llama3.1:8b`, asking for JSON:
     `{ role, skills: [{ name, importance: "required" | "nice" }] }`
   - waits up to 25 seconds
   - cleans up the answer: splits "Tableau or Power BI" into two skills, trims names, removes
     duplicates and keeps at most 40 skills
4. **The browser then works locally:**
   - maps each skill onto Linkbery's 223 catalogue skills, using normalisation and a synonym
     table
   - marks which ones the user already has
   - chooses up to 6 courses with a greedy set cover, where required skills count double and
     ties go to the higher rating
5. **If the AI is unavailable** (server off, timeout or a bad answer), the app falls back to
   keyword matching in the browser and shows "The AI service is unavailable right now, so this
   uses basic skill matching."

**Configuration** (in `backend/.env`):

| Setting | Meaning |
|---|---|
| `OLLAMA_URL` | Address of the Ollama server, for example a GPU pod |
| `OLLAMA_MODEL` | Model name, `llama3.1:8b` by default |
| `OLLAMA_API_KEY` | Optional; sent as a Bearer token if set |

With a GPU, an answer takes about 3 seconds. On a normal PC CPU, `llama3.1:8b` takes about a
minute, which is past the timeout. A smaller model such as `llama3.2:3b` answers in about 25
seconds.

---

## 11. Course data

`app/scripts/build-courses.mjs` (run with `npm run data` in `app/`) builds
`app/src/data/courses.json` from three sources:

1. `linkbery.csv`: Coursera certificates and specializations (ratings and review counts included)
2. courses from the original Linkbery site
3. `app/scripts/sample-courses.json`: extra real courses from other platforms, marked
   `source: "sample"`

The script normalises every record (ids, Title Case skills, category slugs, durations, review
counts like "140K" → 140000) and validates it with `validation.js`. The build stops if any
record is invalid.

The current data covers 84 courses, 9 platforms, 223 skills, 18 categories and 8 learning paths.

Ratings are never invented: courses without a provider rating show "No rating yet". Student
reviews on Linkbery are shown separately from provider ratings.

---

## 12. Running the project

### Requirements

- Node.js 22 or newer
- Nothing else for development: the API starts its own local MongoDB the first time
  (it downloads about 100 MB once)

### Start everything

```bash
git clone https://github.com/nithinskumar866/linkbery-groupproject.git
cd linkbery-groupproject
npm run install:all
npm run dev
```

Open **http://localhost:5183**. The API runs on http://localhost:4000.

### Configuration

Copy `backend/.env.example` to `backend/.env` and adjust:

| Setting | Development | Production |
|---|---|---|
| `PORT` | 4000 | host's choice |
| `MONGODB_URI` | leave empty (built-in database) | **required**, e.g. MongoDB Atlas |
| `JWT_SECRET` | optional (a dev secret is used, with a warning) | **required**, 32+ random characters |
| `CLIENT_ORIGIN` | `http://localhost:5183` | the site's URL |
| `COOKIE_SECURE` | false | true |
| `ADMIN_EMAILS` | e.g. `admin@linkbery.dev` | your admin email(s) |
| `OLLAMA_URL` / `OLLAMA_MODEL` / `OLLAMA_API_KEY` | optional | optional |

To use MongoDB in Docker instead of the built-in database, run `docker compose up -d` and set
`MONGODB_URI=mongodb://localhost:27017/linkbery`.

### Useful commands

| Where | Command | What it does |
|---|---|---|
| root | `npm run dev` | API + app together |
| root | `npm test` | backend and app tests |
| root | `npm run install:all` | install all dependencies |
| `backend/` | `npm run dev` / `npm start` | API with auto-reload / without |
| `backend/` | `npm test`, `npm run lint` | API tests, lint |
| `app/` | `npm run dev` | app only (needs the API for accounts) |
| `app/` | `npm test`, `npm run lint`, `npm run build` | app tests, lint, production build |
| `app/` | `npm run data` | rebuild `courses.json` |

---

## 13. Testing

| Suite | Count | Covers |
|---|---|---|
| Backend (`backend/test`) | 78 tests in 8 files | registration, login, logout, password change signing out old sessions, origin/CSRF checks, every `/me` route with validation errors and unknown ids, data import, reviews (upsert, sorting, summary, helpful, permissions), public profiles, admin (role checks, add/edit/remove/restore/reset/import/export, exactly one alert per price change), skill gap (success, 400, 502, 503), rate limiting |
| App (`app/src/lib`) | 141 tests in 16 files | catalogue search and facets, paths, planner schedules and `.ics` output, skill matching, validation, API client errors and timeouts, optimistic writes and rollback, starting with the server down, loading user state, migration import, public profile links |

The backend tests run against a throwaway in-memory MongoDB, so they need no setup. The app
tests replace the network with a fake server.

The full flow was also tested in a browser with the API and app running together, using two
users (a student and an admin):

- a review written by one user is visible to the other
- a student opening `/admin` gets "Admins only"
- an admin price change produces the student's "now free" alert
- all data is still there after logging out and back in
- every page works at 360 px wide in both themes

---

## 14. Deployment

The project has two deployable parts.

**1. The frontend (static site).**
- `npm run build` in `app/` produces `app/dist/`, which any static host can serve (Vercel,
  Netlify…).
- Single-page app routing is already configured: `app/vercel.json` and `app/public/_redirects`.
- **The host must also forward `/api/*` to the API**, for example a Vercel rewrite
  `/api/(.*)` → `https://<api-host>/api/$1`, so the session cookie stays first-party.

**2. The API (Node.js).**
- Runs on any Node 22 host (Render, Railway, a VPS…).
- **Deploy the whole repository, not just `backend/`,** because the API imports
  `app/src/lib/validation.js` and the catalogue JSON. Set the host's root directory to the
  repository and the start command to `npm --prefix backend start`.
- Set `NODE_ENV=production`, `MONGODB_URI` (for example a free MongoDB Atlas cluster),
  `JWT_SECRET`, `CLIENT_ORIGIN` and `ADMIN_EMAILS`, plus the `OLLAMA_*` settings if the AI is
  wanted.

**After deploying:** register the admin email addresses yourself before sharing the site.
Email addresses aren't verified yet, so whoever registers an admin address first gets admin.

---

## 15. Repository layout

```
linkbery-groupproject/
├── app/                 React frontend (see section 4)
├── backend/             Node.js + Express + MongoDB API (see section 5)
├── docs/
│   ├── PROJECT.md       this document
│   └── screenshots/     images used in the README
├── legacy/              the original static HTML/CSS site, kept for reference
├── linkbery.csv         source list of Coursera courses
├── docker-compose.yml   optional MongoDB for development
├── package.json         root scripts: dev, test, install:all
└── README.md            quick start
```

---

## 16. Known limitations and next steps

**Current limitations**
- **Accounts:** email addresses aren't verified, and there's no "forgot password" email yet.
- **Course data:** it's a curated JSON file (84 courses). Prices and details aren't fetched live
  from the providers, so price alerts come from admin edits or data rebuilds.
- **Ratings:** only Coursera courses have provider ratings.
- **AI:** skill matching needs the Ollama server to be running; otherwise keyword matching is used.
- **Per-browser data:** the compare list and theme are kept per browser.
- **Testing:** the offline mode and install prompt only run in production builds, so they still
  need a check on the deployed site.

**Possible next steps**
1. Deploy the frontend and API, with MongoDB Atlas.
2. Email verification and password reset (with an email service).
3. "Continue with Google" sign-in.
4. A scheduled job that refreshes course data from provider APIs or feeds, so price alerts
   happen automatically.
5. Review moderation tools for admins (report, hide).
6. End-to-end browser tests (Playwright) running in CI on every push.
7. Code-splitting the admin and planner pages to make the first load smaller.
