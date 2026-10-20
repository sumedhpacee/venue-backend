/**
 * VenueOS staff invitations — provision Firebase + staff_accounts,
 * assign on accept only, email onboarding. No passwords in Postgres.
 */

import crypto from "crypto";
import { venueDb } from "../../config/db-venue.js";
import {
  getFirebaseUserByEmail,
  createFirebaseUser,
  updateFirebaseUserPassword,
  deleteFirebaseUser,
  generatePasswordSetupLink,
  setFirebaseUserDisabled,
} from "../../config/firebase-admin.js";
import { ensureStaffAccount } from "./venue-bootstrap.service.js";
import { writeAuditEvent } from "./venue-audit.service.js";
import {
  sendStaffOnboardingEmail,
  getInviteCredentialMode,
  getVenueAppUrl,
} from "./venue-email.service.js";
import {
  invalidateVenueAccessCache,
  resolveVenueAccess,
} from "./venue-access.service.js";
import { invalidateStaffVenuesCache } from "./venue-bootstrap.service.js";
import {
  mapRbacDirectoryRows,
  resolveAcceptAssignmentAction,
} from "./venue-rbac-directory.js";
import { clearStaffPermissionOverrides } from "./venue-staff-permissions.service.js";
import { assertActorCanAssignRole } from "./venue-rbac-guards.js";
import { assertInviteAcceptor, shouldInsertAssignmentWithConsumedInvite } from "./venue-invite-accept.js";
import { runVenueTransaction } from "./venue-db-transaction.js";
import { normalizeRoleName } from "./venue-role-defaults.js";

const INVITE_DAYS = 7;

const touchExpired = async (invite) => {
  if (!invite) return invite;
  if (invite.status === "pending" && invite.expires_at && new Date(invite.expires_at) < new Date()) {
    await venueDb`
      UPDATE staff_invites SET status = 'expired' WHERE id = ${invite.id} AND status = 'pending';
    `;
    return { ...invite, status: "expired" };
  }
  return invite;
};

const mapInvite = (r) => ({
  id: r.id,
  email: r.email,
  phone: r.phone,
  status: r.status,
  expiresAt: r.expires_at,
  acceptedAt: r.accepted_at,
  createdAt: r.created_at,
  venueId: r.venue_id,
  roleId: r.role_id,
  roleName: r.role_name,
  displayName: r.display_name ?? null,
  emailStatus: r.email_status ?? null,
  emailLastError: r.email_last_error ?? null,
  invitedByStaffAccountId: r.invited_by_staff_account_id ?? null,
});

const generateTempPassword = () => {
  const raw = crypto.randomBytes(18).toString("base64url");
  return `${raw.slice(0, 10)}Aa1!`;
};

const getRolePermissions = async (roleId) => {
  const rows = await venueDb`
    SELECT p.key
    FROM role_permissions rp
    JOIN permissions p ON p.id = rp.permission_id
    WHERE rp.role_id = ${roleId}
    ORDER BY p.key;
  `;
  return rows.map((r) => r.key);
};

const getOrgAndVenueNames = async (organisationId, venueId) => {
  const org = await venueDb`
    SELECT name FROM organisations WHERE id = ${organisationId} LIMIT 1;
  `;
  let venueName = null;
  if (venueId != null) {
    const v = await venueDb`
      SELECT name FROM venues WHERE id = ${venueId} LIMIT 1;
    `;
    venueName = v[0]?.name ?? null;
  }
  return { orgName: org[0]?.name ?? "VenueOS", venueName };
};

const assertInviterCanAssignRole = async (access, roleId, organisationId) => {
  const role = await venueDb`
    SELECT id, name FROM roles
    WHERE id = ${roleId} AND organisation_id = ${organisationId}
    LIMIT 1;
  `;
  if (!role[0]) {
    throw Object.assign(new Error("roleId not found in organisation"), { status: 400 });
  }
  assertActorCanAssignRole({
    actorRoleName: access.role,
    targetRoleName: role[0].name,
  });
  return role[0];
};

const countActiveAssignmentsForUid = async (firebaseUid) => {
  const rows = await venueDb`
    SELECT count(*)::int AS n
    FROM staff_assignments sa
    JOIN staff_accounts a ON a.id = sa.staff_account_id
    WHERE a.firebase_uid = ${firebaseUid}
      AND sa.active = true
      AND (sa.ends_at IS NULL OR sa.ends_at > NOW());
  `;
  return rows[0]?.n ?? 0;
};

/**
 * Disable Firebase user only when they have zero active assignments.
 */
export const maybeDisableFirebaseIfOrphan = async (firebaseUid) => {
  if (!firebaseUid) return { disabled: false, reason: "no_uid" };
  const n = await countActiveAssignmentsForUid(firebaseUid);
  if (n > 0) return { disabled: false, reason: "has_assignments", activeAssignments: n };
  try {
    await setFirebaseUserDisabled(firebaseUid, true);
    return { disabled: true, reason: "orphan" };
  } catch (err) {
    return { disabled: false, reason: err.message };
  }
};

export const listInvites = async (organisationId) => {
  const rows = await venueDb`
    SELECT i.id, i.email, i.phone, i.status, i.expires_at, i.accepted_at, i.created_at,
           i.venue_id, i.role_id, r.name AS role_name,
           i.display_name, i.email_status, i.email_last_error, i.invited_by_staff_account_id
    FROM staff_invites i
    JOIN roles r ON r.id = i.role_id
    WHERE i.organisation_id = ${organisationId}
    ORDER BY i.created_at DESC NULLS LAST;
  `;

  const out = [];
  for (const r of rows) {
    const touched = await touchExpired(r);
    out.push(mapInvite(touched));
  }
  return out;
};

/**
 * Create invite: provision Firebase + staff_accounts; NO active assignment yet.
 */
export const createInvite = async (
  organisationId,
  access,
  { email, phone, roleId, venueId, displayName },
) => {
  const normalizedEmail = email?.trim()?.toLowerCase() || null;
  if (!normalizedEmail) {
    throw Object.assign(new Error("email is required for staff invitations"), { status: 400 });
  }
  if (!roleId) {
    throw Object.assign(new Error("roleId is required"), { status: 400 });
  }

  const role = await assertInviterCanAssignRole(access, roleId, organisationId);

  const scopedVenueId = venueId != null ? Number(venueId) : access.venueId;
  if (scopedVenueId == null) {
    throw Object.assign(new Error("venueId is required"), { status: 400 });
  }

  const v = await venueDb`
    SELECT 1 FROM staff_assignments
    WHERE organisation_id = ${organisationId} AND venue_id = ${scopedVenueId}
    LIMIT 1;
  `;
  if (!v[0]) {
    throw Object.assign(new Error("venueId is not part of this organisation"), { status: 400 });
  }

  const pending = await venueDb`
    SELECT id FROM staff_invites
    WHERE organisation_id = ${organisationId}
      AND lower(email) = ${normalizedEmail}
      AND status = 'pending'
    LIMIT 1;
  `;
  if (pending[0]) {
    await venueDb`
      UPDATE staff_invites
      SET status = 'revoked', token_hash = NULL
      WHERE id = ${pending[0].id} AND status = 'pending';
    `;
  }

  const existingAssign = await venueDb`
    SELECT sa.id
    FROM staff_assignments sa
    JOIN staff_accounts a ON a.id = sa.staff_account_id
    WHERE sa.organisation_id = ${organisationId}
      AND sa.venue_id = ${scopedVenueId}
      AND sa.active = true
      AND lower(a.email) = ${normalizedEmail}
    LIMIT 1;
  `;
  if (existingAssign[0]) {
    throw Object.assign(new Error("This email already has an active assignment at this venue"), {
      status: 409,
    });
  }

  let firebaseUser = await getFirebaseUserByEmail(normalizedEmail);
  let createdFirebase = false;
  let emailTempPassword = null;
  let setupLink = null;
  const credentialMode = getInviteCredentialMode();
  const isExistingUser = Boolean(firebaseUser);

  try {
    if (!firebaseUser) {
      const bootstrapPassword = generateTempPassword();
      try {
        firebaseUser = await createFirebaseUser({
          email: normalizedEmail,
          password: bootstrapPassword,
          displayName: displayName || undefined,
        });
        createdFirebase = true;
      } catch (fbErr) {
        if (
          fbErr?.code === "auth/email-already-exists" ||
          fbErr?.code === "auth/email-already-in-use" ||
          fbErr?.message?.includes("already exists")
        ) {
          firebaseUser = await getFirebaseUserByEmail(normalizedEmail);
        } else {
          throw fbErr;
        }
      }

      if (createdFirebase) {
        if (credentialMode === "temp_password") {
          emailTempPassword = bootstrapPassword;
        } else {
          const continueUrl = `${getVenueAppUrl()}/login?email=${encodeURIComponent(normalizedEmail)}`;
          setupLink = await generatePasswordSetupLink(normalizedEmail, continueUrl);
        }
      }
    } else {
      // Existing Firebase account: keep their password; do not issue a reset/setup link.
      setupLink = null;
    }

    const mustChange = createdFirebase && credentialMode === "temp_password";

    const staff = await ensureStaffAccount({
      firebaseUid: firebaseUser.uid,
      email: normalizedEmail,
      displayName: displayName || firebaseUser.displayName || null,
      phone: phone?.trim() || null,
    });

    if (mustChange) {
      await venueDb`
        UPDATE staff_accounts
        SET must_change_password = true, updated_at = NOW()
        WHERE id = ${staff.id};
      `;
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

    const rows = await venueDb`
      INSERT INTO staff_invites (
        organisation_id, venue_id, email, phone, role_id,
        status, expires_at, created_at,
        invited_by_staff_account_id, display_name, email_status, token_hash
      )
      VALUES (
        ${organisationId},
        ${scopedVenueId},
        ${normalizedEmail},
        ${phone?.trim() ?? null},
        ${roleId},
        'pending',
        NOW() + (${INVITE_DAYS} * INTERVAL '1 day'),
        NOW(),
        ${access.staffAccountId},
        ${displayName?.trim() || null},
        'pending',
        ${tokenHash}
      )
      RETURNING id, email, phone, status, expires_at, venue_id, role_id, created_at,
                display_name, email_status, email_last_error, invited_by_staff_account_id;
    `;
    const inviteRow = { ...rows[0], role_name: role.name };

    const permissionKeys = await getRolePermissions(roleId);
    const { orgName, venueName } = await getOrgAndVenueNames(organisationId, scopedVenueId);

    const mail = await sendStaffOnboardingEmail({
      to: normalizedEmail,
      displayName: displayName || staff.display_name,
      orgName,
      venueName,
      roleName: role.name,
      permissionKeys,
      inviteId: inviteRow.id,
      inviteToken: rawToken,
      setupLink: !emailTempPassword ? setupLink : null,
      tempPassword: emailTempPassword,
      isExistingUser,
      expiresAt: inviteRow.expires_at ? String(inviteRow.expires_at) : null,
    });

    await venueDb`
      UPDATE staff_invites
      SET
        email_status = ${mail.sent ? "sent" : "failed"},
        email_last_error = ${mail.sent ? null : (mail.error || "send failed")}
      WHERE id = ${inviteRow.id};
    `;

    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId,
      venueId: scopedVenueId,
      action: "staff_invite.created",
      targetType: "staff_invites",
      targetId: inviteRow.id,
      metadata: {
        email: normalizedEmail,
        roleId,
        createdFirebase,
        isExistingUser,
        emailSent: mail.sent,
        credentialMode,
      },
    });

    return {
      invite: mapInvite({
        ...inviteRow,
        email_status: mail.sent ? "sent" : "failed",
        email_last_error: mail.sent ? null : mail.error,
      }),
      emailSent: mail.sent,
      emailMode: mail.mode,
      emailError: mail.sent ? null : mail.error,
      inviteUrl: `${getVenueAppUrl()}/login?email=${encodeURIComponent(normalizedEmail)}&inviteId=${encodeURIComponent(inviteRow.id)}&token=${encodeURIComponent(rawToken)}`,
      provisioned: true,
      existingUser: isExistingUser,
      createdFirebase,
    };
  } catch (err) {
    if (createdFirebase && firebaseUser?.uid) {
      const linked = await venueDb`
        SELECT id FROM staff_accounts WHERE firebase_uid = ${firebaseUser.uid} LIMIT 1;
      `;
      if (!linked[0]) {
        try {
          await deleteFirebaseUser(firebaseUser.uid);
        } catch {
          /* best effort */
        }
      }
    }
    throw err;
  }
};

export const resendInvite = async (inviteId, organisationId, access) => {
  const rows = await venueDb`
    SELECT i.*, r.name AS role_name
    FROM staff_invites i
    JOIN roles r ON r.id = i.role_id
    WHERE i.id = ${inviteId} AND i.organisation_id = ${organisationId}
    LIMIT 1;
  `;
  let invite = rows[0];
  if (!invite) {
    throw Object.assign(new Error("Invite not found"), { status: 404 });
  }
  invite = await touchExpired(invite);
  if (invite.status !== "pending") {
    throw Object.assign(new Error(`Invite is ${invite.status}`), { status: 409 });
  }
  if (!invite.email) {
    throw Object.assign(new Error("Invite has no email"), { status: 400 });
  }

  const staffRows = await venueDb`
    SELECT id, firebase_uid, must_change_password, display_name
    FROM staff_accounts
    WHERE lower(email) = ${invite.email.toLowerCase()}
    LIMIT 1;
  `;
  const staff = staffRows[0];
  if (!staff?.firebase_uid) {
    throw Object.assign(new Error("Staff account not provisioned for this invite"), { status: 409 });
  }

  const credentialMode = getInviteCredentialMode();
  let setupLink = null;
  let tempPassword = null;
  const continueUrl = `${getVenueAppUrl()}/login?email=${encodeURIComponent(invite.email)}`;

  if (credentialMode === "temp_password" && staff.must_change_password) {
    tempPassword = generateTempPassword();
    await updateFirebaseUserPassword(staff.firebase_uid, tempPassword);
  } else {
    setupLink = await generatePasswordSetupLink(invite.email, continueUrl);
  }

  const permissionKeys = await getRolePermissions(invite.role_id);
  const { orgName, venueName } = await getOrgAndVenueNames(organisationId, invite.venue_id);

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

  await venueDb`
    UPDATE staff_invites
    SET
      token_hash = ${tokenHash},
      expires_at = NOW() + (${INVITE_DAYS} * INTERVAL '1 day'),
      email_status = 'pending'
    WHERE id = ${invite.id};
  `;

  const mail = await sendStaffOnboardingEmail({
    to: invite.email,
    displayName: invite.display_name || staff.display_name,
    orgName,
    venueName,
    roleName: invite.role_name,
    permissionKeys,
    inviteId: invite.id,
    inviteToken: rawToken,
    setupLink,
    tempPassword,
    isExistingUser: !staff.must_change_password && !tempPassword,
    expiresAt: new Date(Date.now() + INVITE_DAYS * 86400000).toISOString(),
  });

  await venueDb`
    UPDATE staff_invites
    SET
      email_status = ${mail.sent ? "sent" : "failed"},
      email_last_error = ${mail.sent ? null : (mail.error || "send failed")}
    WHERE id = ${invite.id};
  `;

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: invite.venue_id,
    action: "staff_invite.resent",
    targetType: "staff_invites",
    targetId: invite.id,
    metadata: { emailSent: mail.sent },
  });

  return {
    invite: mapInvite({
      ...invite,
      email_status: mail.sent ? "sent" : "failed",
      email_last_error: mail.sent ? null : mail.error,
    }),
    emailSent: mail.sent,
    emailMode: mail.mode,
    emailError: mail.sent ? null : mail.error,
    inviteUrl: `${getVenueAppUrl()}/login?email=${encodeURIComponent(invite.email)}&inviteId=${encodeURIComponent(invite.id)}&token=${encodeURIComponent(rawToken)}`,
  };
};

export const revokePendingInvitesForEmail = async (organisationId, email) => {
  if (!organisationId || !email) return 0;
  const rows = await venueDb`
    UPDATE staff_invites
    SET status = 'revoked', token_hash = NULL
    WHERE organisation_id = ${organisationId}
      AND lower(email) = ${String(email).toLowerCase()}
      AND status = 'pending'
    RETURNING id;
  `;
  return rows.length;
};

export const revokeInvite = async (inviteId, organisationId, access) => {
  const found = await venueDb`
    SELECT * FROM staff_invites
    WHERE id = ${inviteId} AND organisation_id = ${organisationId}
    LIMIT 1;
  `;
  if (!found[0]) return false;

  const invite = found[0];

  if (invite.status === "pending") {
    await venueDb`
      UPDATE staff_invites SET status = 'revoked'
      WHERE id = ${inviteId} AND status = 'pending';
    `;
  }

  // If already accepted, deactivate that venue assignment only — never strip Owner.
  if (invite.status === "accepted" && invite.email && invite.venue_id != null) {
    const staff = await venueDb`
      SELECT id, firebase_uid FROM staff_accounts
      WHERE lower(email) = ${invite.email.toLowerCase()}
      LIMIT 1;
    `;
    if (staff[0]) {
      const asg = await venueDb`
        SELECT sa.id, r.name AS role_name
        FROM staff_assignments sa
        JOIN roles r ON r.id = sa.role_id
        WHERE sa.staff_account_id = ${staff[0].id}
          AND sa.organisation_id = ${organisationId}
          AND sa.venue_id = ${invite.venue_id}
          AND sa.active = true
        LIMIT 1;
      `;
      if (asg[0] && normalizeRoleName(asg[0].role_name) === "owner") {
        throw Object.assign(new Error("Cannot remove the Organisation Owner"), { status: 403 });
      }
      await venueDb`
        UPDATE staff_assignments
        SET active = false, ends_at = NOW()
        WHERE staff_account_id = ${staff[0].id}
          AND organisation_id = ${organisationId}
          AND venue_id = ${invite.venue_id}
          AND active = true;
      `;
      invalidateVenueAccessCache(staff[0].id);
      invalidateStaffVenuesCache(staff[0].id);
      await maybeDisableFirebaseIfOrphan(staff[0].firebase_uid);
    }
  }

  if (invite.status !== "pending" && invite.status !== "accepted") {
    // still allow revoke marking for pending already handled
    if (invite.status === "revoked") return true;
  }

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: access.venueId,
    action: "staff_invite.revoked",
    targetType: "staff_invites",
    targetId: inviteId,
  });
  return true;
};

/**
 * Accept invite — creates active assignment. Does NOT clear must_change_password.
 */
export const acceptInvite = async ({ inviteId, token, firebaseUid, firebaseEmail, displayName }) => {
  if (!firebaseUid || !firebaseEmail) {
    throw Object.assign(new Error("Authenticated email is required to accept an invite"), {
      status: 400,
    });
  }

  const rows = await venueDb`
    SELECT * FROM staff_invites WHERE id = ${inviteId} LIMIT 1;
  `;
  let invite = rows[0];
  if (!invite) {
    throw Object.assign(new Error("Invite not found"), { status: 404 });
  }
  invite = await touchExpired(invite);

  assertInviteAcceptor({ invite, token, firebaseEmail });

  if (invite.status === "accepted") {
    const staff = await ensureStaffAccount({
      firebaseUid,
      email: firebaseEmail,
      displayName,
    });
    return {
      staffAccountId: staff.id,
      organisationId: invite.organisation_id,
      venueId: invite.venue_id,
      roleId: invite.role_id,
      alreadyAccepted: true,
    };
  }

  if (invite.status !== "pending") {
    throw Object.assign(new Error(`Invite is ${invite.status}`), { status: 410 });
  }

  const roleOk = await venueDb`
    SELECT id FROM roles
    WHERE id = ${invite.role_id} AND organisation_id = ${invite.organisation_id}
    LIMIT 1;
  `;
  if (!roleOk[0]) {
    throw Object.assign(new Error("Invite role is no longer valid"), { status: 409 });
  }

  const venueId = invite.venue_id;
  if (venueId == null) {
    throw Object.assign(new Error("Invite has no venue scope"), { status: 400 });
  }

  const staff = await ensureStaffAccount({
    firebaseUid,
    email: firebaseEmail,
    displayName,
  });

  // Re-enable Firebase if previously disabled as orphan
  try {
    await setFirebaseUserDisabled(firebaseUid, false);
  } catch {
    /* ignore */
  }

  // One active assignment per staff account at a venue (matches createInvite).
  const existing = await venueDb`
    SELECT id, role_id FROM staff_assignments
    WHERE staff_account_id = ${staff.id}
      AND organisation_id = ${invite.organisation_id}
      AND venue_id = ${venueId}
      AND active = true
      AND (ends_at IS NULL OR ends_at > NOW())
    ORDER BY created_at ASC NULLS LAST, id ASC
    LIMIT 1;
  `;

  const action = resolveAcceptAssignmentAction({
    existingRoleId: existing[0]?.role_id ?? null,
    inviteRoleId: invite.role_id,
  });
  if (action === "conflict") {
    throw Object.assign(
      new Error("This account already has an active assignment at this venue"),
      { status: 409 },
    );
  }

  const shouldInsert = action === "create";

  const ops = [];
  if (shouldInsert) {
    ops.push(venueDb`
      WITH taken AS (
        UPDATE staff_invites
        SET status = 'accepted', accepted_at = NOW()
        WHERE id = ${inviteId} AND status = 'pending'
        RETURNING organisation_id, venue_id, role_id
      )
      INSERT INTO staff_assignments (
        staff_account_id, organisation_id, venue_id, role_id,
        starts_at, active, created_at
      )
      SELECT ${staff.id}, taken.organisation_id, taken.venue_id, taken.role_id,
             NOW(), true, NOW()
      FROM taken;
    `);
  } else {
    ops.push(venueDb`
      UPDATE staff_invites
      SET status = 'accepted', accepted_at = NOW()
      WHERE id = ${inviteId} AND status = 'pending';
    `);
  }

  try {
    await runVenueTransaction(ops, venueDb);
  } catch (err) {
    if (err?.code === "23505" && shouldInsert) {
      const replay = await venueDb`
        SELECT status FROM staff_invites WHERE id = ${inviteId} LIMIT 1;
      `;
      if (replay[0]?.status === "accepted") {
        return {
          staffAccountId: staff.id,
          organisationId: invite.organisation_id,
          venueId,
          roleId: invite.role_id,
          alreadyAccepted: true,
        };
      }
    }
    throw err;
  }

  const consumed = await venueDb`
    SELECT status FROM staff_invites WHERE id = ${inviteId} LIMIT 1;
  `;
  const inviteConsumed = consumed[0]?.status === "accepted";
  if (shouldInsert && !shouldInsertAssignmentWithConsumedInvite({ consumed: inviteConsumed, shouldInsert: true })) {
    throw Object.assign(new Error("Invite could not be accepted atomically"), { status: 409 });
  }
  if (!shouldInsert && !inviteConsumed) {
    throw Object.assign(new Error("Invite could not be accepted atomically"), { status: 409 });
  }
  if (shouldInsert) {
    const assignment = await venueDb`
      SELECT 1 FROM staff_assignments
      WHERE staff_account_id = ${staff.id}
        AND organisation_id = ${invite.organisation_id}
        AND venue_id = ${venueId}
        AND active = true
        AND (ends_at IS NULL OR ends_at > NOW())
      LIMIT 1;
    `;
    if (!assignment[0]) {
      throw Object.assign(new Error("Invite could not be accepted atomically"), { status: 409 });
    }
  }

  // Role assignment / change: drop all individual overrides for this venue scope
  // so stale grants/denies cannot affect the (new) role baseline.
  await clearStaffPermissionOverrides(staff.id, invite.organisation_id, venueId);

  invalidateVenueAccessCache(staff.id);
  invalidateStaffVenuesCache(staff.id);

  await writeAuditEvent({
    staffAccountId: staff.id,
    organisationId: invite.organisation_id,
    venueId,
    action: "staff_invite.accepted",
    targetType: "staff_invites",
    targetId: inviteId,
  });

  return {
    staffAccountId: staff.id,
    organisationId: invite.organisation_id,
    venueId,
    roleId: invite.role_id,
    alreadyAccepted: false,
  };
};

/** Clear must_change_password only — does not accept invites. */
export const clearMustChangePassword = async (staffAccountId) => {
  const rows = await venueDb`
    UPDATE staff_accounts
    SET must_change_password = false, updated_at = NOW()
    WHERE id = ${staffAccountId}
    RETURNING id, must_change_password;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("Staff account not found"), { status: 404 });
  }
  return { staffAccountId: rows[0].id, mustChangePassword: false };
};

export const getStaffMe = async (staffAccountId, firebaseEmail) => {
  const account = await venueDb`
    SELECT id, email, display_name, phone, status, must_change_password, firebase_uid, created_at
    FROM staff_accounts
    WHERE id = ${staffAccountId}
    LIMIT 1;
  `;
  if (!account[0]) {
    throw Object.assign(new Error("Staff account not found"), { status: 404 });
  }

  const assignmentRows = await venueDb`
    SELECT sa.venue_id, sa.organisation_id, sa.role_id, r.name AS role_name
    FROM staff_assignments sa
    JOIN roles r ON r.id = sa.role_id
    WHERE sa.staff_account_id = ${staffAccountId}
      AND sa.active = true
      AND (sa.ends_at IS NULL OR sa.ends_at > NOW())
    ORDER BY sa.created_at DESC
    LIMIT 1;
  `;

  let access = null;
  if (assignmentRows[0]?.venue_id) {
    try {
      access = await resolveVenueAccess(staffAccountId, null, assignmentRows[0].venue_id);
    } catch {
      /* fallback to assignment snapshot */
    }
  }

  const pendingInvites = firebaseEmail
    ? await venueDb`
        SELECT i.id, i.organisation_id, i.venue_id, i.role_id, i.status, i.expires_at,
               r.name AS role_name, o.name AS org_name, v.name AS venue_name
        FROM staff_invites i
        JOIN roles r ON r.id = i.role_id
        JOIN organisations o ON o.id = i.organisation_id
        LEFT JOIN venues v ON v.id = i.venue_id
        WHERE lower(i.email) = ${firebaseEmail.toLowerCase()}
          AND i.status = 'pending'
          AND (i.expires_at IS NULL OR i.expires_at > NOW())
        ORDER BY i.created_at DESC;
      `
    : [];

  return {
    id: account[0].id,
    email: account[0].email,
    displayName: account[0].display_name,
    phone: account[0].phone,
    status: account[0].status,
    mustChangePassword: Boolean(account[0].must_change_password),
    role: access?.role || assignmentRows[0]?.role_name || null,
    roleId: access?.roleId || assignmentRows[0]?.role_id || null,
    permissions: access?.permissions || [],
    venueId: access?.venueId || assignmentRows[0]?.venue_id || null,
    organisationId: access?.organisationId || assignmentRows[0]?.organisation_id || null,
    pendingInvites: pendingInvites.map((i) => ({
      id: i.id,
      organisationId: i.organisation_id,
      venueId: i.venue_id,
      roleId: i.role_id,
      roleName: i.role_name,
      orgName: i.org_name,
      venueName: i.venue_name,
      expiresAt: i.expires_at,
    })),
  };
};

/** RBAC staff directory for a venue (not venue_staff). */
export const listRbacStaffDirectory = async (organisationId, venueId) => {
  const rows = await venueDb`
    SELECT
      a.id,
      sa.id AS assignment_id,
      a.display_name,
      a.email,
      a.phone,
      a.status,
      a.must_change_password,
      sa.role_id,
      r.name AS role_name,
      sa.active,
      sa.starts_at,
      sa.ends_at,
      sa.created_at
    FROM staff_assignments sa
    JOIN staff_accounts a ON a.id = sa.staff_account_id
    JOIN roles r ON r.id = sa.role_id
    WHERE sa.organisation_id = ${organisationId}
      AND sa.venue_id = ${venueId}
    ORDER BY sa.active DESC, a.display_name NULLS LAST, a.email, sa.created_at ASC NULLS LAST, sa.id ASC;
  `;

  return mapRbacDirectoryRows(rows);
};
