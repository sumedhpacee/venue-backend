# VenueOS Database Connection + Data Flow Audit

Read-only production-safety audit after merge of VenueOS frontend (`pacee-venue`) and backend (`pacee-backend` / `dev-sumedh` + `dev-divanshu`).  
**No schema, migrations, data, or application code were modified during this audit.**

Runtime probes used `NEW_VENUE_DB_URL` only (read-only `SELECT` / `information_schema`). Credentials are not reproduced here.

---

## 1. Executive Summary

**Overall verdict: PARTIAL / HIGH RISK for data correctness**

| Layer | Verdict |
|-------|---------|
| VenueOS DB connection (`db-venue.js` → `NEW_VENUE_DB_URL`) | **PASS** — no PACEE/legacy fallback |
| PACEE DB isolation (`db.js` → `DATABASE_URL`) | **PASS** in code; **RUNTIME:** `DATABASE_URL` unset in current backend `.env` |
| Frontend never holds DB URLs | **PASS** |
| Most VenueOS UI pages | **FAIL for “DB-backed”** — still mock/local state |
| Wired API slices (customers/staff/pricing/invoices) | **PARTIAL** — hit VenueOS DB, but several SQL statements **do not match live schema** |
| Auth / RBAC / org scope | **PARTIAL / FAIL** vs finalized model |

**Root cause of “website actions hit a DB but feel wrong”:**
1. Many UI actions never call the API (mock only) — success toasts ≠ persistence.
2. Actions that do hit the API go to **VenueOS** (`NEW_VENUE_DB_URL` / host `ep-patient-lake-*`), which is correct for dashboard SQL.
3. Several live API writes target **wrong column names** or omit **NOT NULL** columns vs the applied migrations → errors, silent fallbacks, or incomplete persistence.
4. Onboarding `POST /api/v1/venues` writes via PACEE `sql` / `DATABASE_URL` — **not** the VenueOS DB — so new venues created in onboarding may never appear in VenueOS unless DBs are synced.
5. Migration **045** (`staff_accounts.firebase_uid`) is **not applied** on live VenueOS DB → VenueOS staff identity path cannot work; auth falls through to PACEE `users` (and PACEE URL may be missing).

---

## 2. Database Connection Map

```
PACEE consumer APIs
    → src/config/db.js → sql
    → DATABASE_URL
    → PACEE Neon (expected: late-heart)   [currently UNSET in .env]

VenueOS dashboard APIs (/api/v1/venue-dashboard)
    → src/config/db-venue.js → venueDb
    → NEW_VENUE_DB_URL
    → VenueOS Neon (verified: ep-patient-lake-*-pooler / neondb / public)

VenueOS auth middleware (requireVenueAuth)
    → Firebase Admin (neither DB)
    → venueDb: staff_accounts by firebase_uid   [COLUMN MISSING on live DB]
    → sql: users by firebase_uid                [needs DATABASE_URL]
```

### Runtime verification (safe identifiers)

| Check | Result |
|-------|--------|
| VenueOS `current_database()` | `neondb` |
| VenueOS `current_schema()` | `public` |
| VenueOS host prefix | `ep-patient-lake-b46ick3e-pooler` |
| VenueOS has `staff_accounts`, `facilities` | yes |
| `staff_accounts.firebase_uid` | **absent** (045 not applied) |
| `invoices.total_amount` | **absent** (DDL has `amount`) |
| `refunds.booking_id` | present NOT NULL |
| PACEE `DATABASE_URL` in env | **unset** during probe |

### Connection safety search

| Variable | Active VenueOS connection? | Notes |
|----------|----------------------------|-------|
| `NEW_VENUE_DB_URL` | **YES** — only source in `db-venue.js` | Required; throws if missing |
| `VENUE_DATABASE_URL` | **NO** in `src/` | Legacy docs/migrations/runner fingerprints only |
| `DATABASE_URL` | PACEE only (`db.js`); auth + walk-in phone lookup | **Not** a venueDb fallback |
| Fallback `VENUE \|\| DATABASE` | **Removed** | Fixed earlier |

**Suspicious / legacy (not active connection code):**
- `VENUE_BACKEND_HANDOVER.md` still documents old `VENUE_DATABASE_URL` + credentials (docs risk).
- Prior `docs/VENUEOS_BACKEND_API_AUDIT.md` describes pre-fix state.
- Migration SQL headers still say “Apply only to VENUE_DATABASE_URL” (historical).
- PACEE tests set `DATABASE_URL` / `TEST_DATABASE_URL` — expected.

---

## 3. Frontend → API → Backend → Database Map

### API client

| Item | Value |
|------|-------|
| File | `pacee-venue/lib/api.ts` |
| Base | `NEXT_PUBLIC_API_URL` or default `http://localhost:5001/api/v1/venue-dashboard` |
| Auth API | `pacee-venue/lib/api/auth.ts` → `NEXT_PUBLIC_BACKEND_URL` (default `localhost:5001`) |
| Auth header | `Authorization: Bearer <Firebase idToken>` |
| DB env in frontend | **None** (PASS) |

### Mount

Backend: `src/app.js` → `/api/v1/venue-dashboard` → `src/pacee-venue/index.js`  
Auth: all dashboard routes use `requireVenueAuth`.

---

## 4. Complete Page / API / Table Matrix

| Frontend Feature | Page/Component | HTTP | API Endpoint | Backend | DB Conn | SQL/Table | Op | Status |
|------------------|----------------|------|--------------|---------|---------|-----------|-----|--------|
| Overview | `OverviewDashboard` + mockData | — | — | — | — | — | — | **MOCK** |
| Calendar | `CalendarView` + mockData | — | — | — | — | — | — | **MOCK** (API helpers unused) |
| Bookings | `BookingView` / QuickBooking | — | — | — | — | — | — | **MOCK** |
| Bulk Bookings | `bulk/page` + mockData | — | — | — | — | — | — | **MOCK** |
| Facilities | `FacilityView` + mockData | — | — | facilities APIs exist | venueDb | facilities | — | **MOCK UI** (backend unused by FE) |
| Open Matches | `OpenMatchView` + mockData | — | — | — | — | — | — | **MOCK** |
| Customers list | `customers/page` | GET | `/customers` | venue-customers | venueDb | bookings+users, guest_customers | R | **LIVE** |
| Walk-in | customers | POST | `/customers/walk-in` | venue-customers | **sql + venueDb** | PACEE users; guest/venue_customers | W | **LIVE / RISK** (needs DATABASE_URL) |
| Block guest | customers | PUT | `/customers/guests/:id` | venue-customers | venueDb | guest_customers | W | **LIVE** |
| Memberships | memberships + mock | — | — | — | — | membership_* unused | — | **MOCK** |
| Academies | academies + mock | — | — | — | — | academies* unused | — | **MOCK** |
| Payments list | payments SEED | — | — | payments API exists | — | — | — | **MOCK** |
| Refund | payments | POST | `/payments/bookings/:id/refund` | venue-payments | venueDb | refunds | W | **BROKEN WIRE** (fake BK- ids + SQL drift) |
| Invoices list/create | invoices/page | GET/POST | `/invoices` | venue-invoices | venueDb | invoices, invoice_lines | R/W | **LIVE / SCHEMA FAIL** |
| Settlements | settlements SEED | — | — | — | — | settlements unused | — | **MOCK** |
| Pricing rules | pricing/page | GET/POST/PUT | `/pricing/rules` | venue-pricing | venueDb | pricing_rules (+ sync venue_pricing) | R/W | **LIVE / SCHEMA FAIL** |
| Smart pricing UI | pricing local state | — | — | — | — | smart_pricing_configs | — | **MOCK / DEFERRED** |
| Staff list/create/delete | staff/page | GET/POST/DELETE | `/staff` | venue-staff | venueDb | **venue_staff** (directory) | R/W | **LIVE** (not RBAC tables) |
| Staff permissions drawer | local | — | — | — | — | permissions unused | — | **MOCK** |
| Equipment / Maintenance / Events | mock pages | — | — | — | — | unused tables | — | **MOCK** |
| Growth / Campaigns / Credits / Ad Wallet | mock | — | — | — | — | campaigns/ledgers unused | — | **MOCK** |
| Reviews | ReviewsView mock | — | — | reviews API exists | venueDb | venue_feedback | — | **MOCK UI** |
| Reports | static cards | — | — | reports API exists | venueDb | bookings | — | **MOCK UI** |
| Venue Setup / Settings / Integrations / Audit / Support | mock/hardcoded | — | — | — | — | venue_hours/settings/etc unused | — | **MOCK** |
| Venue switcher | `VenueContext` OPERATE_VENUES | — | — | — | — | — | — | **MOCK** (not API venue id) |
| Onboarding create venue | profile-setup | POST | `/api/v1/venues` | venues.service | **sql / DATABASE_URL** | venues, venue_sports, venue_pricing | W | **PACEE path** — not VenueOS DB |
| Auth sync | login/register | POST | `/api/v1/auth/*` | auth | **sql** | users | R/W | PACEE |

**Backend endpoints present but largely unused by FE:** overview, venue profile, bookings, calendar, facilities CRUD/allocations, reviews, reports, pricing slots, booking payments list (~30 of 41).

---

## 5. Complete Write-Operation Matrix

| UI Action | Endpoint | Backend | DB | Table | Columns Written | FK Used | Correct? |
|-----------|----------|---------|----|-------|-----------------|---------|----------|
| Walk-in customer | POST `/customers/walk-in` | venue-customers.service | sql + venueDb | users (R), guest_customers / venue_customers | name, phone, venue_id, … | venue_id; optional user_id | **PARTIAL** — dual-DB; guest uniqueness venue+phone OK in intent |
| Block guest | PUT `/customers/guests/:id` | same | venueDb | guest_customers | status | venue scoped | **PARTIAL** — “blocked” may conflict with finalized guest lifecycle |
| Invite staff (UI) | POST `/staff` | venue-staff.service | venueDb | **venue_staff** | name, role, phone, email, venue_id | venue_id | **WRONG SYSTEM** — should be staff_invites / staff_accounts for RBAC |
| Remove staff | DELETE `/staff/:id` | venue-staff | venueDb | venue_staff | is_active=false | venue scoped | OK for directory |
| Create/edit pricing rule | POST/PUT `/pricing/rules` | venue-pricing | venueDb | pricing_rules | venue_id, start_time, end_time, price, status | venue_id | **FAIL** — omits NOT NULL `name`, `priority`; may sync venue_pricing |
| Create invoice | POST `/invoices` | venue-invoices | venueDb | invoices, invoice_lines | **total_amount**, **unit_price**, **total** | venue_id; user/guest XOR | **FAIL** — live columns are `amount`, `rate`; no `total`/`unit_price`/`total_amount` |
| Refund (UI) | POST `/payments/bookings/:bookingId/refund` | venue-payments | venueDb | refunds | payment_id, amount, reason, status — **omits booking_id** | payment_id | **FAIL** — `booking_id` NOT NULL; FE uses fake booking ids |
| Venue profile update | PUT `/venue` | venue-dashboard.controller | venueDb | venues | open_time, close_time, … | owner/staff venue | **RULE GAP** — should use venue_hours for VenueOS hours |
| Cancel booking | DELETE `/bookings/:id` | venue-bookings | venueDb | bookings | status=cancelled | venue scoped | **PARTIAL** — no 24h/refund linkage |
| Create facility | POST `/facilities` | venue-facilities | venueDb | facilities | venue_id, name, description, status | venue_id | **FAIL** — omits NOT NULL `sport_id` |
| Create allocation | POST `/facilities/:id/allocations` | venue-facilities | venueDb | facility_allocations | … **note** | facility, booking? | **FAIL** — `note` not in live DDL; cancel sets `updated_at` missing |
| Create venue (onboarding) | POST `/api/v1/venues` | venues.service | **sql** | venues, venue_sports, venue_pricing | PACEE columns | — | **WRONG DB for VenueOS ops** unless synced |
| Mock UI creates (bookings, facilities, campaigns, …) | none | — | — | — | — | — | **NOT PERSISTED** |

---

## 6. Complete Read-Operation Matrix

| Feature | Endpoint | Handler | Tables / Joins | Scope | FE wired? |
|---------|----------|---------|----------------|-------|-----------|
| Customers | GET `/customers` | listVenueCustomers | bookings⋈users UNION guest_customers | resolveVenueAccess | YES |
| Customer history | GET `/customers/:id/history` | getCustomerBookingHistory | bookings⋈sports | user+venue | NO (helper unused) |
| Staff | GET `/staff` | getVenueStaff | venue_staff | venue | YES |
| Pricing rules | GET `/pricing/rules` | getPricingRules | pricing_rules | venue | YES |
| Pricing slots | GET `/pricing` | getVenuePricing | venue_pricing | venue | NO |
| Invoices | GET `/invoices` | listInvoices | invoices LEFT users/guests | venue | YES — **column drift** |
| Invoice detail | GET `/invoices/:id` | getInvoice | + invoice_lines | venue | unused by FE detail |
| Overview | GET `/overview` | getDashboardOverview | bookings, venue_feedback | venue | NO — mock |
| Bookings | GET `/bookings` | getVenueBookings | bookings⋈users⋈sports | venue | NO — mock |
| Calendar | GET `/calendar/*` | calendar service | venues, bookings, venue_pricing | venue | NO — mock |
| Facilities | GET `/facilities` | getVenueFacilities | facilities | venue | NO — mock |
| Allocations | GET `/facilities/:id/allocations` | getFacilityAllocations | facility_allocations **by facility id only** | **IDOR** | NO |
| Reviews | GET `/reviews` | getVenueReviews | venue_feedback⋈users | venue | NO — mock |
| Reports | GET `/reports/*` | reports service | bookings | venue | NO — mock |
| Payments for booking | GET `/payments/bookings/:id/payments` | listBookingPayments | payments | booking.venue | NO |
| Auth staff | (middleware) | requireVenueAuth | staff_accounts | firebase_uid | **broken** (column missing) |
| Auth owner | (middleware) | requireVenueAuth | PACEE users | firebase_uid | needs DATABASE_URL |
| Access resolve | resolveVenueAccess | venue-access | staff_assignments⋈roles; venues.owner_id | see §12 | YES on all controllers |

---

## 7. PACEE-Shared Table Audit

| Table | PACEE Reads | PACEE Writes | VenueOS Reads | VenueOS Writes | Intended? | Risk |
|-------|-------------|--------------|---------------|----------------|-----------|------|
| users | Yes | auth/profile | joins; walk-in lookup via sql | no | Yes shared identity | Dual-DB phone lookup split-brain |
| venues | Yes | create/update (sql) | yes | profile UPDATE open/close | Shared; org link deferred | Onboarding writes PACEE only |
| sports / venue_sports | Yes | venue create | yes | no (dashboard) | Yes | OK |
| venue_pricing | Yes (booking price) | venue create/pricing | yes | yes (slots + rule sync) | Yes player source | Sync from rules OK; hard DELETE slots |
| bookings | Yes | createBooking | yes | cancel status | Yes | Cancel without refund policy |
| payments | Yes | Razorpay | yes | no (refunds separate) | Yes | Refunds table SQL drift |
| venue_feedback | Yes | player | yes | reply | Yes | FE mock |
| venue_staff | legacy | — | yes | CRUD | Directory only | UI treats as full staff system |
| amenities | PACEE | — | unused | unused | N/A | — |

---

## 8. VenueOS-Only Table Audit

| Table | API | Frontend | R/W | Matches responsibility? |
|-------|-----|----------|-----|-------------------------|
| organisations | partial dead path in access | no | R attempt | Org→venue mapping incomplete |
| permissions / role_permissions | unused | mock permissions drawer | — | Missing |
| staff_accounts | auth R | no | R | firebase_uid missing live |
| roles | access R name only | no | R | No permission enforcement |
| staff_assignments | access R | no | R | Org-wide venue_id NULL dead |
| staff_invites | unused | invite → venue_staff | — | Wrong target |
| facilities | API yes | **mock** | R/W API | sport_id omit on create |
| facility_allocations | API yes | mock | R/W | note/updated_at drift; list IDOR |
| guest_customers / venue_customers | yes | customers page | R/W | Mostly aligned |
| pricing_rules | yes | pricing page | R/W | name/priority omit; status used (good) |
| smart_pricing_configs | unused | local UI | — | Deferred |
| recurring_series / bulk_agreements / booking_details / closures | unused | mock bulk | — | Missing |
| venue_hours / settings / policies / legal / bank | unused | mock setup | — | Missing; profile uses open/close |
| payment_allocations / payment_details / settlements | unused | mock | — | Missing |
| refunds | API yes | broken refund UI | W | booking_id omitted |
| invoices / invoice_lines | API yes | invoices page | R/W | **column name mismatch** |
| membership_* / academies* / equipment* / maintenance / events* | unused | mock | — | Missing |
| campaigns / ledgers / support_tickets / audit_events | unused | mock | — | Missing / deferred |

---

## 9. Foreign-Key / Relationship Audit

| Expected chain | Application behavior |
|----------------|----------------------|
| org → staff_accounts → assignments → venue | Partial: assignment used; org-wide never resolves venues; no org↔venue FK |
| venue → facilities → allocations → bookings | API exists; FE mock; create facility missing sport_id FK; bookingId on allocation not venue-checked |
| venue → guest_customers; venue → venue_customers → users | Walk-in implements; history endpoint PACEE-user only |
| venue → pricing_rules → venue_pricing → bookings.price | Partial sync on active rule; historical bookings.price not rewritten (PASS) |
| booking → payments → refunds | Refund INSERT incomplete vs FK NOT NULL booking_id |
| invoice → invoice_lines | Intended; SQL column names wrong vs DDL |
| academy/event hierarchies | Unused |

---

## 10. Environment Variable Audit

| Variable | Where | Safe? |
|----------|-------|-------|
| `NEW_VENUE_DB_URL` | backend `.env`, `db-venue.js` | Server-only — OK |
| `DATABASE_URL` | expected PACEE; **unset in current .env** | Auth/walk-in/onboarding break or skip |
| `VENUE_DATABASE_URL` | not used by src connection | OK |
| `NEXT_PUBLIC_BACKEND_URL` | frontend `.env.local` | API host only — OK |
| `NEXT_PUBLIC_API_URL` | **unset** → localhost:5001 default | Dev OK; prod risk if forgotten |
| `NEXT_PUBLIC_*` DB URLs | **none found** | PASS |
| Handover doc credentials | `VENUE_BACKEND_HANDOVER.md` | **Docs leak risk** (rotate if real) |

---

## 11. Authentication / Authorization Audit

| Rule | Expected | Current | Status |
|------|----------|---------|--------|
| VenueOS staff ≠ PACEE users | staff_accounts login | firebase_uid column **missing**; staff path no-ops | **FAIL** |
| RBAC via roles/permissions | enforce | role name never checked; no permission middleware | **FAIL** |
| Owner org-wide | all org venues | org assignment falls through; owner = venues.owner_id LIMIT 1 oldest | **FAIL / PARTIAL** |
| Manager/staff venue scope | assignment | any active assignment → full mutate rights | **FAIL** |
| Invites | staff_invites 7d | POST `/staff` → venue_staff | **FAIL** |
| Firebase still used | yes | yes for token verify | PASS (token) |

Evidence: `venue-auth.middleware.js`, `venue-access.service.js`, live schema probe.

---

## 12. Venue / Organisation Scoping Audit

- Controllers generally call `resolveVenueAccess(req.staffAccountId, req.userId)` and pass `access.venueId` into services — **client does not send venueId** (good).
- Multi-venue: staff → latest assignment; owner → oldest venue — nondeterministic product behavior.
- Org-level `venue_id IS NULL` path explicitly incomplete (`venue-access.service.js` ~65–71).
- Frontend venue switcher is **mock** and does not influence API scope.

---

## 13. IDOR / Security Findings

| Severity | Endpoint / area | Issue | Why dangerous | Evidence |
|----------|-----------------|-------|---------------|----------|
| **HIGH** | GET `/facilities/:id/allocations` | No venue ownership check on facility id | Cross-venue allocation disclosure | `venue-facilities.service.js` getFacilityAllocations |
| **HIGH** | Auth + missing 045 | Staff firebase_uid unusable; dual-DB auth | Wrong identity / open PACEE dependency | live schema; middleware |
| **HIGH** | No RBAC | Any assigned staff can cancel/refund/price/invoice | Privilege escalation | all controllers |
| **MED** | POST `/invoices` | Client userId/guestCustomerId not venue-validated | Cross-venue customer linkage | venue-invoices.service |
| **MED** | POST allocations | bookingId not verified for same venue | Cross-venue booking link | venue-facilities.service |
| **MED** | Middleware | Valid Firebase with no staff/user still `next()` | Probe surface; relies on 404 later | venue-auth.middleware.js:74 |
| **LOW** | Most `:id` mutations | AND venue_id = resolved venue | Mitigated for owner model | various services |

---

## 14. Mock-Data Findings

~24/28 nav modules fully mock. Real API used only for:
- Customers (list/walk-in/block)
- Staff (list/create/delete → venue_staff)
- Pricing rules (list/create/update)
- Invoices (list/create)
- Payments refund attempt (broken)

Key mock files: `components/*/mockData.ts`, `VenueContext.tsx` OPERATE_VENUES, payments/settlements/audit/integrations seeds, AppSidebar growth credits.

**Dead API helpers** in `lib/api.ts` (defined, unused): overview, venue profile, bookings, facilities, reviews, calendar, reports, etc. — easy to assume wiring exists when UI is still mock.

---

## 15. Response / Data-Shape Mismatches

| Area | Backend shape | Frontend expectation | Risk |
|------|---------------|----------------------|------|
| Customers | totalSpent, status lowercase | drawer: totalSpend, Active/VIP, sport | NaN / wrong chips |
| Pricing | startTime/endTime/price/status | invents name/facility/sport/GST | Misleading UI; create drops form fields |
| Invoices | totalAmount (if SQL worked) | fabricates GST %, type B2C | Display fiction |
| Staff | API roles | display labels / local permissions | Permissions not persisted |
| Payments | real booking UUID | seed `BK-24031` | Refund always fails → local toast |
| Venue IDs | integer ids from DB | mock slugs `arena-45` | Switcher ≠ API venue |

snake_case→camelCase mapping is generally handled in services for wired endpoints.

---

## 16. Incorrect Table Mappings

| UI / API intent | Actual table | Should be |
|-----------------|--------------|-----------|
| Staff invite / RBAC | `venue_staff` | `staff_invites` + `staff_accounts` + assignments |
| Venue operating hours (VenueOS) | `venues.open_time/close_time` | `venue_hours` |
| Invoice totals | `total_amount` / `unit_price` / `total` | `amount` / `rate` (DDL) |
| Facilities create | omit sport | `facilities.sport_id` required |
| Allocations | `note`, `updated_at` | not in live `facility_allocations` |
| Pricing rule create | omit name/priority | NOT NULL in DDL |

---

## 17. Incorrect API Mappings

| Frontend action | Calls | Problem |
|-----------------|-------|---------|
| Most Operate/Grow/Control actions | none | Local state only |
| Staff invite | POST `/staff` | Directory API, not invites |
| Payments refund | POST refund with fake id | Never hits real booking |
| Onboarding venue | POST `/api/v1/venues` | PACEE DB, not VenueOS |
| Overview/Calendar/Bookings/Facilities | unused helpers | UI not connected |

---

## 18. Incorrect DB Connection Mappings

| Flow | Uses | Should use |
|------|------|------------|
| Dashboard SQL | venueDb / NEW_VENUE_DB_URL | Correct |
| Auth staff lookup | venueDb (column missing) | VenueOS after 045 |
| Auth PACEE owner + walk-in phone | sql / DATABASE_URL | PACEE — correct role, but env often missing |
| Create venue onboarding | sql / DATABASE_URL | PACEE for player contract; **also needs VenueOS presence strategy** |
| venueDb fallback to DATABASE_URL | none | Correct (fixed) |

---

## 19. High-Risk Issues

1. **SQL ↔ live schema drift** on invoices, invoice_lines, refunds, facilities, facility_allocations, pricing_rules — writes can fail or never persist correctly while UI shows success/fallback.
2. **Migration 045 not applied** — `staff_accounts.firebase_uid` missing; VenueOS-native staff auth impossible.
3. **Most UI is mock** — operators believe data is saved; it is not.
4. **Onboarding venues → PACEE only** — VenueOS dashboard DB may lack new venues (`DATABASE_URL` also unset).
5. **No RBAC** — any staff with an assignment can mutate money/ops data.
6. **Facility allocations list IDOR**.
7. **Refund path** broken end-to-end (FE ids + missing `booking_id`).
8. **Org owner path** does not resolve venues.

---

## 20. Medium-Risk Issues

- Multi-venue nondeterministic resolution (LIMIT 1).
- Cancel booking without 24h / refunds linkage.
- Hard DELETE on venue_pricing slots.
- Invoice customer IDs not venue-validated.
- Allocation bookingId not venue-validated.
- Guest status “blocked” vs finalized guest lifecycle.
- `NEXT_PUBLIC_API_URL` unset (localhost default).
- Handover doc still advertises wrong env var + credentials.

---

## 21. Low-Risk Issues

- Dead unused API helpers in frontend.
- camelCase/display invents (GST %, B2C type).
- Historical migration comments still say VENUE_DATABASE_URL.
- Prior audit docs outdated vs current db-venue.js.

---

## 22. Recommended Fixes (Priority Order)

1. **Apply migration 045** to `NEW_VENUE_DB_URL` only (firebase_uid) — after explicit approval (out of this audit’s “do not migrate” window).
2. **Align service SQL with live DDL** (or additive migrations that match service) for invoices, invoice_lines, refunds, facilities, facility_allocations, pricing_rules — decide one source of truth.
3. **Set `DATABASE_URL` for PACEE** in backend env when owner/walk-in/onboarding needed; keep VenueOS on `NEW_VENUE_DB_URL` only.
4. **Define venue dual-write/sync policy** for `POST /venues` vs VenueOS clone.
5. **Wire FE pages that already have APIs** (overview, bookings, calendar, facilities, reviews, reports) and remove mock for those paths.
6. **Fix allocation list IDOR** (join facilities + venue_id).
7. **Enforce RBAC** (permissions) and complete org-owner venue resolution.
8. **Staff invites** → staff_invites/staff_accounts; keep venue_staff as directory.
9. **Refund FE** use real booking UUIDs; INSERT include booking_id.
10. **venue_hours** APIs; stop treating open/close as VenueOS schedule.
11. Implement remaining modules (memberships, events, etc.) only after schema/API alignment.

---

## 23. Exact Files That Need Modification (for later fix work)

**Backend**
- `src/pacee-venue/services/venue-invoices.service.js`
- `src/pacee-venue/services/venue-payments.service.js`
- `src/pacee-venue/services/venue-facilities.service.js`
- `src/pacee-venue/services/venue-pricing.service.js`
- `src/pacee-venue/services/venue-access.service.js`
- `src/middleware/venue-auth.middleware.js` (after 045)
- `src/pacee-venue/services/venue-staff.service.js` / routes (RBAC split)
- `src/pacee-venue/controllers/venue-dashboard.controller.js` (hours)
- `src/services/venues.service.js` (dual-DB strategy — carefully)
- Apply `scripts/migrations/venue/045_staff_accounts_firebase_uid.sql` via guarded runner

**Frontend**
- `lib/api.ts` + each mock page under `app/(app)/*` and `components/*`
- `components/operate/VenueContext.tsx`
- `app/(app)/payments/page.tsx`
- `app/(app)/customers/page.tsx` (drawer shape)
- `.env.local` → set `NEXT_PUBLIC_API_URL` for non-local

**Docs**
- `VENUE_BACKEND_HANDOVER.md` (remove stale credentials / VENUE_DATABASE_URL)

---

## 24. Exact Database Tables Affected by Proposed Fixes

| Fix | Tables |
|-----|--------|
| 045 apply | staff_accounts |
| Invoice SQL align | invoices, invoice_lines |
| Refund SQL align | refunds |
| Facility create | facilities |
| Allocation SQL | facility_allocations |
| Pricing rule create | pricing_rules, venue_pricing |
| RBAC / invites | staff_accounts, roles, permissions, role_permissions, staff_assignments, staff_invites |
| Hours | venue_hours (stop writing venues.open/close for VenueOS) |
| Venue sync | venues, venue_sports, venue_pricing (both DBs if dual-write) |

---

## 25. Final Status Matrix

| Area | Status | Details |
|------|--------|---------|
| VenueOS DB connection | **PASS** | `NEW_VENUE_DB_URL` only; patient-lake verified |
| PACEE DB isolation | **PASS** (code) / **FAIL** (env) | No venueDb fallback; DATABASE_URL unset |
| Frontend API connection | **PARTIAL** | localhost defaults; thin real slice |
| VenueOS routes | **PARTIAL** | 41 routes; FE uses ~10 |
| VenueOS controllers | **PARTIAL** | Scope helper used; no RBAC |
| VenueOS SQL | **FAIL** | Multiple schema mismatches vs live DB |
| Table mappings | **FAIL** | staff→venue_staff; hours→open/close; invoice cols |
| FK relationships | **PARTIAL** | Some enforced; several omitted NOT NULL cols |
| Venue scoping | **PARTIAL** | Resolved server-side; multi-venue weak |
| Organisation scoping | **FAIL** | Org path incomplete |
| RBAC | **FAIL** | Decorative roles |
| Bookings | **PARTIAL** | API cancel exists; FE mock; PACEE create separate |
| Facilities | **PARTIAL** | API broken vs DDL; FE mock |
| Customers | **PARTIAL** | Live list/walk-in; shape mismatches |
| Guests | **PARTIAL** | Used; blocked status / PACEE dep |
| Pricing | **PARTIAL** | status used; INSERT missing name/priority |
| Payments | **FAIL** | List mock; refund broken |
| Invoices | **FAIL** | Column drift vs live DDL |
| Staff | **PARTIAL** | Directory only, not RBAC |
| Events | **FAIL** | Mock / unused tables |
| Growth | **FAIL** | Mock / unused |
| Mock data | **FAIL** | Dominant UI mode |

---

## A–F Closure

### A. What is correct
- VenueOS dashboard SQL uses `venueDb` → `NEW_VENUE_DB_URL` with **no** PACEE fallback.
- Frontend does not embed database credentials.
- Wired customer/staff/pricing/invoice calls hit `/api/v1/venue-dashboard` with Firebase Bearer tokens.
- Allocation overlap → 409 mapping exists in code.
- Invoice XOR customer validated in application (also DB CHECK from 044).
- Historical `bookings.price` not retroactively rewritten by pricing updates.

### B. What is wrong
- Most pages are mock — not DB-backed.
- Service SQL does not match live columns for invoices, refunds, facilities, allocations, pricing_rules.
- Staff UI writes `venue_staff`, not RBAC tables.
- 045 not applied; staff firebase_uid missing.
- Onboarding venue create targets PACEE `DATABASE_URL` (often unset).

### C. What is dangerous
- Operators trusting mock UI as persistence.
- IDOR on facility allocations list.
- Missing RBAC (full mutate for any staff).
- Dual-DB identity/walk-in/onboarding split-brain.
- Docs containing legacy connection strings.

### D. What is missing
- FE wiring for overview/calendar/bookings/facilities/reviews/reports/payments list.
- Org→venue ownership API.
- staff_invites, permissions enforcement, venue_hours, memberships, events, growth, settlements, ledgers, audit.
- Applied 045 on VenueOS DB.

### E. What needs to be fixed first
1. Schema/SQL alignment for any endpoint already called by FE (pricing, invoices, refunds, facilities).  
2. Apply 045 + set PACEE `DATABASE_URL` for auth/walk-in.  
3. Stop mock-success for money/customer flows that claim persistence.  
4. Allocation IDOR + RBAC baseline.

### F. Implementation plan (post-approval only)
1. Decide: alter services to match DDL **or** ship additive migrations matching services (prefer DDL as source of truth).  
2. Apply 045 via `run-venue-migration.js` to NEW_VENUE_DB_URL only.  
3. Fix invoice/refund/facility/pricing services; add tests against VenueOS schema.  
4. Fix allocation GET scoping; validate booking/customer FKs to venue.  
5. Wire FE modules with existing APIs; replace mock seeds.  
6. Implement staff_invites + permission checks; complete org-owner venue list.  
7. Define venue create sync PACEE↔VenueOS.  
8. Then memberships/events/growth per roadmap.

---

## Files Inspected (important)

**Backend:** `src/config/db.js`, `db-venue.js`, `src/middleware/venue-auth.middleware.js`, `src/pacee-venue/index.js`, all `routes/*`, key controllers/services (access, customers, facilities, invoices, payments, pricing, staff, bookings, dashboard), `src/services/venues.service.js`, migrations `008/012/024/026/027/044/045`, `.env.example`, runtime `information_schema` probes.  

**Frontend:** `lib/api.ts`, `lib/api/auth.ts`, `.env.local` (keys not listed), `components/navigation/nav.ts`, `VenueContext.tsx`, all `app/(app)/*/page.tsx`, mockData usage grep.

**Audit only — no fixes applied.**
