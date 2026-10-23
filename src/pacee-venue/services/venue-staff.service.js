/**
 * ============================================================
 * PACEE-Venue — Staff Service
 * ============================================================
 *
 * DB queries for managing staff members attached to a venue.
 *
 * Schema reference (to be created when DB is set up):
 *   venue_staff (
 *     id          SERIAL PRIMARY KEY,
 *     venue_id    INTEGER REFERENCES venues(id),
 *     name        TEXT NOT NULL,
 *     role        TEXT NOT NULL,           -- 'manager' | 'attendant' | 'coach' etc.
 *     phone       TEXT,
 *     email       TEXT,
 *     is_active   BOOLEAN DEFAULT true,
 *     created_at  TIMESTAMPTZ DEFAULT NOW(),
 *     updated_at  TIMESTAMPTZ DEFAULT NOW()
 *   )
 *
 * Note: The actual table creation is handled in the DB migration
 * scripts — this service only performs CRUD operations.
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import { setFirebaseUserDisabled } from "../../config/firebase-admin.js";
import { invalidateVenueAccessCache } from "./venue-access.service.js";
import { invalidateStaffAuthCache } from "../../middleware/venue-auth.middleware.js";
import { writeAuditEvent } from "./venue-audit.service.js";
import { normalizeRoleName } from "./venue-role-defaults.js";
import { sendRoleChangedEmail, sendStaffStatusEmail } from "./venue-email.service.js";
import { clearStaffPermissionOverrides } from "./venue-staff-permissions.service.js";
import { assertActorCanAssignRole } from "./venue-rbac-guards.js";
import { reconcileInactiveFirebase } from "./venue-firebase-sync.js";
import { revokePendingInvitesForEmail } from "./venue-invites.service.js";

// ─────────────────────────────────────────────────────────────
// getVenueStaff
// ─────────────────────────────────────────────────────────────
/**
 * Returns all active staff for a venue.
 *
 * @param {number} venueId
 * @returns {Promise<object[]>}
 */
export const getVenueStaff = async (venueId) => {
  const rows = await venueDb`
    SELECT id, name, role, phone, email, is_active, created_at
    FROM   venue_staff
    WHERE  venue_id  = ${venueId}
      AND  is_active = true
    ORDER  BY name ASC;
  `;

  return rows.map((r) => ({
    id:        r.id,
    name:      r.name,
    role:      r.role,
    phone:     r.phone,
    email:     r.email,
    isActive:  r.is_active,
    createdAt: r.created_at,
  }));
};

// ─────────────────────────────────────────────────────────────
// addStaffMember
// ─────────────────────────────────────────────────────────────
/**
 * Adds a new staff member to the venue.
 *
 * @param {number} venueId
 * @param {{ name: string, role: string, phone?: string, email?: string }} data
 * @returns {Promise<object>} Created staff record
 */
export const addStaffMember = async (venueId, { name, role, phone, email }) => {
  const rows = await venueDb`
    INSERT INTO venue_staff (venue_id, name, role, phone, email)
    VALUES (${venueId}, ${name}, ${role}, ${phone ?? null}, ${email ?? null})
    RETURNING id, name, role, phone, email, is_active, created_at;
  `;

  const r = rows[0];
  return {
    id:        r.id,
    name:      r.name,
    role:      r.role,
    phone:     r.phone,
    email:     r.email,
    isActive:  r.is_active,
    createdAt: r.created_at,
  };
};

// ─────────────────────────────────────────────────────────────
// updateStaffMember
// ─────────────────────────────────────────────────────────────
/**
 * Updates a staff member's details (scoped to the venue).
 *
 * @param {number} staffId
 * @param {number} venueId
 * @param {{ name?: string, role?: string, phone?: string, email?: string }} data
 * @returns {Promise<object|null>}
 */
export const updateStaffMember = async (staffId, venueId, { name, role, phone, email }) => {
  const rows = await venueDb`
    UPDATE venue_staff
    SET
      name       = COALESCE(${name  ?? null}, name),
      role       = COALESCE(${role  ?? null}, role),
      phone      = COALESCE(${phone ?? null}, phone),
      email      = COALESCE(${email ?? null}, email),
      updated_at = NOW()
    WHERE id       = ${staffId}
      AND venue_id = ${venueId}
    RETURNING id, name, role, phone, email, is_active, created_at;
  `;

  if (!rows[0]) return null;

  const r = rows[0];
  return {
    id:        r.id,
    name:      r.name,
    role:      r.role,
    phone:     r.phone,
    email:     r.email,
    isActive:  r.is_active,
    createdAt: r.created_at,
  };
};

/** Account-wide inactive + Firebase only when no other active assignments remain. */
export const shouldDeactivateAccountAfterVenueRemoval = (hasRemainingActiveAssignment) =>
  !hasRemainingActiveAssignment;

// ─────────────────────────────────────────────────────────────
// deactivateStaffMember
// ─────────────────────────────────────────────────────────────
/**
 * Deactivates/removes a staff member from the venue.
 * Supports RBAC staff accounts (UUID) as well as legacy venue_staff (integer).
 *
 * @param {string|number} targetId
 * @param {number} venueId
 * @param {string} [organisationId]
 * @param {string} [requesterStaffAccountId]
 * @returns {Promise<boolean>} true if deactivated, false if not found
 */
export const deactivateStaffMember = async (
  targetId,
  venueId,
  organisationId,
  requesterStaffAccountId,
) => {
  if (!targetId) return false;

  const isUuid =
    typeof targetId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      targetId.trim(),
    );

  if (isUuid) {
    const assignments = await venueDb`
      SELECT
        sa.id,
        sa.staff_account_id,
        sa.organisation_id,
        sa.venue_id,
        r.name AS role_name,
        a.email,
        a.phone,
        a.display_name,
        a.firebase_uid
      FROM staff_assignments sa
      JOIN staff_accounts a ON a.id = sa.staff_account_id
      JOIN roles r ON r.id = sa.role_id
      WHERE sa.venue_id = ${venueId}
        AND (sa.id = ${targetId}::uuid OR sa.staff_account_id = ${targetId}::uuid)
        AND sa.active = true
        AND (sa.ends_at IS NULL OR sa.ends_at > NOW())
      LIMIT 1;
    `;

    if (assignments.length > 0) {
      const assignment = assignments[0];

      // Safeguard: Cannot remove own account
      if (requesterStaffAccountId && assignment.staff_account_id === requesterStaffAccountId) {
        throw Object.assign(new Error("You cannot remove your own staff account"), { status: 400 });
      }

      // Safeguard: Cannot remove organisation owner
      if (["owner", "organisation owner"].includes((assignment.role_name || "").toLowerCase())) {
        throw Object.assign(new Error("Cannot remove the Organisation Owner"), { status: 403 });
      }

      await venueDb`
        UPDATE staff_assignments
        SET active = false, ends_at = NOW()
        WHERE id = ${assignment.id};
      `;

      // Soft-delete matching venue_staff row if present
      if (assignment.email || assignment.phone) {
        await venueDb`
          UPDATE venue_staff
          SET is_active = false, updated_at = NOW()
          WHERE venue_id = ${venueId}
            AND (
              (email IS NOT NULL AND lower(email) = lower(${assignment.email}))
              OR (${assignment.phone ? venueDb`phone = ${assignment.phone}` : venueDb`false`})
            );
        `;
      }

      invalidateVenueAccessCache(assignment.staff_account_id);

      const remaining = await venueDb`
        SELECT 1 FROM staff_assignments
        WHERE staff_account_id = ${assignment.staff_account_id}
          AND active = true
          AND (ends_at IS NULL OR ends_at > NOW())
        LIMIT 1;
      `;
      if (shouldDeactivateAccountAfterVenueRemoval(Boolean(remaining[0]))) {
        await venueDb`
          UPDATE staff_accounts
          SET status = 'inactive', updated_at = NOW()
          WHERE id = ${assignment.staff_account_id};
        `;
        invalidateStaffAuthCache(assignment.firebase_uid);
        await revokePendingInvitesForEmail(
          organisationId || assignment.organisation_id,
          assignment.email,
        );
        await reconcileInactiveFirebase(assignment.firebase_uid);
      }

      try {
        await writeAuditEvent({
          staffAccountId: requesterStaffAccountId,
          organisationId: organisationId || assignment.organisation_id,
          venueId,
          action: "staff.removed",
          targetType: "staff_accounts",
          targetId: assignment.staff_account_id,
          metadata: {
            assignmentId: assignment.id,
            email: assignment.email,
            role: assignment.role_name,
          },
        });
      } catch {
        /* best effort audit log */
      }

      return true;
    }
  }

  // Fallback to numeric venue_staff id for legacy rows
  const staffId = parseInt(targetId, 10);
  if (Number.isFinite(staffId) && staffId > 0) {
    const rows = await venueDb`
      UPDATE venue_staff
      SET    is_active = false, updated_at = NOW()
      WHERE  id       = ${staffId}
        AND  venue_id = ${venueId}
      RETURNING id;
    `;
    return rows.length > 0;
  }

  return false;
};

/**
 * Changes a staff member's role assignment at a venue.
 * Enforces ownership protections and invalidates access cache.
 */
export const changeStaffRole = async (
  targetStaffAccountId,
  newRoleId,
  venueId,
  organisationId,
  actorAccess,
) => {
  if (!targetStaffAccountId) {
    throw Object.assign(new Error("Staff account ID is required"), { status: 400 });
  }
  if (!newRoleId) {
    throw Object.assign(new Error("New role ID is required"), { status: 400 });
  }

  // 1. Fetch current assignment
  const assignments = await venueDb`
    SELECT
      sa.id,
      sa.staff_account_id,
      sa.role_id,
      sa.venue_id,
      sa.organisation_id,
      r.name AS current_role_name,
      a.email,
      a.display_name
    FROM staff_assignments sa
    JOIN staff_accounts a ON a.id = sa.staff_account_id
    JOIN roles r ON r.id = sa.role_id
    WHERE sa.venue_id = ${venueId}
      AND (sa.organisation_id = ${organisationId} OR ${organisationId}::uuid IS NULL)
      AND sa.staff_account_id = ${targetStaffAccountId}::uuid
      AND sa.active = true
      AND (sa.ends_at IS NULL OR sa.ends_at > NOW())
    ORDER BY sa.created_at ASC NULLS LAST, sa.id ASC
    LIMIT 1;
  `;

  if (!assignments[0]) {
    throw Object.assign(new Error("Active staff assignment not found at this venue"), {
      status: 404,
    });
  }

  const assignment = assignments[0];

  // 2. Fetch new target role
  const newRoles = await venueDb`
    SELECT id, name
    FROM roles
    WHERE id = ${newRoleId}::uuid
      AND (organisation_id = ${organisationId} OR organisation_id IS NULL)
    LIMIT 1;
  `;

  if (!newRoles[0]) {
    throw Object.assign(new Error("Target role not found in this organisation"), {
      status: 400,
    });
  }

  const newRole = newRoles[0];
  const oldRoleNorm = normalizeRoleName(assignment.current_role_name);
  const newRoleNorm = normalizeRoleName(newRole.name);
  const actorRoleNorm = normalizeRoleName(actorAccess.role);

  // 3. Ownership and escalation safeguards:
  // Non-owners cannot change their own role
  if (targetStaffAccountId === actorAccess.staffAccountId && actorRoleNorm !== "owner") {
    throw Object.assign(new Error("You cannot change your own role"), {
      status: 403,
    });
  }

  assertActorCanAssignRole({
    actorRoleName: actorAccess.role,
    targetRoleName: newRole.name,
  });

  // Non-owners cannot promote anyone to Owner
  if (newRoleNorm === "owner" && actorRoleNorm !== "owner") {
    throw Object.assign(new Error("Only an Organisation Owner can assign the Owner role"), {
      status: 403,
    });
  }

  // Non-owners cannot demote an Owner
  if (oldRoleNorm === "owner" && newRoleNorm !== "owner" && actorRoleNorm !== "owner") {
    throw Object.assign(new Error("Only an Organisation Owner can change an Owner's role"), {
      status: 403,
    });
  }

  // Cannot demote the sole active Owner of the organisation
  if (oldRoleNorm === "owner" && newRoleNorm !== "owner") {
    const ownerCounts = await venueDb`
      SELECT COUNT(*)::int AS count
      FROM staff_assignments sa
      JOIN roles r ON r.id = sa.role_id
      WHERE sa.organisation_id = ${organisationId}
        AND LOWER(r.name) = 'owner'
        AND sa.active = true
        AND (sa.ends_at IS NULL OR sa.ends_at > NOW());
    `;
    if ((ownerCounts[0]?.count ?? 0) <= 1) {
      throw Object.assign(
        new Error("Cannot demote the only Organisation Owner. Promote another owner first."),
        { status: 400 },
      );
    }
  }

  // 4. Update assignment (staff_assignments has no updated_at — see 006_staff_assignments.sql)
  await venueDb`
    UPDATE staff_assignments
    SET role_id = ${newRoleId}::uuid
    WHERE id = ${assignment.id};
  `;

  // 5. Clear any individual overrides so staff cleanly inherits new role permissions
  try {
    await clearStaffPermissionOverrides(targetStaffAccountId, organisationId, venueId);
  } catch {
    /* non-fatal fallback */
  }

  // 6. Invalidate access cache
  invalidateVenueAccessCache(targetStaffAccountId);

  // 6. Audit log
  try {
    await writeAuditEvent({
      staffAccountId: actorAccess.staffAccountId,
      organisationId,
      venueId,
      action: "staff.role_changed",
      targetType: "staff_accounts",
      targetId: targetStaffAccountId,
      metadata: {
        assignmentId: assignment.id,
        oldRole: assignment.current_role_name,
        oldRoleId: assignment.role_id,
        newRole: newRole.name,
        newRoleId: newRole.id,
      },
    });
  } catch {
    /* best effort audit log */
  }

  // 7. Email notification
  if (assignment.email) {
    try {
      const perms = await venueDb`
        SELECT p.key
        FROM role_permissions rp
        JOIN permissions p ON p.id = rp.permission_id
        WHERE rp.role_id = ${newRole.id};
      `;
      const permKeys = perms.map((p) => p.key);
      const venueRow = await venueDb`SELECT name FROM venues WHERE id = ${venueId} LIMIT 1`;
      const orgRow = await venueDb`SELECT name FROM organisations WHERE id = ${organisationId} LIMIT 1`;

      await sendRoleChangedEmail({
        to: assignment.email,
        displayName: assignment.display_name,
        orgName: orgRow[0]?.name,
        venueName: venueRow[0]?.name,
        oldRoleName: assignment.current_role_name,
        newRoleName: newRole.name,
        permissionKeys: permKeys,
      });
    } catch {
      /* non-fatal email error */
    }
  }

  return {
    success: true,
    staffAccountId: targetStaffAccountId,
    roleId: newRole.id,
    roleName: newRole.name,
  };
};

/**
 * Toggles a staff account's active status (activate / deactivate).
 */
export const setStaffActiveStatus = async (
  targetStaffAccountId,
  active,
  venueId,
  organisationId,
  actorAccess,
) => {
  if (!targetStaffAccountId) {
    throw Object.assign(new Error("Staff account ID is required"), { status: 400 });
  }

  const isTargetUuid =
    typeof targetStaffAccountId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      targetStaffAccountId.trim(),
    );

  if (!isTargetUuid) {
    throw Object.assign(new Error("Invalid staff account ID"), { status: 400 });
  }

  // Lookup staff account and assignments
  const accounts = await venueDb`
    SELECT id, firebase_uid, email, display_name, status, phone
    FROM staff_accounts
    WHERE id = ${targetStaffAccountId}::uuid
    LIMIT 1;
  `;
  if (!accounts[0]) {
    throw Object.assign(new Error("Staff account not found"), { status: 404 });
  }
  const account = accounts[0];

  // All venue-scoped assignments for this staff (newest first).
  // Partial unique index staff_assignments_one_active_per_venue allows only one
  // active row per (staff, org, venue) — reactivation must not flip a second row on.
  const assignments = await venueDb`
    SELECT sa.id, sa.role_id, sa.active, sa.ends_at, r.name AS role_name
    FROM staff_assignments sa
    JOIN roles r ON r.id = sa.role_id
    WHERE sa.staff_account_id = ${targetStaffAccountId}::uuid
      AND sa.venue_id = ${venueId}
      AND (sa.organisation_id = ${organisationId} OR ${organisationId}::uuid IS NULL)
    ORDER BY sa.created_at DESC;
  `;

  const activeAssignments = assignments.filter(
    (a) => a.active && (a.ends_at == null || new Date(a.ends_at) > new Date()),
  );
  const inactiveAssignments = assignments.filter(
    (a) => !a.active || (a.ends_at != null && new Date(a.ends_at) <= new Date()),
  );

  // Prefer an active row for role checks; otherwise the newest inactive row.
  const primaryAssignment = activeAssignments[0] || inactiveAssignments[0] || null;
  const roleNorm = normalizeRoleName(primaryAssignment?.role_name || "");

  // Safeguards when deactivating
  if (!active) {
    if (targetStaffAccountId === actorAccess.staffAccountId) {
      throw Object.assign(new Error("Cannot deactivate your own staff account"), { status: 400 });
    }
    if (roleNorm === "owner") {
      throw Object.assign(new Error("Cannot deactivate the Organisation Owner"), { status: 403 });
    }
  }

  const newStatus = active ? "active" : "inactive";

  // Update staff_accounts
  await venueDb`
    UPDATE staff_accounts
    SET status = ${newStatus}, updated_at = NOW()
    WHERE id = ${targetStaffAccountId}::uuid;
  `;

  // Update staff_assignments without violating one-active-per-venue uniqueness.
  if (active) {
    if (activeAssignments.length > 0) {
      // Already has an active assignment — only ensure ends_at is cleared on those.
      // Do not reactivate a second (inactive) duplicate row.
      for (const row of activeAssignments) {
        if (row.ends_at != null) {
          await venueDb`
            UPDATE staff_assignments
            SET ends_at = NULL
            WHERE id = ${row.id};
          `;
        }
      }
    } else if (inactiveAssignments[0]) {
      // No active row — reactivate the newest inactive assignment only.
      await venueDb`
        UPDATE staff_assignments
        SET active = true, ends_at = NULL
        WHERE id = ${inactiveAssignments[0].id};
      `;
    }
  } else if (activeAssignments.length > 0) {
    // Deactivate every active assignment at this venue (not just LIMIT 1).
    for (const row of activeAssignments) {
      await venueDb`
        UPDATE staff_assignments
        SET active = false, ends_at = NOW()
        WHERE id = ${row.id};
      `;
    }
  }

  // Update legacy venue_staff if present
  if (account.email || account.phone) {
    await venueDb`
      UPDATE venue_staff
      SET is_active = ${Boolean(active)}, updated_at = NOW()
      WHERE venue_id = ${venueId}
        AND (
          (email IS NOT NULL AND lower(email) = lower(${account.email}))
          OR (${account.phone ? venueDb`phone = ${account.phone}` : venueDb`false`})
        );
    `;
  }

  // Invalidate access cache immediately — DB status is already authoritative.
  invalidateVenueAccessCache(targetStaffAccountId);
  if (account.firebase_uid) {
    invalidateStaffAuthCache(account.firebase_uid);
  }

  if (!active) {
    await revokePendingInvitesForEmail(organisationId, account.email);
    const firebaseSync = await reconcileInactiveFirebase(account.firebase_uid);
    try {
      await writeAuditEvent({
        staffAccountId: actorAccess.staffAccountId,
        organisationId,
        venueId,
        action: "staff.deactivated.firebase_sync",
        targetType: "staff_accounts",
        targetId: targetStaffAccountId,
        metadata: {
          firebaseUid: account.firebase_uid,
          firebaseSyncOk: firebaseSync.ok,
          disableError: firebaseSync.disableError,
          revokeError: firebaseSync.revokeError,
          needsReconcile: firebaseSync.needsReconcile,
        },
      });
    } catch {
      /* best effort */
    }
  } else if (account.firebase_uid) {
    try {
      await setFirebaseUserDisabled(account.firebase_uid, false);
    } catch (err) {
      console.error(
        `[VenueOS] Firebase re-enable failed for uid=${account.firebase_uid}: ${err.message}`,
      );
    }
  }

  // Audit log
  try {
    await writeAuditEvent({
      staffAccountId: actorAccess.staffAccountId,
      organisationId,
      venueId,
      action: active ? "staff.activated" : "staff.deactivated",
      targetType: "staff_accounts",
      targetId: targetStaffAccountId,
      metadata: {
        email: account.email,
        role: primaryAssignment?.role_name,
        active: Boolean(active),
      },
    });
  } catch {
    /* best effort audit log */
  }

  // Email notification
  if (account.email) {
    try {
      const venueRow = await venueDb`SELECT name FROM venues WHERE id = ${venueId} LIMIT 1`;
      const orgRow = await venueDb`SELECT name FROM organisations WHERE id = ${organisationId} LIMIT 1`;
      await sendStaffStatusEmail({
        to: account.email,
        displayName: account.display_name,
        orgName: orgRow[0]?.name,
        venueName: venueRow[0]?.name,
        status: newStatus,
      });
    } catch {
      /* non-fatal email error */
    }
  }

  return {
    success: true,
    staffAccountId: targetStaffAccountId,
    status: newStatus,
    active: Boolean(active),
  };
};
