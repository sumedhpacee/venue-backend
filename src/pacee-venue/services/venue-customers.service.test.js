import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const { listVenueCustomers, registerWalkIn } = await import("./venue-customers.service.js");

function fakeDb(rows, total) {
  const calls = [];
  const db = (strings, ...values) => {
    const sql = strings.join("?");
    calls.push({ sql, values });
    return sql.includes("COUNT(*)") ? [{ total }] : rows;
  };
  return { db, calls };
}

describe("venue customer discovery", () => {
  it("includes a linked customer with no bookings and does not duplicate a multi-booking customer", async () => {
    const { db, calls } = fakeDb([
      { source: "pacee", id: "user-no-booking", name: "New Member", status: "active", total_bookings: 0, total_spent: 0, last_visit: null },
      { source: "pacee", id: "user-many-bookings", name: "Regular", status: "active", total_bookings: 3, total_spent: 900, last_visit: "2026-10-20" },
    ], 2);

    const result = await listVenueCustomers(19, { limit: 50, offset: 0 }, db);

    assert.deepEqual(result.customers.map((customer) => [customer.id, customer.totalBookings]), [
      ["user-no-booking", 0],
      ["user-many-bookings", 3],
    ]);
    assert.equal(result.total, 2);
    assert.match(calls[0].sql, /venue_customers/);
    assert.match(calls[0].sql, /UNION/);
    assert.match(calls[0].sql, /LEFT JOIN\s+bookings/);
    assert.match(calls[0].sql, /directory_users/);
    assert.match(calls[0].sql, /FROM users u/);
    assert.ok(calls.every((call) => call.values.includes(19)));
  });

  it("returns an empty venue-scoped page without borrowing customers from another venue", async () => {
    const { db, calls } = fakeDb([], 0);
    const result = await listVenueCustomers(77, { limit: 50, offset: 0 }, db);
    assert.deepEqual(result, { customers: [], total: 0 });
    assert.ok(calls.every((call) => call.values.includes(77)));
    assert.ok(calls.every((call) => !call.values.includes(19)));
  });
});

describe("walk-in mobile validation", () => {
  it("normalizes an accepted Indian mobile before lookup and storage", async () => {
    const calls = [];
    const db = (strings, ...values) => {
      const sql = strings.join("?");
      calls.push({ sql, values });
      if (sql.includes("INSERT INTO guest_customers")) {
        return [{ id: "guest-1", name: "Walk In", phone: "+919876543210", email: null, status: "active" }];
      }
      return [];
    };

    const result = await registerWalkIn(
      19,
      { name: "Walk In", phone: "91-98765-43210" },
      db,
    );

    assert.equal(result.customer.phone, "+919876543210");
    assert.ok(calls.some((call) => call.values.includes("+919876543210")));
  });

  it("rejects malformed numbers before any database call", async () => {
    let callCount = 0;
    const db = () => {
      callCount += 1;
      return [];
    };

    await assert.rejects(
      registerWalkIn(19, { name: "Walk In", phone: "12345" }, db),
      (error) => error.status === 400 && /10 digits starting with 6/i.test(error.message),
    );
    assert.equal(callCount, 0);
  });
});
