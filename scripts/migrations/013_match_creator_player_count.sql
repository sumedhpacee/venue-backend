-- Module: Match Creator Player Count
-- Dependency: 008_matches
--
-- The creator of a match always counts as 1 player.
-- Previously current_players defaulted to 0 on creation.
-- This migration back-fills existing matches so that
-- current_players reflects the creator + any accepted players.
--
-- Logic:
--   new current_players = 1 (creator) + count of accepted join requests
--
-- Only applies to non-cancelled / non-expired matches to avoid
-- touching historical records that have already been resolved.

UPDATE matches m
SET current_players = 1 + (
  SELECT COUNT(*)::int
  FROM match_join_requests jr
  WHERE jr.match_id = m.id
    AND jr.status = 'accepted'
)
WHERE m.status IN ('open', 'full');

-- Correct any matches that are now showing full but aren't marked as such,
-- and any marked full that are no longer full after the recalculation.
UPDATE matches
SET status = CASE
  WHEN current_players >= max_players THEN 'full'
  ELSE 'open'
END
WHERE status IN ('open', 'full');
