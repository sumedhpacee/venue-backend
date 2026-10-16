# VenueOS Flow Audit (master matrix)

**Date:** 2026-10-09 (updated)  
**Companion:** [`VENUEOS_FLOW_GAP_REPORT.md`](./VENUEOS_FLOW_GAP_REPORT.md)  
**Branches (at audit):** `pacee-backend` @ `aaf985e` · `pacee-venue` @ `26b3e2f` (`dev-sumedh`)  
**Authoritative sources:** repository code + live servers (`localhost:3000` FE, `localhost:5001` API)  
**Authenticated browser E2E:** BLOCKED (no Firebase staff session in audit tooling)  
**Unauthenticated probes:** API `/sports` → 200; protected routes → 401; FE nav pages → 200 (shell renders)

Status legend: `PASS` | `PARTIAL` | `BROKEN` | `MISSING` | `BLOCKED` | `STATIC` | `DEFERRED`

---

## Executive summary

VenueOS has a large wired API surface and many pages that call real endpoints, but several primary Operate surfaces are still **mock** (Overview, Calendar, Reviews, Bulk, Open Matches, Settings, Integrations). Core Money journeys do not complete end-to-end (desk payment is often `localOnly`; refunds stay `requested`).

**Confirmed desk UX (post-audit):** editing facility weekday availability appears to save, but **per-day operating hours are not persisted** — FE-only form state; `PUT /facilities/:id` only updates name/description/status/sportId; reload hardcodes hours (Monday open only). Venue-level hours live in `venue_hours` (Venue Setup), not on `facilities`.

VenueOS is **not** complete. Treat docs claiming Phases 1–11 “DONE” as API/module coverage, not product E2E readiness.

---

## Nav page inventory (28 routes)

| Flow | Entry Point | Frontend | API | Backend | DB | RBAC | E2E | Status | Problem |
|------|-------------|----------|-----|---------|----|------|-----|--------|---------|
| Overview load | `/overview` | OverviewDashboard + `getOverviewData` | `GET /overview` exists; **unused by Overview** | yes | bookings, feedback | reports/bookings | BLOCKED auth | **STATIC** | Mock seed; Overview never calls `fetchOverview` (Growth Studio may) |
| Calendar load | `/calendar` | CalendarView + `getCalendarData` | `GET /calendar/slots\|month` unused | yes | bookings, pricing | bookings/facilities | BLOCKED | **STATIC** | Full mock schedule; drawers local |
| Bookings list | `/bookings` | QuickBookingProvider | `GET /bookings` | yes | bookings | bookings.read | BLOCKED | **PARTIAL** | List API; facility join thin; customer seed mock |
| Booking create | Bookings drawer | createBooking + registerWalkIn | `POST /bookings` | createDeskBooking | bookings, details, alloc | bookings.create | BLOCKED | **PARTIAL** | Guests blocked; needs VenueOS user + pricing; txn incomplete |
| Booking cancel | BookingView Cancel | cancelBooking | `DELETE /bookings/:id` | yes | bookings, alloc | bookings.cancel | BLOCKED | **PARTIAL** | Works in code path; other status actions local |
| Booking reschedule/pay/status | BookingView | setState only | — | — | — | — | — | **MISSING** | UI actions do not hit API |
| Bulk agreements | `/bulk` | getAgreementsData | none | none | bulk_agreements unused | — | — | **STATIC** | No backend module |
| Facilities list/create/update | `/facilities` | FacilityView | GET/POST/PUT /facilities | yes | facilities | facilities.* | BLOCKED | **PARTIAL** | Sport label hardcoded; closures/duplicate local; prices/capacity not sent on update |
| Facility weekly hours edit | Facilities → Edit drawer | `operatingHours` in form | not sent on `PUT` | n/a | **no facility day-hours column** | — | — | **MISSING** | Hours discarded; `mapApiFacility` resets to Mon-only; `venue_hours` is venue-level only |
| Facility allocations UI | Facilities | unused helpers | GET/POST/DELETE allocations | yes | facility_allocations | allocations.manage | — | **MISSING** | FE helpers unused |
| Open Matches | `/open-matches` | OpenMatchView mock | none | none | — | — | — | **STATIC** | Product surface mock-only |
| Customers list/walk-in | `/customers` | customers/page | GET/POST walk-in, PUT guests | yes | guests, venue_customers | customers.* | BLOCKED | **PARTIAL** | `totalSpend` vs `totalSpent` in profile drawer |
| Customer history | Customers | unused | GET /customers/:id/history | yes (user id only) | bookings | customers.read | — | **PARTIAL** | Helper unused; guests unsupported |
| Memberships plans+passbooks | `/memberships` | memberships/page | /memberships* | yes | membership_* | memberships.* | BLOCKED | **PASS** | Plan PATCH helper unused; usage hours N/A in DDL |
| Academies+batches+roster | `/academies` | academies/page | /academies, /academy-batches | yes | academies* | academies.* | BLOCKED | **PARTIAL** | Coach not venue-scoped; update academy/batch helpers unused |
| Payments list/refund | `/payments` | payments/page | GET /payments, refund | yes | payments, refunds | payments.* | BLOCKED | **PARTIAL** | Desk Record Payment localOnly; refund = requested row only |
| Payment allocate | Payments | unused helpers | POST …/allocations | yes | payment_allocations | payments.allocate | — | **MISSING** | No FE entrypoint |
| Invoices list/create/void | `/invoices` | invoices/page | GET/POST/PATCH/void | yes | invoices, lines | invoices.* | BLOCKED | **PARTIAL** | Create not fully transactional; mark-sent local |
| Settlements | `/settlements` | settlements/page | /settlements | yes | settlements | settlements.* | BLOCKED | **PASS** | Manual desk amounts; not payment-engine driven |
| Pricing rules | `/pricing` | pricing/page | /pricing/rules | yes | pricing_rules, venue_pricing | pricing.manage | BLOCKED | **PARTIAL** | Slot CRUD helpers unused; smart-pricing local |
| Staff directory+invites | `/staff` | staff/page | /staff, /invites, /roles | yes | venue_staff + RBAC tables | staff.* | BLOCKED | **PARTIAL** | Dual staff models; permissions drawer display-only; createStaff unused |
| Equipment | `/equipment` | equipment/page | /equipment* | yes | equipment, issues | equipment.* | BLOCKED | **PARTIAL** | Assignee may be venue_staff vs staff_accounts; update helpers unused |
| Maintenance | `/maintenance` | maintenance/page | /maintenance | yes | maintenance_tasks | maintenance.* | BLOCKED | **PASS** | Assignee scoping better than equipment |
| Events+registrations | `/events` | events/page | /events* | yes | events, registrations | events.* | BLOCKED | **PASS** | No schedule columns in DDL |
| Growth Studio | `/growth` | GrowthStudioView | campaigns+ledgers+overview | yes | mixed | multiple | BLOCKED | **PARTIAL** | Metrics API; opportunity tiles static |
| Campaigns | `/campaigns` | CampaignView | /campaigns | yes | campaigns | campaigns.* | BLOCKED | **PARTIAL** | credits_used not synced to ledger |
| Growth Credits | `/credits` | GrowthCreditsView | /growth-credits | yes | growth_credit_ledger | growth_credits.* | BLOCKED | **PASS** | Append-only |
| Ad Wallet | `/ad-wallet` | AdWalletView | /ad-wallet | yes | ad_wallet_ledger | ad_wallet.* | BLOCKED | **PARTIAL** | Campaign ROAS UI empty; ledger real |
| Reviews | `/reviews` | ReviewsView + getReviewsData | GET/POST reviews unused | yes | venue_feedback | reviews.reply | BLOCKED | **STATIC** | Full mock; reply local |
| Reports | `/reports` | ReportsPage | /reports/* wired | yes | bookings + counts | reports.read | BLOCKED | **PARTIAL** | Real KPIs; card catalog static; XLSX/PDF stub |
| Venue Setup | `/venue-setup` | VenueSetupPage | /venue-setup/* + /venue | yes | hours/settings/policies/legal/bank | venue_setup.* | BLOCKED | **PASS** | `venue_hours` ≠ `venues.open_time/close_time` (dual source) |
| Integrations | `/integrations` | SEED_INTEGRATIONS | none | none | — | — | — | **STATIC** | Local connect toggles |
| Audit Logs | `/audit` | audit/page | GET /audit-logs | yes | audit_events | audit.read | BLOCKED | **PASS** | Read-only |
| Support tickets | `/support` | support/page | /support/tickets | yes | support_tickets | support.* | BLOCKED | **PARTIAL** | Articles static |
| Settings | `/settings` | SettingsPage | none | (setup APIs unused) | — | — | — | **STATIC** | Toasts only; overlaps Venue Setup |

---

## Cross-module journeys

| Journey | Status | Breaks at |
|---------|--------|-----------|
| A Booking → payment → invoice | **BROKEN** | Desk booking creates no payment; invoice separate; Record Payment is localOnly |
| B Membership sell/renew/cancel | **PARTIAL** | API path OK; needs real customer identity; no billing |
| C Academy → batch → roster | **PARTIAL** | Works in code; coach validation weak; capacity race |
| D Event → register → cancel | **PARTIAL** | API OK; no event schedule fields in DDL |
| E Finance allocate → refund → settlement | **BROKEN** / **PARTIAL** | Allocation FE missing; refund requested-only; settlements manual |
| F Org → role → invite → accept → access | **PARTIAL** | Invite/RBAC exists; accept not transactional; venue_staff parallel model |

---

## Confirmed desk gaps (observed after audit)

| ID | Severity | Observation | Where stored today | Where it should live (product) |
|----|----------|-------------|--------------------|--------------------------------|
| FAC-01 | P1 | Edit facility → set all weekdays available → “saves” → reload shows Mon-only / closed | FE form only; discarded by `onSave` + `mapApiFacility` | Needs facility-level hours table **or** explicit product rule to use `venue_hours` and remove per-facility week UI |
| FAC-02 | P2 | Edit also collects capacity, prices, type, environment | Not sent on `PUT`; `facilities` has some columns but service ignores them | Wire columns in updateFacility **or** remove fields from Edit UI |
| PAY-01 | P1 | Record Payment can mark desk-only (`localOnly`) | React state | `payments` (+ allocations) via API |
| OPS-01 | P1 | Overview / Calendar / Reviews look operational | `getOverviewData` / `getCalendarData` / `getReviewsData` mocks | Existing GET APIs already mounted |

---

## Runtime probe notes

| Check | Result |
|-------|--------|
| `GET /api/v1/venue-dashboard/sports` | 200 |
| `GET /bookings` without Bearer | 401 |
| `GET /overview` without Bearer | 401 |
| FE `/overview\|/bookings\|/reviews\|/settings\|/integrations` | 200 HTML |
| Authenticated mutation E2E | **BLOCKED** — requires Firebase staff token |
| Facility weekly hours persist | **MISSING** — confirmed via code + desk edit (2026-10-09) |

---

## Backend surface (summary)

- Mounted routes under `/api/v1/venue-dashboard` (bookings, facilities, customers, memberships, academies, payments, invoices, settlements, pricing, staff/RBAC, equipment, maintenance, events, growth, reviews, reports, venue-setup, audit, support, overview, calendar)
- Scope generally from `req.venueAccess` (good pattern)
- **Multi-venue:** `resolveVenueAccess` returns a single assignment (`ORDER BY … LIMIT 1`) — no switch API (**P1**)
- **Transactions:** desk booking wraps only the booking INSERT; details + allocation are outside the txn with compensating DELETE (**P1**); payment allocate (thin); putHours
- **Facilities DDL:** `facilities` has name/status/sport/type/environment/capacity/base_price — **no per-weekday schedule**; schedule UI is FE fiction today
- **Auth:** Firebase → `staff_accounts.firebase_uid`

---

## Status tallies

Counted from the flow matrix above (page loads + distinct major actions). Authenticated mutation E2E was not run; PASS/PARTIAL are **code-path** verdicts.

| Status | Count | Meaning in this audit |
|--------|------:|------------------------|
| PASS | 6 | Code path wired FE→API→DB→RBAC; not auth-proven |
| PARTIAL | 18 | Real API in places; gaps in UX/txn/helpers/business rules |
| BROKEN | 2 | Cross-module journeys that cannot complete as a product path |
| MISSING | 5 | UI action or persistence absent (includes facility weekly hours) |
| BLOCKED | — | Auth E2E not executed (constraint on all PASS/PARTIAL) |
| STATIC | 7 | Mock/local-only nav surfaces |
| DEFERRED | — | See gap report §L |

**STATIC nav (7):** Overview · Calendar · Bulk · Open Matches · Reviews · Settings · Integrations  

**PASS-leaning (6):** Memberships · Settlements · Maintenance · Events · Growth Credits · Audit · (+ Venue Setup as PASS with dual hours caveat)

**Cross-module (6):** BROKEN 2 (A, E) · PARTIAL 4 (B–D, F)

---

## Recommended fix order (short)

1. Booking / invoice / invite **real transactions**  
2. Multi-venue context + IDOR smoke with staff token  
3. Persist or remove facility weekly hours UI; stop false-success edits  
4. Desk payment persistence + refund semantics  
5. Wire Overview / Calendar / Reviews to existing APIs  
6. Facility allocations + payment allocate FE  
7. Bulk / Open Matches / Integrations — implement or remove from nav  
8. Mock cleanup → UX → dead helpers  

Full finding IDs and severities: **`VENUEOS_FLOW_GAP_REPORT.md`**.
