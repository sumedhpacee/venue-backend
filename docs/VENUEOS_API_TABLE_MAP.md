# VenueOS API Table Map

Live inventory from `NEW_VENUE_DB_URL` (patient-lake). Generated Phase 1; statuses updated through Phase 4.

Classification: **A** primary UI · **B** supporting · **C** relationship · **D** ledger/history · **E** auth/RBAC · **F** PACEE-shared · **G** deferred

Scope note: **P2–P4** = this batch. Later = Phases 5–13.

| Domain | Table | Class | Parent / Children | Read API | Create API | Update API | Delete/Archive | Frontend | Auth | Permission | Scope | Business Logic | Transaction | Status |
|--------|-------|-------|-------------------|----------|------------|------------|----------------|----------|------|------------|-------|----------------|-------------|--------|
| Org | organisations | A/E | → roles, assignments, invites, audit | GET /organisation | via POST /setup | PATCH /organisation | POST /organisation/archive | Staff/Setup | requireVenueAuth | org.read/update | org from staff | status active/suspended/archived | — | **DONE P3** |
| RBAC | permissions | E | ← role_permissions | via GET /roles | seed 046 | — | — | via Roles | auth | roles.manage | org | key unique | — | **DONE P2** |
| RBAC | staff_accounts | E | → assignments, invites accept | /sync, /mine | /sync, /setup, invite accept | /sync | — | Auth | Firebase+staff | — | self | firebase_uid unique | — | **DONE P2** |
| RBAC | roles | E | org → role_permissions, assignments | GET /roles | POST /roles | PATCH /roles/:id | — | Staff | auth | roles.manage | org | owner templates | role_permissions replace tx | **DONE P3** |
| RBAC | role_permissions | C | role ↔ permission | via roles | via roles | via roles | via roles | Staff roles | auth | roles.manage | org | no raw CRUD UI | tx with role | **DONE P2/P3** |
| RBAC | staff_assignments | C | staff+org+role+venue | via access | /setup, invite accept | — | deactivate later | — | auth | — | assignment | venue_id null = org-wide | — | **DONE P3** |
| RBAC | staff_invites | A | org, role, venue | GET /invites | POST /invites | revoke/accept | — | Staff | auth | staff.invite | org | 7d expiry; email match | accept creates staff+assignment | **DONE P3** |
| Facilities | facilities | A | venue, sport → allocations | GET /facilities | POST /facilities | PUT /facilities/:id | status archived | Facilities | auth | facilities.* | venue | sport in venue_sports | — | **DONE P4** |
| Facilities | facility_allocations | B | facility, booking? | GET …/allocations | POST …/allocations; booking create | cancel DELETE | cancel | Facilities/Bookings | auth | allocations.manage | venue | kind/booking_id; 409 overlap | with booking | **DONE P4** |
| Customers | guest_customers | A | venue | GET /customers | POST /customers/walk-in | PUT guests/:id | — | Customers | auth | customers.* | venue | (venue_id,phone) unique | — | **DONE** |
| Customers | venue_customers | B | venue, user | GET /customers | walk-in if user | — | — | Customers | auth | customers.* | venue | unique venue+user | — | **DONE** |
| Pricing | pricing_rules | A | venue | GET /pricing/rules | POST | PUT | DELETE→draft | Pricing | auth | pricing.manage | venue | status authoritative | sync venue_pricing | **DONE** |
| Pricing | smart_pricing_configs | G | venue | — | — | — | — | Pricing mock | — | — | — | deferred | — | **LATER** |
| Pricing | venue_pricing | F | venue | GET /pricing | POST/sync | PUT | DELETE | Pricing | auth | pricing.manage | venue | player price source | — | **DONE** |
| Bookings | bookings | F/A | user,venue,sport | GET /bookings | POST /bookings | cancel/reschedule | cancel | Bookings | auth | bookings.* | venue | user_id required; price frozen | +details+alloc | **DONE P4** |
| Bookings | booking_details | B | booking | with booking | with POST /bookings | — | — | Booking detail | auth | bookings.create | venue | 1:1 PK booking_id | with booking | **DONE P4** |
| Bookings | recurring_series | G | venue | — | — | — | — | — | — | — | — | later | — | **LATER** |
| Bookings | bulk_agreements | G | venue | — | — | — | — | Bulk mock | — | — | — | later | — | **LATER** |
| Bookings | closures | G | venue, allocation | — | — | — | — | — | — | — | — | later | — | **LATER** |
| Venue setup | venue_hours | A | venue | GET /venue-setup/hours | PUT bulk upsert | — | — | Venue Setup | auth | venue_setup.* | venue | UNIQUE day; no sync to venues.open/close | multi-day tx | **DONE P9** |
| Venue setup | venue_settings | A | venue | GET /venue-setup/settings | PATCH upsert | PATCH | — | Venue Setup | auth | venue_setup.* | venue | one row/venue | — | **DONE P9** |
| Venue setup | venue_policies | A | venue | GET /venue-setup/policies | POST | PATCH active | deactivate | Venue Setup | auth | venue_setup.* | venue | active flag | — | **DONE P9** |
| Venue setup | venue_legal_entities | A | venue | GET list/detail | POST | PATCH | none (no status col) | Venue Setup | auth | venue_setup.* | venue | no archive in DDL | — | **DONE P9** |
| Venue setup | venue_bank_accounts | A | venue | GET list/detail | POST | PATCH | no hard delete | Venue Setup | auth | venue_setup.* | venue | ≤1 primary (409) | — | **DONE P9** |
| Finance | payments | F | booking | GET /payments | PACEE/Razorpay | details | — | Payments | auth | payments.read | venue | booking_id NOT NULL | — | **DONE P8** |
| Finance | payment_details | B | payment | via payment | via PATCH details | via details | — | Payments | auth | payments.read/allocate | venue via booking | reconciliation | — | **DONE P8** |
| Finance | payment_allocations | B | payment, booking | GET …/allocations | POST allocate | — | — | Payments | auth | payments.allocate | venue | ≤ payment amount; same booking | — | **DONE P8** |
| Finance | refunds | A | payment, booking | GET /payments/refunds | POST …/refund | — | — | Payments | auth | payments.refund | venue | 24h; booking_id required | — | **DONE P8** |
| Finance | invoices | A | venue, user XOR guest | GET /invoices | POST /invoices | PATCH; void | void | Invoices | auth | invoices.* | venue | XOR customer | lines | **DONE P8** |
| Finance | invoice_lines | B | invoice | with invoice | with invoice | — | — | Invoices | auth | invoices.write | venue | via invoice | with invoice | **DONE P8** |
| Finance | settlements | A | venue | GET /settlements | POST | PATCH; mark-paid | — | Settlements | auth | settlements.* | venue | no hard delete | — | **DONE P8** |
| Memberships | membership_plans | A | venue | GET /memberships/plans | POST | PATCH | archive | Memberships | auth | memberships.* | venue | active/archived | — | **DONE P5** |
| Memberships | memberships | A | plan, user XOR guest | GET /memberships | POST assign | PATCH; cancel/renew | cancel | Memberships | auth | memberships.* | venue | XOR customer; end=start+duration | assign | **DONE P5** |
| Academies | academies | A | venue | GET /academies | POST | PATCH | archive | Academies | auth | academies.* | venue | sport in venue_sports | — | **DONE P6** |
| Academies | academy_batches | A | academy | GET …/batches | POST | PATCH | archive | Academies | auth | academies.* | venue via academy | capacity | — | **DONE P6** |
| Academies | academy_roster | B | batch, user XOR guest | GET …/roster | POST | soft leave DELETE | soft leave | Academies | auth | academies.* | venue via academy | XOR; left_at | — | **DONE P6** |
| Ops | equipment | A | venue | GET /equipment | POST | PATCH | archive condition | Equipment | auth | equipment.* | venue | condition archived | — | **DONE P7** |
| Ops | equipment_issues | B | equipment | GET …/issues | POST | PATCH | — | Equipment | auth | equipment.* | venue via equipment | issued/returned | — | **DONE P7** |
| Ops | maintenance_tasks | A | venue | GET /maintenance | POST | PATCH; complete | — | Maintenance | auth | maintenance.* | venue | status text | — | **DONE P7** |
| Events | events | A | venue | GET /events | POST | PATCH | archive | Events | auth | events.* | venue | registered_count cache | — | **DONE P7** |
| Events | event_registrations | B | event | GET …/registrations | POST | cancel | cancel status | Events | auth | events.* | venue via event | XOR; capacity | — | **DONE P7** |
| Growth | campaigns | A | venue | GET /campaigns | POST | PATCH; archive | archive status | Campaigns | auth | campaigns.* | venue | credits_used NOT synced to ledger | — | **DONE P10** |
| Growth | growth_credit_ledger | D | venue | GET /growth-credits | POST entry | forbidden | forbidden | Credits | auth | growth_credits.* | venue | append-only trigger | — | **DONE P10** |
| Growth | ad_wallet_ledger | D | venue | GET /ad-wallet | POST entry | forbidden | forbidden | Ad Wallet | auth | ad_wallet.* | venue | append-only trigger | — | **DONE P10** |
| Support | support_tickets | A | venue | GET /support/tickets | POST | PATCH | — | Support | auth | support.* | venue | status text | — | **DONE P11** |
| Audit | audit_events | D | staff, org | GET /audit-logs | auto on mutations | forbidden | forbidden | Audit | auth | audit.read | org+venue | append-only writes | — | **DONE P11** |
| Directory | venue_staff | A/F | venue | GET /staff | POST /staff | PUT | soft DELETE | Staff | auth | staff.read / directory | venue | not RBAC | — | **DONE** |
| Shared | venues | F | — | GET /venue, /mine | POST /setup | PUT /venue | soft deleted_at | Overview/Setup | auth | venue.* | assignment | no organisation_id col | bootstrap | **DONE** |
| Shared | sports / venue_sports | F | — | GET /sports | via /setup | — | — | Setup | partial | — | venue | — | — | **DONE** |
| Shared | users | F | — | joins | — | — | — | Customers | — | — | — | VenueOS DB copy; not PACEE auth | — | **SHARED** |
| Shared | venue_feedback | F | venue | GET /reviews | — | reply POST | — | Reviews | auth | reviews.reply | venue | — | — | **DONE API / FE mock** |
| Dashboard | (aggregates) | A | bookings, feedback | GET /overview, /reports/*, /calendar/* | — | — | — | Overview/Reports/Calendar | auth | reports.read / bookings.read | venue | — | — | **DONE API / FE partial** |

## PACEE clone tables (not VenueOS product domains)

Matches, chat, profiles, groups, notifications, etc. exist on the VenueOS DB clone but are **out of VenueOS product scope**. No VenueOS APIs planned.

## Constraints relied upon (live)

- `facility_allocations` GiST exclusion on active overlaps
- `staff_invites_status_check`, `staff_invites_contact_check`
- `invoices_exactly_one_customer`, membership/roster/event XOR customer CHECKs
- `guest_customers_venue_phone_key`
- Ledger append-only triggers
- `uq_staff_accounts_firebase_uid`
