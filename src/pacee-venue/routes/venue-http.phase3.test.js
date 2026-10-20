import { describe, it } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { requirePermission } from "../middleware/venue-rbac.middleware.js";
import { getRoles } from "../controllers/venue-roles.controller.js";

const listen = (app) =>
  new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });

const close = (server) =>
  new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });

describe("Express HTTP middleware (in-process, no live Neon/Firebase)", () => {
  it("returns 401 for a malformed Bearer token", async () => {
    const app = express();
    app.get("/equipment", requireVenueAuth, (_req, res) => res.json({ ok: true }));
    const { server, port } = await listen(app);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/equipment`, {
        headers: { authorization: "Bearer not-a-jwt" },
      });
      assert.equal(res.status, 401);
    } finally {
      await close(server);
    }
  });

  it("returns 401 without a Bearer token", async () => {
    const app = express();
    app.get("/equipment", requireVenueAuth, (_req, res) => res.json({ ok: true }));
    const { server, port } = await listen(app);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/equipment`);
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.match(body.error, /authorization/i);
    } finally {
      await close(server);
    }
  });

  it("returns 403 when injected permissions lack equipment.read", async () => {
    const app = express();
    app.get(
      "/equipment",
      (req, _res, next) => {
        req.venueAccess = { permissions: ["bookings.read"] };
        next();
      },
      requirePermission("equipment.read"),
      (_req, res) => res.json({ ok: true }),
    );
    const { server, port } = await listen(app);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/equipment`);
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.error, "Missing permission");
    } finally {
      await close(server);
    }
  });

  it("scopes GET /roles myPermissions to the injected authenticated venue access", async () => {
    const app = express();
    app.get(
      "/roles",
      (req, _res, next) => {
        req.venueAccess = {
          organisationId: "org-a",
          role: "staff",
          roleId: "role-staff",
          permissions: ["bookings.read", "facilities.read"],
        };
        next();
      },
      getRoles,
    );
    const { server, port } = await listen(app);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/roles`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body.myPermissions, ["bookings.read", "facilities.read"]);
      assert.equal(body.role, "staff");
      assert.deepEqual(body.roles, []);
    } finally {
      await close(server);
    }
  });

  it("allows equipment.read through requirePermission", async () => {
    const app = express();
    app.get(
      "/equipment",
      (req, _res, next) => {
        req.venueAccess = { permissions: ["equipment.read"] };
        next();
      },
      requirePermission("equipment.read"),
      (_req, res) => res.json({ ok: true }),
    );
    const { server, port } = await listen(app);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/equipment`);
      assert.equal(res.status, 200);
    } finally {
      await close(server);
    }
  });
});
