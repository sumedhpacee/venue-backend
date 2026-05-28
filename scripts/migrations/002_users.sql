-- Module: Auth
-- Dependency: none

CREATE TABLE IF NOT EXISTS users (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid     TEXT         NOT NULL,
  email            TEXT,
  phone            VARCHAR(15),
  display_name     TEXT,
  photo_url        TEXT,
  provider         TEXT         DEFAULT 'unknown',
  email_verified   BOOLEAN      DEFAULT false,
  phone_verified   BOOLEAN      DEFAULT false,
  onboarding_step  INTEGER      NOT NULL DEFAULT 0,
  created_at       TIMESTAMP    DEFAULT NOW(),
  updated_at       TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  CONSTRAINT users_firebase_uid_unique UNIQUE (firebase_uid),
  CONSTRAINT users_phone_key           UNIQUE (phone)
);
