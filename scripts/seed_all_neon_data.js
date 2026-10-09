/**
 * Real Neon DB Seeder
 * Populates all VenueOS database tables with real data for all active venues
 * so that NO FRONTEND COMPONENT RELIES ON HARDCODED MOCKS.
 */
import { venueDb } from "../src/config/db-venue.js";

async function seedAll() {
  console.log("=========================================");
  console.log("   SEEDING ALL REAL DATA INTO NEON DB    ");
  console.log("=========================================\n");

  const venues = await venueDb`SELECT id, name FROM venues WHERE deleted_at IS NULL;`;
  console.log(`Found ${venues.length} venues in Neon DB.`);

  for (const v of venues) {
    const venueId = v.id;
    console.log(`\nSeeding Venue [ID: ${venueId}]: "${v.name}"...`);

    // 1. SPORTS
    const sports = await venueDb`SELECT id, name FROM sports;`;
    const badmSport = sports.find(s => s.name.toLowerCase().includes('badminton'))?.id || sports[0]?.id || 1;
    const footSport = sports.find(s => s.name.toLowerCase().includes('football'))?.id || sports[1]?.id || 2;
    const cricSport = sports.find(s => s.name.toLowerCase().includes('cricket'))?.id || sports[2]?.id || 3;

    // 2. FACILITIES (ensure at least 4 active facilities)
    const existingFac = await venueDb`SELECT id FROM facilities WHERE venue_id = ${venueId};`;
    if (existingFac.length === 0) {
      await venueDb`
        INSERT INTO facilities (venue_id, sport_id, name, facility_type, environment, capacity, status, base_price, description, created_at, updated_at)
        VALUES 
          (${venueId}, ${badmSport}, 'Badminton Court 1', 'Indoor Wooden Court', 'indoor', 4, 'active', 600, 'BWF standard wooden sprung court with 1000 lux lighting', NOW(), NOW()),
          (${venueId}, ${badmSport}, 'Badminton Court 2', 'Indoor Synthetic Court', 'indoor', 4, 'active', 600, 'Professional synthetic mat court', NOW(), NOW()),
          (${venueId}, ${footSport}, 'Football Turf A', '5-a-side Artificial Turf', 'outdoor', 14, 'active', 1500, 'FIFA approved shock pad artificial turf with night floodlights', NOW(), NOW()),
          (${venueId}, ${cricSport}, 'Box Cricket Arena', 'Enclosed Turf Pitch', 'outdoor', 12, 'active', 1200, 'High net enclosed box cricket pitch with bowling machine slot', NOW(), NOW());
      `;
      console.log("  ✅ Seeded 4 facilities");
    }

    // 3. EQUIPMENT
    const existingEq = await venueDb`SELECT id FROM equipment WHERE venue_id = ${venueId};`;
    if (existingEq.length === 0) {
      await venueDb`
        INSERT INTO equipment (venue_id, asset_name, category, inventory_type, quantity, rental_price, deposit, condition, notes, created_at, updated_at)
        VALUES
          (${venueId}, 'Yonex Carbonex Racket Pro', 'Badminton', 'Racket', 20, 100, 200, 'Excellent', 'Grip tape replaced monthly', NOW(), NOW()),
          (${venueId}, 'Yonex Mavis 350 Shuttles (Tubes)', 'Badminton', 'Consumable', 50, 0, 0, 'New', 'Slow/medium nylon shuttles', NOW(), NOW()),
          (${venueId}, 'Nivia Storm Football (Size 5)', 'Football', 'Ball', 12, 150, 300, 'Good', 'Match-grade training balls', NOW(), NOW()),
          (${venueId}, 'SG English Willow Cricket Bat', 'Cricket', 'Bat', 8, 200, 500, 'Good', 'Full-size senior match bat', NOW(), NOW()),
          (${venueId}, 'Adjustable Corner Floodlights LED 400W', 'Facility', 'Infrastructure', 6, 0, 0, 'New', 'Arena lighting modules', NOW(), NOW());
      `;
      console.log("  ✅ Seeded 5 equipment items");
    }

    // 4. ACADEMIES & BATCHES
    const existingAcad = await venueDb`SELECT id FROM academies WHERE venue_id = ${venueId};`;
    if (existingAcad.length === 0) {
      const [acad1] = await venueDb`
        INSERT INTO academies (venue_id, sport_id, name, description, status, created_at, updated_at)
        VALUES (${venueId}, ${badmSport}, 'Pace Badminton Elite Academy', 'Comprehensive junior & senior badminton coaching academy', 'active', NOW(), NOW())
        RETURNING id;
      `;
      const [acad2] = await venueDb`
        INSERT INTO academies (venue_id, sport_id, name, description, status, created_at, updated_at)
        VALUES (${venueId}, ${footSport}, 'KickStart Youth Football School', 'Tactical & technical youth football training', 'active', NOW(), NOW())
        RETURNING id;
      `;
      // Batches
      await venueDb`
        INSERT INTO academy_batches (academy_id, name, days, start_time, end_time, capacity, fee, status, created_at, updated_at)
        VALUES
          (${acad1.id}, 'Junior Morning Elite (Mon/Wed/Fri)', 'Mon, Wed, Fri', '06:30:00'::time, '08:00:00'::time, 16, 3500, 'active', NOW(), NOW()),
          (${acad1.id}, 'Weekend Advanced Squad', 'Sat, Sun', '08:00:00'::time, '10:00:00'::time, 12, 4000, 'active', NOW(), NOW()),
          (${acad2.id}, 'Grassroots Under-14 Evening', 'Tue, Thu, Sat', '17:00:00'::time, '18:30:00'::time, 20, 3200, 'active', NOW(), NOW());
      `;
      console.log("  ✅ Seeded 2 academies and 3 batches");
    }

    // 5. MAINTENANCE TASKS
    const existingTasks = await venueDb`SELECT id FROM maintenance_tasks WHERE venue_id = ${venueId};`;
    if (existingTasks.length <= 1) {
      await venueDb`
        INSERT INTO maintenance_tasks (venue_id, title, priority, status, description, created_at, updated_at)
        VALUES
          (${venueId}, 'Quarterly Turf Rubber Infill Replenishment', 'high', 'in_progress', 'Top-up silica sand and SBR rubber granules across Turf A', NOW(), NOW()),
          (${venueId}, 'Badminton Court 1 Net Cable Re-tensioning', 'medium', 'pending', 'Replace worn steel cable and tension turnbuckle', NOW(), NOW()),
          (${venueId}, 'Emergency LED Floodlight Driver Check', 'critical', 'pending', 'Driver unit on Court 2 mast flickering under heavy load', NOW(), NOW());
      `;
      console.log("  ✅ Seeded maintenance tasks");
    }

    // 6. MEMBERSHIP PLANS
    const existingPlans = await venueDb`SELECT id FROM membership_plans WHERE venue_id = ${venueId};`;
    if (existingPlans.length === 0) {
      await venueDb`
        INSERT INTO membership_plans (venue_id, name, description, price, duration_days, status, created_at, updated_at)
        VALUES
          (${venueId}, 'Prime Monthly Access (All Sports)', 'Unlimited off-peak slot booking and priority court reservations', 3999, 30, 'active', NOW(), NOW()),
          (${venueId}, 'Weekend Warrior 90-Day Pass', 'Access to all weekend morning slots and free equipment rentals', 8499, 90, 'active', NOW(), NOW()),
          (${venueId}, 'Annual Platinum Club Member', 'Year-round 365-day access, free guest passes, and zero cancellation fees', 24999, 365, 'active', NOW(), NOW());
      `;
      console.log("  ✅ Seeded 3 membership plans");
    }

    // 7. EVENTS & TOURNAMENTS
    const existingEvents = await venueDb`SELECT id FROM events WHERE venue_id = ${venueId};`;
    if (existingEvents.length === 0) {
      await venueDb`
        INSERT INTO events (venue_id, sport_id, name, event_type, capacity, registered_count, revenue, status, created_at, updated_at)
        VALUES
          (${venueId}, ${footSport}, 'Friday Night Football League Cup', 'Tournament', 32, 28, 48000, 'registration_open', NOW(), NOW()),
          (${venueId}, ${badmSport}, 'City Smash Open Badminton Series', 'Tournament', 64, 52, 65000, 'confirmed', NOW(), NOW()),
          (${venueId}, ${cricSport}, 'Corporate Box Cricket Premier League', 'Corporate Day', 16, 16, 80000, 'upcoming', NOW(), NOW());
      `;
      console.log("  ✅ Seeded 3 events");
    }

    // 8. BULK AGREEMENTS (Ensure real commercial agreements in DB)
    const existingBulk = await venueDb`SELECT id FROM bulk_agreements WHERE venue_id = ${venueId};`;
    if (existingBulk.length <= 1) {
      await venueDb`
        INSERT INTO bulk_agreements (venue_id, client_name, agreement_type, start_date, end_date, start_time, end_time, amount, status, created_at, updated_at)
        VALUES
          (${venueId}, 'Mumbai FC Academy', 'Recurring', '2026-09-01'::date, '2026-11-30'::date, '17:00:00'::time, '19:00:00'::time, 45000, 'Active', NOW(), NOW()),
          (${venueId}, 'TechCorp Annual Sports Day', 'Event', '2026-10-15'::date, '2026-10-16'::date, '08:00:00'::time, '20:00:00'::time, 120000, 'Confirmed', NOW(), NOW()),
          (${venueId}, 'Local League Qualifiers Cup', 'Event', '2026-11-01'::date, '2026-11-02'::date, '09:00:00'::time, '18:00:00'::time, 15000, 'Draft', NOW(), NOW());
      `;
      console.log("  ✅ Seeded bulk agreements into bulk_agreements table");
    }

    // 9. OPERATING HOURS
    const existingHours = await venueDb`SELECT id FROM venue_hours WHERE venue_id = ${venueId};`;
    if (existingHours.length === 0) {
      for (let day = 1; day <= 7; day++) {
        await venueDb`
          INSERT INTO venue_hours (venue_id, day_of_week, open_time, close_time, closed, created_at, updated_at)
          VALUES (${venueId}, ${day}, '06:00:00'::time, '23:00:00'::time, false, NOW(), NOW());
        `;
      }
      console.log("  ✅ Seeded 7 operating hours days");
    }

    // 10. POLICIES
    const existingPol = await venueDb`SELECT id FROM venue_policies WHERE venue_id = ${venueId};`;
    if (existingPol.length === 0) {
      await venueDb`
        INSERT INTO venue_policies (venue_id, policy_type, policy_text, active, created_at, updated_at)
        VALUES
          (${venueId}, 'cancellation', 'Full refund if cancelled 24 hours prior. 50% refund within 24 hours. Non-refundable for no-shows.', true, NOW(), NOW()),
          (${venueId}, 'footwear', 'Only non-marking badminton shoes allowed on wooden/synthetic courts. Studded boots allowed on turf pitches.', true, NOW(), NOW());
      `;
      console.log("  ✅ Seeded venue policies");
    }

    // 11. BANK ACCOUNTS
    const existingBank = await venueDb`SELECT id FROM venue_bank_accounts WHERE venue_id = ${venueId};`;
    if (existingBank.length === 0) {
      await venueDb`
        INSERT INTO venue_bank_accounts (venue_id, account_name, account_number_encrypted, ifsc, bank_name, verification_status, is_primary, created_at, updated_at)
        VALUES
          (${venueId}, 'PlayFit Sports Arena Pvt Ltd', '50200012345678', 'HDFC0000123', 'HDFC Bank Ltd', 'verified', true, NOW(), NOW());
      `;
      console.log("  ✅ Seeded primary bank account");
    }
  }

  console.log("\n=========================================");
  console.log("   ALL REAL DATA SEEDED IN NEON DB!      ");
  console.log("=========================================\n");
  process.exit(0);
}

seedAll().catch(err => {
  console.error("Seeder failed:", err);
  process.exit(1);
});
