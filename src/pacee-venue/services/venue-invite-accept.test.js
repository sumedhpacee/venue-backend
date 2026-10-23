import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  assertInviteAcceptor,
  inviteWasConsumedByTransaction,
  shouldInsertAssignmentWithConsumedInvite,
} from "./venue-invite-accept.js";

const rawToken = "a".repeat(64);
const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

const pending = {
  email: "invitee@example.com",
  status: "pending",
  token_hash: tokenHash,
};

describe("assertInviteAcceptor", () => {
  it("accepts matching email and token", () => {
    assert.doesNotThrow(() =>
      assertInviteAcceptor({
        invite: pending,
        token: rawToken,
        firebaseEmail: "Invitee@example.com",
      }),
    );
  });

  it("rejects wrong email even when invite is already accepted", () => {
    assert.throws(
      () =>
        assertInviteAcceptor({
          invite: { ...pending, status: "accepted" },
          token: rawToken,
          firebaseEmail: "other@example.com",
        }),
      (err) => err.status === 403,
    );
  });

  it("rejects reused/mismatched token", () => {
    assert.throws(
      () =>
        assertInviteAcceptor({
          invite: pending,
          token: "b".repeat(64),
          firebaseEmail: "invitee@example.com",
        }),
      (err) => err.status === 403,
    );
  });

  it("rejects replay after an invite has already been accepted", () => {
    assert.throws(
      () =>
        assertInviteAcceptor({
          invite: { ...pending, status: "accepted" },
          token: rawToken,
          firebaseEmail: "invitee@example.com",
        }),
      (err) => err.status === 410,
    );
  });

  it("fails closed when token_hash is missing", () => {
    assert.throws(
      () =>
        assertInviteAcceptor({
          invite: { ...pending, token_hash: null },
          token: rawToken,
          firebaseEmail: "invitee@example.com",
        }),
      (err) => err.status === 400,
    );
  });
});

describe("shouldInsertAssignmentWithConsumedInvite", () => {
  it("inserts only when the pending invite row was consumed", () => {
    assert.equal(
      shouldInsertAssignmentWithConsumedInvite({ consumed: true, shouldInsert: true }),
      true,
    );
    assert.equal(
      shouldInsertAssignmentWithConsumedInvite({ consumed: false, shouldInsert: true }),
      false,
    );
    assert.equal(
      shouldInsertAssignmentWithConsumedInvite({ consumed: true, shouldInsert: false }),
      false,
    );
  });
});

describe("inviteWasConsumedByTransaction", () => {
  it("accepts only a row returned by this transaction", () => {
    assert.equal(inviteWasConsumedByTransaction([[{ id: "invite-1" }]]), true);
    assert.equal(inviteWasConsumedByTransaction([[]]), false);
    assert.equal(inviteWasConsumedByTransaction([]), false);
  });
});
