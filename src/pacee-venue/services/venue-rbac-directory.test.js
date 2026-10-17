import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  mapRbacDirectoryRows,
  resolveAcceptAssignmentAction,
} from "./venue-rbac-directory.js";

describe("mapRbacDirectoryRows", () => {
  it("collapses duplicate active assignments for the same staff account at a venue", () => {
    const staffAccountId = "068671d9-32bf-4644-bbf7-e13aacf4c072";
    const rows = [
      {
        id: staffAccountId,
        assignment_id: "9a8a8d11-9f95-47f5-8d6c-6261000e9579",
        display_name: "Sumedh Jaltare",
        email: "sumedhpacee@gmail.com",
        phone: null,
        status: "active",
        must_change_password: false,
        role_id: "553f66ea-9f33-4ab6-9840-cead07fc19cb",
        role_name: "manager",
        created_at: new Date("2026-04-01T10:00:00Z"),
      },
      {
        id: staffAccountId,
        assignment_id: "1588135c-fbdf-4601-9da1-f387f7b4f904",
        display_name: "Sumedh Jaltare",
        email: "sumedhpacee@gmail.com",
        phone: null,
        status: "active",
        must_change_password: false,
        role_id: "553f66ea-9f33-4ab6-9840-cead07fc19cb",
        role_name: "manager",
        created_at: new Date("2026-04-01T10:00:01Z"),
      },
    ];

    const mapped = mapRbacDirectoryRows(rows);
    assert.equal(mapped.length, 1);
    assert.equal(mapped[0].id, staffAccountId);
    assert.equal(mapped[0].assignmentId, "9a8a8d11-9f95-47f5-8d6c-6261000e9579");
    assert.equal(mapped[0].role, "manager");
    const keys = mapped.map((m) => m.assignmentId);
    assert.equal(new Set(keys).size, keys.length);
  });

  it("keeps distinct staff accounts and does not mix venues via separate calls", () => {
    const mapped = mapRbacDirectoryRows([
      {
        id: "aaa",
        assignment_id: "asg-1",
        display_name: "A",
        email: "a@example.com",
        phone: null,
        status: "active",
        must_change_password: false,
        role_id: "r1",
        role_name: "owner",
        created_at: new Date("2026-01-01T00:00:00Z"),
      },
      {
        id: "bbb",
        assignment_id: "asg-2",
        display_name: "B",
        email: "b@example.com",
        phone: null,
        status: "active",
        must_change_password: false,
        role_id: "r2",
        role_name: "staff",
        created_at: new Date("2026-01-02T00:00:00Z"),
      },
    ]);
    assert.equal(mapped.length, 2);
    assert.deepEqual(
      mapped.map((m) => m.id).sort(),
      ["aaa", "bbb"],
    );
  });
});

describe("resolveAcceptAssignmentAction", () => {
  it("creates when no active assignment exists at the venue", () => {
    assert.equal(
      resolveAcceptAssignmentAction({ existingRoleId: null, inviteRoleId: "role-m" }),
      "create",
    );
  });

  it("is idempotent when the same role assignment already exists", () => {
    assert.equal(
      resolveAcceptAssignmentAction({
        existingRoleId: "role-m",
        inviteRoleId: "role-m",
      }),
      "reuse",
    );
  });

  it("rejects a second different role at the same venue", () => {
    assert.equal(
      resolveAcceptAssignmentAction({
        existingRoleId: "role-owner",
        inviteRoleId: "role-m",
      }),
      "conflict",
    );
  });
});
