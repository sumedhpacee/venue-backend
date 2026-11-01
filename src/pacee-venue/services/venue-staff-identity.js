/**
 * Resolve a staff identity for session restore.
 * May create/link the minimum staff_accounts row via ensureStaffAccount.
 * Must not assign a venue, owner role, permissions, or setup completion.
 */

export const resolveStaffIdentity = async (req, ensureStaffAccount) => {
  if (req.staffAccountId) return { id: req.staffAccountId };
  if (!req.firebaseUid) return null;
  const staff = await ensureStaffAccount({
    firebaseUid: req.firebaseUid,
    email: req.firebaseEmail,
  });
  req.staffAccountId = staff.id;
  return staff;
};
