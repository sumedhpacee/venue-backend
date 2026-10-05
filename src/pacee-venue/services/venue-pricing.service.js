/**
 * ============================================================
 * PACEE-Venue — Pricing Service
 * ============================================================
 *
 * DB queries for managing pricing slots on a venue.
 *
 * Responsibilities:
 *  - List existing pricing slots for a venue
 *  - Create a new pricing slot
 *  - Update an existing pricing slot
 *  - Delete a pricing slot
 *
 * Schema reference:
 *   venue_pricing (id, venue_id, start_time, end_time, price, created_at)
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// getVenuePricing
// ─────────────────────────────────────────────────────────────
/**
 * Returns all pricing slots for a venue, ordered by start_time.
 *
 * @param {number} venueId
 * @returns {Promise<object[]>}
 */
export const getVenuePricing = async (venueId) => {
  const rows = await venueDb`
    SELECT id, start_time, end_time, price
    FROM   venue_pricing
    WHERE  venue_id = ${venueId}
    ORDER  BY start_time ASC;
  `;

  return rows.map((r) => ({
    id:        r.id,
    startTime: r.start_time,
    endTime:   r.end_time,
    price:     Number(r.price),
  }));
};

// ─────────────────────────────────────────────────────────────
// createPricingSlot
// ─────────────────────────────────────────────────────────────
/**
 * Inserts a new pricing slot.
 * Returns the created row.
 *
 * @param {number} venueId
 * @param {{ startTime: string, endTime: string, price: number }} data
 * @returns {Promise<object>}
 */
export const createPricingSlot = async (venueId, { startTime, endTime, price }) => {
  const rows = await venueDb`
    INSERT INTO venue_pricing (venue_id, start_time, end_time, price)
    VALUES (
      ${venueId},
      ${startTime}::time,
      ${endTime}::time,
      ${price}
    )
    RETURNING id, start_time, end_time, price;
  `;

  const r = rows[0];
  return {
    id:        r.id,
    startTime: r.start_time,
    endTime:   r.end_time,
    price:     Number(r.price),
  };
};

// ─────────────────────────────────────────────────────────────
// updatePricingSlot
// ─────────────────────────────────────────────────────────────
/**
 * Updates an existing pricing slot (scoped to the venue for safety).
 *
 * @param {number} slotId
 * @param {number} venueId
 * @param {{ startTime?: string, endTime?: string, price?: number }} data
 * @returns {Promise<object|null>} Updated slot or null if not found
 */
export const updatePricingSlot = async (slotId, venueId, { startTime, endTime, price }) => {
  const rows = await venueDb`
    UPDATE venue_pricing
    SET
      start_time = COALESCE(${startTime ?? null}::time, start_time),
      end_time   = COALESCE(${endTime ?? null}::time,   end_time),
      price      = COALESCE(${price ?? null},            price)
    WHERE id       = ${slotId}
      AND venue_id = ${venueId}
    RETURNING id, start_time, end_time, price;
  `;

  if (!rows[0]) return null;

  const r = rows[0];
  return {
    id:        r.id,
    startTime: r.start_time,
    endTime:   r.end_time,
    price:     Number(r.price),
  };
};

// ─────────────────────────────────────────────────────────────
// deletePricingSlot
// ─────────────────────────────────────────────────────────────
/**
 * Deletes a pricing slot (scoped to the venue for safety).
 *
 * @param {number} slotId
 * @param {number} venueId
 * @returns {Promise<boolean>} true if deleted, false if not found
 */
export const deletePricingSlot = async (slotId, venueId) => {
  const rows = await venueDb`
    DELETE FROM venue_pricing
    WHERE id       = ${slotId}
      AND venue_id = ${venueId}
    RETURNING id;
  `;
  return rows.length > 0;
};
