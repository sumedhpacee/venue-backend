# PACEE — Database Schema Reference

> **Schema:** `public` (default)
> **DB:** Neon (serverless PostgreSQL)

---

## Normalization Rules

Follow these rules on every schema change to avoid conflicts and redundancy:

- Every table must have a surrogate primary key (`id SERIAL PRIMARY KEY` or `UUID DEFAULT gen_random_uuid()`).
- Store each fact in exactly one place — never duplicate columns across tables (e.g. don't copy `city` into `bookings`; join to `venues` instead).
- Use junction/join tables for all many-to-many relationships (e.g. `venue_sports`, `user_sports`).
- Never store comma-separated lists or arrays of foreign IDs in a column — normalize into a child table.
- Declare all foreign keys explicitly with `ON DELETE` behavior (`CASCADE` or `RESTRICT`).
- Add `updated_at` to any table that will be mutated after creation; always set it to `NOW()` on every `UPDATE`.
- Avoid nullable columns where a `DEFAULT` value or a separate child table makes more semantic sense.

> **Whenever you add or change a table, column, index, or constraint — update this file immediately.**

---

## Table of Contents

- [users](#users)
- [profiles](#profiles)
- [sports](#sports)
- [user\_sports](#user_sports)
- [onboarding\_progress](#onboarding_progress)
- [subscription](#subscription)
- [venues](#venues)
- [venue\_sports](#venue_sports)
- [venue\_pricing](#venue_pricing)
- [venue\_feedback](#venue_feedback)
- [bookings](#bookings)
---

## users

Primary user record. Keyed by `firebase_uid`. Created on first Firebase sign-in via `/api/v1/auth/sync`.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `id` | uuid | NOT NULL | `gen_random_uuid()` | PK |
| `firebase_uid` | text | NOT NULL | — | UNIQUE — Firebase UID |
| `email` | text | NULL | — | |
| `phone` | varchar(15) | NULL | — | UNIQUE |
| `display_name` | text | NULL | — | |
| `photo_url` | text | NULL | — | |
| `provider` | text | NULL | `'unknown'` | `'google'` \| `'email'` \| `'unknown'` |
| `email_verified` | boolean | NULL | `false` | |
| `phone_verified` | boolean | NULL | `false` | |
| `onboarding_step` | integer | NOT NULL | `0` | `0`=not started, `1-8`=in progress, `9`=complete |
| `created_at` | timestamp | NULL | `now()` | |
| `updated_at` | timestamp with time zone | NULL | `now()` | |

**Indexes:** `users_pkey (id)`, `users_firebase_uid_unique (firebase_uid)`, `users_phone_key (phone)`

---

## profiles

Extended profile for a user. Created during onboarding. One-to-one with `users`.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `id` | uuid | NOT NULL | `gen_random_uuid()` | PK |
| `user_id` | uuid | NULL | — | UNIQUE FK → `users.id` ON DELETE CASCADE |
| `first_name` | text | NULL | — | |
| `last_name` | text | NULL | — | |
| `age` | integer | NULL | — | |
| `gender` | text | NULL | — | |
| `city` | text | NULL | — | |
| `bio` | text | NULL | — | |
| `skill_level` | text | NULL | — | e.g. `'beginner'`, `'intermediate'`, `'advanced'` |
| `created_at` | timestamp | NULL | `now()` | |
| `updated_at` | timestamp | NULL | `now()` | |

**Indexes:** `profiles_pkey (id)`, `profiles_user_id_key (user_id)`, `idx_profiles_user_id_unique (user_id)`

---

## sports

Master lookup table of sport names. Seeded manually.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `id` | serial | NOT NULL | auto | PK |
| `name` | text | NULL | — | UNIQUE — e.g. `'Badminton'`, `'Cricket'` |

**Indexes:** `sports_pkey (id)`, `sports_name_key (name)`

---

## user_sports

Many-to-many join between users and sports (user's preferred sports).

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `user_id` | uuid | NOT NULL | — | PK + FK → `users.id` ON DELETE CASCADE |
| `sport_id` | integer | NOT NULL | — | PK + FK → `sports.id` |

**Composite PK:** `(user_id, sport_id)`

> **Note:** When updating a user's sports, the service does `DELETE FROM user_sports WHERE user_id = ?` then re-inserts. Both operations must succeed together.

---

## onboarding_progress

Tracks onboarding state separately from `users.onboarding_step`. Currently used as an auxiliary table.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `user_id` | uuid | NOT NULL | — | PK + FK → `users.id` ON DELETE CASCADE |
| `current_step` | integer | NOT NULL | `1` | |
| `is_complete` | boolean | NOT NULL | `false` | |
| `completed_at` | timestamp with time zone | NULL | — | |
| `updated_at` | timestamp with time zone | NOT NULL | `now()` | |

> **Note:** Primary onboarding tracking in code uses `users.onboarding_step` (0–9). This table exists for finer-grained tracking if needed.

---

## subscription

User subscription tier. Currently unpopulated but schema is in place.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `user_id` | uuid | NULL | — | FK → `users.id` ON DELETE CASCADE |
| `tier` | integer | NULL | — | Subscription tier level |
| `created_at` | timestamp | NULL | `now()` | |
| `updated_at` | timestamp | NULL | `now()` | |

---

## venues

Venue listing. Core entity for the booking platform.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `id` | serial | NOT NULL | auto | PK |
| `name` | text | NOT NULL | — | |
| `images` | text[] | NULL | — | Array of image URLs |
| `address` | text | NULL | — | Human-readable address |
| `location` | point | NOT NULL | — | PostGIS point (lat, lng) |
| `city` | varchar(20) | NOT NULL | — | Used for city-based filtering |
| `open_time` | time | NOT NULL | — | e.g. `08:00` |
| `close_time` | time | NOT NULL | — | e.g. `22:00` |
| `description` | text | NULL | — | |
| `created_at` | timestamp | NULL | `now()` | |

**Indexes:** `venues_pkey (id)`

---

## venue_sports

Many-to-many join between venues and sports (which sports a venue supports).

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `venue_id` | integer | NOT NULL | — | PK + FK → `venues.id` ON DELETE CASCADE |
| `sport_id` | integer | NOT NULL | — | PK + FK → `sports.id` ON DELETE CASCADE |

**Composite PK:** `(venue_id, sport_id)`

---

## venue_pricing

Time-based pricing windows for each venue. A venue can have multiple pricing bands (e.g. peak / off-peak).

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `id` | serial | NOT NULL | auto | PK |
| `venue_id` | integer | NOT NULL | — | FK → `venues.id` ON DELETE CASCADE |
| `start_time` | time | NOT NULL | — | e.g. `06:00` |
| `end_time` | time | NOT NULL | — | e.g. `18:00` |
| `price` | numeric(10,2) | NOT NULL | — | Price in INR for this window |

**Pricing lookup pattern (used in queries):**
```sql
SELECT price FROM venue_pricing
WHERE venue_id = $1
  AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time >= start_time
  AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time < end_time
LIMIT 1
```

---

## venue_feedback

User ratings and comments for venues. Rating is 1–5.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `id` | serial | NOT NULL | auto | PK |
| `venue_id` | integer | NOT NULL | — | FK → `venues.id` ON DELETE CASCADE |
| `comment` | text | NULL | — | |
| `rating` | integer | NULL | — | CHECK: 1 ≤ rating ≤ 5 |
| `created_at` | timestamp | NULL | `now()` | |

**Constraint:** `venue_feedback_rating_check` → `rating BETWEEN 1 AND 5`

---

## bookings

Booking records. A booking is a user reserving a 1-hour slot at a venue for a sport.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| `id` | uuid | NOT NULL | `gen_random_uuid()` | PK |
| `user_id` | uuid | NOT NULL | — | FK → `users.id` ON DELETE CASCADE |
| `venue_id` | integer | NOT NULL | — | FK → `venues.id` ON DELETE CASCADE |
| `sport_id` | integer | NOT NULL | — | FK → `sports.id` ON DELETE RESTRICT |
| `booking_date` | date | NOT NULL | — | Format: `YYYY-MM-DD` |
| `start_time` | time | NOT NULL | — | Format: `HH:MM` (1-hour slots) |
| `end_time` | time | NOT NULL | — | `start_time + 1 hour` |
| `price` | numeric(10,2) | NOT NULL | — | Captured at booking time from `venue_pricing` |
| `status` | varchar(20) | NOT NULL | `'confirmed'` | `'pending'` \| `'confirmed'` \| `'cancelled'` |
| `created_at` | timestamp with time zone | NOT NULL | `now()` | |
| `updated_at` | timestamp with time zone | NOT NULL | `now()` | |

**Unique constraint:** `uq_venue_sport_slot (venue_id, sport_id, booking_date, start_time)` — prevents double booking.

**Indexes:**
- `idx_bookings_user_id (user_id)` — fast lookup by user
- `idx_bookings_venue_date (venue_id, booking_date)` — fast slot availability checks

**Cancellation:** Set `status = 'cancelled'` — never hard delete bookings.

---

## Key Relationships

```
users (1) ──── (1) profiles
users (1) ──── (N) user_sports ──── (N) sports
users (1) ──── (N) bookings
users (1) ──── (1) onboarding_progress
users (1) ──── (1) subscription

venues (1) ──── (N) venue_sports ──── (N) sports
venues (1) ──── (N) venue_pricing
venues (1) ──── (N) venue_feedback
venues (1) ──── (N) bookings
```
---