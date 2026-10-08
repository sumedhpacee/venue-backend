# VenueOS Backend API Audit

Read-only audit of `pacee-backend` against the finalized VenueOS database model (including migration `044_venueos_finalized_rules.sql`).  
**No code, migrations, or database changes were made during this audit.**

Date context: post-044 schema on VenueOS; dashboard module at `src/pacee-venue/`.

---

## 1. Executive Summary

**Overall status: PARTIAL / EARLY**

The backend has a working **owner-scoped venue dashboard** (`/api/v1/venue-dashboard/*`) that uses PACEE Firebase auth (`users.id`) and `venues.owner_id`. It operates on **legacy PACEE tables** copied into the venue DB (`venues`, `bookings`, `venue_pricing`, `venue_staff`, `venue_feedback`, etc.).

Almost none of the **new VenueOS tables** created for organisations, RBAC, facilities, guests, invoices, refunds, ledgers, etc. are used by application code. Those rules exist **only at the database layer** (or not at all in the API).

**Major gaps**
- No organisations / staff_accounts RBAC APIs; auth model is still “PACEE user = venue owner”.
- No facilities, allocations, venue_hours, pricing_rules, walk-in guests, invoices, refunds, memberships, events, ledgers, campaigns APIs.
- Config still points at `VENUE_DATABASE_URL` (fallback `DATABASE_URL`), not `NEW_VENUE_DB_URL`.
- Venue profile updates write PACEE `venues.open_time` / `close_time` instead of `venue_hours`.
- Pricing dashboard writes `venue_pricing` only (aligned with PACEE contract for player price, but no `pricing_rules.status` model).

**Critical risks**
1. **HIGH — DB config:** `db-venue.js` does not use `NEW_VENUE_DB_URL`; if `VENUE_DATABASE_URL` is unset it falls back to `DATABASE_URL` (PACEE). Current `.env` may leave the dashboard pointed at the wrong/missing DB.
2. **HIGH — Auth model mismatch:** Finalized rule is VenueOS staff ≠ PACEE users; live dashboard requires a PACEE `users` row and `venues.owner_id`.
3. **MEDIUM — Multi-venue nondeterminism:** Most controllers resolve venue with `LIMIT 1` (no `ORDER BY`); dashboard overview uses oldest venue. Multi-venue owners get an arbitrary venue.
4. **MEDIUM — Cancel without 24h rule:** Venue cancel sets `bookings.status = 'cancelled'` with no 24h utilization check and no `refunds` row.

---

## 2. Existing VenueOS API Inventory

Auth for all rows below: Firebase `requireAuth` → PACEE `users.id` as `req.userId`, then `venues.owner_id = req.userId`.

| Method | Route | Module | Tables | Auth | Authorization | Status |
|--------|-------|--------|--------|------|---------------|--------|
| GET | `/api/v1/venue-dashboard/overview` | venue-dashboard | venues, bookings, … | requireAuth | owner_id | LIVE |
| GET | `/api/v1/venue-dashboard/venue` | venue-dashboard | venues, venue_sports, sports | requireAuth | owner_id | LIVE |
| PUT | `/api/v1/venue-dashboard/venue` | venue-dashboard | venues (incl. open_time/close_time) | requireAuth | owner_id | LIVE / RULE GAP |
| GET | `/api/v1/venue-dashboard/bookings` | venue-bookings | bookings, users, sports | requireAuth | owner_id + venue_id | LIVE |
| GET | `/api/v1/venue-dashboard/bookings/:id` | venue-bookings | bookings, users, sports | requireAuth | owner_id + booking.venue_id | LIVE |
| DELETE | `/api/v1/venue-dashboard/bookings/:id` | venue-bookings | bookings | requireAuth | owner_id + booking.venue_id | LIVE / RULE GAP (no 24h) |
| GET | `/api/v1/venue-dashboard/pricing` | venue-pricing | venue_pricing | requireAuth | owner_id | LIVE |
| POST | `/api/v1/venue-dashboard/pricing` | venue-pricing | venue_pricing | requireAuth | owner_id | LIVE |
| PUT | `/api/v1/venue-dashboard/pricing/:id` | venue-pricing | venue_pricing | requireAuth | owner_id + slot.venue_id | LIVE |
| DELETE | `/api/v1/venue-dashboard/pricing/:id` | venue-pricing | venue_pricing | requireAuth | owner_id + slot.venue_id | LIVE |
| GET | `/api/v1/venue-dashboard/calendar/slots` | venue-calendar | venues, bookings, venue_pricing | requireAuth | owner_id | LIVE |
| GET | `/api/v1/venue-dashboard/calendar/month` | venue-calendar | bookings | requireAuth | owner_id | LIVE |
| GET | `/api/v1/venue-dashboard/staff` | venue-staff | venue_staff | requireAuth | owner_id | LIVE (directory only) |
| POST | `/api/v1/venue-dashboard/staff` | venue-staff | venue_staff | requireAuth | owner_id | LIVE (not RBAC) |
| PUT | `/api/v1/venue-dashboard/staff/:id` | venue-staff | venue_staff | requireAuth | owner_id + staff.venue_id | LIVE |
| DELETE | `/api/v1/venue-dashboard/staff/:id` | venue-staff | venue_staff (soft is_active) | requireAuth | owner_id + staff.venue_id | LIVE |
| GET | `/api/v1/venue-dashboard/customers` | venue-customers | bookings, users | requireAuth | owner_id | LIVE (aggregate, not venue_customers table) |
| GET | `/api/v1/venue-dashboard/customers/:id/history` | venue-customers | bookings, sports | requireAuth | owner_id + user+venue | LIVE |
| GET | `/api/v1/venue-dashboard/reviews` | venue-reviews | venue_feedback, users | requireAuth | owner_id | LIVE |
| POST | `/api/v1/venue-dashboard/reviews/:id/reply` | venue-reviews | venue_feedback | requireAuth | owner_id + review.venue_id | LIVE |
| GET | `/api/v1/venue-dashboard/reports/revenue` | venue-reports | bookings | requireAuth | owner_id | LIVE |
| GET | `/api/v1/venue-dashboard/reports/sports` | venue-reports | bookings, sports | requireAuth | owner_id | LIVE |
| GET | `/api/v1/venue-dashboard/reports/peak-hours` | venue-reports | bookings | requireAuth | owner_id | LIVE |
| GET | `/api/v1/venue-dashboard/reports/monthly` | venue-reports | bookings | requireAuth | owner_id | LIVE |

**VenueOS endpoints found: 27** (all under `/api/v1/venue-dashboard`).

### B. Existing PACEE APIs (must remain untouched for player contract)

Mounted in `src/app.js`: `/api/v1/auth`, `/profile`, `/venues`, `/bookings`, payments (`create-payment-order`, `verify-payment`, webhook), chat, matches, notifications, discover, groups, sports, competitive-rating, play-calls, users/blocks, reports.

### C. Shared

- Firebase auth + `users` lookup (`auth.middleware.js` → `DATABASE_URL` via `db.js`).
- `venues` / `bookings` / `venue_pricing` / `venue_feedback` used by both consumer and dashboard (same logical PACEE schema on the venue DB copy).

---

## 3. Finalized Rule Compliance

| Rule | Expected | Current Backend | Status | Evidence |
|------|----------|-----------------|--------|----------|
| Org has VenueOS owner | staff_accounts / org RBAC | Uses PACEE `users` + `venues.owner_id` | MISSING | No organisations/staff_accounts code |
| One venue ↔ one org | API ownership tree | No org concept | MISSING | — |
| Owner operates all org venues | Org-wide scope | Single venue via LIMIT 1 | MISSING / RISK | Controllers `resolveVenueId` |
| Manager/staff venue scope | staff_assignments | Not implemented | MISSING | — |
| Staff ≠ PACEE users | VenueOS login | requireAuth → PACEE users | RISK | `auth.middleware.js`, resolveVenueId |
| staff_accounts RBAC authoritative | RBAC tables | venue_staff directory only | MISSING | `venue-staff.service.js` |
| venue_staff is directory only | Keep directory | Implemented as only staff system | PARTIAL | Staff CRUD on venue_staff |
| One role / one venue scope | Product limit | N/A (no RBAC) | MISSING | — |
| Staff invites 7d / statuses | pending…revoked | No invite APIs | MISSING | DB only (044) |
| venue_hours VenueOS-controlled | venue_hours table | Updates venues.open_time/close_time | RISK | `venue-dashboard.controller.js` updateVenueProfile |
| Do not replace PACEE open/close | Keep PACEE fields | Writes PACEE fields as “hours” | PARTIAL | Same |
| Facility statuses | active/inactive/archived | No facilities API | MISSING | DB only |
| Allocation kind ↔ booking_id | API + DB | No allocation API | MISSING | DB only |
| Active overlap → 409 | Catch exclusion | No allocation API | MISSING | DB constraint exists |
| Walk-in name+phone | guest/user link | Customers are bookings join users (read-only) | MISSING | `venue-customers.service.js` |
| Guest (venue_id, phone) unique | Enforce in API | No guest API | MISSING | DB only |
| Invoice exactly one customer | API validate | No invoice API | MISSING | DB only |
| venue_pricing player source | Keep | Dashboard + PACEE createBooking use it | PASS | `venue-pricing.service.js`, `bookings.service.js` |
| pricing_rules.status authoritative | Use status | No pricing_rules usage; uses venue_pricing | PARTIAL | Pricing APIs ignore pricing_rules |
| Do not use pricing_rules.active | — | N/A | PASS | Unused |
| No auto priority winner | — | N/A | PASS | Unused |
| No retroactive bookings.price | Never rewrite | Pricing updates only venue_pricing | PASS | No UPDATE bookings.price in venue module |
| booking_details.pricing_rule_id | Optional record | Unused | MISSING | — |
| Razorpay payment contract | Keep | PACEE payments service | PASS | `payments.service.js` |
| Multiple payment attempts | Allowed | PACEE flow allows | PASS | payments.booking_id not unique |
| Refunds 24h rule | Enforce | No refunds API; cancel ignores 24h | MISSING / RISK | `cancelVenueBooking` |
| payment_allocations | Internal split | Unused | MISSING | — |
| Memberships/roster/events XOR | Exactly one | No APIs | MISSING | DB only |
| events.registered_count non-authoritative | Count registrations | Unused | MISSING | — |
| Ledgers append-only | No UPDATE/DELETE | Unused in code | PASS (unused) | DB triggers would block if used wrong |
| campaigns.credits_used sync | Deferred | Unused | DEFERRED | — |
| Soft-delete / archive parents | Prefer archive | venue_staff soft; venue_pricing hard DELETE; booking cancel | PARTIAL | pricing DELETE; cancel status |
| Historical retention | Keep history | Cancel/reply keep rows | PARTIAL | — |

**Approximate rule tallies (non-deferred rows above):**  
PASS ~6 · PARTIAL ~5 · MISSING ~18 · RISK ~4

---

## 4. Database Table → API Coverage

| Table | Backend Usage | Status | Relevant Files |
|-------|---------------|--------|----------------|
| organisations | none | UNUSED | — |
| permissions | none | UNUSED | — |
| staff_accounts | none | UNUSED | — |
| roles | none | UNUSED | — |
| role_permissions | none | UNUSED | — |
| staff_assignments | none | UNUSED | — |
| staff_invites | none | UNUSED | — |
| facilities | none | UNUSED | — |
| facility_allocations | none | UNUSED | — |
| guest_customers | none | UNUSED | — |
| venue_customers | none | UNUSED | — |
| pricing_rules | none | UNUSED | — |
| smart_pricing_configs | none | DEFERRED / UNUSED | — |
| recurring_series | none | UNUSED | — |
| bulk_agreements | none | UNUSED | — |
| booking_details | none | UNUSED | — |
| closures | none | UNUSED | — |
| venue_hours | none | UNUSED | — |
| venue_settings | none | UNUSED | — |
| venue_policies | none | UNUSED | — |
| venue_legal_entities | none | UNUSED | — |
| venue_bank_accounts | none | UNUSED | — |
| payment_allocations | none | UNUSED | — |
| refunds | none | UNUSED | — |
| payment_details | none | UNUSED | — |
| invoices | none | UNUSED | — |
| invoice_lines | none | UNUSED | — |
| settlements | none | UNUSED | — |
| membership_plans | none | UNUSED | — |
| memberships | none | UNUSED | — |
| academies | none | UNUSED | — |
| academy_batches | none | UNUSED | — |
| academy_roster | none | UNUSED | — |
| equipment | none | UNUSED | — |
| equipment_issues | none | UNUSED | — |
| maintenance_tasks | none | UNUSED | — |
| events | none | UNUSED | — |
| event_registrations | none | UNUSED | — |
| campaigns | none | DEFERRED / UNUSED | — |
| growth_credit_ledger | none | UNUSED | — |
| ad_wallet_ledger | none | UNUSED | — |
| support_tickets | none | UNUSED | — |
| audit_events | none | UNUSED | — |
| venue_staff | CRUD | USED | `venue-staff.service.js` |
| venues | R/W profile, resolve | PACEE-SHARED | dashboard controllers/services |
| bookings | R + cancel | PACEE-SHARED | venue-bookings, calendar, reports, customers |
| venue_pricing | CRUD | PACEE-SHARED | venue-pricing, calendar; also PACEE bookings.service |
| venue_feedback | R + reply | PACEE-SHARED | venue-reviews |
| users | R via bookings | PACEE-SHARED | customers, bookings joins |
| sports / venue_sports | R | PACEE-SHARED | dashboard, bookings |
| payments | PACEE only | PACEE-SHARED | `payments.service.js` (not venue-dashboard) |

**Counts:** USED 1 (venue_staff) · PARTIAL/PACEE-SHARED ~8 · UNUSED ~40 · DEFERRED 2 (smart_pricing, campaigns sync)

---

## 5. Authorization / IDOR Findings

### CRITICAL / HIGH

**1. Venue DB connection target (HIGH)**  
- **Endpoint:** all `/api/v1/venue-dashboard/*`  
- **Issue:** `src/config/db-venue.js` uses `VENUE_DATABASE_URL || DATABASE_URL`. It does **not** reference `NEW_VENUE_DB_URL`. Fallback can hit PACEE.  
- **Why dangerous:** Dashboard writes (pricing, cancel, staff, venue profile) could hit the wrong database.  
- **Evidence:** `db-venue.js` lines 30–46.  
- **Fix direction:** Point VenueOS module at `NEW_VENUE_DB_URL` (or explicit alias) with no silent PACEE fallback in production.

**2. Auth model vs finalized RBAC (HIGH)**  
- **Issue:** Only PACEE Firebase users who appear as `venues.owner_id` can use VenueOS APIs. No staff_accounts login, no manager/staff scope.  
- **Why dangerous:** Blocks finalized staff product; any future staff token mapped incorrectly to `users` would break the “staff ≠ PACEE user” rule.  
- **Evidence:** `auth.middleware.js`; every controller `resolveVenueId`.  
- **Fix direction:** Separate VenueOS auth identity; keep PACEE owner bridge only where intentionally required.

### MEDIUM

**3. Multi-venue resolution nondeterminism (MEDIUM)**  
- **Issue:** `LIMIT 1` without stable ordering in most controllers; overview uses `ORDER BY created_at ASC LIMIT 1`.  
- **Why dangerous:** Owner with multiple venues may manage the wrong venue silently.  
- **Evidence:** e.g. `venue-staff.controller.js` resolveVenueId vs `venue-dashboard.controller.js`.  
- **Fix direction:** Explicit `venueId` selection + ownership/assignment check.

**4. Cancel booking without refund policy (MEDIUM)**  
- **Endpoint:** `DELETE /api/v1/venue-dashboard/bookings/:id`  
- **Issue:** Cancels regardless of 24h-before-utilization rule; no `refunds` write; does not touch `payment_status`.  
- **Evidence:** `venue-bookings.service.js` `cancelVenueBooking`.  
- **Fix direction:** Enforce 24h cutoff; create refunds against paid payments when applicable.

### LOW / mitigated IDOR

Resource updates for bookings, pricing slots, staff, and reviews generally include `AND venue_id = ${venueId}` after resolving the owner’s venue. That mitigates classic cross-venue IDOR **for the current owner-only model**, assuming `resolveVenueId` is correct. Risk rises once multi-venue or staff scopes exist without the same scoping.

**PACEE user accessing VenueOS:** Any authenticated PACEE user with `owner_id` match succeeds; PACEE users without a venue get 404. There is no separate VenueOS staff gate.

---

## 6. PACEE Compatibility Findings

### PASS
- Dashboard cancel does not rewrite `bookings.price` or `user_id`.
- Pricing CRUD targets `venue_pricing` (player source); does not update historical `bookings.price`.
- PACEE `createBooking` still prices from `venue_pricing` (`bookings.service.js`).
- No code adds `bookings.facility_id` or `bookings.guest_customer_id`.
- No code assumes `venues.organisation_id`.
- Payments remain Razorpay + `booking_id` NOT NULL in PACEE payments module.
- No VenueOS code references guest IDs as `users.id`.

### Potential violations / drifts
- **Venue hours:** Dashboard treats `venues.open_time` / `close_time` as editable VenueOS hours — conflicts with finalized “venue_hours is VenueOS schedule; PACEE fields remain for compatibility.”
- **Hard DELETE on venue_pricing:** Allowed for owner slots; PACEE contract allows this historically, but is destructive vs soft-archive preference for VenueOS parents (pricing rows are PACEE-shared).
- **Config fallback to DATABASE_URL:** Risk of writing venue dashboard mutations to PACEE if misconfigured.
- **Customers module** documents customers as PACEE-managed (true today); walk-in guest model not present — no violation yet, just missing.

### Violations
- None found that currently break booking uniqueness, payment NOT NULL, or ID types in code paths reviewed.

---

## 7. Missing APIs / Business Logic

### Organisation / Staff
- organisations CRUD + status
- staff_accounts auth/session
- roles / permissions / role_permissions
- staff_assignments (owner vs manager vs staff scope)
- staff_invites (7-day expiry, statuses)
- Keep venue_staff as directory only (already exists)

### Venue Configuration
- venue_hours CRUD (stop using open_time/close_time as VenueOS authority)
- venue_settings, venue_policies, venue_legal_entities, venue_bank_accounts

### Facilities
- facilities CRUD + status
- facility_allocations CRUD
- availability query (exclude active overlaps)
- map exclusion errors → HTTP 409
- closures / maintenance / holiday flows

### Customers
- walk-in register (name + phone)
- PACEE user lookup by phone
- guest_customers create/reuse
- venue_customers auto-create
- guest → user conversion path

### Pricing
- pricing_rules CRUD using **status** (draft/active/inactive)
- conflict detection for multiple active rules (no silent priority)
- sync active rule → venue_pricing for **new** bookings only
- optional booking_details.pricing_rule_id

### Bookings
- 24h cancel/refund gate for venue cancel
- optional facility allocations for VenueOS-created bookings (PACEE createBooking unchanged)

### Payments / Finance
- refunds API (paid only, amount ≤ paid, 24h rule)
- payment_allocations (same booking as payment)
- payment_details, invoices (+ lines), settlements

### Memberships / Academies / Events / Ops
- membership_plans/memberships, academies/batches/roster
- equipment / issues / maintenance_tasks
- events / event_registrations (count from registrations)

### Growth / Support / Audit
- campaigns (no credits_used sync yet)
- growth/ad ledgers (insert-only)
- support_tickets, audit_events

---

## 8. Recommended Implementation Order

1. **Wire VenueOS DB config** to `NEW_VENUE_DB_URL` (remove unsafe PACEE fallback for production).  
2. **Venue selection + ownership helper** (explicit venueId; keep PACEE owner bridge for current dashboard).  
3. **Organisations + staff_accounts RBAC + invites** (parallel to keeping venue_staff directory).  
4. **venue_hours** APIs (leave PACEE open/close untouched except intentional sync later).  
5. **Facilities + allocations + 409 mapping**.  
6. **Walk-in customers** (guest_customers / venue_customers).  
7. **pricing_rules.status + sync to venue_pricing** (preserve bookings.price freeze).  
8. **Refunds + 24h cancel policy** on venue booking cancel.  
9. **Invoices / bank / settlements**.  
10. Memberships, academies, events, equipment.  
11. Ledgers/campaigns/support/audit (append-only inserts).

---

## 9. Deferred Items

Do not implement yet:
- smart-pricing modes (`smart_pricing_configs.mode`)
- desk / non-Razorpay payments
- ledger `reference_type` / `entry_type` enums
- `campaigns.credits_used` automatic synchronization

---

## 10. Files Inspected

- `src/app.js`
- `src/config/db.js`, `src/config/db-venue.js`, `src/config/firebase-admin.js`
- `src/middleware/auth.middleware.js`
- `src/pacee-venue/index.js`
- `src/pacee-venue/routes/*.js` (all 8)
- `src/pacee-venue/controllers/*.js` (all 8; deep on dashboard, bookings, pricing, staff, customers)
- `src/pacee-venue/services/*.js` (all 8)
- `src/services/bookings.service.js`, `src/services/payments.service.js` (PACEE pricing/payments)
- Grep across `src/` for VenueOS table names and owner_id / venue_pricing / refunds
- `docs/VENUEOS_DECISION_TABLE.md` (rules baseline)
- Migration `044` presence (schema assumed applied per prior work)

**Runtime DB inspection:** Not required for static conclusions. `.env` currently exposes `NEW_VENUE_DB_URL` for VenueOS; `db-venue.js` still does not read it. No write queries were run for this audit.

---

## Appendix — Database-only vs API enforcement

| Concern | DB (044+) | API today |
|---------|-----------|-----------|
| Facility status enum | Yes | No API |
| Allocation kind/booking_id | Yes | No API |
| Active allocation overlap | Yes (EXCLUDE) | No 409 mapping |
| Invoice XOR customer | Yes | No API |
| Guest phone per venue | Yes | No API |
| Org/invite statuses | Yes | No API |
| pricing_rules.status | Yes | Unused; dashboard uses venue_pricing |
| Ledger append-only | Triggers | Unused |
| 24h refund | No (business rule) | Missing |
| Staff ≠ PACEE user | No (identity) | Violates by design today |
| venue_hours vs open/close | Unique day | Writes open/close |
