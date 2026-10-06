-- Module: Profiles (subscription fix)
-- Dependency: 003_profiles
--
-- `subscription` was created with no surrogate primary key and no
-- uniqueness constraint on user_id, so duplicate rows per user are
-- possible and no single row can be targeted for UPDATE.
--
-- Dedup approach: if a user already has more than one subscription row,
-- keep only the one with the latest updated_at (falling back to
-- created_at, then ctid, to break exact ties) and delete the rest before
-- enforcing uniqueness. Rows with a NULL user_id are left untouched by
-- the dedup step (NULL never matches another NULL for this purpose) and
-- do not conflict with the UNIQUE constraint, since Postgres treats each
-- NULL as distinct.

DELETE FROM subscription s
USING subscription s2
WHERE s.user_id IS NOT NULL
  AND s.user_id = s2.user_id
  AND (s.updated_at, s.created_at, s.ctid) < (s2.updated_at, s2.created_at, s2.ctid);

ALTER TABLE subscription
  ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid();

UPDATE subscription SET id = gen_random_uuid() WHERE id IS NULL;

ALTER TABLE subscription
  ALTER COLUMN id SET NOT NULL;

ALTER TABLE subscription
  DROP CONSTRAINT IF EXISTS subscription_pkey;

ALTER TABLE subscription
  ADD CONSTRAINT subscription_pkey PRIMARY KEY (id);

ALTER TABLE subscription
  DROP CONSTRAINT IF EXISTS uq_subscription_user_id;

ALTER TABLE subscription
  ADD CONSTRAINT uq_subscription_user_id UNIQUE (user_id);
