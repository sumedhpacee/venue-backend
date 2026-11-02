import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const { getFacilityAllocations, mapFacilityWriteError } = await import("./venue-facilities.service.js");
const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "venue-facilities.service.js"), "utf8");

describe("calendar allocation hydration", () => {
  it("keeps venue scoping, includes intervals crossing the requested day, and returns closure metadata", async () => {
    const calls = [];
    const db = (strings, ...values) => {
      const sql = strings.join("?");
      calls.push({ sql, values });
      if (sql.includes("FROM facilities")) return [{ id: "facility-1" }];
      return [{
        id: "allocation-1",
        kind: "holiday",
        status: "active",
        booking_id: null,
        starts_at: "2026-10-23T23:30:00.000Z",
        ends_at: "2026-10-24T01:00:00.000Z",
        closure_title: "Overnight closure",
        closure_reason: "Surface repair",
        closure_public_note: "Court opens at 07:00",
      }];
    };

    const result = await getFacilityAllocations("facility-1", 19, "2026-10-24", db);

    assert.equal(result[0].closureTitle, "Overnight closure");
    assert.equal(result[0].closureReason, "Surface repair");
    assert.equal(result[0].closurePublicNote, "Court opens at 07:00");
    assert.ok(calls.every((call) => call.values.includes(19)));
    assert.match(calls[1].sql, /fa\.starts_at\s*</);
    assert.match(calls[1].sql, /fa\.ends_at\s*>/);
    assert.match(calls[1].sql, /c\.venue_id/);
  });

  it("refuses allocations for a facility outside the selected venue", async () => {
    const db = () => [];
    await assert.rejects(
      () => getFacilityAllocations("other-facility", 19, "2026-10-24", db),
      (error) => error?.status === 404,
    );
  });
});

describe("mapFacilityWriteError", () => {
  it("turns a venue+name unique violation into a 409", () => {
    const mapped = mapFacilityWriteError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "facilities_venue_id_name_key"',
    });
    assert.equal(mapped.status, 409);
    assert.equal(mapped.code, "FACILITY_NAME_EXISTS");
    assert.match(mapped.message, /already exists/i);
  });

  it("leaves unrelated errors unchanged", () => {
    const original = Object.assign(new Error("connection refused"), { code: "ECONNREFUSED" });
    assert.equal(mapFacilityWriteError(original), original);
  });
});

describe("facility base price is not a booking fallback", () => {
  it("does not invent ₹500 when basePrice is omitted", () => {
    assert.doesNotMatch(src, /Number\(r\.base_price\) : 500/);
    assert.doesNotMatch(src, /Number\(basePrice\) : 500/);
    assert.match(src, /Number\(r\.base_price\) : null/);
  });
});
