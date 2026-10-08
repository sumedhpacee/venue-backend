# VenueOS data-model decisions

Status: design only. No schema change, migration, or API change is authorized by this document.

Source of truth: the VenueOS database after the isolated-table migration (89 public tables, audit result PASS WITH WARNINGS), plus the PACEE behavior on branch `dev-sumedh`.

Labels used below:

- **DECISION** — a rule that follows from the current schema or the current PACEE code, and that VenueOS APIs should follow.
- **OPEN QUESTION** — a product choice this document does not settle.
- **ASSUMPTION** — an inference from the current code. It is not a confirmed product requirement.

`venues.owner_id`, `bookings`, `payments`, and `venue_pricing` stay as they are. This document does not add `venues.organisation_id`.

---

## 1. Organisation and venue ownership

### What the schema and code actually do

`organisations` has `id`, `name`, `status`, and timestamps. It has no owner column and no foreign key to `users` or `venues`.

`venues.owner_id` is a nullable uuid. The venue dashboard resolves access with `WHERE owner_id = req.userId` (`src/pacee-venue/controllers/venue-dashboard.controller.js` and the other dashboard controllers). `req.userId` is a PACEE `users.id`. There is no unique constraint on `owner_id`, so several venues can store the same user. The dashboard query then keeps one row: `ORDER BY created_at ASC LIMIT 1`.

`staff_accounts` has no foreign key to `users`. Membership in an organisation is a `staff_assignments` row (`organisation_id` required, `venue_id` optional, `role_id` required). Nothing stops two organisations from each inserting an assignment for the same `venue_id`. Nothing checks that `venues.owner_id` belongs to that organisation.

`venue_staff` is a separate venue contact list (`venue_id`, name, role text, phone, email). The current dashboard staff service reads and writes only that table.

### Decisions

**DECISION.** `venues.owner_id` is an individual PACEE user (`users.id`), not an organisation. The current dashboard is authorized only for that user.

**DECISION.** One PACEE user may be `owner_id` on more than one venue. The current dashboard endpoint still returns only the oldest active venue for that user. A later API that lists every venue for `owner_id` does not require a schema change.

**DECISION.** Do not add `venues.organisation_id` and do not rewrite `owner_id` in order to represent an organisation.

**DECISION.** Until a venue-to-organisation link exists, any API that changes a venue, its `venue_pricing`, its bookings, or its `venue_staff` must authorize with `venues.owner_id` equal to the authenticated PACEE user, and `deleted_at IS NULL`. That is the rule the dashboard already uses.

**DECISION.** `staff_accounts` plus `staff_assignments` is the staff model for new VenueOS RBAC, audit, and invites. `venue_staff` stays the store for the staff screen that already exists. New RBAC code must not insert into `venue_staff`. The existing staff screen must not insert into `staff_accounts`. Neither table is dropped.

**DECISION.** A `staff_assignments` row with a `venue_id` is valid only when that venue is already tied to the same organisation by an application-level ownership record. The schema cannot store that tie today (see open questions). Until that record exists, APIs must reject assignments that set `venue_id`. Org-wide assignments (`venue_id` null) are the only assignments that can be stored without guessing ownership.

### Open questions

**OPEN QUESTION.** Can one organisation manage multiple venues? The schema allows many `staff_assignments.venue_id` values per organisation. It does not record that the organisation owns those venues.

**OPEN QUESTION.** Can one venue belong to more than one organisation? The schema allows it. This document does not choose a product rule.

**OPEN QUESTION.** Must every VenueOS venue belong to exactly one organisation? There is no column for that. Owner-scoped venues can exist with zero organisations.

**OPEN QUESTION.** How does an organisation relate to a PACEE user? `organisations` has no user foreign key, and `staff_accounts` has no `users.id`. The dashboard login is a PACEE user. A staff login cannot be mapped to `staff_accounts` without a new convention or a later column.

**OPEN QUESTION.** What should happen when a staff assignment names a venue whose `owner_id` is some other user? Recommended rejection is above, and it depends on an ownership link that does not exist yet.

### Assumptions

**ASSUMPTION.** The product wants organisations to manage venues. The tables were created for that, but no application writes them, and no foreign key expresses ownership.

---

## 2. Facility and facility allocation rules

### Decisions

**DECISION.** A facility belongs to exactly one venue. `facilities.venue_id` is required and references `venues.id`.

**DECISION.** A facility must name a sport. `facilities.sport_id` is required and references `sports.id`. The API must also require that pair to exist on `venue_sports`, matching `createBooking` (`SPORT_NOT_AVAILABLE`). The foreign key alone does not check that.

**DECISION.** `facility_allocations.kind = 'booking'` requires `booking_id`. The booking's `venue_id` must equal the facility's `venue_id`.

**DECISION.** `kind` of `block`, `maintenance`, or `holiday` requires `booking_id` to be null.

**DECISION.** The API writes `status` in lowercase. The exclusion constraint applies only when `status = 'active'`. An active allocation blocks other active allocations for the same facility whose `tstzrange(starts_at, ends_at)` overlaps.

**DECISION.** Allowed `status` values for the API are `active` and `cancelled`. `cancelled` releases the facility. Any other spelling, including `Active`, does not participate in the exclusion and must be rejected.

**DECISION.** Overlap of two `active` rows is a conflict. The database raises the exclusion violation. The API returns 409 and does not retry with a different status to sneak the row in.

**DECISION.** One facility may have many `active` allocations when their time ranges do not overlap.

**DECISION.** One booking may have many facility allocations. `booking_id` is not unique. The PACEE booking row still has no `facility_id`. Player bookings created by `createBooking` do not create allocations.

**DECISION.** A closure is a `closures` row whose `allocation_id` points at an allocation with `kind` of `block` or `holiday` and `status = 'active'`. The closure and the allocation share the same `venue_id`. A closure is not itself the time block. The allocation is what holds the facility.

**DECISION.** `ends_at > starts_at` is required by the API. The table does not check it.

### Open questions

**OPEN QUESTION.** Should a closure caused by a public holiday use `kind = 'holiday'` and every other closure use `kind = 'block'`? Both kinds hold the facility the same way.

**OPEN QUESTION.** Should one booking be limited to a single facility? The schema allows several.

### Assumptions

**ASSUMPTION.** `maintenance` allocations are internal holds, same overlap rule as blocks, and are not shown as player-bookable slots.

---

## 3. Pricing model

### What the player flow does

`createBooking` in `src/services/bookings.service.js` loads `venue_pricing.price` for the venue where `start_time` is in `[start_time, end_time)`, writes that number to `bookings.price`, and rejects the booking when no row matches. Listing and slot APIs read the same table. `pricing_rules` and `smart_pricing_configs` are not read.

`payments` copies `bookings.price` into `payments.amount`. The client does not supply the amount.

### Decisions

**DECISION.** `venue_pricing` remains the source of truth for the existing PACEE player booking flow. VenueOS must not replace that query or stop writing `bookings.price`.

**DECISION.** The amount that was charged or displayed for a booking is `bookings.price`. `pricing_rules.price` and `venue_pricing.price` are inputs used to compute that number. They are not a second stored charge.

**DECISION.** `pricing_rules` is the VenueOS calculator: named rules with priority, days, times, dates, facility, sport, and a price. When a VenueOS-created booking uses a rule, the API writes the computed amount to `bookings.price` and sets `booking_details.pricing_rule_id` to that rule.

**DECISION.** When no VenueOS rule matches, VenueOS uses the same `venue_pricing` lookup as `createBooking`. If that also misses, the booking is rejected. The player path never consults `pricing_rules`.

**DECISION.** `smart_pricing_configs` is one row per venue (`venue_id` unique). It stores switches (`enabled`, `mode`, `time_based`, `peak_windows`, `demand_adjustment_pct`). It does not store the slot price. The player path ignores it.

**DECISION.** `recurring_series` and `bulk_agreements` do not set `bookings.price` by themselves. A generated booking still gets `bookings.price` from the pricing decision above, and may point at the series or agreement from `booking_details`.

**DECISION.** Existing PACEE pricing continues to work by leaving `createBooking`, `venue_pricing`, and `bookings.price` unchanged. Future VenueOS pricing coexists by writing the same `bookings.price` column and recording the rule id beside it.

### Open questions

**OPEN QUESTION.** What do `smart_pricing_configs.mode` and `peak_windows` mean? Both are unconstrained text. No API should invent a mode list until product defines one.

**OPEN QUESTION.** Does a smart-pricing adjustment change `bookings.price` only, or does it also rewrite `venue_pricing`? This document forbids a second charge column. It does not choose whether the published `venue_pricing` rows move.

**OPEN QUESTION.** How does a recurring series or bulk agreement generate booking rows, and which user id is stored on `bookings.user_id`? That column is not null, so a guest cannot be the booking user (see customers).

### Assumptions

**ASSUMPTION.** Rule priority is "higher integer wins" when several rules match. The column exists. The comparison direction is not defined in code.

---

## 4. Payments, allocations, and refunds

### What a payment is today

A `payments` row is one Razorpay order attempt for exactly one booking. `booking_id` is not null and is not unique, so one booking can have several attempts. One payment row cannot point at two bookings. `amount` is rupees, copied from `bookings.price`. `status` is `created`, `paid`, or `failed`. `razorpay_order_id` is required and unique. On capture, `bookings.payment_status` becomes `paid`. `bookings.payment_status` is `pending`, `paid`, or `failed`.

`payment_details` is an optional one-to-one extension (`payment_id` is the primary key). Razorpay capture does not write it.

### Decisions

**DECISION.** One payment belongs to one booking, the booking in `payments.booking_id`. VenueOS must not use `payment_allocations` to attach that payment to a different booking.

**DECISION.** One booking may have multiple payment rows (retries). At most one of them should be `status = 'paid'` for the current player flow, which already rejects `ALREADY_PAID`.

**DECISION.** `payment_allocations` is an optional split of a single payment's amount. Every allocation row for a payment must use that payment's `payments.booking_id`. The sum of allocation amounts for a payment must be less than or equal to `payments.amount`. A single allocation larger than the payment is rejected.

**DECISION.** The current Razorpay flow does not need allocation rows. If they are absent, the whole payment still belongs to `payments.booking_id`.

**DECISION.** A refund belongs to one payment and must repeat that payment's `booking_id`. Partial refunds are allowed as multiple `refunds` rows. The sum of refund amounts for a payment must be less than or equal to `payments.amount`, and the payment must be `status = 'paid'`.

**DECISION.** A booking may be refunded or cancelled under the normal refund path only if the request is made at least **24 hours before** the booking is scheduled to be utilized. Within 24 hours of utilization, a normal refund is not allowed.

**DECISION.** Refunds do not change `bookings.payment_status`. Keep existing PACEE values (`pending`, `paid`, `failed`). Refund state lives on `refunds`. Full vs partial refund representation is finalized when the refund API is built.

**DECISION.** Razorpay continues to create `payments` from `bookings.price`, verify the signature, and set `bookings.payment_status = 'paid'`. VenueOS must not accept a client-supplied amount for that path.

**DECISION.** `payment_details` stores VenueOS collection notes: collecting staff member, reconciliation status, proof, and notes. It is optional for Razorpay. It does not replace `payments`.

**DECISION.** `invoices` and `settlements` are venue documents and payouts. They do not replace `payments.booking_id`. An invoice is not a payment.

**DECISION.** Every normal VenueOS invoice must belong to exactly one of: a registered PACEE `user_id`, or a `guest_customer_id`. Not both, and not neither. Customer-less invoices are out of scope unless a future requirement adds them.

### Open questions

**OPEN QUESTION.** Should the sum of allocations be required to equal `payments.amount`, or is a partial allocation allowed? This document only forbids exceeding the payment.

**OPEN QUESTION.** Which exact `refunds.status` values exist for full vs partial refunds? (Does not change `bookings.payment_status`.)

**OPEN QUESTION.** Can a VenueOS desk collect money with no Razorpay order? `razorpay_order_id` is not null on `payments`, so a non-Razorpay payment cannot be inserted into `payments` as the table stands. That is a schema fact, not a product decision.

### Assumptions

**ASSUMPTION.** `payment_allocations` was added for a future split of one payment, not for many-booking checkout. The current code has no split.

---

## 5. Delete and soft-delete behavior

New VenueOS foreign keys are `ON DELETE NO ACTION` and `ON UPDATE NO ACTION`. A hard `DELETE` of a parent fails once a child row exists. Soft-delete updates do not fire those foreign keys.

### What PACEE does now

Account deletion de-identifies the `users` row and sets `users.deleted_at`. It does not delete the row, so bookings and the new user foreign keys stay valid. Sync refuses a user that already has `deleted_at`.

Venue removal sets `venues.deleted_at`. Reads hide those venues. The row remains, so facility and settings rows do not block it.

Booking cancellation sets `bookings.status = 'cancelled'`. The row remains. The slot unique index ignores cancelled rows. Payments reference the booking with `ON DELETE CASCADE`, but that cascade runs only on a hard delete, which VenueOS child rows can now block.

### Decisions

**DECISION.** VenueOS does not hard-delete `users`, `venues`, `bookings`, or `payments`.

**DECISION.** Users: keep PACEE soft delete (`deleted_at`, de-identify). Do not delete bookings or payments as part of it.

**DECISION.** Venues: keep `venues.deleted_at`. Child VenueOS rows stay. APIs hide a venue when `deleted_at` is set.

**DECISION.** Bookings: cancel by `status = 'cancelled'`. Also set any `active` facility allocations for that booking to `cancelled` so the facility is released. The exclusion constraint does not look at `bookings.status`.

**DECISION.** Payments: do not delete. A failed attempt stays `status = 'failed'`. A captured payment stays `paid`. Money going back is a `refunds` row.

**DECISION.** Organisations, facilities, and guest customers have `status` text and no `deleted_at`. The API sets `status` to a non-active value and stops using the row. It does not `DELETE` the row after children exist (`roles`, allocations, memberships, roster rows, registrations, invoices).

**DECISION.** Staff accounts have `status` and are referenced by `audit_events` (`staff_account_id` not null). The API deactivates the account and its assignments (`active = false`). It does not delete the account after an audit row exists.

**DECISION.** Do not change foreign-key delete actions in this phase. Application code simply does not issue the hard deletes that those actions would block.

### Open questions

**OPEN QUESTION.** Which exact `status` strings mean "archived" for organisations, facilities, and guests? The columns are free text.

**OPEN QUESTION.** Should a cancelled booking's payment rows be left as historical `created` or `failed` attempts with no automatic refund? This document does not start refunds from cancellation.

### Assumptions

**ASSUMPTION.** Hiding `deleted_at` venues is enough for the player app. VenueOS child rows for that venue do not need to be moved.

---

## 6. Staff and RBAC

### Decisions

**DECISION.** A staff account belongs to an organisation only through `staff_assignments`. An account with no assignment row is not in an organisation.

**DECISION.** A role used by VenueOS must have `roles.organisation_id` set, even though the column is nullable. The API rejects a role with a null organisation. `system_role` may still be true on an organisation-owned role.

**DECISION.** `permissions` are global keys (`permissions.key` is unique). A role receives them through `role_permissions`. `max_amount` is an optional cap on that grant. It is not a second permission.

**DECISION.** Venue scope is `staff_assignments.venue_id`. Null means the assignment is organisation-wide. A non-null venue must pass the ownership rule in section 1, which currently means non-null `venue_id` is rejected until ownership can be stored.

**DECISION.** One staff account may have many assignment rows. Each row has one `role_id`. Two roles means two assignment rows, not two roles on one row.

**DECISION.** An invite requires `organisation_id`, `role_id`, and `status`. The API also requires at least one of `email` or `phone`. Accepting an invite creates a `staff_assignments` row and sets `accepted_at`. It does not create a `users` row.

**DECISION.** `venue_staff` is the contact list for the current dashboard. It grants no permission, creates no audit event, and is not an assignment. Keep it. Do not treat its `role` text as `roles.id`.

### Open questions

**OPEN QUESTION.** How does a logged-in PACEE user become a `staff_accounts` row? There is no foreign key.

**OPEN QUESTION.** Can one person hold two roles at the same venue at the same time, or only one active assignment per venue?

**OPEN QUESTION.** What are the invite `status` values, and does accepting an invite require a PACEE user?

### Assumptions

**ASSUMPTION.** `staff_assignments.active = false` is the revoke action. The schema also has `ends_at`, which the API can set at the same time.

---

## 7. Customers

### Decisions

**DECISION.** A registered customer is a PACEE `users` row. Player bookings store that id in `bookings.user_id`, which is not null. VenueOS must not put a guest into `bookings.user_id` and must not make that column nullable.

**DECISION.** A guest customer is a `guest_customers` row for one venue: a walk-in with no PACEE account. Guests can be named on memberships, academy roster rows, event registrations, and invoices. They cannot be the user on a PACEE booking.

**DECISION.** A venue customer is `venue_customers`: one row per (`venue_id`, `user_id`). It is the venue's relationship to a registered user, not a second user record.

**DECISION.** Venue staff may register a walk-in with **name and phone only**. If that phone matches an existing PACEE user, link/use that user and create the venue customer relationship (`venue_customers`). If not, create a `guest_customers` row for that venue. Walk-in registration automatically creates the appropriate customer relationship. Do not require unnecessary fields.

**DECISION.** Phone identifies/reuses a PACEE user when that number already exists (global PACEE identity). Guest records are venue-specific: the same person may have guest rows at multiple venues until linked. Do **not** make guest phone globally unique. Within a venue, a guest phone should identify one guest record. After conversion/link, cross-venue history uses `users.id`.

**DECISION.** Memberships, academy roster rows, event registrations, and invoices require exactly one of `user_id` or `guest_customer_id` (not both, not neither for normal VenueOS invoices).

**DECISION.** When a guest later has a PACEE user, set `guest_customers.converted_user_id` and `converted_at`. Keep the guest row. Historical membership, roster, registration, and invoice rows stay pointed at `guest_customer_id`, because those checks allow only one of the two ids. New rows for that person use `user_id`.

### Open questions

None for walk-in creation, guest phone scope, or invoice customer requirement (settled above). Schema may still allow states the API must reject until constraints are added later.

### Assumptions

**ASSUMPTION.** `venue_customers` is not required for a player booking to succeed. `createBooking` only needs `users.id`.

---

## 8. Venue configuration

### Decisions

**DECISION.** `venue_settings` is one row per venue. `venue_id` is unique. The API updates that row rather than inserting a second one.

**DECISION.** `venue_hours` may contain many rows. The API allows at most one row per (`venue_id`, `day_of_week`) and only `day_of_week` 0 through 6.

**DECISION.** `venue_bank_accounts` may contain many rows. The API allows at most one row with `is_primary = true` per venue. Setting a new primary clears the previous one in the same operation.

**DECISION.** `venue_legal_entities` and `venue_policies` may contain many rows per venue. The schema does not pick a current legal entity or a unique policy type.

**DECISION.** `venue_settings` holds booking policy knobs: cancellation window, advance days, deposit percent, slot length, auto-confirm, and walk-ins. `createBooking` does not read them today. Player booking behavior stays as it is until a separate change.

### Open questions

**OPEN QUESTION.** Is a closed weekday a `venue_hours` row with `closed = true`, or the absence of a row?

**OPEN QUESTION.** Is more than one legal entity per venue a real case, or should the API pretend there is one?

**OPEN QUESTION.** Should `policy_type` be unique per venue among active policies?

### Assumptions

**ASSUMPTION.** `venues.open_time` and `venues.close_time` remain the player-app hours. `venue_hours` is the VenueOS weekly schedule and does not replace those columns in this phase.

---

## 9. Memberships, academies, operations, and events

### Memberships

**DECISION.** Parent chain: `venues` → `membership_plans` → `memberships`. Plan requires `venue_id`. Membership requires `membership_plan_id` and exactly one of `user_id` or `guest_customer_id`. Dates and `status` are optional in the table. The API should still send `start_date` and `status`.

### Academies

**DECISION.** Parent chain: `venues` → `academies` → `academy_batches` → `academy_roster`. Academy requires `venue_id`. `sport_id` is optional. Batch requires `academy_id` and `name`. Coach is an optional `staff_accounts` id. Roster requires `batch_id` and exactly one of `user_id` or `guest_customer_id`.

### Equipment

**DECISION.** Parent chain: `venues` → `equipment` → `equipment_issues`. Equipment requires `venue_id`. An issue requires `equipment_id`. The staff member on an issue is optional.

### Maintenance

**DECISION.** A task requires `venue_id`. `facility_id` and `equipment_id` are both optional, including both set or neither. A task with neither is a venue-level task. Assignee is an optional staff account.

### Events

**DECISION.** Parent chain: `venues` → `events` → `event_registrations`. Event requires `venue_id`. Sport, allocation, and creating staff member are optional. A registration requires `event_id` and exactly one of `user_id` or `guest_customer_id`.

**DECISION.** `events.registered_count` is a stored number. No trigger maintains it. The API must not treat it as the count of `event_registrations`.

### Open questions

**OPEN QUESTION.** Must an academy's `sport_id`, when set, exist on that venue's `venue_sports`?

**OPEN QUESTION.** Who updates `events.registered_count`, or should readers ignore it and count registrations?

**OPEN QUESTION.** Can a membership outlive the plan's `duration_days`, and is `end_date` computed or entered?

### Assumptions

**ASSUMPTION.** A batch's coach, when set, is a `staff_accounts` row that already has an assignment for that academy's organisation. The schema does not check the organisation.

---

## 10. Growth, support, and audit

### Decisions

**DECISION.** Campaigns, both ledgers, and support tickets require `venue_id`. Creating staff member is optional on those tables.

**DECISION.** An audit event requires `staff_account_id` and `organisation_id`. `venue_id` is optional. The API cannot insert an audit row for a PACEE user who has no staff account. Player actions stay out of `audit_events`.

**DECISION.** Organisation context on an audit row is the organisation on the staff assignment that authorized the action. Venue context is set only when the action targeted one venue.

**DECISION.** `growth_credit_ledger.reference_id` and `ad_wallet_ledger.reference_id` are untyped uuids. They mean whatever `reference_type` says. The API must not assume they are campaign ids unless `reference_type` is the campaign type.

**DECISION.** Ledger APIs insert rows only. A correction is a new row. The API does not update or delete ledger rows. The table would still allow a raw `UPDATE`; that is an application rule, not a constraint.

**DECISION.** Support tickets in this schema are created with an optional staff account and a required venue. There is no `users.id` on the ticket, so a player is not the creator.

### Open questions

**OPEN QUESTION.** Which `reference_type` and `entry_type` values are valid on each ledger?

**OPEN QUESTION.** Are ledger rows financially immutable, or is the insert-only rule only a preference? This document chooses insert-only for the API.

**OPEN QUESTION.** Can someone other than staff open a support ticket? That needs a column this schema does not have.

### Assumptions

**ASSUMPTION.** `campaigns.credits_used` is a summary. The ledger is the line-level history. Nothing keeps them in sync.

---

## 11. Explicit decisions, open questions, and assumptions

Every labeled item in sections 1–10 is classified in place. The lists below are the ones that block or shape the next APIs.

### Decisions that protect the PACEE contract

- `venues.owner_id` stays the PACEE user the dashboard already checks.
- Player booking price stays `venue_pricing` → `bookings.price`.
- A payment stays one Razorpay attempt for `payments.booking_id`, amount from `bookings.price`.
- Users and venues are soft-deleted. Bookings are cancelled. Those rows are not hard-deleted.
- Guests are not written into `bookings.user_id`.
- `venue_staff` and `staff_accounts` are not merged and are not both written by the same feature.

### Open questions that need a product answer

1. Exact API storage of org↔venue responsibility without `venues.organisation_id` (see decision table #2 PROPOSED).
2. Whether one venue may belong to more than one organisation (table #3 PROPOSED: no).
3. Exact `smart_pricing_configs.mode` values (deferred).
4. Whether non-Razorpay desk payments are in scope (deferred; `razorpay_order_id` NOT NULL today).
5. Archived `status` string sets for organisations, facilities, and guests (table #20–22 PROPOSED).
6. Invite expiry duration and whether a new invite invalidates an older one (table #23).
7. Ledger `reference_type` / `entry_type` values (deferred).
8. Whether `events.registered_count` is maintained or ignored (table #30 PROPOSED).
9. Exact `refunds.status` values for full vs partial (does not change `bookings.payment_status`).

Settled and removed from this list: refund 24h cutoff and payment_status unchanged (#11); walk-in name+phone → PACEE user or guest (#16); guest phone venue-scoped / PACEE global (#17); invoices require exactly one customer (#19); staff are not PACEE users (#4/#24).

### Assumptions that must not be treated as facts

- Organisations are meant to own venues (API ownership tree until a dedicated link exists).
- `payment_allocations` are a split of one payment, not a multi-booking cart.
- `venue_hours` does not replace `venues.open_time` / `venues.close_time` yet.
- `campaigns.credits_used` is not kept consistent with the ledger by the database.
- Highest `pricing_rules.priority` wins — **superseded**: conflicts are owner-resolved; do not auto-pick by priority.

---

## 12. Implementation consequences for the audit's high findings

### Facility allocations

- **Business decision.** `kind = 'booking'` has a booking at the same venue. Other kinds have no booking. Only lowercase `active` holds the slot. Overlap is a 409. Closures point at an active block or holiday allocation.
- **API rule.** Enforce those checks before insert. Map the exclusion violation to 409.
- **Database enforcement later.** A check that pairs `kind` with `booking_id`, plus a check that `status` is `active` or `cancelled`, would match the API. Not in this phase.
- **Blocks API implementation.** It blocks facility-write APIs that skip the checks. It does not block player booking, which does not write allocations.
- **Before production.** Facility create/update must enforce the rules. Do not rely on the exclusion constraint alone.

### Organisation and venue ownership

- **Business decision.** Authorize venue changes with `venues.owner_id`. Do not invent an organisation-owns-venue link by writing a mismatched `staff_assignments.venue_id`.
- **API rule.** Reject venue-scoped staff assignments until ownership can be represented. Leave `owner_id` and the missing `organisation_id` unchanged.
- **Database enforcement later.** Only after the open ownership question is answered. Not now.
- **Blocks API implementation.** It blocks organisation-scoped venue admin. It does not block the current owner-scoped dashboard.
- **Before production.** Do not ship staff permissions that grant a venue to an organisation the schema cannot tie to that venue.

### Pricing

- **Business decision.** One stored charge: `bookings.price`. Player flow keeps reading `venue_pricing`. VenueOS may compute a rule price, write that same column, and store `booking_details.pricing_rule_id`.
- **API rule.** Player `createBooking` stays unchanged. VenueOS booking creation uses a rule when one matches, otherwise `venue_pricing`, otherwise rejects.
- **Database enforcement later.** None required to keep a single charge column.
- **Blocks API implementation.** It blocks a VenueOS checkout that charges `pricing_rules.price` while leaving `bookings.price` on a different number. It does not block the current player flow.
- **Before production.** Any new booking writer must set `bookings.price` from one of those two inputs and must not add a parallel amount that payments ignore.

### Payments, allocations, and refunds

- **Business decision.** `payments.booking_id` is the booking. Allocations and refunds repeat that booking id and must not sum above `payments.amount`. Razorpay still uses `bookings.price`.
- **API rule.** Reject a mismatched booking id or an over-sum. Do not require allocation rows for Razorpay.
- **Database enforcement later.** A constraint that allocation and refund booking ids match the payment would need a composite foreign key or a trigger. Not in this phase.
- **Blocks API implementation.** It blocks allocation and refund writers that ignore the rules. It does not block the current Razorpay order and capture flow.
- **Before production.** Refund and allocation endpoints must enforce the sums. Desk payments that need a null Razorpay order id are out of scope until the open question is answered.

### Delete behavior

- **Business decision.** Soft-delete users and venues. Cancel bookings and their active allocations. Deactivate staff, organisations, facilities, and guests. Do not hard-delete parents that new foreign keys can block.
- **API rule.** No `DELETE` statements against those parents from VenueOS routes.
- **Database enforcement later.** Changing the 87 foreign keys to `ON DELETE CASCADE` or `SET NULL` is a separate decision. Not now.
- **Blocks API implementation.** It blocks any endpoint whose implementation hard-deletes a user, venue, booking, or payment. Read and soft-delete endpoints can proceed.
- **Before production.** Account deletion and venue soft-delete must be retested once child rows exist, to confirm they still only update `deleted_at`.

### Medium items that ride along

- **Staff.** New permission features use `staff_accounts`. The existing staff screen keeps `venue_staff`. Roles without `organisation_id` are rejected by the API.
- **Hours and banks.** The API enforces one hours row per weekday and one primary bank account. No unique index is added now.
- **Indexes.** Missing btree indexes on foreign keys do not block the first APIs. Add them before those tables are large. Not part of this document's schema work.

---

## 13. Final summary

| Area | Decision status | API can proceed? | DB change needed now? |
|---|---|---|---|
| Organisation / venue | Owner-scoped access is decided. Org-to-venue ownership is an open question. | Owner-scoped dashboard only. Org-scoped admin waits. | No |
| Facilities | Application rules decided. | Yes, if writes enforce kind, booking id, lowercase `active`, and 409 on overlap. | No |
| Pricing | Player path stays on `venue_pricing` and `bookings.price`. Smart-pricing modes are open. | Player booking yes. VenueOS rule pricing yes, only if it writes `bookings.price`. | No |
| Payments | One payment, one booking. Allocations and refunds must match that booking and not exceed the amount. Desk payments without Razorpay are open. | Razorpay flow yes. Allocation and refund writes yes, with those checks. | No |
| Deletion | Soft-delete and cancel only. Foreign keys stay `NO ACTION`. | Yes, if routes do not hard-delete parents. | No |
| Staff / RBAC | `staff_accounts` is the new model. `venue_staff` stays for the current screen. User-to-staff link is open. | `venue_staff` screen yes. RBAC waits on the user link. | No |
| Customers | User, guest, and venue-customer roles are decided. Guests cannot be `bookings.user_id`. | Yes for registered users. Guest bookings that need a PACEE booking row wait. | No |
| Venue config | One settings row. API enforces hours and a single primary bank. | Yes. | No |
| Memberships | Plan and exactly-one customer are decided. | Yes. | No |
| Academies | Venue, batch, and exactly-one roster customer are decided. | Yes. | No |
| Operations | Equipment and venue-level maintenance are decided. | Yes. | No |
| Events | Venue and exactly-one registration customer are decided. `registered_count` is not authoritative. | Yes. | No |
| Growth / support | Audit rows require staff and an organisation. Ledger types are open. | Tickets and campaigns yes. Ledgers wait on `reference_type`. Audit waits on staff accounts. | No |

### Recommended next implementation order

1. Leave player booking, Razorpay, and `venue_pricing` on their current path.
2. Keep building owner-scoped dashboard features that already key off `venues.owner_id`: venue profile, `venue_pricing`, `venue_staff`, and `venue_settings`, with the hours and primary-bank rules in the API.
3. Add facilities and allocations with the kind, booking id, status, and overlap rules. Do not attach those allocations to player `createBooking` until the product asks for that.
4. Add registered-user `venue_customers` and guest records that are not PACEE bookings.
5. Add VenueOS booking creation that still persists `bookings.price`, with `booking_details` as a side row.
6. Add refunds and allocations that repeat `payments.booking_id` and respect `payments.amount`.
7. Add memberships, academies, equipment, maintenance, and events. Their foreign keys and exactly-one checks are already in the database.
8. Answer the organisation ownership and staff-to-user questions before any RBAC, audit, or organisation-scoped venue API.
9. Add ledgers after `reference_type` values are chosen. Insert only.
10. Revisit database checks and foreign-key indexes only after those API rules have been used. Do not change `ON DELETE` or add `venues.organisation_id` as part of that follow-up unless a later decision says so.
