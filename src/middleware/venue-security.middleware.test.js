import assert from "node:assert/strict";
import { describe, it } from "node:test";
import express from "express";
import * as rateLimiters from "./rateLimit.middleware.js";

const listen = (app) =>
  new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });

const close = (server) =>
  new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

describe("VenueOS sensitive-operation rate limits", () => {
  it("bounds repeated invite acceptance attempts per authenticated actor", async () => {
    const limiter = rateLimiters.venueInviteAcceptLimiter;
    assert.equal(typeof limiter, "function");

    const app = express();
    app.use((req, _res, next) => {
      req.firebaseUid = "invitee-a";
      next();
    });
    app.post("/invites/accept", limiter, (_req, res) => res.sendStatus(401));
    const { server, port } = await listen(app);

    try {
      const statuses = [];
      for (let index = 0; index < 11; index += 1) {
        const response = await fetch(`http://127.0.0.1:${port}/invites/accept`, {
          method: "POST",
        });
        statuses.push(response.status);
      }

      assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
      assert.equal(statuses[10], 429);
    } finally {
      await close(server);
    }
  });

  it("keys authenticated access-control limits by actor and keeps invite writes separate", async () => {
    const inviteLimiter = rateLimiters.venueInviteWriteLimiter;
    const permissionLimiter = rateLimiters.venuePermissionWriteLimiter;
    assert.equal(typeof inviteLimiter, "function");
    assert.equal(typeof permissionLimiter, "function");

    const app = express();
    app.use((req, _res, next) => {
      req.venueAccess = { staffAccountId: req.headers["x-test-actor"] };
      next();
    });
    app.post("/invite", inviteLimiter, (_req, res) => res.sendStatus(204));
    app.post("/permission", permissionLimiter, (_req, res) => res.sendStatus(204));
    const { server, port } = await listen(app);

    try {
      for (let index = 0; index < 30; index += 1) {
        const response = await fetch(`http://127.0.0.1:${port}/invite`, {
          method: "POST",
          headers: { "x-test-actor": "staff-a" },
        });
        assert.equal(response.status, 204);
      }
      const exhausted = await fetch(`http://127.0.0.1:${port}/invite`, {
        method: "POST",
        headers: { "x-test-actor": "staff-a" },
      });
      const otherActor = await fetch(`http://127.0.0.1:${port}/invite`, {
        method: "POST",
        headers: { "x-test-actor": "staff-b" },
      });
      const separatePermissionBucket = await fetch(`http://127.0.0.1:${port}/permission`, {
        method: "POST",
        headers: { "x-test-actor": "staff-a" },
      });

      assert.equal(exhausted.status, 429);
      assert.equal(otherActor.status, 204);
      assert.equal(separatePermissionBucket.status, 204);
    } finally {
      await close(server);
    }
  });
});
