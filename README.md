# Linkbery

**Find the right online course before you pay for one.**

Linkbery is a course aggregator. It collects online courses from Coursera, Udemy,
edX, YouTube, Khan Academy, Simplilearn, Guvi, Unacademy and fast.ai, describes them
all with the same details (level, length, price, rating and skills) and lets students
search, compare and plan their learning in one place. Linkbery doesn't host or sell
courses: every "Go to course" button takes you to the provider to enrol.

![Linkbery home page](docs/screenshots/home.png)

## Features

| | |
|---|---|
| **Search and filters** | Search 84 courses by title, skill or provider. Filter by category, level, platform, rating and price, with live counts. Filtered views are kept in the URL, so they can be shared. |
| **Course pages** | Every detail in one place: provider, platform, level, duration, price, rating, skills, related courses and the learning paths the course belongs to. |
| **Compare** | Put up to 3 courses side by side. Shared skills are highlighted and the best rating is marked. Share a comparison with a link. |
| **Learning paths** | 8 step-by-step routes such as *Become a Data Analyst* or *Become a Web Developer*, built from courses across platforms. |
| **Progress tracking** | Mark courses as Planning, In progress or Completed and see how far along each path you are. |
| **Recommendations** | Describe a goal ("learn ml with python") and get matching courses with the reason each was picked. |
| **Platform insights** | Course counts, average ratings and top skills for each platform. |
| **Skill gap finder** | Paste a job description. AI skill matching lists the skills it asks for, shows which ones you're missing and suggests courses that cover them. When the AI service is offline, it falls back to keyword matching. |
| **Study planner** | Turn a learning path into a week-by-week schedule based on your hours per week, then download it as a calendar file (.ics). |
| **Student reviews** | Rate and review courses. Reviews are shared with every visitor and kept separate from the provider's rating. |
| **Notes** | Private notes on any course, saved as you type. |
| **Price alerts** | Watch a course and get an alert in the notification bell when it becomes free, changes price or is removed. |
| **Public profile** | Share a learning profile at `/u/<username>` with your completed courses, skills, path progress and reviews. |
| **Admin** | Admins can add, edit or remove courses and learning paths, and export the data as JSON. |
| **Installable app** | Install Linkbery on a phone or desktop. Course browsing works offline. |
| **Profile dashboard** | One page with tabs for saved courses, Planning, In progress, Completed, paths, reviews, notes, plans and watched courses, each with a count. |
| **Quick search** | Press Ctrl+K (or `/`) anywhere to jump to a course, learning path or page. |
| **Accounts** | Register, log in, save courses, edit your profile and photo, change your password or delete your account. If you used the earlier browser-only version, your saved courses and progress can be imported into your account. |

The site works on phones down to 360px wide and has a light theme (default) and a dark theme.

> **Accounts** are stored by the Linkbery API (`backend/`, Node.js + Express + MongoDB),
> so saved courses, progress, notes and plans follow you to any device. Browsing and
> search keep working even when the API is down.

## Screenshots

| Courses with filters | Course page |
|---|---|
| ![Course list with filters](docs/screenshots/courses.png) | ![Course page](docs/screenshots/course-page.png) |

| Compare | Learning path |
|---|---|
| ![Compare courses](docs/screenshots/compare.png) | ![Learning path with progress](docs/screenshots/learning-path.png) |

| Skill gap finder | Study planner |
|---|---|
| ![Skill gap results with missing skills](docs/screenshots/skill-gap.png) | ![Week-by-week study plan with calendar download](docs/screenshots/planner.png) |

| Student reviews | Price alerts |
|---|---|
| ![Reviews with rating breakdown](docs/screenshots/reviews.png) | ![Notifications for watched courses](docs/screenshots/notifications.png) |

| Profile dashboard | Public profile |
|---|---|
| ![Profile with tabs for saved, progress, reviews, notes and plans](docs/screenshots/profile.png) | ![Shareable public learning profile](docs/screenshots/public-profile.png) |

| Admin |
|---|
| ![Admin course management](docs/screenshots/admin.png) |

<p align="center"><img src="docs/screenshots/mobile.png" alt="Home page on a phone" width="300"></p>

## Getting started

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
git clone https://github.com/nithinskumar866/linkbery-groupproject.git
cd linkbery-groupproject
npm run install:all
npm run dev
```

This starts the API on http://localhost:4000 and the app on http://localhost:5183
(open that one). In development the API uses a built-in local MongoDB, so nothing
else needs installing; see [`backend/README.md`](backend/README.md).

Commands in `app/`:

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server (port 5183; `/api` goes to the API on port 4000) |
| `npm test` | Run the unit tests (Vitest) |
| `npm run lint` | Check the code (oxlint) |
| `npm run build` | Build the production site into `app/dist/` |
| `npm run data` | Rebuild the course list from the source data |

## Tech stack

- **React 19** with **Vite** and **React Router**
- Plain CSS with design tokens (`app/src/styles/tokens.css`)
- **Lucide** icons and the Plus Jakarta Sans font
- **Vitest** for tests
- **Node.js + Express + MongoDB** API in `backend/` for accounts and user data; the course catalogue stays a JSON file in the app

## Repository layout

```
linkbery-groupproject/
├── app/              the React application (see app/README.md for details)
├── backend/          the Node.js API (see backend/README.md)
├── docs/screenshots/ images used in this README
├── legacy/           the original static HTML/CSS site, kept for reference
└── linkbery.csv      source list of Coursera courses
```

Inside `app/`:

| Folder | Contents |
|---|---|
| `src/data/` | `courses.json` (generated) and `paths.json` (learning paths) |
| `src/lib/` | Data logic and the API client: search, recommendations, auth, saved courses, compare, paths, progress |
| `src/hooks/` | React hooks over `lib/` |
| `src/components/` | Shared UI: header, footer, course cards, filters, compare bar |
| `src/pages/` | One component per page |
| `scripts/` | The course data build script and extra course data |

**Full project documentation:** [`docs/PROJECT.md`](docs/PROJECT.md) covers the frontend, backend, data model, API, security and deployment.

Other documents describe the parts in detail:

- [`app/CONTRACT.md`](app/CONTRACT.md): the course data format and every function the UI can call.
- [`app/DESIGN.md`](app/DESIGN.md): the visual design rules, so new pages match the rest of the site.
- [`backend/API.md`](backend/API.md): every API endpoint, its request and response shapes and the error format.

## Course data

The course list is built from three sources and checked by `npm run data`:

1. `linkbery.csv`: Coursera certificates and specializations
2. courses from the original Linkbery site
3. `app/scripts/sample-courses.json`: extra real courses from other platforms, marked as `sample`

Ratings and review counts come from the providers. Courses without a known rating show
"No rating yet". Course details can change on the provider's site, so always check there
before enrolling.

To add a course or a learning path, see [`app/README.md`](app/README.md#adding-content).

## Deployment

`npm run build` produces a static site in `app/dist/` that any static host can serve.
Single-page app routing is already configured for **Vercel** (`app/vercel.json`) and
**Netlify** (`app/public/_redirects`). The host must also forward `/api/*` to the API;
see [`app/README.md`](app/README.md#deploying).

## Known limitations

- The compare list and the theme are kept per browser.
- Email addresses aren't verified yet, and there is no password reset by email.
- The AI skill matching needs the Ollama server (`OLLAMA_URL`) to be running; otherwise it uses keyword matching.
- Only Coursera courses have ratings, so the other platforms show "n/a" in Insights.
- Four degree programmes in `linkbery.csv` are skipped because their rows contain
  inconsistent data.
