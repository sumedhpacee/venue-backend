# PACEE Backend Engine

> The core API, real-time messaging, and database persistence layer powering **PACEE** and **VenueOS**.

---

## Overview

PACEE Backend is an Express 5 and Node.js microservice architecture providing RESTful endpoints, WebSocket channels, and database persistence for both:
1. **VenueOS Operations (`/api/v1/venue-dashboard`)**: Multi-tenant venue administration, court/turf slot reservations, dynamic pricing, invoices, customer directories, staff RBAC permissions, and facility management.
2. **Player & Community Network (`/api/v1`)**: Sports discovery, open match hosting, player matchmaking, competitive skill ratings, and direct/group messaging.

---

## Tech Stack

| Component | Technology |
|---|---|
| **Runtime** | Node.js (>= 20.19.0, ES Modules) |
| **Framework** | Express 5 |
| **Database** | Serverless PostgreSQL via `@neondatabase/serverless` & `pg` |
| **Authentication** | Firebase Admin SDK (JWT verification & user claims) |
| **Realtime** | Socket.io (chat, match events) |
| **Payment Gateway** | Razorpay |
| **Media Storage** | Cloudinary |
| **Security & Headers**| Helmet, CORS, Express Rate Limit |

---

## Architecture & Directory Structure

```
PACEE-backend/
├── src/
│   ├── config/              # Neon DB connections, DB safety guards, Firebase Admin
│   ├── middleware/          # Firebase Auth, Venue RBAC, error handling, rate limiting
│   ├── pacee-venue/         # VenueOS modular architecture
│   │   ├── controllers/     # 29+ Venue controllers (Bookings, Invoices, Staff, Facilities...)
│   │   ├── routes/          # Mounted under /api/v1/venue-dashboard
│   │   └── services/        # Business logic with parameterized SQL queries
│   ├── routes/              # Player-facing REST routes (matches, chat, discover, sports...)
│   ├── services/            # Player & community business logic
│   ├── socket/              # Socket.io handlers for chat and live matches
│   ├── utils/               # E.164 phone normalizers, currency converters, presenters
│   └── server.js            # Main HTTP + Socket.io server bootstrap
├── scripts/                 # Seed scripts, database migration & validation utilities
└── test/                    # Unit, regression, and safety test suites
```

---

## Security & Access Control

- **Firebase Token Verification**: Every authenticated request passes through `venue-auth.middleware.js` to ensure valid session tokens.
- **Role-Based Access Control (RBAC)**: `venue-rbac.middleware.js` ensures venue staff accounts only execute operations permitted by their role and custom overrides.
- **Tenant Isolation**: Requests require dynamic `x-venue-id` headers, verified against actor ownership and permissions before any SQL query execution.

---

## Getting Started

### 1. Install Dependencies
```bash
npm install
# or
pnpm install
```

### 2. Environment Variables
Ensure `.env` contains valid credentials:
- `PORT` (default: 5000)
- `NEW_VENUE_DB_URL` (Neon PostgreSQL connection string)
- `DATABASE_URL` (Main PACEE application database)
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`

### 3. Run Locally
```bash
npm run dev
```

### 4. Run Tests & Validation
```bash
npm test
npm run lint
```

---

## CI & Deployment

- **GitHub Repository**: [divanshugokharupacee/pacee_test](https://github.com/divanshugokharupacee/pacee_test)
- **CI / GitHub Actions**: [pacee_test Actions](https://github.com/divanshugokharupacee/pacee_test/actions)
