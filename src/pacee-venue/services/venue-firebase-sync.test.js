import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyFirebaseDeactivation,
  reconcileInactiveFirebase,
  resetFirebaseReconcileThrottle,
} from "./venue-firebase-sync.js";

describe("applyFirebaseDeactivation", () => {
  it("runs after DB inactive and reports success", async () => {
    const calls = [];
    const result = await applyFirebaseDeactivation("uid-1", {
      disable: async (uid) => {
        calls.push(["disable", uid]);
      },
      revoke: async (uid) => {
        calls.push(["revoke", uid]);
      },
    });
    assert.deepEqual(calls, [
      ["disable", "uid-1"],
      ["revoke", "uid-1"],
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.disableError, null);
    assert.equal(result.revokeError, null);
  });

  it("logs and continues when Firebase disable fails so DB inactive still wins", async () => {
    const logs = [];
    const result = await applyFirebaseDeactivation("uid-2", {
      disable: async () => {
        throw new Error("firebase down");
      },
      revoke: async (uid) => {
        logs.push(uid);
      },
      log: (msg) => logs.push(msg),
    });
    assert.equal(result.ok, false);
    assert.match(result.disableError, /firebase down/);
    assert.equal(logs.includes("uid-2"), true, "revoke still attempted");
  });

  it("no-ops without a uid", async () => {
    const result = await applyFirebaseDeactivation(null, {
      disable: async () => {
        throw new Error("should not run");
      },
      revoke: async () => {
        throw new Error("should not run");
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.skipped, true);
  });
});

describe("reconcileInactiveFirebase throttle", () => {
  it("does not call Firebase again within the min interval", async () => {
    resetFirebaseReconcileThrottle();
    const calls = [];
    const deps = {
      disable: async (uid) => {
        calls.push(uid);
      },
      revoke: async () => {},
      now: (() => {
        let t = 1_000;
        return () => t;
      })(),
      minIntervalMs: 60_000,
    };
    const first = await reconcileInactiveFirebase("uid-storm", deps);
    const second = await reconcileInactiveFirebase("uid-storm", deps);
    const other = await reconcileInactiveFirebase("uid-other", deps);
    assert.equal(first.throttled, undefined);
    assert.equal(first.ok, true);
    assert.equal(second.throttled, true);
    assert.equal(other.throttled, undefined);
    assert.equal(calls.length, 2);
  });
});
