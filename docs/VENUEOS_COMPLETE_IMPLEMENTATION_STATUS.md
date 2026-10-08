# VenueOS Complete Implementation Status (Phases 1–11)

Standalone VenueOS on `NEW_VENUE_DB_URL`. **Phases 12–13 not implemented.**

## Phase status

| Phase | Domain | Status |
|-------|--------|--------|
| 1–4 | Inventory, RBAC, Org/Invites, Bookings/Facilities | DONE |
| 5 | Memberships | DONE |
| 6 | Academies | DONE |
| 7 | Equipment / Maintenance / Events | DONE |
| 8 | Finance | DONE |
| 9 | Venue Setup | DONE |
| 10 | Growth | DONE |
| 11 | Support / Audit / Reports | DONE |
| 12–13 | Final polish / remaining | **NOT STARTED** |

## Phase 9–11 tables → entrypoints

| Table | Entrypoint | Notes |
|-------|------------|-------|
| venue_hours | GET/PUT `/venue-setup/hours` | UNIQUE per day; **no sync** to `venues.open_time/close_time` |
| venue_settings | GET/PATCH `/venue-setup/settings` | One row per venue |
| venue_policies | GET/POST/PATCH `/venue-setup/policies` | Deactivate via `active=false` |
| venue_legal_entities | CRUD without archive | No status column in DDL |
| venue_bank_accounts | list/create/update | At most one primary (409); no hard delete |
| campaigns | `/campaigns` | `credits_used` not synced to ledgers |
| growth_credit_ledger | GET/POST `/growth-credits` | Append-only |
| ad_wallet_ledger | GET/POST `/ad-wallet` | Append-only |
| support_tickets | `/support/tickets` | |
| audit_events | GET `/audit-logs` | Read-only; writes via existing `writeAuditEvent` |

## Permissions (048 applied)

`venue_setup.read/manage`, `campaigns.read/manage`, `growth_credits.read/post`, `ad_wallet.read/post`, `support.read/manage`, `audit.read`

## Migrations

- `048_venueos_phases_9_11_permissions.sql` — **applied**

## Frontend wired

- `/venue-setup`, `/campaigns`, `/credits`, `/ad-wallet`, `/growth`
- `/support`, `/audit`, `/reports`

## Ambiguities / gaps

1. **venue_hours ↔ venues.open_time/close_time**: not synchronized (PACEE contract preserved; documented in service).
2. **campaigns.credits_used**: not synced to growth_credit_ledger (deferred by prior decisions).
3. **Legal entities / bank accounts**: no archive column — update only; bank primary enforced by partial unique index.
4. **Ledger entry_type / reference_type**: free text (no DB enums).
5. Growth Studio opportunities/activity CTAs remain lightweight/static; metrics from APIs.
6. Support knowledge-base articles remain static help content.
7. Settings page team invite UI may still overlap mock; Venue Setup is the Phase 9 surface.

## Checks

- Migration 048 applied
- Venue module import OK
- Routes mounted in `pacee-venue/index.js`
