import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));
const serviceSrc = readFileSync(join(dir, "venue-staff.service.js"), "utf8");
const schemaSrc = readFileSync(
  join(dir, "../../../scripts/migrations/venue/006_staff_assignments.sql"),
  "utf8",
);

describe("changeStaffRole schema contract", () => {
  it("staff_assignments has no updated_at column", () => {
    assert.match(schemaSrc, /CREATE TABLE staff_assignments/);
    assert.equal(/updated_at/i.test(schemaSrc), false);
  });

  it("updates the same assignment row the directory maps (earliest active)", () => {
    assert.match(
      serviceSrc,
      /sa\.staff_account_id = \$\{targetStaffAccountId\}::uuid[\s\S]*ORDER BY sa\.created_at ASC NULLS LAST, sa\.id ASC\s+LIMIT 1/s,
    );
  });

  it("does not SET updated_at when changing a staff assignment role", () => {
    const roleUpdate = serviceSrc.match(
      /UPDATE staff_assignments\s+SET role_id = \$\{newRoleId\}::uuid[^;]*/s,
    );
    assert.ok(roleUpdate, "expected changeStaffRole UPDATE on staff_assignments");
    assert.equal(/updated_at/i.test(roleUpdate[0]), false);
  });
});
