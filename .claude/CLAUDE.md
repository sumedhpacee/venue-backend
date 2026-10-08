# PACEE Backend — Claude Rules & Project Standards

## Project Overview

PACEE is a sports venue booking platform. This is the Node.js/Express REST API backend.

- **Production URL:** https://pacee-backend.onrender.com
- **Production Frontend:** https://pacee.in
- **Database:** Neon (serverless PostgreSQL)
- **Auth:** Firebase Admin SDK (Bearer token verification)
- **Runtime:** Node.js with ES Modules (`"type": "module"` — always use `import/export`, never `require`)

---

## File Structure

```
src/
  app.js                  ← Express app: middleware, routes, CORS, health check
  server.js               ← Entry point: loads dotenv, starts HTTP server
  config/
    db.js                 ← Neon SQL client (export: sql)
    firebase-admin.js     ← Firebase Admin init + verifyFirebaseIdToken()
    socket.js             ← Socket.io server init + auth middleware
  middleware/
    auth.middleware.js    ← requireAuth: verifies Bearer token, sets req.userId
  routes/
    auth.routes.js
    profile.routes.js
    venues.routes.js
    bookings.routes.js
    chat.routes.js
  controllers/            ← HTTP layer only: parse req, call service, send res
    auth.controller.js
    profile.controller.js
    venues.controller.js
    bookings.controller.js
    chat.controller.js
  services/               ← Business logic + all SQL queries (no req/res here)
    auth.service.js
    profile.services.js
    venues.service.js
    bookings.service.js
    chat.service.js
  socket/
    chat.handler.js       ← Socket.io event handlers for chat
scripts/
  run-migrations.js       ← Runs all migrations in order
  migrations/
    001_sports.sql
    002_users.sql
    003_profiles.sql
    004_venues.sql
    005_bookings.sql
    006_chat.sql
```

---

## Architecture Rules

### Strict 3-Layer Pattern: Route → Controller → Service

1. **Routes** — only mount controllers and middleware. No logic.
2. **Controllers** — parse `req`, validate input, call service, send `res`. No raw SQL.
3. **Services** — all business logic and SQL queries. No `req`/`res` objects.

**Never put SQL in a controller. Never import `req`/`res` in a service.**

### File Naming Conventions

- Routes: `<feature>.routes.js`
- Controllers: `<feature>.controller.js`
- Services: `<feature>.service.js` (note: current profile file is `profile.services.js` — new files should use singular `.service.js`)
- Config: descriptive name, e.g. `db.js`, `firebase-admin.js`

### One File Per Feature (Service, Controller, Route)

- Every new feature **must** have its own dedicated file for each layer:
  - `src/services/<feature>.service.js`
  - `src/controllers/<feature>.controller.js`
  - `src/routes/<feature>.routes.js`
- Never add functions for a new feature into an existing file of any layer.
- Example: adding "payments" → create all three:
  - `src/services/payments.service.js`
  - `src/controllers/payments.controller.js`
  - `src/routes/payments.routes.js`
- Then mount the new router in `src/app.js` under `/api/v1/payments`.

---

## Swagger / API Documentation

### Required for every route

Every route in every `*.routes.js` file **must** have a `@swagger` JSDoc block directly above it. The block must include at minimum: `summary`, `tags`, `security` (if protected), `parameters` (if any), `requestBody` (if POST/PUT), and `responses` (all expected status codes).

### Setup

- Spec config lives in `src/config/swagger.js` (uses `swagger-jsdoc`). Route files are listed **explicitly** in order — do not use a glob, as that would sort alphabetically. When adding a new feature, append its route file to the `apis` array in the desired display order.
- UI is mounted in `src/app.js` at `/api/docs` via `swagger-ui-express`.
- Raw JSON spec is served at `/api/docs.json`.
- Packages required: `swagger-ui-express`, `swagger-jsdoc`.

### Security convention

- Protected routes (those using `requireAuth`) must include `security: [{ bearerAuth: [] }]` in their Swagger block.
- The `bearerAuth` scheme is defined globally in `src/config/swagger.js`.

### Tag convention

Use one tag per feature file, matching the resource name: `Auth`, `Profile`, `Venues`, `Bookings`. New feature files must introduce their own tag.

### Swagger block template

```js
/**
 * @swagger
 * /api/v1/<resource>[/<path>]:
 *   <method>:
 *     summary: Short description
 *     tags: [TagName]
 *     security:           # omit if public
 *       - bearerAuth: []
 *     parameters:         # omit if none
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:        # omit if GET/DELETE
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [field]
 *             properties:
 *               field:
 *                 type: string
 *     responses:
 *       200:
 *         description: Success description
 *       400:
 *         description: Validation error
 *       401:
 *         description: Missing or invalid token
 *       404:
 *         description: Not found
 *       500:
 *         description: Server error
 */
```

---

## API Conventions

### URL Structure

All API routes must be versioned:

```
/api/v1/<resource>
```

Examples: `/api/v1/auth`, `/api/v1/venues`, `/api/v1/bookings`, `/api/v1/profile`

### HTTP Methods

- `GET` — fetch data (no body mutations)
- `POST` — create a new resource (respond with `201 Created`)
- `PUT` — full or partial update of a resource
- `DELETE` — soft delete or cancel (set `status = 'cancelled'` or similar, never hard delete user data)

### Response Format

Always use consistent JSON shapes:

**Success:**

```js
// Single resource
return res.json({ user: { ... } });
return res.json({ venue: { ... } });
return res.json({ booking: { ... } });

// Collection
return res.json({ venues: [...] });
return res.json({ bookings: [...] });

// Action confirmation
return res.json({ message: "Action description" });
```

**Error:**

```js
return res.status(400).json({ error: "Descriptive error message" });
return res.status(401).json({ error: "..." });
return res.status(404).json({ error: "Resource not found" });
return res.status(409).json({ error: "Conflict description" });
return sendUnexpectedError(res, "Descriptive context", err, "Fallback message");
```

**Never expose raw stack traces or internal error objects to the client — this is why the unexpected/fallback branch uses `sendUnexpectedError` (`src/utils/errorResponse.js`) instead of `err.message`.** It logs full error context server-side and always returns a fixed, caller-supplied message. Known/expected errors (`err.message === "BOOKING_NOT_FOUND"`, an `ERROR_MAP` lookup, etc.) are unaffected — keep handling those with their own specific status/message before falling through to `sendUnexpectedError`.

### Status Codes

| Code | When to use                               |
| ---- | ----------------------------------------- |
| 200  | Successful GET, PUT, DELETE               |
| 201  | Successful POST (resource created)        |
| 400  | Bad request / validation error            |
| 401  | Missing or invalid auth token             |
| 404  | Resource not found                        |
| 409  | Conflict (duplicate, slot already booked) |
| 500  | Unexpected server error                   |

---

## Database Rules

### Neon SQL Client

- Use the `sql` tagged template literal from `src/config/db.js`. Never use string concatenation to build queries.
- All user-supplied values must go through template literal parameters — this is the ORM-level protection against SQL injection.

```js
// ✅ Correct — parameterized
const result = await sql`SELECT * FROM users WHERE id = ${userId}`;

// ❌ Wrong — never do this
const result = await sql(`SELECT * FROM users WHERE id = '${userId}'`);
```

### Naming Conventions

- DB columns: `snake_case` (e.g. `firebase_uid`, `booking_date`, `skill_level`)
- JS/API fields: `camelCase` (e.g. `firebaseUid`, `bookingDate`, `skillLevel`)
- Always map snake_case → camelCase when returning data from services.

### Multi-step DB Operations

- Wrap related inserts/updates in a transaction when atomicity is required (e.g. inserting into two tables).
- For sports updates (`DELETE` + bulk `INSERT`), these must always run together.

### Timestamps

- Always update `updated_at = NOW()` on any `UPDATE` statement.
- Use `NOW() AT TIME ZONE 'Asia/Kolkata'` for business-logic time comparisons (venue pricing windows).

### Schema Reference

- The source of truth for all table schemas is `scripts/migrations/`. Read the relevant migration file whenever you need column names, types, constraints, or relationships.
- Never maintain a separate schema document — the migration files are the schema.

### Database Normalization Rules

- Every table must have a surrogate primary key (`id SERIAL PRIMARY KEY` or `UUID DEFAULT gen_random_uuid()`).
- Store each fact in exactly one place — never duplicate columns across tables (e.g. don't copy `city` into `bookings`; join to `venues` instead).
- Use junction tables for all many-to-many relationships (e.g. `venue_sports`, `user_sports`).
- Never store comma-separated lists or arrays of foreign IDs in a column — normalize into a child table.
- Declare all foreign keys explicitly with `ON DELETE` behavior (`CASCADE` or `RESTRICT`).
- Add `updated_at` to any table that will be mutated after creation; always set it to `NOW()` on every `UPDATE`.
- Avoid nullable columns where a `DEFAULT` value or a separate child table makes more semantic sense.

### Migration Rules

- All schema changes go in `scripts/migrations/` as numbered SQL files: `NNN_<module>.sql`.
- File naming: `001_sports.sql`, `006_chat.sql`, etc. — the number prefix enforces run order and FK dependency order.
- Each file must be idempotent: use `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`.
- **Never modify an existing migration file** after it has been applied to production — add a new numbered file for any alteration.
- When adding a new table: create the next available numbered file and update the table in `scripts/migrations/README.md`.
- Run all migrations at once: `node scripts/run-migrations.js`

---

## Coding Standards

### Language

- Plain JavaScript with ES Modules. **No TypeScript.**
- Use `async/await` everywhere. Never use `.then()/.catch()` chains.
- Use `const` by default; `let` only when reassignment is needed. Never `var`.

### Error Handling (Controllers)

Every controller must wrap its logic in `try/catch`. Handle known/expected errors
(`err.message === "BOOKING_NOT_FOUND"`, an `ERROR_MAP` lookup, etc.) with their own
specific status/message first; the final fallback branch — for anything
unexpected — must go through `sendUnexpectedError` (`src/utils/errorResponse.js`),
never `res.status(500).json({ error: err.message })`. It logs full error context
server-side and always returns a fixed message, so an unexpected error (e.g. a raw
Postgres error) never leaks internal details to the client:

```js
import { sendUnexpectedError } from "../utils/errorResponse.js";

export const myHandler = async (req, res) => {
  try {
    // 1. validate input
    // 2. call service
    // 3. return response
  } catch (err) {
    if (err.message === "SOME_KNOWN_ERROR") {
      return res.status(400).json({ error: "Descriptive error message" });
    }
    return sendUnexpectedError(res, "Descriptive context", err, "Fallback message");
  }
};
```

### Input Validation

- Validate all required fields at the controller level before calling services.
- Return `400` with a clear message for missing or malformed input.
- Validate format with regex where needed (e.g. `YYYY-MM-DD` for dates, `HH:MM` for times).
- Parse numeric IDs with `parseInt(value, 10)` and validate with `Number.isFinite()`.

### Logging

- Use `console.error("Context:", err)` for unexpected errors (goes to Render logs).
- Never log sensitive data: tokens, passwords, private keys, full user PII.
- Informational startup logs (`console.log`) are acceptable in `server.js` only.

### Imports

- Use `.js` extension in all relative imports (required for ESM):
  ```js
  import { sql } from "../config/db.js"; // ✅
  import { sql } from "../config/db"; // ❌
  ```
- Group imports: external packages first, then internal modules.

---

## Security Rules

- **Never read, write, or modify `.env` files.** All secrets come from `process.env` at runtime.
- **Never hardcode** API keys, Firebase credentials, database URLs, or any secret values in source code.
- **Never log** Firebase tokens, `DATABASE_URL`, or any credential, even partially.
- Always validate input before using it in a query or business operation.
- Keep Firebase Admin initialization in `src/config/firebase-admin.js` only — never re-initialize it elsewhere.
- CORS origins are locked to known domains in `src/app.js`. Do not add wildcard `*` origins.

---

## Git Rules

- Never commit directly to `main`. Always create a feature branch.
- Branch naming: `features/<description>` or `fix/<description>`
- Write clear, imperative commit messages: `feat: add venue search by sport`, `fix: guard null userId in profile fetch`
- Never stage or commit `.env`, `.env.*`, `testing_folder/`, or `node_modules/`.
- These are already in `.gitignore` — do not remove them from it.

---

## What NOT to Do

- ❌ Do not put SQL queries inside controllers.
- ❌ Do not pass `req` or `res` objects into service functions.
- ❌ Do not use `require()` — this project uses ES Modules only.
- ❌ Do not skip `requireAuth` on routes that mutate user data.
- ❌ Do not accept raw `userId` from request body on protected routes — use `req.userId` from the middleware.
- ❌ Do not create debug/test files at the project root (e.g. `check_schema.js`) — use a `scripts/` folder or remove after use.
- ❌ Do not add new environment variables without documenting them in `README.md`.
- ❌ Do not hard-delete booking or user records — use soft delete / status fields.
- ❌ Do not add a new route without a `@swagger` JSDoc block — every route must be documented.

---

## Environment Variables Required

| Variable                | Description                              |
| ----------------------- | ---------------------------------------- |
| `DATABASE_URL`          | Neon PostgreSQL connection string        |
| `FIREBASE_PROJECT_ID`   | Firebase project ID                      |
| `FIREBASE_CLIENT_EMAIL` | Firebase service account email           |
| `FIREBASE_PRIVATE_KEY`  | Firebase private key (with `\n` escaped) |
| `PORT`                  | Server port (defaults to 5000)           |

---

## Running the Project

```bash
# Development (with hot reload)
npm run dev

# Production
npm start
```

---

## Current Domain Model

The live schema is defined in `scripts/migrations/`. Read those files for exact column names, types, constraints, and indexes.

| Migration          | Module   | Tables                                                           |
| ------------------ | -------- | ---------------------------------------------------------------- |
| `001_sports.sql`   | Sports   | `sports`                                                         |
| `002_users.sql`    | Auth     | `users`                                                          |
| `003_profiles.sql` | Profiles | `profiles`, `user_sports`, `onboarding_progress`, `subscription` |
| `004_venues.sql`   | Venues   | `venues`, `venue_sports`, `venue_pricing`, `venue_feedback`      |
| `005_bookings.sql` | Bookings | `bookings`                                                       |
| `006_chat.sql`     | Chat     | `conversations`, `conversation_participants`, `messages`         |
