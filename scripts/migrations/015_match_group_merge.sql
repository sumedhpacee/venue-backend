-- Module: Match Group Merge Requests
-- Dependency: 008_matches
--
-- Allows a group admin (user2) to request that their group's members
-- be made eligible to join a match. The match creator approves/declines.
-- On approval, the group becomes visible to all its members in the match feed.
-- Members still need to individually swipe + get approved by the creator.

CREATE TABLE IF NOT EXISTS match_merge_requests (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id         UUID         NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  requester_id     UUID         NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
  group_id         UUID         NOT NULL REFERENCES groups(id)  ON DELETE CASCADE,
  status           VARCHAR(20)  NOT NULL DEFAULT 'pending',  -- pending | accepted | declined
  message          TEXT,                                      -- optional message from requester
  created_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  -- One pending/accepted request per group per match
  CONSTRAINT uq_merge_request UNIQUE (match_id, group_id)
);

CREATE INDEX IF NOT EXISTS idx_merge_requests_match     ON match_merge_requests(match_id);
CREATE INDEX IF NOT EXISTS idx_merge_requests_requester ON match_merge_requests(requester_id);
CREATE INDEX IF NOT EXISTS idx_merge_requests_status    ON match_merge_requests(match_id, status);

-- When a merge request is accepted, the match becomes visible to the group's
-- members via this join in the feed query (added below as a new visibility rule).
-- No separate table needed — we reuse the existing group_only visibility logic
-- extended to also check match_merge_requests.
