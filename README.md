# Women360

Women360 is a preventive health and wellness app, built mainly for women and their families. People track their cycle, food, movement, sleep,
mood, habits, goals, medicines and appointments in a few taps, and the app turns their own records into early, practical prevention
(check-up reminders, patterns worth discussing with a doctor, habit ideas). Coaches work with clients through the same records, and every
part of it is built around consent: each person decides who sees what.

- Website: https://women-360.vercel.app
- API: https://women360-api-9x37.onrender.com (health check at `/health`)

Read [`CLAUDE.md`](./CLAUDE.md) before changing anything: it is the quality bar for this repository and records the reasoning and the traps
behind every feature. The owner's launch checklists are mapped in [`docs/LAUNCH_STANDARD.md`](./docs/LAUNCH_STANDARD.md).

## What it does

**For a woman (or anyone 13+ tracked through a family profile)**
- Daily logging: cycle (predictions as a range from her own cycles, never a contraception signal), meals with optional vitamins and
  minerals, water, fruit and veg, caffeine and alcohol, activity from a catalog with calorie estimates, steps (typed, from Health Connect on
  Android, or imported from Apple Health / CSV), sleep, mood, medicines with doses, appointments and measurements.
- Habits with a one-tap tick and forgiving streaks; goals with a finish line; daily targets for every nutrient and weekly or daily minutes
  for walking, cardio, strength, yoga and physiotherapy.
- Insights and a PDF health report; Senior Mode, which swaps the navigation for large, plain-language tiles she chooses.
- Health advisor: small preventive habit ideas from her own logs, each added as a habit or goal in one tap.
- Game mode (off unless she turns it on): points, levels, daily quests and a run that never takes anything away.
- Guided programmes: a coach-led plan of daily tasks over a set number of days, when an administrator has published one.
- Family: profiles she keeps for relatives who don't use the app, and view-only or view-and-update access between accounts, which the
  owner of the records offers as an invitation and can stop at any time.
- Her data: download everything, delete the account, see what her coaches recorded and remove any coach.
- "For my appointment": a summary of her own logs a doctor usually asks for, with her questions, to copy or save as a PDF; an optional PIN
  lock for a shared phone; and a helpline and her emergency contact one tap away when she logs a very hard day.

**For a coach** (`/coach`)
- Clients: add a client during a consultation with her consent and record the assessment (details, measurements with BMI and waist-hip
  ratio, lifestyle, medical, menstrual and dietary history with a 24-hour recall) and consultations with plans and follow-ups. A practice
  has several coaches, each with specialities, and each sees only the parts of a client's record that match. A one-time link lets the client
  claim her record and use the app.
- Today: follow-ups due or overdue, clients who have gone quiet, habits clients just took up, and programme help requests, each one click
  from the record.
- Suggest habits at a consultation (the client adds each in one tap, and the coach sees how often she does it), progress charts across
  visits, a lifestyle section pre-filled from the client's own logs, and a printable one-page plan to hand her.
- Programme participants: build, publish and adjust their plans, answer help requests, write reviews.
- People who chose to share their own logs.

**For an administrator** (`/admin`)
- Service status, anonymous usage counts, users and roles, coaches and their specialities, programmes and the reviewed task library, Learn
  content, feedback and the audit log.

Some features are switched off until they are ready (see [Switches](#switches)): check-up schedules, "worth discussing with a doctor"
patterns, activity plans and Learn wait for a clinician's review; the AI chat and the AI part of the advisor wait for an API key.

## Stack

| | |
| --- | --- |
| Web app (repository root) | React 18, TypeScript, Vite, Tailwind CSS, React Router, Recharts, Lucide, Motion |
| API ([`server/`](./server/README.md)) | Node.js, Express, TypeScript, Prisma, PostgreSQL, zod, JWT with rotating refresh tokens, Argon2id |
| Android | Capacitor shell that loads the website (`android/`) |
| Hosting | Vercel (web), Render (API), Supabase (PostgreSQL) |
| Tests | Vitest (web and API), Supertest, Playwright with axe-core |

## Repository layout

```
src/                      Web app
  features/<area>/        One folder per screen or product area (dashboard, cycle, nutrition, coach, admin, family, ...)
  components/ui/          Design-system primitives (Button, Input, NumberField, Modal, Tabs, Toast, states, ...)
  components/layout/      App shell, sidebar, bottom bar, Senior Mode navigation, staff shell
  services/               The only code that talks to the API (apiClient.ts handles auth, refresh, retries, idempotency)
  context/ hooks/ lib/    App-wide state, hooks and pure helpers (most with unit tests beside them)
  config/navigation.ts    Every menu, and the one rule for which screens show (navVisible)
server/                   API: src/modules/<domain>/ (routes, service, validation), prisma/ (schema, migrations, seeds), tests/
e2e/                      Playwright browser tests against the real API and database
docs/                     Operations, launch standard, craft, incidents, analytics, release notes, spec status
android/                  Capacitor Android project
scripts/                  The launch-standard guard (npm run check:compliance)
```

## Getting started

You need Node.js 20 and PostgreSQL (the API's `docker-compose.yml` starts one locally). Both processes must run: the web app has no mock
data and talks to the real API.

```bash
# 1. API
cd server
cp .env.example .env            # fill in the secrets; never commit .env
docker compose up -d            # local PostgreSQL
npm install
npm run prisma:migrate          # create the schema
npm run seed:demo               # optional: the three demonstration accounts, with sample data
npm run dev                     # http://localhost:4000

# 2. Web app (new terminal, repository root)
cp .env.example .env.local      # VITE_API_BASE_URL=http://localhost:4000/api/v1
npm install
npm run dev                     # http://localhost:5173
```

Register a new account, or sign in with a demonstration account: `demo.woman@women360.demo`, `demo.coach@women360.demo` or
`demo.admin@women360.demo` (passwords in `server/prisma/seedDemo.ts`; they are published on purpose, so these accounts are deliberately
low-power and the demo administrator is read-only). Coach accounts are made by an administrator; administrator accounts only by an operator
with `npm run create-admin` in `server/`.

## Switches

Set on the API (`server/.env` locally, Render in production). Everything works without them; each only turns a feature on.

| Setting | What it turns on |
| --- | --- |
| `CLINICAL_CONTENT=true` | Check-up schedules, "worth discussing with a doctor" patterns, condition guidance, activity plans, explain-this cards and Learn. Leave off until a clinician has reviewed them. |
| `CHATBOT_ENABLED=true` and `ANTHROPIC_API_KEY` | "Ask Women360" (the AI chat) and the AI ideas in the health advisor. |
| `BREVO_API_KEY` (or `SMTP_URL`), `APP_URL` | Email: password reset, address confirmation, alerts to the administrator. Without it no email is sent. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Reminders while the app is closed (web push). Generate with `npm run push:keys`. |
| `TWO_FACTOR_ENCRYPTION_KEY` | Two-factor sign-in. |
| `SEED_DEMO_ACCOUNTS=true` | Lets `npm run seed:demo` run against a hosted database. |
| `VITE_GA_MEASUREMENT_ID` (web) | Google Analytics on the public pages only, after the visitor accepts. |

The full list, with defaults, is in `server/src/config/env.ts`.

## Testing

```bash
npm test                          # web unit tests
npm run lint
npm run check:compliance          # the launch-standard guard: secrets, licences, required pages, RLS on new tables, ...
cd server && npm test             # API tests against a separate local test database (women360_test)
npm run e2e                       # browser tests (starts both servers itself; see playwright.config.ts)
```

The API suite has about 600 tests across 59 files, including access control between accounts, coaches and family members. The browser
suite (22 files) covers public pages, the main journeys of every role, switched-off features, server failures, phone and tablet layouts,
Senior Mode, and an axe-core accessibility audit of every screen in light and dark. CI (`.github/workflows/ci.yml`) runs lint, typecheck,
tests, build and the browser suite on every push and pull request to `main`; a nightly workflow (`backup.yml`) backs up the database
and verifies the restore once its secrets are set.

## Deploying and running

Vercel builds the web app; Render deploys the API from `render.yaml`, which builds it, applies the migrations and refreshes the
demonstration accounts. What only the owner can do (keys,
email, the uptime monitor, backups, store listings) and how to do it is in [`docs/OPERATIONS.md`](./docs/OPERATIONS.md) and
[`docs/OWNER_CHECKLIST.md`](./docs/OWNER_CHECKLIST.md). Incidents follow [`docs/INCIDENTS.md`](./docs/INCIDENTS.md).

## Documentation

| | |
| --- | --- |
| [`CLAUDE.md`](./CLAUDE.md) | The engineering and product standard, and how each feature works and why |
| [`docs/LAUNCH_STANDARD.md`](./docs/LAUNCH_STANDARD.md) | Every launch checklist item and what Women360 does about it |
| [`docs/CRAFT.md`](./docs/CRAFT.md) | Motion, typography, touch and interaction rules |
| [`docs/OPERATIONS.md`](./docs/OPERATIONS.md) | Running the live service |
| [`docs/OWNER_CHECKLIST.md`](./docs/OWNER_CHECKLIST.md) | What still needs the owner |
| [`docs/INCIDENTS.md`](./docs/INCIDENTS.md) | Service levels, rollback, restore and breach steps |
| [`docs/ANALYTICS.md`](./docs/ANALYTICS.md) | What is counted and what is never sent |
| [`docs/RELEASE_NOTES.md`](./docs/RELEASE_NOTES.md) | How to write the in-app release notes |
| [`docs/PRODUCT_REVIEW.md`](./docs/PRODUCT_REVIEW.md) | The product read as a buyer, the founder and a competitor would: what was found, fixed and left |
| [`docs/SUPER_HEALTH_SPEC_STATUS.md`](./docs/SUPER_HEALTH_SPEC_STATUS.md) | The mentor's specification, mapped to what is built and what is not |
| [`docs/DMCA.md`](./docs/DMCA.md) | DMCA agent registration |
| [`server/README.md`](./server/README.md) | The API: layout, setup, tests, security notes |

## Known limits

- Clinical content (check-up schedules, condition patterns, activity plans, the AI briefs) is written from named guidelines but has not
  been reviewed by a clinician; it stays switched off or marked as a draft until it is.
- No email is sent until `BREVO_API_KEY` (or `SMTP_URL`) is set on the API, so a forgotten password can't be recovered by email until then.
- The Android app is built but not yet verified on a device, and there is no iPhone app (Apple Health needs a native iOS app).
- Messages are read-only; there is no two-way messaging model yet.
- With view-only family access the logging buttons still show; a change is refused with an explanation.
- From the mentor's specification, phone sign-in, payments, WhatsApp, other languages (held until launch), meal plans and AI summaries are not built
  (see [`docs/SUPER_HEALTH_SPEC_STATUS.md`](./docs/SUPER_HEALTH_SPEC_STATUS.md)).
