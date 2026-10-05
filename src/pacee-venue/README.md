# PACEE-Venue Backend Module

This folder contains **all backend code exclusive to the PACEE-Venue dashboard** (the venue owner / organisation-facing web app).

It is intentionally isolated from the main PACEE API so that:
- Changes to venue-dashboard logic never risk breaking the consumer app.
- Each domain can be reviewed, tested, and deployed independently.
- Ownership is clear: if it lives here, it belongs to the venue dashboard.

---

## Folder Structure

`
src/pacee-venue/
├── index.js                         <- module entry point (mounted in app.js)
├── routes/                          <- Express routers
│   ├── venue-dashboard.routes.js
│   ├── venue-bookings.routes.js
│   ├── venue-pricing.routes.js
│   ├── venue-calendar.routes.js
│   ├── venue-staff.routes.js
│   ├── venue-customers.routes.js
│   ├── venue-reviews.routes.js
│   └── venue-reports.routes.js
├── controllers/                     <- Request handlers (HTTP in/out)
│   └── ...
└── services/                        <- Business logic + DB queries
    └── ...
`

---

## API Base Path

All routes are mounted at:   /api/v1/venue-dashboard/...

| Sub-path              | Description                        |
|-----------------------|------------------------------------|
| /overview             | Dashboard overview stats           |
| /venue                | Venue profile (GET + PUT)          |
| /bookings             | Booking management                 |
| /pricing              | Pricing slot CRUD                  |
| /calendar/slots       | Hourly slot view for a day         |
| /calendar/month       | Monthly occupancy heat-map         |
| /staff                | Staff member management            |
| /customers            | Customer list + booking history    |
| /reviews              | Review list + owner replies        |
| /reports/revenue      | Daily revenue breakdown            |
| /reports/sports       | Sport popularity                   |
| /reports/peak-hours   | Peak hour distribution             |
| /reports/monthly      | Month-over-month summary           |

---

## Authentication

Every route uses the shared `requireAuth` middleware from
`src/middleware/auth.middleware.js`. All requests must include a valid Firebase
Bearer token. Ownership is implicitly scoped — each controller resolves the venue
owned by the authenticated user.

---

## Database

Uses the shared Neon DB connection from `src/config/db.js`.
Database schema setup is handled separately (do not add schema changes here).

---

## Adding a New Feature

1. Add the SQL query in `services/`
2. Add the request handler in `controllers/`
3. Register the route in `routes/`
4. Mount the router in `index.js`
