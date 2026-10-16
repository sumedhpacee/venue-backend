# VenueOS Staff Onboarding

Implemented per the approved staff onboarding plan (2026-10-16).

## Lifecycle

1. **Invite** (`POST /invites`) — Owner/manager with `staff.invite` provisions Firebase user (if needed) + `staff_accounts`, creates `staff_invites` (`pending`). **No active assignment yet.**
2. **Email** — Setup link (default) or temp password (`VENUE_INVITE_CREDENTIAL_MODE=temp_password`). Role + permission-derived responsibilities included.
3. **Password** — `POST /staff/me/password-changed` clears `must_change_password` only. **Does not accept the invite.**
4. **Accept** (`POST /invites/accept`) — Verifies Firebase email matches invite, invite valid, creates active `staff_assignments` in a transaction, sets invite `accepted`.
5. **Access** — RBAC via `staff_assignments` + roles. `venue_staff` is display-only and does not grant access.

## Configuration

| Env | Purpose |
|-----|---------|
| `RESEND_API_KEY` | Send onboarding email via Resend |
| `VENUE_EMAIL_FROM` | From address |
| `VENUE_APP_URL` | Login / accept-invite links |
| `VENUE_INVITE_CREDENTIAL_MODE` | `setup_link` (default) or `temp_password` |
| `VENUE_EMAIL_MODE=log` | Local: log email body, mark as sent |

Migration: `049_staff_onboarding.sql` via `node scripts/run-venue-migration.js 049_staff_onboarding.sql` (NEW_VENUE_DB_URL / patient-lake only).

## Frontend routes

- `/login` — post-auth routing via `resolvePostAuthPath`
- `/change-password` — first-login password change
- `/accept-invite` — explicit acceptance
- `/staff` — RBAC directory + pending invites (resend/revoke)

## Safety notes

- Passwords never stored in PostgreSQL.
- Firebase disable on revoke only if uid has zero active assignments.
- Managers cannot assign `owner` role (API 403).
