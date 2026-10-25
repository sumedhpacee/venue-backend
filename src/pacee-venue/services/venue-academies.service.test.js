import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const academyService = await import("./venue-academies.service.js");

describe("academy response formatting", () => {
  it("includes the joined sport name on academy rows", () => {
    assert.equal(typeof academyService.formatAcademyRow, "function");
    assert.deepEqual(
      academyService.formatAcademyRow({
        id: "academy-1",
        venue_id: 19,
        name: "Junior Badminton",
        sport_id: 7,
        sport_name: "Badminton",
        description: "Junior coaching",
        status: "active",
        created_at: "2026-10-01",
        updated_at: "2026-10-02",
      }),
      {
        id: "academy-1",
        venueId: 19,
        name: "Junior Badminton",
        sportId: 7,
        sportName: "Badminton",
        description: "Junior coaching",
        status: "active",
        createdAt: "2026-10-01",
        updatedAt: "2026-10-02",
      },
    );
  });

  it("includes the active roster count on batch rows", () => {
    assert.equal(typeof academyService.formatAcademyBatchRow, "function");
    const batch = academyService.formatAcademyBatchRow({
      id: "batch-1",
      academy_id: "academy-1",
      name: "Evening batch",
      coach_staff_id: null,
      days: "Mon,Wed,Fri",
      start_time: "18:00",
      end_time: "19:00",
      capacity: "12",
      fee: "2500",
      status: "active",
      roster_count: "5",
      created_at: "2026-10-01",
      updated_at: "2026-10-02",
    });

    assert.equal(batch.rosterCount, 5);
    assert.equal(batch.capacity, 12);
    assert.equal(batch.fee, 2500);
  });
});
