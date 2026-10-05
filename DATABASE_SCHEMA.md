# PACEE-Venue Database Schema

## Table: `users`

| Column Name | Data Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `phone` | `character varying` | YES | `null` |
| `created_at` | `timestamp without time zone` | YES | `now()` |
| `firebase_uid` | `text` | NO | `null` |
| `email` | `text` | YES | `null` |
| `display_name` | `text` | YES | `null` |
| `photo_url` | `text` | YES | `null` |
| `provider` | `text` | YES | `'unknown'::text` |
| `email_verified` | `boolean` | YES | `false` |
| `phone_verified` | `boolean` | YES | `false` |
| `updated_at` | `timestamp with time zone` | YES | `now()` |
| `onboarding_step` | `integer` | NO | `0` |
| `role` | `character varying` | NO | `'user'::character varying` |
| `deleted_at` | `timestamp with time zone` | YES | `null` |

## Table: `sports`

| Column Name | Data Type | Nullable | Default |
|---|---|---|---|
| `id` | `integer` | NO | `nextval('sports_id_seq'::regclass)` |
| `name` | `text` | YES | `null` |

## Table: `venues`

| Column Name | Data Type | Nullable | Default |
|---|---|---|---|
| `id` | `integer` | NO | `nextval('venues_id_seq'::regclass)` |
| `name` | `text` | NO | `null` |
| `images` | `ARRAY` | YES | `null` |
| `address` | `text` | YES | `null` |
| `location` | `point` | NO | `null` |
| `open_time` | `time without time zone` | NO | `null` |
| `close_time` | `time without time zone` | NO | `null` |
| `description` | `text` | YES | `null` |
| `created_at` | `timestamp without time zone` | YES | `now()` |
| `city` | `character varying` | NO | `null` |
| `deleted_at` | `timestamp without time zone` | YES | `null` |
| `venue_type` | `character varying` | NO | `'both'::character varying` |
| `owner_id` | `uuid` | YES | `null` |
| `state` | `text` | YES | `null` |
| `phone` | `text` | YES | `null` |

## Table: `venue_sports`

| Column Name | Data Type | Nullable | Default |
|---|---|---|---|
| `venue_id` | `integer` | NO | `null` |
| `sport_id` | `integer` | NO | `null` |

## Table: `venue_pricing`

| Column Name | Data Type | Nullable | Default |
|---|---|---|---|
| `id` | `integer` | NO | `nextval('venue_pricing_id_seq'::regclass)` |
| `venue_id` | `integer` | NO | `null` |
| `start_time` | `time without time zone` | NO | `null` |
| `end_time` | `time without time zone` | NO | `null` |
| `price` | `numeric` | NO | `null` |

## Table: `venue_feedback`

| Column Name | Data Type | Nullable | Default |
|---|---|---|---|
| `id` | `integer` | NO | `nextval('venue_feedback_id_seq'::regclass)` |
| `venue_id` | `integer` | NO | `null` |
| `comment` | `text` | YES | `null` |
| `rating` | `integer` | YES | `null` |
| `created_at` | `timestamp without time zone` | YES | `now()` |

## Table: `bookings`

| Column Name | Data Type | Nullable | Default |
|---|---|---|---|
| `id` | `uuid` | NO | `gen_random_uuid()` |
| `user_id` | `uuid` | NO | `null` |
| `venue_id` | `integer` | NO | `null` |
| `sport_id` | `integer` | NO | `null` |
| `booking_date` | `date` | NO | `null` |
| `start_time` | `time without time zone` | NO | `null` |
| `end_time` | `time without time zone` | NO | `null` |
| `price` | `numeric` | NO | `null` |
| `status` | `character varying` | NO | `'confirmed'::character varying` |
| `created_at` | `timestamp with time zone` | NO | `now()` |
| `updated_at` | `timestamp with time zone` | NO | `now()` |
| `payment_status` | `character varying` | NO | `'pending'::character varying` |

## Table: `venue_staff`

| Column Name | Data Type | Nullable | Default |
|---|---|---|---|
| `id` | `integer` | NO | `nextval('venue_staff_id_seq')` |
| `venue_id` | `integer` | NO | `null` |
| `name` | `text` | NO | `null` |
| `role` | `text` | NO | `null` |
| `phone` | `text` | YES | `null` |
| `email` | `text` | YES | `null` |
| `is_active` | `boolean` | YES | `true` |
| `created_at` | `timestamp with time zone` | YES | `now()` |
| `updated_at` | `timestamp with time zone` | YES | `now()` |

