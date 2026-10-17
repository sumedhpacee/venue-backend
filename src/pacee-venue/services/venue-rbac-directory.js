/**
 * Pure helpers for VenueOS RBAC staff directory + invite accept assignment policy.
 * One logical active staff member per account at a venue (directory row).
 */

/**
 * Map SQL assignment rows → directory entries, keeping the earliest assignment
 * when the same staff_account appears more than once at the scoped venue.
 *
 * @param {Array<object>} rows
 * @returns {Array<object>}
 */
export const mapRbacDirectoryRows = (rows) => {
  const byAccount = new Map();

  for (const r of rows ?? []) {
    const accountId = r.id;
    if (!accountId) continue;
    const prev = byAccount.get(accountId);
    const createdAt = r.created_at ? new Date(r.created_at).getTime() : 0;
    if (!prev) {
      byAccount.set(accountId, { row: r, createdAt });
      continue;
    }
    // Prefer active assignment over inactive
    const prevIsActive = prev.row.active !== false && (prev.row.ends_at == null || new Date(prev.row.ends_at) > new Date());
    const currIsActive = r.active !== false && (r.ends_at == null || new Date(r.ends_at) > new Date());
    if (currIsActive && !prevIsActive) {
      byAccount.set(accountId, { row: r, createdAt });
      continue;
    }
    if (!currIsActive && prevIsActive) {
      continue;
    }

    const prevCreated = prev.createdAt;
    const preferNew =
      createdAt < prevCreated ||
      (createdAt === prevCreated &&
        String(r.assignment_id ?? "") < String(prev.row.assignment_id ?? ""));
    if (preferNew) {
      byAccount.set(accountId, { row: r, createdAt });
    }
  }

  return [...byAccount.values()].map(({ row: r }) => {
    const isAssignActive = r.active !== false && (r.ends_at == null || new Date(r.ends_at) > new Date());
    const isAccActive = r.status == null || r.status === "active";
    const isActive = isAssignActive && isAccActive;

    return {
      id: r.id,
      assignmentId: r.assignment_id,
      name: r.display_name || r.email || "Staff",
      email: r.email,
      phone: r.phone,
      role: r.role_name,
      roleId: r.role_id,
      status: isActive ? "Active" : "Inactive",
      active: isActive,
      mustChangePassword: Boolean(r.must_change_password),
      access: "This venue",
    };
  });
};

/**
 * Decide whether acceptInvite should insert an assignment.
 * @param {{ existingRoleId: string|null, inviteRoleId: string }} args
 * @returns {"create"|"reuse"|"conflict"}
 */
export const resolveAcceptAssignmentAction = ({ existingRoleId, inviteRoleId }) => {
  if (!existingRoleId) return "create";
  if (existingRoleId === inviteRoleId) return "reuse";
  return "conflict";
};
