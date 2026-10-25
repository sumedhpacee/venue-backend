import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const { getFacilityAllocations } = await import("./venue-facilities.service.js");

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
