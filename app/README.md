# Linkbery

Linkbery is a **course aggregator**. It lists online courses from many platforms
(Coursera, Udemy, edX, Guvi, Simplilearn, YouTube, Khan Academy, Unacademy and
more) in one place, so students can search, filter, compare and save them and
then enrol directly with the provider. Linkbery does not host any course
content; every "Go to course" button links out to the provider.

## Features

- **Browse and search** every course, with filters for category, level,
  platform, rating, price and skills. Each filter option shows how many courses
  match, and filters live in the URL so a filtered view can be shared.
- **Course pages** with provider, platform, level, duration, price, rating,
  skills, related courses, and the learning paths that include the course.
- **Compare** up to 3 courses side by side (skills in common, skills unique to
  each course, best rating and most reviews). A comparison can be shared with a
  `/compare?ids=a,b,c` link.
- **Learning paths**: step-by-step routes through courses from different
  platforms towards a goal, such as "Become a Data Analyst".
- **Progress tracking**: mark courses as Planning, In progress or Completed.
  Your profile groups courses by status and shows how far along each path you are.
- **Recommendations**: describe what you want to learn and get matching courses,
  each with the reason it was picked.
- **Platform insights**: course counts, average ratings, levels and top skills
  per platform.
- **Accounts**: register, log in, save courses, and edit your profile (name, email,
  photo, password).
- **Skill gap finder** (`/skill-gap`): paste a job description and AI skill
  matching lists the skills it asks for (required or nice to have), marks the
  ones you already have (typed in, or taken from your completed courses), shows
  skills no course covers yet, and suggests a short list of courses that close
  the gap. The job text is sent to Linkbery's AI service; if that is unavailable
  or you are offline, a basic keyword match is used and the page says so.
- **Study planner** (`/paths/:id/plan`, "Plan my schedule" on a path): pick hours
  per week and a start date, include optional steps or skip finished courses,
  adjust each course's estimated hours, and get a finish date, a week-by-week
  timeline and a calendar file (`.ics`) to import. Plans can be saved to your
  profile; guests see a preview.
- **Public learning profile** (`/profile/share`): pick a username, choose a
  headline, a short bio and what to show, then make the profile public and copy
  the link (`/u/<username>`). Anyone with it sees completed courses, courses in
  progress, path progress, skills and reviews. Old round 3 links (`/u/<name>?p=…`)
  still open, because they carry the profile themselves.
- **Student reviews**: rate and review a course on its page (one review per
  person, editable), sort reviews and mark them helpful. They are kept separate
  from the provider's rating.
- **Course notes**: private notes on each course page that save as you type;
  links in notes become clickable.
- **Price alerts**: "Watch price" on a course page. When a watched course's price
  changes, becomes free or is removed, an alert appears on the header bell and on
  `/notifications`.
- **Admin** (`/admin`): edit, add, remove and restore courses and learning paths,
  export the merged `courses.json` / `paths.json`, import or reset changes.
  Only accounts with the admin role can open it (the API makes the emails in
  `ADMIN_EMAILS` admins). Changes are stored on the server and apply for everyone
  after a reload.
- **Installable app**: Linkbery can be installed from the browser ("Install app"
  in the account menu or footer) and keeps working offline for pages and course
  data it has already loaded.
- **Profile tabs**: Saved, Planning, In progress, Completed, Paths, Reviews,
  Notes, Plans and Watching.
- **Quick search**: press Ctrl+K (or `/`) anywhere to jump to a course, path or page.
- Light theme (default) and dark theme; works on phones down to 360px wide.

> **Accounts live on Linkbery's server.** The API in `../backend` (Node.js,
> Express, MongoDB) stores accounts (bcrypt-hashed passwords, httpOnly session
> cookie), saved courses, progress, notes, plans, the watchlist and alerts,
> reviews, public profiles and admin changes. The compare list and the theme stay
> in this browser's `localStorage` and work without an account. If the server
> can't be reached the site still opens (after at most about 4 seconds) with the
> bundled course data, so browsing and search keep working; account actions show
> a friendly error. After logging in, data saved in this browser by older
> versions can be imported once from a banner.

## Routes

| Path | Page |
|---|---|
| `/` | Home |
| `/courses`, `/category/:slug`, `/search?q=` | Course listings with filters |
| `/courses/:id` | Course page (reviews, notes, watch price) |
| `/compare` | Compare up to 3 courses |
| `/paths`, `/paths/:id` | Learning paths |
| `/paths/:id/plan` | Study planner |
| `/skill-gap` | Skill gap finder |
| `/recommend`, `/insights` | Recommendations, platform insights |
| `/u/:username` (and old `/u/:slug?p=…` links) | Public learning profile |
| `/login`, `/register` | Accounts |
| `/profile`, `/profile/edit`, `/profile/share` * | Your profile, settings and public profile |
| `/notifications` * | Price alerts |
| `/admin`, `/admin/courses/new`, `/admin/courses/:id`, `/admin/paths/new`, `/admin/paths/:id` * | Admin (admins only) |
| `/about`, `/contact` | Static pages |

\* login required

## AI skill matching setup

The skill gap finder calls `POST /api/skill-gap` on the backend, which forwards
the job text to an [Ollama](https://ollama.com) server (model `llama3.1:8b` by
default). The browser never sees the server address or key. Configure it in
`backend/.env`:

| Variable | Required | Meaning |
|---|---|---|
| `OLLAMA_URL` | yes | Base URL of the Ollama server, e.g. `http://localhost:11434` |
| `OLLAMA_MODEL` | no | Model name, default `llama3.1:8b` |
| `OLLAMA_API_KEY` | no | Sent as a Bearer token when your Ollama host needs one |


Without `OLLAMA_URL` (or if the AI service is slow or down) the page falls back
to basic keyword matching and shows a notice.

## Getting started

Requires Node.js 22+. The app talks to the API in `../backend`; in development
Vite forwards `/api` to `http://localhost:4000` (override with `LINKBERY_API`).

Run both from the repository root:

```bash
npm run install:all
npm run dev      # API on :4000, app on http://localhost:5183
```

Or separately, in two terminals:

```bash
cd backend && npm install && npm run dev     # API on http://localhost:4000
cd app && npm install && npm run dev         # app on http://localhost:5183
```

Use port 5183 (the default here): the API only accepts writes from the origins
in its `CLIENT_ORIGIN` setting, which defaults to `http://localhost:5183`. The
API makes the addresses in `ADMIN_EMAILS` admins when they register or log in.

App commands (in `app/`):

```bash
npm run dev      # start the dev server (http://localhost:5183)
npm test         # run the unit tests (Vitest)
npm run lint     # lint (oxlint)
npm run build    # production build into dist/
npm run data     # rebuild src/data/courses.json from the sources (see below)
```

## Adding content

### Add a course

Course data is generated into `src/data/courses.json` by
`scripts/build-courses.mjs` from three sources: `../linkbery.csv` (a Coursera
export), the legacy courses listed in the script, and `scripts/sample-courses.json`.

1. Add the course to one of those sources. The simplest is to add a hand-written
   entry to the script's legacy list or to `scripts/sample-courses.json`, using the
   course schema in [`CONTRACT.md`](./CONTRACT.md) §2 (`id` is a unique kebab-case slug,
   `url` must be absolute https, `categories` must use the fixed category slugs).
2. Run `npm run data`. The script validates every record and rewrites `courses.json`.
3. Optional: put a banner image in `public/images/` and set `image` to `/images/<file>`.

### Add a learning path

Add an object to `src/data/paths.json` (schema in `CONTRACT.md` §11):

```json
{
  "id": "frontend-developer",
  "title": "Become a Front-end Developer",
  "description": "One or two sentences.",
  "goal": "Build and ship responsive websites",
  "level": "Beginner",
  "categories": ["development"],
  "icon": "fa-code",
  "steps": [
    { "courseId": "an-existing-course-id", "title": "Learn HTML and CSS", "note": "Why this step.", "optional": false }
  ]
}
```

Steps must use existing course ids. Optional steps don't count towards progress.
The path's icon comes from its first category; the `icon` field is kept for
compatibility but not displayed.

## Project structure

```
app/
├── CONTRACT.md            shared API contract between the data and UI layers
├── DESIGN.md              visual design rules for the interface
├── index.html
├── public/                static files: images, platform logos, icons, manifest, service worker (sw.js), _redirects
├── vercel.json            SPA rewrite for Vercel (the /api rewrite is described under Deploying)
├── scripts/               data build script and sample data
└── src/
    ├── data/              courses.json, paths.json (generated / hand-written data)
    ├── lib/               data logic and the API client: api, session, auth, courses, saved, compare,
    │                      paths, progress, skillGap, planner, publicProfile, reviews, notes, watch,
    │                      admin, migration
    ├── hooks/             React hooks over lib/ (useAuth, useSaved, useProgress, usePlans, useReviews, ...)
    ├── components/        reusable UI (Header, CourseCard, CourseResult, FilterPanel, CompareTray, ...)
    ├── pages/             one component per route
    ├── styles/            tokens (colours, type, spacing), layout, components and pages CSS
    ├── App.jsx            routes
    └── main.jsx           entry point
```

The UI only reads data through the functions in `src/lib` (documented in
`CONTRACT.md`) and never touches `courses.json`, `localStorage` or `fetch`
directly. Account writes are optimistic: the screen updates at once, and if the
server refuses, the change is undone and a message explains why.

## Deploying

`npm run build` produces a static site in `dist/`. Because it is a single-page
app, the host must serve `index.html` for every route so deep links like
`/paths/data-analyst` work. This is already configured:

- **Vercel**: `vercel.json` rewrites all routes to `/index.html`.
- **Netlify**: `public/_redirects` (`/* /index.html 200`) is copied into `dist/`.

The app calls the API on the same origin (`/api/...`), so the host must also
forward `/api/*` to wherever the backend runs. This is left for when the hosting
is chosen (JSON has no comments, so the note lives here):

- **Vercel**: add this rewrite to `vercel.json`, before the SPA rewrite:
  `{ "source": "/api/(.*)", "destination": "https://<BACKEND_URL>/api/$1" }`
- **Netlify**: uncomment the `/api/*` line at the top of `public/_redirects`.

Also set the backend's `CLIENT_ORIGIN` to the site's address and
`COOKIE_SECURE=true`.

The production build registers a service worker (`public/sw.js`) for offline use
and installation. After a deploy, open tabs show "Update available" with a
Reload button. Bump `VERSION` in `sw.js` to clear old caches.

## Architecture

The app has two layers with a fixed interface between them, documented in
[`CONTRACT.md`](./CONTRACT.md):

- **Data and logic** (`src/data`, `src/lib`, `src/hooks`, `scripts`): course data,
  search, recommendations, the API client, auth, saved courses, compare, paths and progress.
- **Interface** (`src/components`, `src/pages`, `src/styles`): everything the user
  sees. It reads data only through the functions in `src/lib` and the hooks.

The original static site is kept in `../legacy/` for reference.
