-- Module: Profiles (demographic-data consent)
-- Dependency: 003_profiles
--
-- No consent capture existed anywhere for the age/gender/city/sport data
-- collected during onboarding. Adds a boolean flag plus the timestamp it was
-- given at, set by the basic-info onboarding step (the same step that
-- collects age and gender) once the user has checked the consent box.

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS consent_given    BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_given_at TIMESTAMP;
