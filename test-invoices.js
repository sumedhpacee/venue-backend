import { assertVenueIntegrationSafety } from "./src/config/venue-integration-safety.js";

async function run() {
  assertVenueIntegrationSafety(process.env, {
    operation: "VenueOS invoice integration verification",
    requireFirebase: false,
    requireApi: false,
  });
  const { createInvoice, listInvoices } = await import(
    "./src/pacee-venue/services/venue-invoices.service.js"
  );
  const venueId = 17; // active venue
  console.log("Testing invoice creation for venue", venueId);

  const newInv = await createInvoice(venueId, {
    customerName: "Rohan Test Guest",
    customerPhone: "9876543210",
    invoiceType: "B2C Invoice",
    amount: 2500,
    gstAmount: 382.5,
    description: "Turf Booking 2 hours",
    lines: [
      { description: "Evening Slot", quantity: 2, rate: 1250 }
    ]
  });

  console.log("Created invoice successfully:", newInv);

  const invoices = await listInvoices(venueId, { limit: 5 });
  console.log(`Total invoices listed: ${invoices.length}`);
  console.log("Latest invoice:", invoices[0]);

  process.exit(0);
}

run().catch((e) => {
  console.error("Test failed:", e);
  process.exit(1);
});
