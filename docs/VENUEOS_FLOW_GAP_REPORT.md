# VenueOS Flow Gap Report

**Date:** 2026-10-09  
**Companion:** `VENUEOS_FLOW_AUDIT.md`  
**Scope:** Discover / document only — no product feature implementation in this pass.

Severity: **P0** data corruption / serious security / unusable core · **P1** major business broken · **P2** important incomplete · **P3** minor / UX / cleanup

---

## A. RUNTIME ERRORS

| ID | Severity | Module | Flow | File | Endpoint | Expected | Actual | Root cause | Recommended fix | Blocks user flow? |
|----|----------|--------|------|------|----------|----------|--------|------------|-----------------|-------------------|
| A-01 | P2 | Customers | Profile drawer | `pacee-venue/app/(dashboard)/customers/page.tsx` | — | Show lifetime spend | Field mismatch `totalSpend` vs API `totalSpent` | Naming drift | Align FE to `totalSpent` (or map in helper) | NO |
| A-02 | P3 | Bookings | Create error UX | bookings UI | POST /bookings | Surface API message | Generic failure possible | Thin error mapping | Map 4xx body to toast | YES (UX) |
| A-03 | P1 | Auth E2E | All mutations | — | protected | Audit exercised logged-in paths | **BLOCKED** — no staff Firebase session in tooling | Environment | Run smoke with seeded staff token | YES (audit completeness) |

Unauth probes: protected routes correctly **401**; FE shells **200**. No server crash observed on public probes.

---

## B. BROKEN API CONTRACTS

| ID | Severity | Module | Flow | File | Endpoint | Expected | Actual | Root cause | Recommended fix | Blocks user flow? |
|----|----------|--------|------|------|----------|----------|--------|------------|-----------------|-------------------|
| B-01 | P1 | Overview | Dashboard metrics | `lib/api.ts` `fetchOverview` unused; page uses `getOverviewData` | GET /overview | Live KPIs | Mock seed | FE never calls helper | Wire `fetchOverview` | YES |
| B-02 | P1 | Calendar | Slots/month | `fetchDaySlots` / `fetchMonthSummary` unused | GET /calendar/* | Live calendar | `getCalendarData` mock | FE never calls helpers | Wire calendar APIs | YES |
| B-03 | P1 | Reviews | List/reply | `fetchReviews` / `replyToReview` unused | GET/POST reviews | Live feedback | `getReviewsData` mock | FE never calls helpers | Wire reviews APIs | YES |
| B-04 | P2 | Customers | Spend field | customers page | GET /customers | Consistent field | camelCase drift | Map incomplete | Single DTO map | NO |
| B-05 | P2 | Facilities | Sport label | facilities page | GET /facilities | Sport name from API | Hardcoded “Badminton” style labels | UI ignores sport join | Use API sport name/id | NO |
| B-06 | P2 | Reports | Export | reports | — | Downloadable report | Stub / no backend export | Missing product | Spec + implement or hide CTA | NO |
| B-07 | P2 | Bookings | Facility display | bookings list | GET /bookings | facility name | Thin join / missing fields | Select incomplete | Expand booking list SELECT | PARTIAL |

---

## C. MISSING BACKEND

| ID | Severity | Module | Flow | Notes | Blocks? |
|----|----------|--------|------|-------|---------|
| C-01 | P2 | Bulk | Agreements CRUD | `bulk_agreements` table exists; no routes | YES for bulk product |
| C-02 | P2 | Open Matches | Entire module | No VenueOS open-match API | YES for that nav item |
| C-03 | P2 | Integrations | Connect/disconnect | No integration service | YES for Integrations page |
| C-04 | P3 | Settings | Persist prefs | No dedicated settings API (overlaps venue-setup) | YES for Settings page as designed |
| C-05 | P2 | Finance | Real refund execution | POST refund creates `requested` only; no provider capture/void | YES for money return |
| C-06 | P2 | Events | Schedule fields | DDL lacks schedule columns used by some product copy | PARTIAL |
| C-07 | P3 | Reports | PDF/XLSX | No export endpoints | NO |

---

## D. MISSING FRONTEND

| ID | Severity | Module | Flow | Backend exists | FE | Blocks? |
|----|----------|--------|------|----------------|----|---------|
| D-00 | P1 | Facilities | Weekly operating hours on edit | none (no facility day-hours API) | Edit drawer collects `operatingHours`; `onSave` omits them; `mapApiFacility` hardcodes Mon-only | YES — false success after edit |
| D-01 | P1 | Facilities | Allocations CRUD | GET/POST/DELETE allocations | Helpers unused | YES for allocation product |
| D-02 | P1 | Payments | Allocate payment | POST …/allocations | Helpers unused | YES for finance journey |
| D-03 | P2 | Memberships | Plan PATCH | PATCH plan | Helper unused | NO |
| D-04 | P2 | Academies | Update academy/batch | PUT exists | Helpers unused | PARTIAL |
| D-05 | P2 | Equipment | Update equipment/issue | PUT exists | Helpers unused | PARTIAL |
| D-06 | P2 | Overview/Calendar/Reviews | Live data | APIs exist | Mock data modules | YES |
| D-07 | P2 | Staff | createStaff | POST path | Unused vs invite-first | NO if invite is canonical |
| D-08 | P2 | Bookings | Reschedule / status / pay actions | Partial APIs | Local setState | YES |
| D-09 | P2 | Invoices | Mark sent | PATCH exists | Local only in places | PARTIAL |
| D-10 | P3 | Growth | Opportunity tiles | — | Static marketing | NO |

---

## E. MOCK DATA

| ID | Severity | Classification | Location | Notes |
|----|----------|----------------|----------|-------|
| E-01 | P1 | MOCK PRODUCT DATA | `components/overview/data.ts` `getOverviewData` | Entire overview |
| E-02 | P1 | MOCK PRODUCT DATA | `components/calendar/data.ts` `getCalendarData` | Entire calendar |
| E-03 | P1 | MOCK PRODUCT DATA | `components/reviews/data.ts` `getReviewsData` | Entire reviews |
| E-04 | P1 | MOCK PRODUCT DATA | `components/open-matches/*` | Product mock |
| E-05 | P1 | MOCK PRODUCT DATA | `components/bulk/*` agreements seed | No API |
| E-06 | P2 | MOCK PRODUCT DATA | Integrations `SEED_INTEGRATIONS` | Local toggles |
| E-07 | P2 | PLACEHOLDER | Settings toasts | No persist |
| E-08 | P2 | MOCK PRODUCT DATA | Bookings customer seed for drawer | Mixed with live list |
| E-09 | P3 | LEGITIMATE UI CONTENT | Support articles copy | Static help OK |
| E-10 | P3 | LEGITIMATE / DEFERRED | Reports card catalog chrome | KPIs may be live underneath |
| E-11 | P2 | MOCK PRODUCT DATA | Growth Studio opportunity tiles | Decorative |
| E-12 | P1 | MOCK PRODUCT DATA | Payments “Record Payment” localOnly path | Appears to save, does not |

---

## F. DATABASE ISSUES

| ID | Severity | Module | Issue | Recommended fix | Blocks? |
|----|----------|--------|-------|-----------------|---------|
| F-01 | P1 | Bookings | Create path: transaction does not cover details + allocation with booking insert as one unit | Wrap booking + details + alloc in one txn; rollback on alloc fail | YES (corruption risk) |
| F-02 | P2 | Invoices | Create invoice + lines not fully transactional | Single txn | YES |
| F-03 | P2 | Invites | Accept invite multi-table not transactional | Single txn | YES |
| F-04 | P2 | Academies | Roster capacity race without strong locking | Constraint / SERIALIZABLE / advisory lock | PARTIAL |
| F-05 | P3 | Venue hours | `venue_hours` vs `venues.open_time/close_time` dual source | Document + single source of truth | NO |
| F-06 | P2 | Staff | Dual models `venue_staff` vs `staff_accounts`/`staff_assignments` | Consolidate or clearly partition | YES (confusion/bugs) |
| F-07 | P3 | Memberships | usage hours field assumed in FE not in DDL | Remove FE field or add column intentionally | NO |
| F-08 | P2 | Campaigns | `credits_used` not tied to growth ledger append | Derive or sync | PARTIAL |

---

## G. RBAC / SECURITY ISSUES

| ID | Severity | Module | Flow | Expected | Actual | Root cause | Recommended fix | Blocks? |
|----|----------|--------|------|----------|--------|------------|-----------------|---------|
| G-01 | P1 | Multi-venue | Switch venue | Staff with N venues picks context | Single venue resolved; no switch API | `resolveVenueAccess` first match | Venue switcher + session venue id | YES |
| G-02 | P1 | IDOR (static) | Resource by id | Org/venue ownership check | Mostly scoped via `req.venueAccess`; **must verify every by-id route** | Incomplete audit without auth | Auth smoke: cross-venue booking/invoice ids | YES if any miss |
| G-03 | P2 | Academies | Coach assignment | Coach in venue staff | Weak / unscoped validation | Missing check | Validate coach in staff_assignments for venue | PARTIAL |
| G-04 | P2 | Equipment | Assignee | staff_accounts id | May accept venue_staff ids | Dual staff model | Unify FK target | PARTIAL |
| G-05 | P2 | Frontend RBAC | Buttons | Hide + server deny | FE may hide only | Client-only checks insufficient | Keep server `requirePermission` as source of truth | NO if BE solid |
| G-06 | P0 | Client scope trust | Mutations | Ignore client `venueId`/`organisationId` | Prefer `req.venueAccess` — **verify outliers** | Any body-trusted scope is IDOR | Grep handlers for body venueId | YES if found |

**Static note:** Dashboard middleware uses Firebase + permission matrix; FE permission gating is not sufficient alone. Full IDOR proof requires authenticated cross-tenant probes (**BLOCKED** this pass).

---

## H. TRANSACTION ISSUES

| ID | Severity | Flow | Steps | Txn? | Risk |
|----|----------|------|-------|------|------|
| H-01 | P1 | Desk booking create | booking insert → details → allocation | Partial / incomplete wrap | Orphan booking without alloc |
| H-02 | P1 | Invoice create | invoice → lines | Incomplete | Half invoice |
| H-03 | P1 | Invite accept | invite → staff_account → assignment | Incomplete | Partial staff |
| H-04 | P2 | Payment allocate | payment ↔ allocation | Present but thin | Low if single insert |
| H-05 | P2 | putHours | hours replace | Yes | OK |
| H-06 | P2 | Refund | refund row only | N/A | Money state not reversed |

---

## I. BUSINESS LOGIC ISSUES

| ID | Severity | Flow | Expected | Actual | Blocks? |
|----|----------|------|----------|--------|---------|
| I-01 | P1 | Desk booking guests | Walk-in guests bookable | Guests blocked for desk booking (VenueOS user required) | YES for walk-in desk |
| I-02 | P1 | Booking → Payment | Payment after booking | No automatic payment; Record Payment localOnly | YES |
| I-03 | P1 | Refunds | Captured refund | Status `requested` only | YES |
| I-04 | P2 | Settlements | Derived from payments | Manual desk amounts | PARTIAL |
| I-05 | P2 | Campaign credits | Ledger sync | credits_used independent | PARTIAL |
| I-06 | P2 | Pricing | Slot engine vs rules UI | Slot helpers unused; smart-pricing local | PARTIAL |
| I-07 | P2 | Customer history | Guest bookings | User-id history only | PARTIAL |

---

## J. UX / ERROR-HANDLING ISSUES

| ID | Severity | Module | Issue | Blocks? |
|----|----------|--------|-------|---------|
| J-01 | P2 | Many pages | Empty/error states uneven; 403/409 not always surfaced | PARTIAL |
| J-02 | P2 | Settings / Integrations | Success toasts without persistence | YES (false confidence) |
| J-03 | P2 | Payments | Record Payment appears saved (localOnly) | YES |
| J-04 | P3 | Reports | Export CTA without backend | NO |
| J-05 | P3 | Loading | Some pages flash empty before load | NO |

---

## K. DEAD / UNUSED CODE

| ID | Severity | Item | Classification |
|----|----------|------|----------------|
| K-01 | P3 | `fetchOverview`, `fetchDaySlots`, `fetchMonthSummary`, `fetchReviews`, `replyToReview` | Dead helpers (API exists) |
| K-02 | P3 | Facility allocation FE helpers | Dead helpers |
| K-03 | P3 | Payment allocate FE helpers | Dead helpers |
| K-04 | P3 | Plan PATCH / academy update / equipment update helpers | Dead or underused |
| K-05 | P3 | createStaff vs invite path | Likely deferred / dual |
| K-06 | P3 | Documentation claiming Phases 1–11 DONE | Overstates product readiness vs STATIC pages |

---

## L. INTENTIONAL DEFERRED FEATURES

| ID | Severity | Item | Notes |
|----|----------|------|-------|
| L-01 | — | Phases 12–13 (docs) | Explicitly not started |
| L-02 | — | PACEE consumer sync | Out of VenueOS desk scope by design |
| L-03 | — | Open Matches as VenueOS product | Present as STATIC nav; may be deferred |
| L-04 | — | Full payment provider refunds | Desk ledger only today |
| L-05 | — | Report exports | Deferred |
| L-06 | — | Integrations marketplace | Deferred / STATIC |

---

## Recommended fix order (priority)

1. **Data corruption** — H-01 / F-01 booking txn; F-02 invoice txn; F-03 invite accept txn  
2. **Security / IDOR / RBAC** — G-01 multi-venue; G-06 body scope audit; authenticated IDOR suite  
3. **Broken authentication paths** — ensure staff seed + Firebase login stable for ops  
4. **Broken core business transactions** — I-01 guests/booking policy; I-02 payment localOnly; I-03 refunds  
5. **Broken API contracts** — B-01/02/03 wire Overview/Calendar/Reviews; D-01/02 allocations  
6. **Broken major FE flows** — Booking status/reschedule; Settings/Integrations false success  
7. **Missing functionality** — Bulk, Open Matches, export, real refunds  
8. **Mock cleanup** — E-* STATIC pages  
9. **UX** — J-* error/empty states  
10. **Dead code** — K-* remove or wire helpers; align status docs  

---

## Counts (from audit matrix)

See final summary in chat / FLOW_AUDIT matrix for PASS/PARTIAL/BROKEN/MISSING/BLOCKED/STATIC/DEFERRED tallies.
