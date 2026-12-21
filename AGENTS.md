# DOPA Faculty Management System — Agent Notes

Internal tool for DOPA Coaching (Calicut): faculty management, session tracking,
salary calculation, and academics/Integrated-School (IG) management.

## Architecture (important)

Two parallel backends exist — **keep them in sync** when changing business logic:

1. **`client/`** — Next.js 15 App Router. The **production deployment (Vercel)**
   serves API routes from `client/src/app/api/**` which talk to MongoDB Atlas
   directly via `client/src/lib/{models,services}`. `NEXT_PUBLIC_API_URL` is empty
   in production (same-origin `/api`).
2. **`server/`** — Express + Mongoose MVC. Local-dev only (run against
   `NEXT_PUBLIC_API_URL=http://localhost:5000`); it is never deployed. See
   `DEPLOYMENT.md` for the single-target Vercel deployment.

Shared logic that is duplicated and must stay identical:
- `salary/calculator.ts` (server `src/services` ↔ client `src/lib/services`)
- `integratedSchool/conflictChecker.ts` and `timings.ts`
- Mongoose models (server `src/models` ↔ client `src/lib/models`)

## Commands

- `npm run dev` (root) — runs Express server + Next client concurrently
- `npm run typecheck` (root) — tsc on both projects (run `npx tsc --noEmit`
  inside each folder on Windows; `npm exec --prefix` swallows flags)
- `npm run seed` — seeds users/faculty/batches (uses root `.env`)
- `npm run build` — server tsc + next build

## Key business rules

- Roles: ADMIN, HR_MANAGER, ACADEMICS, CLASS_TEACHER, IG_CLASS_TEACHER, FACULTY.
  ACADEMICS (Dec 2026) is **view-only**: it opens the six entries-report screens under
  `/hr/reports` (Entries, Not Submitted, No Class, Faculty Hours, Class + IG Sessions),
  never sees pay/TA/accommodation, and every write endpoint refuses it. Its allowed
  paths are listed in `client/src/app/hr/layout.tsx` (`ACADEMICS_PATHS`). The
  Academics Manager / IG Academics Manager roles were removed (Sept 2026);
  accounts still holding them are refused at login/SSO/refresh until reassigned.
- **Salary is ON HOLD (Oct 2026):** only entries + reports are live. `SALARY_ENABLED`
  (`client/src/lib/constants/features.ts`, env `NEXT_PUBLIC_SALARY_ENABLED=true`) hides
  the salary UI and makes `/api/hr/salary/**` return 503. No salary code/data was removed.
  Exception: TEMPORARY faculty (from/to date-range pay) stay live for Admin/HR via
  `SALARY_TEMPORARY_ENABLED` (on by default; `NEXT_PUBLIC_SALARY_TEMPORARY_ENABLED=false` turns it off) and
  `salaryAllowed()` — range calculate, approve (route also checks the faculty is TEMPORARY) and the RANGE-only
  report; month pay, payable days, carry-forward and the faculty's own salary view stay on hold. Labels for
  those screens come from `SALARY_LABELS` in `features.ts`.
- Salary preview (`persist=false`) must be pure; only approval writes
  audit logs / carry-forward balances. Carry-forward stores the running
  combined total; surplus months reduce the accumulated deficit.
- AuditLog is append-only — never update or delete audit documents.

## Conventions

- All API responses: `{ error: string }` on failure; mutations require
  Bearer access token; refresh token lives in an httpOnly cookie under
  `/api/auth`.
- ObjectId params are validated before queries; whitelisted field picks
  prevent mass assignment on Faculty/Contract/User updates.

## Temporary: CPU per route (Dec 2026)

`client/src/instrumentation.ts` installs `client/src/lib/requestTiming.ts`, which receives Next.js's own
OpenTelemetry request spans (three `@opentelemetry/*` packages): every request the server
handles (API routes and page renders) logs `[timing] GET /api/... 200 cpu=12ms wall=80ms` and adds to
per-day, per-route totals in the `request_timings` collection (expire after 35 days), because Vercel
Hobby has no per-route CPU view and keeps logs 1 hour. Report: `npx tsx scripts/timing-report.ts 7`
(from `client/`). Remove the three files and the `@opentelemetry/*` packages once the heavy routes are known.
