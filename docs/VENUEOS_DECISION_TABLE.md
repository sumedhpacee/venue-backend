# VenueOS decision table (36 questions)

Status labels: **CONFIRMED** · **PROPOSED** · **DEFERRED** · **OPEN**

Last update: migration `044_venueos_finalized_rules.sql` applied to `NEW_VENUE_DB_URL`.

DB-enforced notes:
- Guest lifecycle: remain a guest until PACEE conversion; no blocked/archived guest status CHECK.
- Facility statuses enforced: `active` | `inactive` | `archived` (NOT NULL, default `active`).
- `pricing_rules.status` is authoritative (`draft` | `active` | `inactive`); `pricing_rules.active` is legacy and not synced.
- Allocation overlap: existing GiST exclusion kept; API 409 is application-scope.

| # | Area | Question | Answer | Status |
|---|---|---|---|---|
| 1 | Organisation | How is an Organisation connected to a PACEE user? | Org owner is a VenueOS identity (`staff_accounts` / RBAC), not a PACEE user. Managers/staff are not PACEE users. | CONFIRMED |
| 2 | Organisation | How does an Organisation become responsible for a Venue? | Org ownership tree in the API; `venues.owner_id` stays PACEE-facing; no `venues.organisation_id` in this phase. | PROPOSED |
| 3 | Organisation | Can one Venue belong to more than one Organisation? | No. Exactly one organisation per venue. | PROPOSED |
| 4 | Staff / Login | How should a logged-in PACEE user map to a VenueOS staff_account? | They should not. VenueOS login is `staff_accounts` + RBAC; no PACEE account required. | CONFIRMED |
| 5 | Staff | Which staff system is authoritative? | Keep both: `venue_staff` = directory/screen; `staff_accounts` + RBAC = access control. | CONFIRMED |
| 6 | RBAC | Can one staff member have multiple roles and multiple venue assignments? | Not currently: one primary role, one venue scope. Org owner is organisation-wide by role. | CONFIRMED |
| 7 | Pricing | What should `smart_pricing_configs.mode` mean? | Exact modes undefined; do not invent demand/%/auto/approval modes. | DEFERRED |
| 8 | Pricing | When multiple `pricing_rules` apply, which wins? | No auto priority. Only ACTIVE rules affect PACEE. Owner/UI resolves conflicts. | CONFIRMED |
| 9 | Pricing | Replace / modify / supplement `venue_pricing`? | Owner sets a direct price → sync `venue_pricing`. PACEE: `venue_pricing` → `bookings.price`. Never change existing `bookings.price` when pricing updates. | CONFIRMED |
| 10 | Payments | Non-Razorpay / desk payments? | Not in current PACEE contract. Design later without breaking PACEE. | DEFERRED |
| 11 | Refunds | How should a refund affect `bookings.payment_status`? | Refund/cancel only if ≥24h before utilization; within 24h normal refund not allowed. Do not change PACEE `payment_status` values; keep refunds in `refunds`; do not set `payment_status` from a refund. Full vs partial status is API detail later. | CONFIRMED |
| 12 | Payments | Can one booking have multiple payments? | Yes for attempts; at most one successful `paid`. | PROPOSED |
| 13 | Facility | What qualifies as a booking allocation? | `kind=booking` ⇒ `booking_id` required; other kinds ⇒ `booking_id` NULL. | PROPOSED |
| 14 | Facility | Which allocation statuses? | `active`, `cancelled`. Only `active` blocks overlaps. | PROPOSED |
| 15 | Facility | Overlapping active allocation? | Reject (conflict). Do not auto-replace. | PROPOSED |
| 16 | Customers | When create `venue_customers`? | Walk-in: name + phone. Phone matches PACEE user → link + `venue_customers`. Else → `guest_customers`. Auto-create venue relationship. | CONFIRMED |
| 17 | Guest Customers | Duplicate guest phone at same venue? | PACEE user phone = global identity. Guests venue-specific (multi-venue guest rows OK). No global unique on guest phone. Within a venue, one guest per phone. | CONFIRMED |
| 18 | Guest Customers | Guest becomes PACEE user? | Keep guest row; set `converted_user_id`. New PACEE bookings use `users.id`. | PROPOSED |
| 19 | Invoices | Must every invoice have a customer? | Yes. Exactly one of `user_id` or `guest_customer_id`. No customer-less invoices in current model. | CONFIRMED |
| 20 | Organisation | Organisation statuses? | `active`, `suspended`, `archived`. | PROPOSED |
| 21 | Facilities | Facility statuses? | `active`, `inactive`, `archived` (DB CHECK; NOT NULL; default `active`). | CONFIRMED |
| 22 | Guests | Guest statuses? | Guest remains a guest until PACEE conversion; no blocked/archived primary lifecycle in DB. | CONFIRMED |
| 23 | Staff Invites | Invite statuses? | `pending`, `accepted`, `expired`, `revoked`. | PROPOSED |
| 24 | Staff Invites | Accept invite requires PACEE user? | No. | CONFIRMED |
| 25 | Bank Accounts | How many primary bank accounts? | At most one; zero allowed temporarily. | PROPOSED |
| 26 | Venue Hours | How do operating hours work? | PACEE keeps `open_time`/`close_time`; `venue_hours` is VenueOS schedule; does not replace PACEE yet. | PROPOSED |
| 27 | Growth Ledger | Allowed `reference_type` / `entry_type`? | Defer until growth APIs. | DEFERRED |
| 28 | Growth Ledger | Ledger immutable? | Append-only; compensating entries. | PROPOSED |
| 29 | Campaigns | Auto-maintain `campaigns.credits_used`? | Defer until campaign spend APIs. | DEFERRED |
| 30 | Events | Maintain `events.registered_count`? | Prefer count from `event_registrations`. | PROPOSED |
| 31 | Deletion | Which records can be deleted? | Soft-delete/archive; no hard-delete of blocked parents. | PROPOSED |
| 32 | Deletion | Historical data when parent archived? | Keep history accessible. | PROPOSED |
| 33 | Finance | What is `payment_allocations`? | Internal split of one payment for one booking. | PROPOSED |
| 34 | Finance | Can allocations exceed payment amount? | Never exceed `payments.amount`. | PROPOSED |
| 35 | Finance | Can refunds exceed paid amount? | No; refunds only on `paid` payments. | PROPOSED |
| 36 | General | Missing business rules? | Separate PACEE vs VenueOS; limited shared data; owner/manager/staff scopes; pricing syncs `venue_pricing`. | CONFIRMED |

## Counts

Confirmed 14 · Proposed 18 · Deferred 4 · Open 0

## Deferred (not implemented in migration 044)

7 (smart pricing modes), 10 (desk/non-Razorpay payments), 27 (ledger reference/entry type enums), 29 (`campaigns.credits_used` sync)

## Migration note

`scripts/migrations/venue/044_venueos_finalized_rules.sql` applied via `node scripts/run-venue-migration.js` to `NEW_VENUE_DB_URL` only.
