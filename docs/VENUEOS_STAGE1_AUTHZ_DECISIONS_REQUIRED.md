# VenueOS Stage 1 authorization decisions required

Stage 1 preserves the existing RBAC model and does not silently tighten or broaden ambiguous route policies. `requirePermission(a, b)` currently means **a OR b**.

The following routes need an explicit product/security decision before their permission semantics change:

| Route                               | Current alternatives                             | Decision needed                                                                                                                                              |
| ----------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /calendar/*`                   | `bookings.read` OR `facilities.read`             | Should either operational read grant the complete calendar, or is a dedicated permission required?                                                           |
| `GET /overview`                     | `reports.read` OR `bookings.read`                | Does booking access permit all overview metrics, including revenue/customer aggregates?                                                                      |
| `GET /pricing` and `/pricing/rules` | `pricing.manage` OR `venue.read`                 | Should a read-only venue user see pricing despite lacking pricing-management authority?                                                                      |
| `GET /reviews`                      | `venue.read` OR `reports.read`                   | Is either role intended to read customer review content?                                                                                                     |
| `GET /invites`                      | `staff.invite` OR `staff.read`                   | Should staff-directory readers see invite recipients and delivery state?                                                                                     |
| `GET /staff`                        | `staff.read` OR `staff.invite`                   | Should an invite-only actor see the entire RBAC directory?                                                                                                   |
| `GET /staff/:id/permissions`        | `staff.read` OR `roles.manage` OR `staff.invite` | Which roles may inspect individual overrides?                                                                                                                |
| Staff override writes               | `roles.manage` OR `staff.invite`                 | Should an invite-capable actor also write permission overrides? Service policy currently prevents grants beyond the actor ceiling, but still permits denies. |
| Staff role write                    | `roles.manage` OR `staff.manage`                 | Is staff-management authority sufficient for role changes? Owner/manager escalation safeguards remain in the service.                                        |
| Staff status write/delete           | Multiple staff/role alternatives                 | Which permission owns suspension and venue-scoped removal?                                                                                                   |

## Controls already verified and preserved

- Backend authorization remains authoritative; frontend route guards are UX only.
- Live `staff_accounts.status` and active assignment state are read on protected requests.
- Explicit cross-venue requests fail closed unless the actor has a matching assignment or eligible organisation-owner access.
- Custom roles remain forbidden.
- Only an organisation owner may invite or promote a Manager.
- Individual denies win over grants; owner essentials are restored.
- Self-modification of individual permission overrides is rejected.
- Invitation consumption and assignment insertion remain atomic and replay-safe.
- Staff removal remains venue-scoped and only deactivates the account after its last active assignment.

## Required approval format

For each route group above, record the intended permission expression as explicit AND/OR logic and identify any response fields that require a stricter permission than the route itself. Then update route tests and role defaults together. Until that decision exists, the current behavior remains pinned by the existing authorization suite and is reported as an unresolved risk.
