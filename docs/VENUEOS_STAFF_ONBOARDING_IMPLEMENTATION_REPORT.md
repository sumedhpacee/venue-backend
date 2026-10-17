# Staff Onboarding — Implementation Report

**Date:** 2026-10-16  
**Plan:** Revised VenueOS Staff Onboarding (accept ≠ password change; RBAC authoritative; NEW_VENUE only)

## Migration

| Item | Result |
|------|--------|
| File | `scripts/migrations/venue/049_staff_onboarding.sql` |
| Runner | `node scripts/run-venue-migration.js 049_staff_onboarding.sql` |
| Target | `NEW_VENUE_DB_URL` host `ep-patient-lake-…` |
| Applied | **Yes** — columns verified: `must_change_password`, `email_status`, `display_name`, `invited_by_staff_account_id` |
| PACEE / lucky-leaf | Not targeted; runner host guards passed |
| Env caveat | `DATABASE_URL` and `VENUE_DATABASE_URL` were **unset** in `.env` at apply time — equality refuse vs PACEE/legacy could not be double-checked; host was confirmed `patient-lake` (not late-heart / lucky-leaf) |
| Password columns in Postgres | Only `must_change_password` (boolean flag) — **no password secrets stored** |

## Backend files changed / added

- `scripts/migrations/venue/049_staff_onboarding.sql`
- `src/config/firebase-admin.js` — createUser, getByEmail, setup link, disable, password update
- `src/pacee-venue/services/venue-email.service.js` — Resend / log mode + role email
- `src/pacee-venue/services/venue-permission-labels.js` (+ test)
- `src/pacee-venue/services/venue-invites.service.js` — create/resend/revoke/accept/me/directory
- `src/pacee-venue/controllers/venue-invites.controller.js`
- `src/pacee-venue/routes/venue-invites.routes.js` — + resend
- `src/pacee-venue/routes/venue-staff.routes.js` — `/me`, password-changed, RBAC GET `/`
- `src/pacee-venue/middleware/venue-must-change-password.middleware.js`
- `src/pacee-venue/middleware/venue-rbac.middleware.js` — gate inside `loadVenueAccess`
- `src/pacee-venue/services/venue-bootstrap.service.js` — email-link staff accounts
- `src/pacee-venue/controllers/venue-bootstrap.controller.js` — sync returns `mustChangePassword`, `pendingInvites`
- `src/middleware/venue-auth.middleware.js` — optional suffixes
- `.env.example` — email / invite mode vars
- `docs/VENUEOS_STAFF_ONBOARDING.md`

## APIs

| Method | Path | Notes |
|--------|------|-------|
| POST | `/invites` | Provision Firebase + staff_accounts + pending invite + email |
| POST | `/invites/:id/resend` | Resend email; rotate temp password only if `must_change_password` |
| POST | `/invites/:id/revoke` | Revoke; deactivate assignment; disable Firebase only if orphan |
| POST | `/invites/accept` | Explicit accept → active assignment (not password-change) |
| GET | `/staff/me` | `mustChangePassword` + pending invites |
| POST | `/staff/me/password-changed` | Clears flag only |
| GET | `/staff` | **RBAC directory** (assignments), not `venue_staff` |
| POST | `/sync` | Returns mustChangePassword + pendingInvites; invitees ≠ new owners |

## Frontend files

- `lib/api.ts` — invite/resend/me/password helpers
- `lib/api/auth.ts` — sync types
- `lib/postAuthRoute.ts` (+ `postAuthRoute.test.mjs`)
- `app/(auth)/login/page.tsx` — post-auth routing
- `app/(auth)/register/page.tsx` — same
- `app/(auth)/change-password/page.tsx`
- `app/accept-invite/page.tsx`
- `components/auth/AuthGuard.tsx` — force change-password; block profile-setup for invitees
- `components/staff/InviteStaffDrawer.tsx` — API roles
- `app/(app)/staff/page.tsx` — RBAC list, email status, resend/revoke

## Email configuration (manual)

**Blocker for live email:** `RESEND_API_KEY` is not set. Invites still provision; `email_status=failed` until configured.

Required for production email:

```bash
RESEND_API_KEY=re_xxx
VENUE_EMAIL_FROM="VenueOS <onboarding@yourdomain.com>"
VENUE_APP_URL=https://your-venueos-host
VENUE_INVITE_CREDENTIAL_MODE=setup_link   # or temp_password
```

Local without Resend:

```bash
VENUE_EMAIL_MODE=log
```

## Tests run (actual)

| Suite | Result |
|-------|--------|
| `node --test src/pacee-venue/services/venue-permission-labels.test.js` | **pass** (2) |
| `node --test lib/postAuthRoute.test.mjs` (venue) | **pass** (3) |
| `pnpm lint` (venue) | **pass** with pre-existing warnings elsewhere |
| Full E2E owner→manager→staff with real email | **Not run** — needs Resend + Firebase invitee accounts + running servers with auth |

## Remaining gaps / setup

1. Set `RESEND_API_KEY` (or `VENUE_EMAIL_MODE=log`) and `VENUE_APP_URL` in backend `.env`.
2. Restart backend after pull so new routes load.
3. Optionally set `DATABASE_URL` / `VENUE_DATABASE_URL` in env so future migration refuse-checks can compare fingerprints (not required for patient-lake host guard).
4. Manual E2E once email works: owner invites manager → accept → manager invites staff → accept → overview.
5. `venue_staff` legacy CRUD still exists for display modules; onboarding access is RBAC-only.

## PACEE

No PACEE auth or `DATABASE_URL` schema changes. VenueOS identities remain `staff_accounts.firebase_uid`.
