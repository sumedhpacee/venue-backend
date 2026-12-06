/**
 * Resolve a staff identity for session restore.
 * Finds/links an existing staff_accounts row only — never inserts a new one.
 * New rows are created via register sync, invite provision, or bootstrap.
 * Must not assign a venue, owner role, permissions, or setup completion.
 */

export const resolveStaffIdentity = async (req, ensureStaffAccount) => {
  if (req.staffAccountId) return { id: req.staffAccountId };
  if (!req.firebaseUid) return null;
  try {
    const staff = await ensureStaffAccount({
      firebaseUid: req.firebaseUid,
      email: req.firebaseEmail,
      createIfMissing: false,
    });
    req.staffAccountId = staff.id;
    return staff;
  } catch (err) {
    if (err?.status === 403) return null;
    throw err;
  }
};
