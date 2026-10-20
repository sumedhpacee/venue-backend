import {
  setFirebaseUserDisabled,
  revokeRefreshTokens,
} from "../../config/firebase-admin.js";

/**
 * Firebase identity disable / refresh-token revoke *after* DB inactive status.
 * Failures are logged; callers must still deny the next request from DB state.
 */

const reconcileAtByUid = new Map();
const DEFAULT_RECONCILE_MIN_INTERVAL_MS = 60_000;

export const resetFirebaseReconcileThrottle = () => {
  reconcileAtByUid.clear();
};

export const applyFirebaseDeactivation = async (
  firebaseUid,
  { disable, revoke, log = console.error } = {},
) => {
  if (!firebaseUid) {
    return { ok: true, skipped: true, disableError: null, revokeError: null };
  }

  let disableError = null;
  let revokeError = null;

  try {
    await disable(firebaseUid, true);
  } catch (err) {
    disableError = err?.message || String(err);
    log(`[VenueOS] Firebase disable failed for uid=${firebaseUid}: ${disableError}`);
  }

  try {
    await revoke(firebaseUid);
  } catch (err) {
    revokeError = err?.message || String(err);
    log(`[VenueOS] Firebase revokeRefreshTokens failed for uid=${firebaseUid}: ${revokeError}`);
  }

  return {
    ok: !disableError && !revokeError,
    skipped: false,
    disableError,
    revokeError,
    needsReconcile: Boolean(disableError || revokeError),
  };
};

export const reconcileInactiveFirebase = async (
  firebaseUid,
  {
    disable = (uid) => setFirebaseUserDisabled(uid, true),
    revoke = (uid) => revokeRefreshTokens(uid),
    now = Date.now,
    minIntervalMs = DEFAULT_RECONCILE_MIN_INTERVAL_MS,
    log,
  } = {},
) => {
  if (!firebaseUid) {
    return { ok: true, skipped: true, disableError: null, revokeError: null };
  }
  const t = typeof now === "function" ? now() : now;
  const prev = reconcileAtByUid.get(firebaseUid);
  if (prev != null && t - prev < minIntervalMs) {
    return { ok: true, skipped: true, throttled: true, disableError: null, revokeError: null };
  }
  reconcileAtByUid.set(firebaseUid, t);
  return applyFirebaseDeactivation(firebaseUid, { disable, revoke, log });
};
