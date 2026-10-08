import { venueDb } from "../../config/db-venue.js";
import { ensureStaffAccount } from "./venue-bootstrap.service.js";
import { writeAuditEvent } from "./venue-audit.service.js";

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

export const listInvites = async (organisationId) => {
  const rows = await venueDb`
    SELECT i.id, i.email, i.phone, i.status, i.expires_at, i.accepted_at, i.created_at,
           i.venue_id, i.role_id, r.name AS role_name
    FROM staff_invites i
    JOIN roles r ON r.id = i.role_id
    WHERE i.organisation_id = ${organisationId}
    ORDER BY i.created_at DESC NULLS LAST;
  `;

  const out = [];
  for (const r of rows) {
    const touched = await touchExpired(r);
    out.push({
      id: touched.id,
      email: touched.email,
      phone: touched.phone,
      status: touched.status,
      expiresAt: touched.expires_at,
      acceptedAt: touched.accepted_at,
      createdAt: touched.created_at,
      venueId: touched.venue_id,
      roleId: touched.role_id,
      roleName: touched.role_name,
    });
  }
  return out;
};

export const createInvite = async (organisationId, access, { email, phone, roleId, venueId }) => {
  if (!email?.trim() && !phone?.trim()) {
    throw Object.assign(new Error("email or phone is required"), { status: 400 });
  }
  if (!roleId) {
    throw Object.assign(new Error("roleId is required"), { status: 400 });
  }

  const role = await venueDb`
    SELECT id FROM roles WHERE id = ${roleId} AND organisation_id = ${organisationId} LIMIT 1;
  `;
  if (!role[0]) {
    throw Object.assign(new Error("roleId not found in organisation"), { status: 400 });
  }

  const scopedVenueId = venueId != null ? Number(venueId) : access.venueId;
  if (scopedVenueId != null) {
    // Venue must already be tied to org via an assignment
    const v = await venueDb`
      SELECT 1 FROM staff_assignments
      WHERE organisation_id = ${organisationId} AND venue_id = ${scopedVenueId}
      LIMIT 1;
    `;
    if (!v[0]) {
      throw Object.assign(new Error("venueId is not part of this organisation"), { status: 400 });
    }
  }

  const rows = await venueDb`
    INSERT INTO staff_invites (
      organisation_id, venue_id, email, phone, role_id,
      status, expires_at, created_at
    )
    VALUES (
      ${organisationId},
      ${scopedVenueId},
      ${email?.trim()?.toLowerCase() ?? null},
      ${phone?.trim() ?? null},
      ${roleId},
      'pending',
      NOW() + (${INVITE_DAYS} * INTERVAL '1 day'),
      NOW()
    )
    RETURNING id, email, phone, status, expires_at, venue_id, role_id, created_at;
  `;
  const r = rows[0];

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: scopedVenueId,
    action: "staff_invite.created",
    targetType: "staff_invites",
    targetId: r.id,
    metadata: { email: r.email, roleId },
  });

  return {
    id: r.id,
    email: r.email,
    phone: r.phone,
    status: r.status,
    expiresAt: r.expires_at,
    venueId: r.venue_id,
    roleId: r.role_id,
    createdAt: r.created_at,
  };
};

export const revokeInvite = async (inviteId, organisationId, access) => {
  const rows = await venueDb`
    UPDATE staff_invites
    SET status = 'revoked'
    WHERE id = ${inviteId}
      AND organisation_id = ${organisationId}
      AND status = 'pending'
    RETURNING id;
  `;
  if (!rows[0]) return false;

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
 * Accept invite for authenticated Firebase user.
 * Email on token must match invite email (case-insensitive).
 */
export const acceptInvite = async ({ inviteId, firebaseUid, firebaseEmail, displayName }) => {
  if (!firebaseUid || !firebaseEmail) {
    throw Object.assign(new Error("Authenticated email is required to accept an invite"), { status: 400 });
  }

  const rows = await venueDb`
    SELECT * FROM staff_invites WHERE id = ${inviteId} LIMIT 1;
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
    throw Object.assign(new Error("Invite has no email; cannot verify acceptor"), { status: 400 });
  }
  if (invite.email.toLowerCase() !== firebaseEmail.toLowerCase()) {
    throw Object.assign(new Error("Invite email does not match authenticated user"), { status: 403 });
  }

  const staff = await ensureStaffAccount({
    firebaseUid,
    email: firebaseEmail,
    displayName,
  });

  const venueId = invite.venue_id;
  if (venueId == null) {
    throw Object.assign(new Error("Invite has no venue scope"), { status: 400 });
  }

  await venueDb`
    INSERT INTO staff_assignments (
      staff_account_id, organisation_id, venue_id, role_id,
      starts_at, active, created_at
    )
    VALUES (
      ${staff.id}, ${invite.organisation_id}, ${venueId}, ${invite.role_id},
      NOW(), true, NOW()
    );
  `;

  await venueDb`
    UPDATE staff_invites
    SET status = 'accepted', accepted_at = NOW()
    WHERE id = ${inviteId};
  `;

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
  };
};
