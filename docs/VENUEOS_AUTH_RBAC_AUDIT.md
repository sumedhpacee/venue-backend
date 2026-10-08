# VenueOS Authentication & RBAC Audit

## 1. Current Firebase Auth Flow
Currently, VenueOS endpoints are protected by `auth.middleware.js` which verifies the Firebase Bearer token, extracts the `firebase_uid`, and queries the PACEE database (`DATABASE_URL`) to find the corresponding PACEE `users.id` (UUID). This UUID is attached as `req.userId` for downstream handlers.

## 2. Current VenueOS Identity Model
- **`staff_accounts`**: Exists in the VenueOS DB (`NEW_VENUE_DB_URL`), but currently lacks a `firebase_uid` column. The identity is purely based on `email`, `phone`, and `id` (UUID).
- **Conflict**: The authentication middleware explicitly assumes that anyone logging into VenueOS must be a PACEE user. VenueOS staff who do not use the consumer app will fail authentication because they won't have a PACEE `users` record mapping their Firebase UID.

## 3. Current RBAC Model
The actual VenueOS RBAC tables (`roles`, `permissions`, `role_permissions`) exist in the VenueDB but are **completely ignored** by the API endpoints.

## 4. Current Organisation/Venue Ownership Model
- **`organisations`**: The table exists in VenueDB but is entirely unused by the active APIs.
- API endpoints resolve ownership exclusively by querying `venues.owner_id = req.userId` (which maps back to the PACEE user ID).

## 5. Current Staff Assignment Model
- **`staff_assignments`**: Exists in the VenueDB but is unused. 
- API endpoints do not currently support managers or staff members accessing venue endpoints. The `resolveVenueId` helper rigidly enforces that the caller must be the literal `owner_id`.

## 6. Current Invitation Model
- **`staff_invites`**: Exists in the VenueDB but has no API flows built around it yet. 

## 7. Current Route Protection
- Endpoints under `/api/v1/venue-dashboard/` use `auth.middleware.js`.
- Venue isolation is enforced by the helper `resolveVenueId(req.userId)`.

## 8. Endpoint Authorization Matrix
| Endpoint | Check Performed | RBAC Used | Notes |
|----------|-----------------|-----------|-------|
| `/overview` | `owner_id = req.userId` | No | Blocks managers/staff |
| `/venue` (GET/PUT) | `owner_id = req.userId` | No | Blocks managers/staff |
| `/bookings` | `owner_id = req.userId` | No | Blocks managers/staff |
| `/customers` | `owner_id = req.userId` | No | Blocks managers/staff |

## 9. PACEE/VenueOS Identity Conflicts
The system treats VenueOS staff strictly as PACEE users. This violates the finalized business rules where VenueOS staff are independent identities and do not require consumer app accounts. 

## 10. IDOR/Security Findings
**Good News**: The current implementations are secure against IDOR vulnerabilities because the APIs do *not* trust a client-provided `venue_id`. Instead, the `venue_id` is derived securely on the server from the authenticated user token via `resolveVenueId`.
**Risk**: If developers add endpoints and accept `venue_id` from `req.body` or `req.params` without verifying it against `staff_assignments`/`owner_id`, IDOR will occur. 

## 11. Recommended Implementation Sequence
1. **Extend `staff_accounts`**: Add `firebase_uid` to `staff_accounts` via a migration.
2. **Update Auth Middleware**: Refactor `auth.middleware.js` (or create `venue-auth.middleware.js`) to look up `staff_accounts` by `firebase_uid` inside the VenueOS DB, breaking the hard dependency on PACEE `users`.
3. **RBAC Context**: Attach the staff member's `staff_assignments` (venue and role context) to the request object.
4. **Refactor Ownership Checks**: Replace the rigid `venues.owner_id = req.userId` check with a permission check against the staff member's assigned role and venue scope.
5. **Staff Invites API**: Implement the staff invite and acceptance flow.

## 12. Files That Will Need to Change
- `src/middleware/auth.middleware.js` (or a Venue-specific version)
- All controllers in `src/pacee-venue/controllers/*` (specifically the `resolveVenueId` helper)
- `src/pacee-venue/services/*`

## 13. Database Changes Required
- Add `firebase_uid` column to `staff_accounts` in the VenueOS database.

## 14. Risks
- Splitting the middleware could cause the frontend (which might share Firebase tokens) to experience edge-case logout loops if not handled gracefully.
- Migrating existing owners from the `venues.owner_id` PACEE model to the `organisations`/`staff_assignments` model without breaking their current access will require a careful data migration script.
