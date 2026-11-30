# Women360 — API server

Node.js + TypeScript + Express + Prisma (PostgreSQL) backend for Women360,
built against the domain model in `Documentation/SRS.pdf` and the
frontend's existing `src/types/index.ts`. See `/CLAUDE.md` at the repo
root for the product-wide standard this must keep meeting.

## Stack

Express 4 · TypeScript · Prisma 5 (PostgreSQL) · Zod validation · JWT
access tokens + rotating opaque refresh tokens · Argon2id password hashing
· Helmet + CORS + per-route rate limiting · Pino structured logging ·
Vitest + Supertest.

## Layout

```
prisma/schema.prisma   Data model (see the file's own header comment for scope notes)
prisma/seed.ts         Local/demo seed data — never run against production
src/config/env.ts      Validated environment configuration (fails fast on bad config)
src/lib/               Cross-cutting: prisma client, jwt, password hashing, errors,
                        response envelope, logging, audit log helper
src/middleware/        requireAuth, requireRole (RBAC), validate (zod), error handling,
                        rate limiting, request logging
src/modules/<domain>/  One folder per bounded context: <domain>.routes.ts (wiring),
                        <domain>.service.ts (business logic + data access),
                        <domain>.validation.ts (zod schemas)
tests/                 Vitest unit/integration tests
```

Every module follows the same shape, so a new domain is: a Prisma model,
a `<domain>.validation.ts`, a `<domain>.service.ts`, a `<domain>.routes.ts`,
and one line in `src/modules/router.ts`.

## Setup

```bash
cp .env.example .env        # fill in real secrets — never commit .env
docker compose up -d        # local Postgres only; not a deployment topology
npm install
npm run prisma:migrate      # creates the schema in your local database
npm run seed:demo           # optional: the three demonstration accounts with sample data
npm run dev                 # starts the API on http://localhost:4000
```

`npm run seed:demo` creates `demo.woman@women360.demo`, `demo.coach@women360.demo` and `demo.admin@women360.demo` (passwords in
`prisma/seedDemo.ts`; they are published, so these accounts are deliberately low-power and the administrator is read-only). It runs on a
local database, and on a hosted one only with `SEED_DEMO_ACCOUNTS=true`. The older `npm run prisma:seed` (local only) creates
`admin@women360.local`, `coach.meera@women360.local` and `sarah.menon@women360.local`. Real administrators are made with
`npm run create-admin`, never through the API.

Optional settings that switch features on (clinical content, the AI chat, email, web push, two-factor) are listed in the root
[`README.md`](../README.md#switches) and validated in `src/config/env.ts`.

## Scripts

`npm run dev` · `npm run build` · `npm start` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run prisma:migrate` (new
migration in development) · `npm run prisma:migrate:deploy` · `npm run seed:demo` · `npm run create-admin` · `npm run push:keys` (web-push
keys) · `npm run mail:check` · `npm run backup` / `npm run backup:verify` · `npm run prisma:studio` (visual database browser).

Every new table needs `ALTER TABLE "<name>" ENABLE ROW LEVEL SECURITY` in its migration (the launch-standard guard and
`tests/security.rls.test.ts` check it).

## Running tests

`npm test` runs against a **separate** database from your dev one
(`vitest.config.ts` hardcodes `women360_test`, not the `women360_dev`/
`women360` your `.env` points `npm run dev` at) so integration tests can
freely create and delete real rows without touching data you're looking
at in the app. That database doesn't exist by default — create it once:

```bash
# If you're on docker-compose.yml's default credentials (user/password
# both "women360"), just create the extra database in that same instance:
psql -U women360 -h localhost -c "CREATE DATABASE women360_test;"
DATABASE_URL="postgresql://women360:women360@localhost:5432/women360_test?schema=public" npx prisma migrate deploy
```

Re-run the `prisma migrate deploy` line whenever a new migration is added.

## Verification status

`npm test` runs about 600 tests in 59 files against a real local PostgreSQL test database, nearly all of them integration tests that
register real users and call the live routes through Supertest: authentication and lockout, two-factor, every tracking module, coach,
family, programme and client access control (including refusals between accounts), idempotency, retention sweeps, backups and row-level
security on every table. Test files run one after another (`vitest.config.ts`), which avoids a Windows worker-thread crash and costs a few
seconds. CI runs the suite against a PostgreSQL service container, and the browser suite (`e2e/` at the repository root) drives the real
API end to end.

## Security notes

- Access tokens are short-lived JWTs (15 min default); refresh tokens are
  opaque random strings, only their SHA-256 hash is ever stored, and they
  rotate on every use — a stolen database dump alone cannot be replayed as
  a session, and a stolen-but-already-used refresh token is a dead end.
- Passwords are hashed with Argon2id (OWASP's current recommendation).
- `requireRole` enforces role-based access on the server for every
  protected route — the frontend hiding navigation by role is UX only, not
  the security boundary.
- A coach reaches a person's data only through a relationship that grants it: a woman sharing her logs (`POST /coach/sharing`, a defined
  summary, never medicines or the health profile), an administrator's programme assignment (only while it runs), or being one of a client's
  coaches (only the sections of her speciality, `src/modules/clients/access.ts`). Every refusal is audited as a `security.*` event.
- Family access is re-checked on every request (`src/modules/family/acting.ts`): view-only access never writes, and account, export,
  reproductive and sharing routes are never reachable on someone else's behalf.
- Sign-in lockout (per account and per address) lives in the database, access tokens end immediately on a password change or "sign out
  everywhere", and administrators need two-factor in production.
- Nothing in `src/lib/logger.ts`'s redaction list, or the audit log, ever
  captures a password, token, or health-record value — the audit log
  records that an action happened, never its payload.
- Auth endpoints are rate-limited separately and more tightly than the
  rest of the API (`src/middleware/rateLimit.ts`).

## What's deliberately not here yet

File uploads and object storage (nothing is uploaded today), two-way messaging (needs a conversation model), and the items of the mentor's
specification listed in [`docs/SUPER_HEALTH_SPEC_STATUS.md`](../docs/SUPER_HEALTH_SPEC_STATUS.md) (phone sign-in, payments, WhatsApp).
Email works once `BREVO_API_KEY` or `SMTP_URL` is set; until then nothing is sent.
