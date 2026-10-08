/**
 * ============================================================
 * PACEE-Venue — Reports Controller
 * ============================================================
 *
 * Handles HTTP requests for the venue analytics & reports page.
 *
 * Routes handled (all prefixed with /api/v1/venue-dashboard/reports):
 *   GET /revenue?from=YYYY-MM-DD&to=YYYY-MM-DD  → getRevenue
 *   GET /sports?from=YYYY-MM-DD&to=YYYY-MM-DD   → getSports
 *   GET /peak-hours?from=YYYY-MM-DD&to=YYYY-MM-DD → getPeakHours
 *   GET /monthly?months=N                         → getMonthly
 *   GET /summary?from=YYYY-MM-DD&to=YYYY-MM-DD    → getSummary
 * ============================================================
 */

import {
  getRevenueReport,
  getSportPopularity,
  getPeakHours,
  getMonthlySummary,
  getReportSummary,
}                          from "../services/venue-reports.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

// ─────────────────────────────────────────────────────────────
// Helper: parseDateRange — validates and returns { from, to }
// ─────────────────────────────────────────────────────────────
const parseDateRange = (query) => {
  const { from, to } = query;
  if (!from || !to) return { error: "from and to dates are required (YYYY-MM-DD)" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { error: "from and to must be YYYY-MM-DD" };
  }
  if (from > to) return { error: "from must be before or equal to to" };
  return { from, to };
};

// ─────────────────────────────────────────────────────────────
// GET /reports/revenue
// ─────────────────────────────────────────────────────────────
/**
 * Daily revenue breakdown for a date range.
 * Response: { data: [{ date, revenue, bookings }] }
 */
export const getRevenue = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { from, to, error } = parseDateRange(req.query);
    if (error) return res.status(400).json({ error });
    const data = await getRevenueReport(access.venueId, from, to);
    return res.json({ data });
  } catch (err) {
    console.error("Revenue report error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch revenue report" });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /reports/sports
// ─────────────────────────────────────────────────────────────
/**
 * Sport popularity (bookings + revenue per sport).
 * Response: { data: [{ sport, bookings, revenue }] }
 */
export const getSports = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { from, to, error } = parseDateRange(req.query);
    if (error) return res.status(400).json({ error });
    const data = await getSportPopularity(access.venueId, from, to);
    return res.json({ data });
  } catch (err) {
    console.error("Sports report error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch sports report" });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /reports/peak-hours
// ─────────────────────────────────────────────────────────────
/**
 * Booking counts grouped by hour of day.
 * Response: { data: [{ hour, bookings }] }
 */
export const getPeakHoursController = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { from, to, error } = parseDateRange(req.query);
    if (error) return res.status(400).json({ error });
    const data = await getPeakHours(access.venueId, from, to);
    return res.json({ data });
  } catch (err) {
    console.error("Peak hours report error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch peak hours" });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /reports/monthly?months=N
// ─────────────────────────────────────────────────────────────
/**
 * Month-over-month summary for the last N months.
 *
 * Query params:
 *   months - number of months to include (default 6, max 24)
 *
 * Response: { data: [{ month, revenue, bookings }] }
 */
export const getMonthly = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const months = Math.min(parseInt(req.query.months ?? 6, 10), 24);
    if (!Number.isFinite(months) || months < 1) {
      return res.status(400).json({ error: "months must be a number between 1 and 24" });
    }
    const data = await getMonthlySummary(access.venueId, months);
    return res.json({ data });
  } catch (err) {
    console.error("Monthly report error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch monthly report" });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /reports/summary
// ─────────────────────────────────────────────────────────────
/**
 * Aggregated metrics for the reports dashboard.
 * Response: { summary: { ... } }
 */
export const getSummary = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { from, to, error } = parseDateRange(req.query);
    if (error) return res.status(400).json({ error });
    const summary = await getReportSummary(access.venueId, from, to);
    return res.json({ summary });
  } catch (err) {
    console.error("Report summary error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch report summary" });
  }
};
