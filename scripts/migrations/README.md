# Database Migrations

Migrations live in this folder as numbered SQL files. Each file is **idempotent** — safe to re-run.

## Run all migrations

```bash
node scripts/run-migrations.js
```

Requires `DATABASE_URL` to be set in `.env`.

## Run a single file

```bash
# psql
psql $DATABASE_URL -f scripts/migrations/006_chat.sql

# or pipe it
psql $DATABASE_URL < scripts/migrations/006_chat.sql
```

## Adding a new migration

1. Create `scripts/migrations/NNN_<module>.sql` — use the next available number.
2. Use `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` so the file is idempotent.
3. Never modify an existing file after it has been applied to production — add a new file instead.

## Migration order

| File                           | Module   | Tables created                                                                                                                                                                                       |
| ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `001_sports.sql`               | Sports   | `sports`                                                                                                                                                                                             |
| `002_users.sql`                | Auth     | `users`                                                                                                                                                                                              |
| `003_profiles.sql`             | Profiles | `profiles`, `user_sports`, `onboarding_progress`, `subscription`                                                                                                                                     |
| `004_venues.sql`               | Venues   | `venues`, `venue_sports`, `venue_pricing`, `venue_feedback`                                                                                                                                          |
| `005_bookings.sql`             | Bookings | `bookings`                                                                                                                                                                                           |
| `006_chat.sql`                 | Chat     | `conversations`, `conversation_participants`, `messages`                                                                                                                                             |
| `020_payments.sql`             | Payments | `payments` (+ `bookings.payment_status` column)                                                                                                                                                      |
| `031_profile_sport_skills.sql` | Profiles | `profile_sport_skills`                                                                                                                                                                               |
| `032_match_mvp_awards.sql`     | Matches  | `match_mvp_awards`                                                                                                                                                                                   |
| `033_competitive_rating.sql`   | Matches  | `match_sides`, `match_side_players`, `match_results`, `match_result_confirmations`, `match_result_disputes`, `player_sport_ratings`, `rating_events` (+ `matches.format`/`roster_frozen_at` columns) |
| `034_play_calls.sql`           | P2P      | `play_calls`                                                                                                                                                                                         |
| `035_user_blocks.sql`          | P2P      | `user_blocks`                                                                                                                                                                                        |
| `036_user_reports.sql`         | P2P      | `user_reports`                                                                                                                                                                                       |
| `037_account_deletion.sql`     | Auth     | `users.deleted_at` column                                                                                                                                                                            |
