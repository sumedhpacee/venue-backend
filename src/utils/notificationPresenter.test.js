import { test } from "node:test";
import assert from "node:assert/strict";
import { presentNotification } from "./notificationPresenter.js";

const base = {
  id: "n1",
  title: "Join request",
  message: "Wants to join your match",
  isRead: false,
  actionStatus: "pending",
  referenceId: "jr-1",
  referenceType: "join_request",
  actorId: "user-42",
  createdAt: new Date().toISOString(),
};

test("match_join_request tap points at requester profile", () => {
  const p = presentNotification({ ...base, type: "match_join_request" });
  assert.deepEqual(p.tap, { screen: "user-profile", params: { userId: "user-42" } });
});

test("match_join_request keeps accept/decline actions while pending", () => {
  const p = presentNotification({ ...base, type: "match_join_request" });
  assert.deepEqual(
    p.actions.map((a) => a.actionKey),
    ["accept", "decline"],
  );
});

test("match_join_request with no actorId yields null tap", () => {
  const p = presentNotification({ ...base, type: "match_join_request", actorId: null });
  assert.equal(p.tap, null);
});

test("match_request_accepted tap still goes to my-connections (regression)", () => {
  const p = presentNotification({ ...base, type: "match_request_accepted", actionStatus: null });
  assert.equal(p.tap.screen, "my-connections");
});
