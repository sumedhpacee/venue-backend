# PACEE-Venue Backend & Database Handover

This document summarizes the recent work done to set up the dedicated backend and database for the **PACEE-Venue dashboard** (the organisation-facing app), isolating it from the main PACEE consumer app.

---

## 1. Environment Variables (`.env`)

We are now using **two separate Neon databases**. The main app continues to use `DATABASE_URL`, while the new venue dashboard uses `VENUE_DATABASE_URL`. This ensures schema migrations or heavy loads on the dashboard don't impact the consumer app.

Add the following to your local `.env` file:

```env
PORT=5001

# ── Main App Database (PACEE consumer app) ───────────────────
# Serves: auth, profiles, venues (search), bookings (consumer)
# Use your Neon connection string from the dashboard — never commit real passwords.
DATABASE_URL="postgresql://USER:PASSWORD@HOST/neondb?sslmode=require"

# ── Venue Dashboard Database (PACEE-Venue) ───────────────────
# Serves: all routes under /api/v1/venue-dashboard/
# Prefer NEW_VENUE_DB_URL in current VenueOS env; keep credentials out of git.
NEW_VENUE_DB_URL="postgresql://USER:PASSWORD@HOST/neondb?sslmode=require"

# Firebase Admin (service account — local/hosting env only, never commit the private key)
FIREBASE_PROJECT_ID="your-firebase-project-id"
FIREBASE_CLIENT_EMAIL="firebase-adminsdk@your-firebase-project-id.iam.gserviceaccount.com"
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

---

## 2. Backend Logic & Structure

To prevent disturbing the existing consumer backend code, **all venue dashboard code is completely isolated** inside the `src/pacee-venue/` directory.

### Directory Structure:
```
src/pacee-venue/
├── index.js                         <- Module entry point (mounted in app.js)
├── routes/                          <- Express routers
├── controllers/                     <- Request handlers (HTTP in/out)
└── services/                        <- Business logic + DB queries
```

### Key Architectural Rules:
1. **Isolated Routing:** The entire module is mounted in `src/app.js` under a single prefix: `/api/v1/venue-dashboard`.
2. **Isolated Database Client:** Queries in `src/pacee-venue/services/` import `venueDb` from `src/config/db-venue.js` instead of the standard `sql` client. This automatically routes traffic to the `VENUE_DATABASE_URL`.
3. **Shared Authentication:** We reuse the existing Firebase `requireAuth` middleware. Every route requires a valid Firebase Bearer token.
4. **Implicit Ownership:** Every controller automatically resolves the `venueId` by checking which venue the authenticated user owns (`owner_id = req.userId`). This prevents a venue owner from modifying another venue's data.

### API Endpoints Built:
- **`/overview`**: Dashboard stats (today's revenue, weekly/monthly aggregates).
- **`/venue`**: Get/Update venue profile details.
- **`/bookings`**: List, view, and cancel bookings (from the owner's perspective).
- **`/pricing`**: Manage hourly pricing slots.
- **`/calendar/slots` & `/calendar/month`**: Calendar availability and occupancy heat-maps.
- **`/staff`**: Manage venue staff members (new feature).
- **`/customers`**: View customers who have booked the venue and their history.
- **`/reviews`**: View reviews and submit owner responses.
- **`/reports/...`**: Charts for revenue, peak hours, sport popularity, and month-over-month.

---

## 3. Database Schema

Because we are using a fresh database (`VENUE_DATABASE_URL`) for the dashboard, it is currently empty. 

I have generated two files to help you set it up:
1. **`DATABASE_SCHEMA.md`**: A markdown reference of all the tables, columns, and types required by the venue dashboard.
2. **`venue_schema.sql`**: A raw SQL script containing all the `CREATE TABLE` statements.

### Next Steps for You (Database Initialization):
Before testing the frontend against these new endpoints, you must execute `venue_schema.sql` against the new Neon database (`VENUE_DATABASE_URL`). 

You can do this via:
1. Connecting to the new Neon DB using a GUI tool like DBeaver, pgAdmin, or TablePlus.
2. Pasting the contents of `venue_schema.sql` into the SQL editor and running it.
3. Once the tables are created, you can start integrating the frontend endpoints!

---

## 4. Git Status
All these changes have been committed and pushed to the backend repository on the **`dev-divanshu`** branch. Pull this branch to see the isolated code structure.
