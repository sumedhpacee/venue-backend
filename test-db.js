import { venueDb } from "./src/config/db-venue.js";

async function showOperateData() {
  console.log("==========================================================");
  console.log("        VENUEOS OPERATE SECTION — NEON DB INSPECTOR       ");
  console.log("==========================================================\n");

  try {
    // 1. Facilities
    const facilities = await venueDb`
      SELECT id, name, sport_id, status, created_at 
      FROM facilities 
      ORDER BY updated_at DESC NULLS LAST, created_at DESC 
      LIMIT 5
    `;
    console.log("🏟️  LATEST FACILITIES (`facilities`):");
    console.table(facilities.map(f => ({
      ID: String(f.id).slice(0, 8) + "...",
      Name: f.name,
      Sport: f.sport_id,
      Status: f.status,
      Created: f.created_at ? new Date(f.created_at).toLocaleString() : "-"
    })));

    // 2. Bookings
    const bookings = await venueDb`
      SELECT b.id, b.venue_id, b.booking_date, b.start_time, b.end_time, b.price, b.status, b.payment_status,
             bd.player_count, bd.internal_notes
      FROM bookings b
      LEFT JOIN booking_details bd ON bd.booking_id = b.id
      ORDER BY b.created_at DESC 
      LIMIT 5
    `;
    console.log("\n📅 LATEST BOOKINGS (`bookings` + `booking_details`):");
    console.table(bookings.map(b => ({
      ID: String(b.id).slice(0, 8) + "...",
      Date: b.booking_date,
      Time: `${b.start_time}-${b.end_time}`,
      Price: `₹${b.price}`,
      Status: b.status,
      Payment: b.payment_status,
      Notes: b.internal_notes || "-"
    })));

    // 3. Bulk Agreements
    const bulk = await venueDb`
      SELECT id, client_name, agreement_type, start_date, end_date, amount, status 
      FROM bulk_agreements 
      ORDER BY created_at DESC 
      LIMIT 5
    `;
    console.log("\n📑 LATEST BULK AGREEMENTS (`bulk_agreements`):");
    console.table(bulk.map(a => ({
      ID: String(a.id).slice(0, 8) + "...",
      Client: a.client_name,
      Type: a.agreement_type,
      Dates: `${a.start_date || ""} to ${a.end_date || ""}`,
      Amount: `₹${a.amount}`,
      Status: a.status
    })));

    // 4. Open Matches (Events)
    const matches = await venueDb`
      SELECT id, name, event_type, capacity, status, created_at 
      FROM events 
      ORDER BY created_at DESC 
      LIMIT 5
    `;
    console.log("\n⚽ LATEST OPEN MATCHES (`events`):");
    console.table(matches.map(m => ({
      ID: String(m.id).slice(0, 8) + "...",
      Title: m.name,
      Type: m.event_type,
      Capacity: m.capacity,
      Status: m.status
    })));

    // 5. Allocations
    const allocations = await venueDb`
      SELECT id, facility_id, kind, starts_at, ends_at, status 
      FROM facility_allocations 
      ORDER BY created_at DESC 
      LIMIT 5
    `;
    console.log("\n🔒 LATEST COURT ALLOCATIONS (`facility_allocations`):");
    console.table(allocations.map(al => ({
      ID: String(al.id).slice(0, 8) + "...",
      Kind: al.kind,
      Slot: `${new Date(al.starts_at).toLocaleTimeString()} - ${new Date(al.ends_at).toLocaleTimeString()}`,
      Status: al.status
    })));

    // 6. Audit Trail Logs
    const auditLogs = await venueDb`
      SELECT id, action, target_type, target_id, metadata, created_at 
      FROM audit_events 
      ORDER BY created_at DESC 
      LIMIT 10
    `;
    console.log("\n📜 LATEST IMMUTABLE AUDIT LOGS (`audit_events`):");
    console.table(auditLogs.map(a => ({
      ID: String(a.id).slice(0, 8) + "...",
      Action: a.action,
      Target: `${a.target_type || "N/A"} #${a.target_id ? String(a.target_id).slice(0, 6) : "N/A"}`,
      Metadata: a.metadata ? JSON.stringify(a.metadata) : "-",
      Time: new Date(a.created_at).toLocaleTimeString()
    })));

  } catch (err) {
    console.error("Inspector Error:", err.message);
  }

  process.exit(0);
}

showOperateData();
