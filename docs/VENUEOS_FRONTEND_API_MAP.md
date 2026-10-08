# VenueOS Frontend API Map

Base: `NEXT_PUBLIC_API_URL` or `{BACKEND}/api/v1/venue-dashboard`  
Auth: Firebase Bearer → VenueOS `staff_accounts`

| Page | Component | API | Method | DB Table(s) | Real/Mock | Status |
|------|-----------|-----|--------|-------------|-----------|--------|
| Overview | OverviewDashboard | GET /overview | GET | bookings, venue_feedback | Mock UI / API exists | PARTIAL |
| Calendar | CalendarView | GET /calendar/slots, /month | GET | bookings, venue_pricing | Mock UI / API exists | PARTIAL → P4 read optional |
| Bookings | BookingView | GET/POST/DELETE /bookings | * | bookings, booking_details, facility_allocations | List/create/cancel wired | **DONE P4** (guest desk create blocked) |
| Bulk Bookings | bulk/page | — | — | bulk_agreements | Mock | LATER |
| Facilities | FacilityView | GET/POST/PUT /facilities, allocations | * | facilities, facility_allocations | List/create/update wired | **DONE P4** |
| Open Matches | OpenMatchView | — | — | — | Mock | LATER / out of scope |
| Customers | customers/page | GET /customers, POST walk-in, PUT guests | * | guest_customers, venue_customers, bookings | Real | DONE |
| Memberships | memberships/page | /memberships, /memberships/plans | * | membership_plans, memberships | Real | **DONE P5** |
| Academies | academies/page | /academies, /academy-batches | * | academies, academy_batches, academy_roster | Real | **DONE P6** |
| Payments | payments/page | GET /payments, refund, details | * | payments, payment_details, refunds | List/refund/reconcile wired; desk record local | **DONE P8** |
| Invoices | invoices/page | GET/POST/PATCH /invoices, void | * | invoices, invoice_lines | Real | **DONE P8** |
| Settlements | settlements/page | /settlements | * | settlements | Real | **DONE P8** |
| Pricing | pricing/page | GET/POST/PUT /pricing/rules | * | pricing_rules, venue_pricing | Real | DONE |
| Staff | staff/page | GET/POST/DELETE /staff; invites/roles | * | venue_staff, staff_invites, roles | Directory + invites/roles wired | **DONE P3** |
| Equipment | equipment/page | /equipment, /equipment-issues | * | equipment, equipment_issues | Real | **DONE P7** |
| Maintenance | maintenance/page | /maintenance | * | maintenance_tasks | Real | **DONE P7** |
| Events | events/page | /events + registrations | * | events, event_registrations | Real | **DONE P7** |
| Growth Studio | GrowthStudioView | campaigns + ledgers + overview | GET | campaigns, ledgers | Metrics from API; CTA tiles static | **DONE P10** |
| Campaigns | CampaignView | /campaigns | * | campaigns | Real | **DONE P10** |
| Growth Credits | GrowthCreditsView | /growth-credits | GET/POST | growth_credit_ledger | Real append-only | **DONE P10** |
| Ad Wallet | AdWalletView | /ad-wallet | GET/POST | ad_wallet_ledger | Real append-only | **DONE P10** |
| Reviews | ReviewsView | GET /reviews, POST reply | * | venue_feedback | Mock UI / API exists | PARTIAL |
| Reports | ReportsPage | /reports/summary + revenue/sports/… | GET | bookings + counts | Real KPIs | **DONE P11** |
| Venue Setup | VenueSetupPage | /venue-setup/* + /venue | * | hours, settings, policies, legal, bank, venues | Real | **DONE P9** |
| Integrations | integrations/page | — | — | — | Mock | LATER |
| Audit Logs | audit/page | GET /audit-logs | GET | audit_events | Read-only real | **DONE P11** |
| Support | support/page | /support/tickets | * | support_tickets | Real (articles static) | **DONE P11** |
| Settings | SettingsPage | — | — | overlaps setup | Partial mock (setup is P9 surface) | PARTIAL |
| Login/Register | auth pages | POST /sync | POST | staff_accounts | Real VenueOS | DONE |
| Profile setup | profile-setup | POST /setup, GET /sports,/mine | * | organisations, venues, assignments | Real VenueOS | DONE |

## P2–P4 frontend targets — done

- Staff: invites + roles (not only venue_staff) ✓
- Bookings: list/create/cancel against API ✓ (create requires VenueOS user phone match)
- Facilities: list/create/update against API ✓
