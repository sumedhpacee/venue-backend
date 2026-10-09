# VenueOS Integration Loopholes & Risks

After reviewing the Phase 1–11 handoff document and the newly pulled codebase, here are the critical loopholes and architectural gaps that must be addressed during Phase 12 (Integration) and Phase 13 (Testing). 

## 1. The Split-Brain Venue Creation Loophole (`POST /api/v1/venues` vs `/setup`)
Currently, there are **two different paths** to create a venue, which will lead to orphaned records:
- **VenueOS Setup (`POST /api/v1/venue-dashboard/setup`)**: Correctly creates the `organisation`, `staff_accounts`, `roles`, and `staff_assignments`, making the creator the "owner" in VenueOS.
- **PACEE Core (`POST /api/v1/venues`)**: Creates the venue in the DB but **does not** create any VenueOS RBAC records. 
**The Loophole:** Any venue created via the old PACEE API or admin panel will be completely inaccessible in VenueOS because no `staff_assignment` or `organisation` is linked to it. 
**Fix Required:** The core `POST /api/v1/venues` endpoint needs to either be deprecated, restricted strictly to superadmins (and require manual RBAC linking), or it needs to fire a webhook/service to bootstrap the VenueOS RBAC data.

## 2. Desk Booking / Walk-in Customer Constraint
The handoff correctly notes that `bookings.user_id` remains `NOT NULL` to preserve the PACEE contract.
**The Loophole:** VenueOS owners operating the front desk cannot easily book walk-in customers unless those customers already exist in the PACEE `users` table. The `guest_customers` table is strictly for CRM/invoices. 
**Fix Required:** You must define a strict UX flow for "Walk-in Bookings." Either the front desk must register the walk-in as a PACEE user on the spot, or a system-wide "Guest/Walk-in" dummy PACEE user must be created to satisfy the `bookings.user_id NOT NULL` constraint for all guest bookings.

## 3. Database Connection URI Split (`DATABASE_URL` vs `NEW_VENUE_DB_URL`)
The architecture enforces `DATABASE_URL` for PACEE and `NEW_VENUE_DB_URL` for VenueOS. 
**The Loophole:** If these two URIs point to physically different databases, the system will completely break. VenueOS will write to its own `venues` table, and the PACEE mobile app will read from a different `venues` table. 
**Fix Required:** Ensure both environment variables point to the **exact same Neon PostgreSQL database**, just potentially using different roles/users. If they are the same DB, the `venues_id_seq` synchronization fix applied in both codebases must be monitored to ensure simultaneous creations don't cause race conditions.

## 4. `venues_pkey` Sequence Race Conditions — ✅ RESOLVED
In `venue-bootstrap.service.js` and `venues.service.js`, unconditional `setval` calls were removed from the critical insert path.
- **Fix Implemented:** Sequences (`venues_id_seq` and `venue_pricing_id_seq`) were permanently aligned in the database. Inserts now utilize standard atomic PostgreSQL `nextval`. If a rare `23505` duplicate key error ever occurs from manual seed legacy rows, a self-healing retry block catches the exception, advances the sequence past `MAX(id)`, and retries once automatically. Concurrent venue creations will no longer collide or reset sequences backwards.

## 5. Bank Account "Second Primary" Edge Case — ✅ RESOLVED
- **Fix Implemented:** In `venue-setup.service.js`, `createBankAccount` and `patchBankAccount` now support `replacePrimary: true`. In addition, a dedicated endpoint `POST /api/v1/venue-dashboard/venue-setup/bank-accounts/:id/set-primary` was implemented that atomically unsets any existing primary and promotes the specified bank account in a single operation, eliminating the need for a cumbersome two-step demote/promote flow and preventing 409 Conflict errors.

## 6. Firebase Staff Lookup Overhead — ✅ RESOLVED
- **Fix Implemented:** In `venue-auth.middleware.js`:
  1. Direct fast-path check for token custom claims (`decoded.staffAccountId` or `decoded.staff_account_id`).
  2. In-memory TTL cache (`staffCache`) with a 5-minute expiry mapping `firebaseUid -> staffAccountId`. Repeated requests resolve in `<0.1ms` without querying PostgreSQL.
  3. Seamless cache synchronization and invalidation via `setStaffAuthCache` inside `venue-bootstrap.service.js:ensureStaffAccount`.

