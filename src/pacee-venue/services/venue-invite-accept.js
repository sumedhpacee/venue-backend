import crypto from "crypto";

/**
 * Identity + token checks for invite acceptance. Runs for every status,
 * including already-accepted replay.
 */
export const assertInviteAcceptor = ({ invite, token, firebaseEmail }) => {
  if (!firebaseEmail) {
    throw Object.assign(new Error("Authenticated email is required to accept an invite"), {
      status: 400,
    });
  }
  if (!invite?.email) {
    throw Object.assign(new Error("Invite has no email; cannot verify acceptor"), { status: 400 });
  }
  if (invite.email.toLowerCase() !== String(firebaseEmail).toLowerCase()) {
    throw Object.assign(new Error("Invite email does not match authenticated user"), {
      status: 403,
    });
  }
  if (!invite.token_hash) {
    throw Object.assign(new Error("Invitation token is required to accept this invite"), {
      status: 400,
    });
  }
  if (!token?.trim()) {
    throw Object.assign(new Error("Invitation token is required to accept this invite"), {
      status: 400,
    });
  }
  const incomingHash = crypto.createHash("sha256").update(token.trim()).digest("hex");
  if (incomingHash !== invite.token_hash) {
    throw Object.assign(new Error("Invalid or mismatched invitation token"), {
      status: 403,
    });
  }
};

/** INSERT assignment only if the pending invite row was consumed in the same statement/txn. */
export const shouldInsertAssignmentWithConsumedInvite = ({ consumed, shouldInsert }) =>
  Boolean(consumed) && Boolean(shouldInsert);
