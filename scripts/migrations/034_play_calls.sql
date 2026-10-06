-- Module: Play Calls (Phase P11.2)
-- Dependency: 002_users, 001_sports, 006_chat (conversations), 008_matches (matches)
--
-- A Play Call is the new lightweight, sport-contextual P2P request behind
-- "Slide to Play" (P11 product decision): "would you like to play
-- <sport>?" — deliberately a NEW table, not a repurposing of either
-- existing request-like table:
--   - connection_requests (Super Like) is sport-agnostic "let's connect"
--     and is a live, unrelated production feature — changing its shape
--     would risk that feature. See P11.1 audit §30(a).
--   - match_join_requests is "let me join YOUR already-created match," a
--     different relationship entirely (participant <-> match, not
--     person <-> person).
--
-- format uses the EXACT same vocabulary as Competitive Rating V1
-- (src/utils/competitiveRating.js RATING_FORMATS = singles/doubles/
-- five_a_side) — reused, not reinvented, per the locked instruction. A
-- Play Call's format is optional and does NOT imply competitive intent;
-- it is just "if you already know the format you'd want, say so now."

CREATE TABLE IF NOT EXISTS play_calls (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport_id        INTEGER     NOT NULL REFERENCES sports(id),
  format          VARCHAR(20) CHECK (format IS NULL OR format IN ('singles', 'doubles', 'five_a_side')),
  context_note    TEXT        CHECK (context_note IS NULL OR char_length(context_note) <= 280),
  status          VARCHAR(12) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn', 'expired')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ NOT NULL,
  accepted_at     TIMESTAMPTZ,
  declined_at     TIMESTAMPTZ,
  withdrawn_at    TIMESTAMPTZ,
  -- Set once an accepted Play Call gets its planning DM (see
  -- playCalls.service.js) — reuses the existing chat.service.js
  -- getOrCreateDmConversation, never a second conversation mechanism.
  conversation_id UUID        REFERENCES conversations(id) ON DELETE SET NULL,
  -- Set only in a future phase (P11.7) once an explicit game confirmation
  -- creates a real match via the existing, unmodified createMatch. NULL
  -- for the entirety of P11.2.
  match_id        UUID        REFERENCES matches(id) ON DELETE SET NULL,

  CONSTRAINT play_calls_not_self CHECK (sender_id <> recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_play_calls_recipient ON play_calls(recipient_id, status);
CREATE INDEX IF NOT EXISTS idx_play_calls_sender    ON play_calls(sender_id, status);

-- Duplicate-prevention (locked decision): at most one PENDING call per
-- (sender, recipient, sport) at a time. A partial unique index — once a
-- call resolves to any other status, a fresh one for the same trio can be
-- created freely (e.g. re-inviting after a decline/expiry).
CREATE UNIQUE INDEX IF NOT EXISTS idx_play_calls_one_pending_per_pair_sport
  ON play_calls(sender_id, recipient_id, sport_id) WHERE status = 'pending';
