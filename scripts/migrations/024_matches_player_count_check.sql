-- Module: Matches
-- Dependency: 008_matches
--
-- Defense-in-depth: matches.current_players must never exceed
-- matches.max_players. Every current write path already guards this
-- atomically at the application level —
--   - createMatch (matches.service.js): initial current_players is either 1
--     (creator only) or the group's member count, and group size is
--     validated against max_players at creation time
--     (matches.controller.js: "Group has more members than the max players
--     allowed")
--   - respondToJoinRequest accept (matches.service.js): a single
--     UPDATE ... WHERE current_players < max_players CTE
--   - merge accept (matchMerge.service.js): a single
--     UPDATE ... WHERE current_players + memberCount <= max_players CTE
-- — so this constraint is not expected to ever reject a real write. It
-- exists purely as a backstop against a future code path that forgets the
-- guard, not as the primary enforcement mechanism.
--
-- Added NOT VALID: this makes the constraint apply to all new
-- inserts/updates immediately without validating (and therefore without any
-- risk of failing the migration over) existing rows, which this migration
-- cannot inspect. Run the following during a maintenance window once
-- existing data has been confirmed clean, to fully validate historical rows
-- and drop the NOT VALID marker:
--
--   ALTER TABLE matches VALIDATE CONSTRAINT chk_matches_player_count;
--
-- To revert:
--   ALTER TABLE matches DROP CONSTRAINT IF EXISTS chk_matches_player_count;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_matches_player_count'
      AND conrelid = 'matches'::regclass
  ) THEN
    ALTER TABLE matches
      ADD CONSTRAINT chk_matches_player_count
      CHECK (current_players <= max_players) NOT VALID;
  END IF;
END
$$;
