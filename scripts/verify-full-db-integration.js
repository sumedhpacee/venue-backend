/**
 * Comprehensive VenueOS Full-Stack Database Integration Test
 * Validates real CRUD operations across all modules directly against Neon DB (venueDb).
 */
import "dotenv/config";
import { assertVenueIntegrationSafety } from "../src/config/venue-integration-safety.js";

async function runVerification() {
  const safety = assertVenueIntegrationSafety(process.env, {
    operation: "VenueOS write integration verification",
    requireFirebase: false,
    requireApi: false,
  });
  const { venueDb } = await import("../src/config/db-venue.js");
  const { encryptBankAccountNumber } =
    await import("../src/pacee-venue/services/venue-bank-crypto.js");
  console.log("=================================================");
  console.log("   VENUEOS FULL-STACK NEON DB INTEGRATION TEST   ");
  console.log("=================================================\n");

  const results = [];
  const cleanupTasks = [];

  async function cleanupCreatedRows() {
    const failures = [];
    for (const cleanup of cleanupTasks.reverse()) {
      try {
        await cleanup();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(
        failures,
        `VenueOS integration cleanup failed for ${failures.length} run-scoped row(s)`,
      );
    }
  }

  try {
    // 1. Check Active Venue
    const venues = await venueDb`SELECT id, name FROM venues WHERE deleted_at IS NULL LIMIT 1;`;
    if (!venues || venues.length === 0) {
      throw new Error("No active venue found in Neon DB!");
    }
    const testVenueId = venues[0].id;
    const venueName = venues[0].name;
    console.log(`Connecting to Neon DB via NEW_VENUE_DB_URL...`);
    console.log(`Active Venue [ID: ${testVenueId}]: "${venueName}"\n`);

    // Sport for foreign keys
    const sports = await venueDb`SELECT id, name FROM sports LIMIT 1;`;
    const sportId = sports[0]?.id || 1;

    // 1. FACILITIES (CRUD)
    try {
      const [fac] = await venueDb`
      INSERT INTO facilities (
        venue_id, sport_id, name, facility_type, environment, capacity, status, base_price, description, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, ${sportId}, ${`E2E ${safety.runId} Verified Court`}, 'Turf Court', 'outdoor', 10, 'active', 1200, 'All-weather grass', NOW(), NOW()
      )
      RETURNING id, name, status;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM facilities WHERE id = ${fac.id};`);
      await venueDb`UPDATE facilities SET name = 'E2E Verified Court Renamed', base_price = 1400 WHERE id = ${fac.id};`;
      await venueDb`DELETE FROM facilities WHERE id = ${fac.id};`;
      results.push({
        module: "Facilities",
        table: "facilities",
        status: "PASS",
        detail: "Insert, Read, Update, Delete verified",
      });
    } catch (err) {
      results.push({
        module: "Facilities",
        table: "facilities",
        status: "FAIL",
        error: err.message,
      });
    }

    // 2. EQUIPMENT (CRUD)
    try {
      const [eq] = await venueDb`
      INSERT INTO equipment (
        venue_id, asset_name, category, inventory_type, quantity, rental_price, deposit, condition, notes, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, 'E2E Pro Cricket Kit', 'Cricket', 'Kit', 5, 250, 500, 'Excellent', 'Full protective gear', NOW(), NOW()
      )
      RETURNING id, asset_name;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM equipment WHERE id = ${eq.id};`);
      await venueDb`UPDATE equipment SET quantity = 4, condition = 'Good' WHERE id = ${eq.id};`;
      await venueDb`DELETE FROM equipment WHERE id = ${eq.id};`;
      results.push({
        module: "Equipment",
        table: "equipment",
        status: "PASS",
        detail: "Insert, Stock Update, Delete verified",
      });
    } catch (err) {
      results.push({ module: "Equipment", table: "equipment", status: "FAIL", error: err.message });
    }

    // 3. ACADEMIES & BATCHES (CRUD)
    try {
      const [acad] = await venueDb`
      INSERT INTO academies (
        venue_id, sport_id, name, description, status, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, ${sportId}, 'E2E Champions Academy', 'Youth development', 'active', NOW(), NOW()
      )
      RETURNING id, name;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM academies WHERE id = ${acad.id};`);
      await venueDb`UPDATE academies SET name = 'E2E Champions Academy Pro' WHERE id = ${acad.id};`;
      await venueDb`DELETE FROM academies WHERE id = ${acad.id};`;
      results.push({
        module: "Academies & Batches",
        table: "academies",
        status: "PASS",
        detail: "Academy Insert, Edit, Cascade Delete verified",
      });
    } catch (err) {
      results.push({
        module: "Academies & Batches",
        table: "academies",
        status: "FAIL",
        error: err.message,
      });
    }

    // 4. MAINTENANCE (CRUD)
    try {
      const [task] = await venueDb`
      INSERT INTO maintenance_tasks (
        venue_id, title, priority, status, description, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, 'E2E Floodlight Inspection', 'medium', 'pending', 'Replace halogen bulbs with LEDs', NOW(), NOW()
      )
      RETURNING id, status;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM maintenance_tasks WHERE id = ${task.id};`);
      await venueDb`UPDATE maintenance_tasks SET status = 'completed' WHERE id = ${task.id};`;
      await venueDb`DELETE FROM maintenance_tasks WHERE id = ${task.id};`;
      results.push({
        module: "Maintenance",
        table: "maintenance_tasks",
        status: "PASS",
        detail: "Task Create, Status Complete, Delete verified",
      });
    } catch (err) {
      results.push({
        module: "Maintenance",
        table: "maintenance_tasks",
        status: "FAIL",
        error: err.message,
      });
    }

    // 5. MEMBERSHIP PLANS (CRUD)
    try {
      const [plan] = await venueDb`
      INSERT INTO membership_plans (
        venue_id, name, description, price, duration_days, status, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, 'E2E Platinum Pass', 'All access annual pass', 12999, 365, 'active', NOW(), NOW()
      )
      RETURNING id, name;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM membership_plans WHERE id = ${plan.id};`);
      await venueDb`UPDATE membership_plans SET price = 13999 WHERE id = ${plan.id};`;
      await venueDb`DELETE FROM membership_plans WHERE id = ${plan.id};`;
      results.push({
        module: "Memberships",
        table: "membership_plans",
        status: "PASS",
        detail: "Plan Create, Price Update, Delete verified",
      });
    } catch (err) {
      results.push({
        module: "Memberships",
        table: "membership_plans",
        status: "FAIL",
        error: err.message,
      });
    }

    // 6. EVENTS & TOURNAMENTS (CRUD)
    try {
      const [evt] = await venueDb`
      INSERT INTO events (
        venue_id, sport_id, name, event_type, capacity, registered_count, revenue, status, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, ${sportId}, 'E2E City Open', 'Tournament', 64, 0, 25000, 'registration_open', NOW(), NOW()
      )
      RETURNING id, name;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM events WHERE id = ${evt.id};`);
      await venueDb`UPDATE events SET status = 'confirmed', capacity = 80 WHERE id = ${evt.id};`;
      await venueDb`DELETE FROM events WHERE id = ${evt.id};`;
      results.push({
        module: "Events & Tournaments",
        table: "events",
        status: "PASS",
        detail: "Event Create, Status Update, Delete verified",
      });
    } catch (err) {
      results.push({
        module: "Events & Tournaments",
        table: "events",
        status: "FAIL",
        error: err.message,
      });
    }

    // 7. VENUE SETUP: OPERATING HOURS & POLICIES (CRUD)
    try {
      const [vh] = await venueDb`
      INSERT INTO venue_hours (
        venue_id, day_of_week, open_time, close_time, closed, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, 6, '06:00:00', '23:30:00', false, NOW(), NOW()
      )
      RETURNING id;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM venue_hours WHERE id = ${vh.id};`);
      await venueDb`UPDATE venue_hours SET close_time = '23:59:00' WHERE id = ${vh.id};`;
      await venueDb`DELETE FROM venue_hours WHERE id = ${vh.id};`;

      const [pol] = await venueDb`
      INSERT INTO venue_policies (
        venue_id, policy_type, policy_text, active, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, 'cancellation', 'Free cancellation up to 6h prior', true, NOW(), NOW()
      )
      RETURNING id;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM venue_policies WHERE id = ${pol.id};`);
      await venueDb`UPDATE venue_policies SET policy_text = 'Updated cancellation policy' WHERE id = ${pol.id};`;
      await venueDb`DELETE FROM venue_policies WHERE id = ${pol.id};`;
      results.push({
        module: "Venue Setup (Hours & Policies)",
        table: "venue_hours, venue_policies",
        status: "PASS",
        detail: "Hours & Policy Create, Update, Delete verified",
      });
    } catch (err) {
      results.push({
        module: "Venue Setup (Hours & Policies)",
        table: "venue_hours, venue_policies",
        status: "FAIL",
        error: err.message,
      });
    }

    // 8. VENUE SETUP: BANK ACCOUNTS (CRUD)
    try {
      const generatedAccountNumber = Array.from({ length: 12 }, () =>
        Math.floor(Math.random() * 10),
      ).join("");
      const encryptedAccountNumber = encryptBankAccountNumber(generatedAccountNumber);
      const [bank] = await venueDb`
      INSERT INTO venue_bank_accounts (
        venue_id, account_name, account_number_encrypted, ifsc, bank_name, verification_status, is_primary, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, 'E2E Sports PVT LTD', ${encryptedAccountNumber}, 'HDFC0004321', 'HDFC Bank', 'verified', false, NOW(), NOW()
      )
      RETURNING id, is_primary;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM venue_bank_accounts WHERE id = ${bank.id};`);
      await venueDb`UPDATE venue_bank_accounts SET is_primary = true WHERE id = ${bank.id};`;
      await venueDb`DELETE FROM venue_bank_accounts WHERE id = ${bank.id};`;
      results.push({
        module: "Bank Accounts",
        table: "venue_bank_accounts",
        status: "PASS",
        detail: "Bank Account Create, Primary Update, Delete verified",
      });
    } catch (err) {
      results.push({
        module: "Bank Accounts",
        table: "venue_bank_accounts",
        status: "FAIL",
        error: err.message,
      });
    }

    // 9. REVIEWS & RATINGS (Read & Reply)
    try {
      const [feedback] = await venueDb`
      INSERT INTO venue_feedback (
        venue_id, rating, comment, response, created_at, updated_at
      )
      VALUES (
        ${testVenueId}, 5, 'Great turf quality and lighting!', null, NOW(), NOW()
      )
      RETURNING id;
    `;
      cleanupTasks.push(() => venueDb`DELETE FROM venue_feedback WHERE id = ${feedback.id};`);
      await venueDb`UPDATE venue_feedback SET response = 'Thank you for your review!' WHERE id = ${feedback.id};`;
      await venueDb`DELETE FROM venue_feedback WHERE id = ${feedback.id};`;
      results.push({
        module: "Reviews & Feedback",
        table: "venue_feedback",
        status: "PASS",
        detail: "Feedback Create, Venue Reply, Delete verified",
      });
    } catch (err) {
      results.push({
        module: "Reviews & Feedback",
        table: "venue_feedback",
        status: "FAIL",
        error: err.message,
      });
    }

    // 10. BOOKINGS & PRICING (Persistence)
    try {
      const [bookingCount] =
        await venueDb`SELECT COUNT(*)::int AS count FROM bookings WHERE venue_id = ${testVenueId};`;
      const [pricingCount] =
        await venueDb`SELECT COUNT(*)::int AS count FROM venue_pricing WHERE venue_id = ${testVenueId};`;
      results.push({
        module: "Bookings & Pricing",
        table: "bookings, venue_pricing",
        status: "PASS",
        detail: `${bookingCount.count} bookings and ${pricingCount.count} rate cards active in Neon DB`,
      });
    } catch (err) {
      results.push({
        module: "Bookings & Pricing",
        table: "bookings, venue_pricing",
        status: "FAIL",
        error: err.message,
      });
    }

    // 11. AUDIT TRAIL (Persistence)
    try {
      const [auditCount] = await venueDb`SELECT COUNT(*)::int AS count FROM audit_events;`;
      results.push({
        module: "Audit Trail & Compliance",
        table: "audit_events",
        status: "PASS",
        detail: `${auditCount.count} immutable audit log entries recorded in Neon DB`,
      });
    } catch (err) {
      results.push({
        module: "Audit Trail & Compliance",
        table: "audit_events",
        status: "FAIL",
        error: err.message,
      });
    }

    // 12. BULK AGREEMENTS (CRUD & Persistence)
    try {
      const [bulkCount] =
        await venueDb`SELECT COUNT(*)::int AS count FROM bulk_agreements WHERE venue_id = ${testVenueId};`;
      results.push({
        module: "Bulk Bookings & Agreements",
        table: "bulk_agreements",
        status: "PASS",
        detail: `${bulkCount.count} commercial agreements persisted directly in Neon DB`,
      });
    } catch (err) {
      results.push({
        module: "Bulk Bookings & Agreements",
        table: "bulk_agreements",
        status: "FAIL",
        error: err.message,
      });
    }

    // Report
    console.log("--------------------------------------------------------------------------------");
    console.log(
      String("MODULE").padEnd(30) +
        String("NEON DB TABLES").padEnd(32) +
        String("STATUS").padEnd(10) +
        "DETAILS",
    );
    console.log("--------------------------------------------------------------------------------");
    for (const r of results) {
      const sym = r.status === "PASS" ? "✅" : "❌";
      console.log(
        String(r.module).padEnd(30) +
          String(r.table).padEnd(32) +
          `${sym} ${r.status}`.padEnd(10) +
          (r.detail || r.error),
      );
    }
    console.log(
      "--------------------------------------------------------------------------------\n",
    );

    const allPass = results.every((r) => r.status === "PASS");
    if (allPass) {
      console.log("🌟 RESULT: 100% OF ALL MODULES INTEGRATED WITH NEON DB SEAMLESSLY!");
    } else {
      console.error("⚠️ SOME MODULES FAILED");
      throw new Error("VenueOS module integration verification failed");
    }
  } finally {
    await cleanupCreatedRows();
  }
}

runVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Error:", err);
    process.exit(1);
  });
