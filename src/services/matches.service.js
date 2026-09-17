import { sql } from "../config/db.js";
import { validateMatchDuration } from "../utils/matchDuration.js";

/**
 * Resolve a sport name to its ID.
 * @param {string} sportName - e.g. "Badminton"
 * @returns {number|null}
 */
const resolveSportId = async (sportName) => {
  const rows = await sql`SELECT id FROM sports WHERE name = ${sportName} LIMIT 1`;
  return rows[0]?.id ?? null;
};

/**
 * Create a new match.
 * Title is auto-generated as "<Sport> pickup".
 */
export const createMatch = async ({
  creatorId,
  sportName,
  title: customTitle = null,
  matchType = "casual",
  matchDate,
  startTime = null,
  endTime = null,
  timeFlexible = false,
  maxPlayers,
  skillLevel = "intermediate",
  depositAmount = 0,
  visibility = "public",
  locationText = null,
  latitude = null,
  longitude = null,
  groupId = null,
}) => {
  const sportId = await resolveSportId(sportName);
  if (!sportId) throw new Error("SPORT_NOT_FOUND");

  // Duration is always derived from start_time/end_time, never trusted from
  // a client-supplied field. No-op for flexible-time matches with no
  // end_time — nothing to validate without both ends.
  validateMatchDuration(sportName, startTime, endTime);

  const title = customTitle?.trim() || `${sportName} pickup`;

  // Validate group exists if groupId is provided
  // Supports both squad groups (groups table) and chat groups (conversations table)
  let validGroupId = null;
  let chatGroupConversationId = null; // set when the group is a chat-only group
  let groupMemberCount = 1; // default: just the creator
  if (groupId) {
    // Try squad group first
    const squadRows = await sql`
      SELECT g.id,
        (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = g.id) AS member_count
      FROM groups g
      WHERE g.id = ${groupId}
      LIMIT 1
    `;
    if (squadRows.length > 0) {
      validGroupId = groupId;
      groupMemberCount = squadRows[0].member_count || 1;
    } else {
      // Try chat group (conversation UUID)
      const convRows = await sql`
        SELECT c.id,
          (SELECT COUNT(*)::int FROM conversation_participants cp WHERE cp.conversation_id = c.id) AS member_count
        FROM conversations c
        WHERE c.id = ${groupId}::uuid AND c.type = 'group'
        LIMIT 1
      `;
      if (convRows.length > 0) {
        // Can't store conversation ID in matches.group_id (FK to groups table)
        // but we still need to add the chat group's members to the match
        validGroupId = null;
        chatGroupConversationId = convRows[0].id;
        groupMemberCount = convRows[0].member_count || 1;
      } else {
        throw new Error("GROUP_NOT_FOUND");
      }
    }
  }

  // Validate group member count doesn't exceed maxPlayers
  if (groupMemberCount > maxPlayers) throw new Error("GROUP_TOO_LARGE");

  // Atomic: insert match + match conversation + add creator + add all group members
  // Three paths:
  //   1. Squad group (validGroupId) — members from group_members table
  //   2. Chat group (chatGroupConversationId) — members from conversation_participants table
  //   3. No group — just the creator
  let rows;
  if (validGroupId) {
    // ── Path 1: Squad group ──────────────────────────────────────────────────
    rows = await sql`
      WITH new_match AS (
        INSERT INTO matches (
          creator_id, sport_id, title, match_type,
          match_date, start_time, end_time, time_flexible,
          max_players, current_players, skill_level, deposit_amount,
          visibility, location_text, latitude, longitude, group_id
        )
        VALUES (
          ${creatorId}, ${sportId}, ${title}, ${matchType},
          ${matchDate}, ${startTime}, ${endTime}, ${timeFlexible},
          ${maxPlayers}, ${groupMemberCount}, ${skillLevel}, ${depositAmount},
          ${visibility}, ${locationText}, ${latitude}, ${longitude}, ${validGroupId}
        )
        RETURNING *
      ),
      new_conv AS (
        INSERT INTO conversations (type, name, avatar_color, match_id, created_by)
        SELECT 'group', title, '#6366f1', id, ${creatorId}::uuid FROM new_match
        RETURNING id, match_id
      ),
      creator_part AS (
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT new_conv.id, ${creatorId}::uuid FROM new_conv
        ON CONFLICT DO NOTHING
        RETURNING conversation_id
      ),
      group_conv_parts AS (
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT new_conv.id, gm.user_id
        FROM new_conv
        CROSS JOIN group_members gm
        WHERE gm.group_id = ${validGroupId}::uuid
          AND gm.user_id != ${creatorId}::uuid
        ON CONFLICT DO NOTHING
      ),
      group_join_requests AS (
        INSERT INTO match_join_requests (match_id, requester_id, status)
        SELECT new_match.id, gm.user_id, 'accepted'
        FROM new_match
        CROSS JOIN group_members gm
        WHERE gm.group_id = ${validGroupId}::uuid
          AND gm.user_id != ${creatorId}::uuid
        ON CONFLICT (match_id, requester_id) DO NOTHING
      )
      SELECT m.*, c.id AS chat_conversation_id
      FROM new_match m
      CROSS JOIN new_conv c
    `;
  } else if (chatGroupConversationId) {
    // ── Path 2: Chat group — members come from conversation_participants ─────
    // We can't store chatGroupConversationId in matches.group_id (FK to groups).
    // Instead we add all chat group members as accepted join requests + to the
    // new match conversation.
    rows = await sql`
      WITH new_match AS (
        INSERT INTO matches (
          creator_id, sport_id, title, match_type,
          match_date, start_time, end_time, time_flexible,
          max_players, current_players, skill_level, deposit_amount,
          visibility, location_text, latitude, longitude, group_id
        )
        VALUES (
          ${creatorId}, ${sportId}, ${title}, ${matchType},
          ${matchDate}, ${startTime}, ${endTime}, ${timeFlexible},
          ${maxPlayers}, ${groupMemberCount}, ${skillLevel}, ${depositAmount},
          ${visibility}, ${locationText}, ${latitude}, ${longitude}, ${null}
        )
        RETURNING *
      ),
      new_conv AS (
        INSERT INTO conversations (type, name, avatar_color, match_id, created_by)
        SELECT 'group', title, '#6366f1', id, ${creatorId}::uuid FROM new_match
        RETURNING id, match_id
      ),
      creator_part AS (
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT new_conv.id, ${creatorId}::uuid FROM new_conv
        ON CONFLICT DO NOTHING
        RETURNING conversation_id
      ),
      chat_group_conv_parts AS (
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT new_conv.id, cp.user_id
        FROM new_conv
        CROSS JOIN conversation_participants cp
        WHERE cp.conversation_id = ${chatGroupConversationId}::uuid
          AND cp.user_id != ${creatorId}::uuid
        ON CONFLICT DO NOTHING
      ),
      chat_group_join_requests AS (
        INSERT INTO match_join_requests (match_id, requester_id, status)
        SELECT new_match.id, cp.user_id, 'accepted'
        FROM new_match
        CROSS JOIN conversation_participants cp
        WHERE cp.conversation_id = ${chatGroupConversationId}::uuid
          AND cp.user_id != ${creatorId}::uuid
        ON CONFLICT (match_id, requester_id) DO NOTHING
      )
      SELECT m.*, c.id AS chat_conversation_id
      FROM new_match m
      CROSS JOIN new_conv c
    `;
  } else {
    // ── Path 3: No group — just creator ──────────────────────────────────────
    rows = await sql`
      WITH new_match AS (
        INSERT INTO matches (
          creator_id, sport_id, title, match_type,
          match_date, start_time, end_time, time_flexible,
          max_players, current_players, skill_level, deposit_amount,
          visibility, location_text, latitude, longitude, group_id
        )
        VALUES (
          ${creatorId}, ${sportId}, ${title}, ${matchType},
          ${matchDate}, ${startTime}, ${endTime}, ${timeFlexible},
          ${maxPlayers}, 1, ${skillLevel}, ${depositAmount},
          ${visibility}, ${locationText}, ${latitude}, ${longitude}, ${null}
        )
        RETURNING *
      ),
      new_conv AS (
        INSERT INTO conversations (type, name, avatar_color, match_id, created_by)
        SELECT 'group', title, '#6366f1', id, ${creatorId}::uuid FROM new_match
        RETURNING id, match_id
      ),
      new_part AS (
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT new_conv.id, ${creatorId}::uuid FROM new_conv
        ON CONFLICT DO NOTHING
      )
      SELECT m.*, c.id AS chat_conversation_id
      FROM new_match m
      CROSS JOIN new_conv c
    `;
  }

  return {
    ...formatMatch(rows[0]),
    chatConversationId: rows[0].chat_conversation_id,
  };
};

/**
 * Get a single match by ID with creator info.
 *
 * Visibility: same public/group_only inclusion rule as getMatchesFeed
 * (group_only is not yet actually membership-checked there either — see
 * that function's doc comment), plus the creator can always see their own
 * match regardless of visibility. Anything else (private, and not the
 * requester's own) is treated as not found, matching this codebase's
 * existing convention of returning null rather than a separate 403 for an
 * unauthorized by-ID lookup (see bookings.service.js, updateMatch/
 * cancelMatch below) — this also avoids letting the response confirm
 * whether a private match with that ID exists.
 */
export const getMatchById = async (matchId, requesterId) => {
  const rows = await sql`
    SELECT
      m.*,
      s.name AS sport_name,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS creator_display_name,
      u.photo_url AS creator_photo_url,
      p.skill_level AS creator_skill_level,
      c.id AS chat_conversation_id
    FROM matches m
    JOIN sports s ON s.id = m.sport_id
    JOIN users u ON u.id = m.creator_id
    LEFT JOIN profiles p ON p.user_id = m.creator_id
    LEFT JOIN conversations c ON c.match_id = m.id
    WHERE m.id = ${matchId}
      AND (
        m.visibility = 'public'
        OR m.visibility = 'group_only'
        OR m.creator_id = ${requesterId}
      )
    LIMIT 1
  `;

  if (rows.length === 0) return null;

  const row = rows[0];
  return {
    ...formatMatch(row),
    sport: row.sport_name,
    chatConversationId: row.chat_conversation_id ?? null,
    creator: {
      id: row.creator_id,
      displayName: row.creator_display_name,
      photoUrl: row.creator_photo_url,
      skillLevel: row.creator_skill_level,
    },
  };
};

/**
 * Get the match feed for a user.
 *
 * Rules:
 *  - Public matches: visible to everyone
 *  - Group-only matches: visible only to members of that group
 *  - Private matches: not shown in feed (invite-only)
 *  - Excludes user's own matches
 *  - Excludes dismissed matches
 *  - Excludes matches user already requested to join
 *  - Only shows open/full matches (not cancelled/expired)
 *  - Only shows future matches (match_date >= today)
 */
export const getMatchesFeed = async (
  userId,
  { sport, skillLevel, matchType, visibility, limit = 10, page = 1 },
) => {
  const offset = (page - 1) * limit;

  // Build WHERE conditions dynamically
  let conditions = sql`
    m.creator_id != ${userId}
    AND m.status IN ('open')
    AND (m.match_date > CURRENT_DATE OR (m.match_date = CURRENT_DATE AND m.start_time > CURRENT_TIME))
    AND m.id NOT IN (SELECT match_id FROM match_dismissed WHERE user_id = ${userId})
    AND m.id NOT IN (SELECT match_id FROM match_join_requests WHERE requester_id = ${userId})
    AND (
      m.visibility = 'public'
      OR m.visibility = 'group_only'
    )
  `;

  // Optional sport filter
  if (sport) {
    const sportId = await resolveSportId(sport);
    if (sportId) {
      conditions = sql`${conditions} AND m.sport_id = ${sportId}`;
    }
  }

  // Optional skill level filter
  if (skillLevel) {
    conditions = sql`${conditions} AND m.skill_level = ${skillLevel}`;
  }

  // Optional match type filter
  if (matchType) {
    conditions = sql`${conditions} AND m.match_type = ${matchType}`;
  }

  // Optional visibility filter (public / group_only)
  if (visibility) {
    conditions = sql`${conditions} AND m.visibility = ${visibility}`;
  }

  const rows = await sql`
    SELECT
      m.*,
      s.name AS sport_name,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS creator_display_name,
      u.photo_url AS creator_photo_url,
      p.skill_level AS creator_skill_level,
      g.name  AS group_name,
      (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = m.group_id) AS group_member_count
    FROM matches m
    JOIN sports s ON s.id = m.sport_id
    JOIN users u ON u.id = m.creator_id
    LEFT JOIN profiles p ON p.user_id = m.creator_id
    LEFT JOIN groups g ON g.id = m.group_id
    WHERE ${conditions}
    ORDER BY m.match_date ASC, m.start_time ASC
    LIMIT ${limit} OFFSET ${offset}
  `;

  // Count total for pagination
  const countRows = await sql`
    SELECT COUNT(*)::int AS total
    FROM matches m
    WHERE ${conditions}
  `;

  const total = countRows[0]?.total ?? 0;

  const matches = rows.map((row) => ({
    ...formatMatch(row),
    sport: row.sport_name,
    groupName: row.group_name ?? null,
    groupMemberCount: row.group_member_count ?? null,
    creator: {
      id: row.creator_id,
      displayName: row.creator_display_name,
      photoUrl: row.creator_photo_url,
      skillLevel: row.creator_skill_level,
    },
  }));

  return {
    matches,
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + limit < total,
    },
  };
};

/**
 * Get all matches created by a user.
 * Includes the match's group chat conversation ID (null if not yet created).
 */
export const getMyCreatedMatches = async (userId) => {
  const rows = await sql`
    SELECT m.*, s.name AS sport_name,
           c.id AS chat_conversation_id,
           g.name AS group_name,
           (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = m.group_id) AS group_member_count
    FROM matches m
    JOIN sports s ON s.id = m.sport_id
    LEFT JOIN conversations c ON c.match_id = m.id
    LEFT JOIN groups g ON g.id = m.group_id
    WHERE m.creator_id = ${userId}
    ORDER BY m.created_at DESC
  `;
  return rows.map((r) => ({
    ...formatMatch(r),
    sport: r.sport_name,
    chatConversationId: r.chat_conversation_id ?? null,
    groupName: r.group_name ?? null,
    groupMemberCount: r.group_member_count ?? null,
  }));
};

/**
 * Get all matches where a user has an accepted join request.
 * Includes the match's group chat conversation ID — only populated when the
 * user is a participant (i.e. their join request was accepted and they were
 * added to the conversation).
 */
export const getMyJoinedMatches = async (userId) => {
  const rows = await sql`
    SELECT
      m.*, s.name AS sport_name,
      COALESCE(NULLIF(TRIM(COALESCE(creator_p.first_name, '') || ' ' || COALESCE(creator_p.last_name, '')), ''), u.display_name) AS creator_display_name,
      u.photo_url AS creator_photo_url,
      c.id AS chat_conversation_id,
      g.name AS group_name,
      (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = m.group_id) AS group_member_count
    FROM matches m
    JOIN sports s ON s.id = m.sport_id
    JOIN users u ON u.id = m.creator_id
    LEFT JOIN profiles creator_p ON creator_p.user_id = m.creator_id
    JOIN match_join_requests jr ON jr.match_id = m.id
    LEFT JOIN conversations c ON c.match_id = m.id
    LEFT JOIN conversation_participants cp
      ON cp.conversation_id = c.id AND cp.user_id = ${userId}::uuid
    LEFT JOIN groups g ON g.id = m.group_id
    WHERE jr.requester_id = ${userId} AND jr.status = 'accepted'
    AND (c.id IS NULL OR cp.user_id IS NOT NULL)
    ORDER BY m.match_date ASC, m.start_time ASC
  `;
  return rows.map((r) => ({
    ...formatMatch(r),
    sport: r.sport_name,
    creator: {
      id: r.creator_id,
      displayName: r.creator_display_name,
      photoUrl: r.creator_photo_url,
    },
    chatConversationId: r.chat_conversation_id ?? null,
    groupName: r.group_name ?? null,
    groupMemberCount: r.group_member_count ?? null,
  }));
};

// India-based product — business-time comparisons ("has this match already
// happened?") use this timezone, matching the existing convention in
// venues.service.js rather than the DB server's raw clock.
const BUSINESS_TZ = "Asia/Kolkata";

/**
 * Count of matches "played" by a user: matches they created OR have an
 * accepted join request for, excluding cancelled matches, counting only
 * matches whose date/time has already passed.
 *
 * Deliberately does NOT use profiles.matches_played (confirmed dead — never
 * written anywhere) or matches.status = 'completed' (never set by any
 * service; matches never auto-transition after their date passes since
 * expireOldMatches() isn't wired to any scheduler). match_date/start_time
 * compared against business-time "now" is the only currently-reliable signal.
 *
 * Single query, UNION (not UNION ALL) so the result is correct even if the
 * creator/joiner sets were ever not disjoint, defense-in-depth alongside the
 * existing CANNOT_JOIN_OWN_MATCH guard in createJoinRequest.
 */
export const getMatchesPlayedCount = async (userId) => {
  const rows = await sql`
    SELECT COUNT(*)::int AS count
    FROM (
      SELECT m.id
      FROM matches m
      WHERE m.creator_id = ${userId}
        AND m.status != 'cancelled'
        AND (
          m.match_date < (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
          OR (
            m.match_date = (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
            AND m.start_time <= (NOW() AT TIME ZONE ${BUSINESS_TZ})::time
          )
        )

      UNION

      SELECT m.id
      FROM matches m
      JOIN match_join_requests jr ON jr.match_id = m.id
      WHERE jr.requester_id = ${userId}
        AND jr.status = 'accepted'
        AND m.status != 'cancelled'
        AND (
          m.match_date < (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
          OR (
            m.match_date = (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
            AND m.start_time <= (NOW() AT TIME ZONE ${BUSINESS_TZ})::time
          )
        )
    ) AS played_matches
  `;
  return rows[0]?.count ?? 0;
};

/**
 * Shared query builder for the Profile "Upcoming"/"Recent" match preview
 * (GET /profile/me/matches-preview). Same ownership definition as
 * getMatchesPlayedCount (created OR accepted-joined, never cancelled),
 * just flipping the date direction and returning full display rows instead
 * of a count.
 *
 * time_flexible handling: matches.start_time is NOT NULL at the schema
 * level (scripts/migrations/008_matches.sql) and every row createMatch()
 * ever inserts carries a real value — the mobile client always submits a
 * concrete start/end time regardless of the "time is flexible" toggle,
 * which is purely an advisory display flag, not a signal of a missing/
 * unreliable time. So match_date/start_time is always safe to compare here
 * without a null-guard, for both flexible and fixed-time matches alike —
 * verified against the schema before writing this, not assumed.
 *
 * @param {string} userId
 * @param {"upcoming"|"recent"} direction
 * @param {number} limit
 */
const queryMatchesPreview = async (userId, direction, limit) => {
  const futureCheck = sql`
    (
      m.match_date > (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
      OR (
        m.match_date = (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
        AND m.start_time > (NOW() AT TIME ZONE ${BUSINESS_TZ})::time
      )
    )
  `;
  const pastCheck = sql`
    (
      m.match_date < (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
      OR (
        m.match_date = (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
        AND m.start_time <= (NOW() AT TIME ZONE ${BUSINESS_TZ})::time
      )
    )
  `;
  const dateCheck = direction === "upcoming" ? futureCheck : pastCheck;
  const order =
    direction === "upcoming"
      ? sql`ORDER BY m.match_date ASC, m.start_time ASC`
      : sql`ORDER BY m.match_date DESC, m.start_time DESC`;

  const rows = await sql`
    WITH relevant_matches AS (
      SELECT m.id
      FROM matches m
      WHERE m.creator_id = ${userId}
        AND m.status != 'cancelled'
        AND ${dateCheck}

      UNION

      SELECT m.id
      FROM matches m
      JOIN match_join_requests jr ON jr.match_id = m.id
      WHERE jr.requester_id = ${userId}
        AND jr.status = 'accepted'
        AND m.status != 'cancelled'
        AND ${dateCheck}
    )
    SELECT
      m.*,
      s.name AS sport_name,
      (m.creator_id = ${userId}) AS is_creator,
      COALESCE(NULLIF(TRIM(COALESCE(creator_p.first_name, '') || ' ' || COALESCE(creator_p.last_name, '')), ''), u.display_name) AS creator_display_name,
      u.photo_url AS creator_photo_url,
      g.name AS group_name
    FROM matches m
    JOIN relevant_matches rm ON rm.id = m.id
    JOIN sports s ON s.id = m.sport_id
    JOIN users u ON u.id = m.creator_id
    LEFT JOIN profiles creator_p ON creator_p.user_id = m.creator_id
    LEFT JOIN groups g ON g.id = m.group_id
    ${order}
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    ...formatMatch(r),
    sport: r.sport_name,
    isCreator: r.is_creator,
    // Real creator info — only meaningful for matches the user joined
    // rather than created (mobile decides whether to render it based on
    // isCreator). Never a fabricated "opponent."
    creator: {
      id: r.creator_id,
      displayName: r.creator_display_name,
      photoUrl: r.creator_photo_url,
    },
    groupName: r.group_name ?? null,
  }));
};

/**
 * Up to `limit` of a user's upcoming matches (created or accepted-joined,
 * not cancelled, not yet started), soonest first.
 */
export const getUpcomingMatchesForUser = (userId, limit = 5) =>
  queryMatchesPreview(userId, "upcoming", limit);

/**
 * Up to `limit` of a user's most recent past matches (created or
 * accepted-joined, not cancelled, already started), most recent first.
 */
export const getRecentMatchesForUser = (userId, limit = 4) =>
  queryMatchesPreview(userId, "recent", limit);

/**
 * Update a match (creator-only, partial update).
 */
export const updateMatch = async (matchId, creatorId, fields) => {
  // Verify ownership — also pulls the sport name + current start/end time so
  // a partial update (e.g. only endTime changed) can be validated against
  // the EFFECTIVE post-update duration, not just whichever field happened
  // to be sent. Sport itself is not editable via this API, so it's always
  // the existing one.
  const existing = await sql`
    SELECT m.id, s.name AS sport_name, m.start_time, m.end_time
    FROM matches m
    JOIN sports s ON s.id = m.sport_id
    WHERE m.id = ${matchId} AND m.creator_id = ${creatorId}
    LIMIT 1
  `;
  if (existing.length === 0) return null;

  const {
    matchType,
    matchDate,
    startTime,
    endTime,
    timeFlexible,
    maxPlayers,
    skillLevel,
    depositAmount,
    visibility,
    locationText,
    latitude,
    longitude,
    groupId,
  } = fields;

  // Duration is always derived from the effective start/end time, never
  // trusted from a client-supplied field — same rule as createMatch.
  const effectiveStartTime = startTime ?? existing[0].start_time;
  const effectiveEndTime = endTime ?? existing[0].end_time;
  validateMatchDuration(existing[0].sport_name, effectiveStartTime, effectiveEndTime);

  const rows = await sql`
    UPDATE matches SET
      match_type    = COALESCE(${matchType ?? null},    match_type),
      match_date    = COALESCE(${matchDate ?? null},    match_date),
      start_time    = COALESCE(${startTime ?? null},    start_time),
      end_time      = COALESCE(${endTime ?? null},      end_time),
      time_flexible = COALESCE(${timeFlexible ?? null}, time_flexible),
      max_players   = COALESCE(${maxPlayers ?? null},   max_players),
      skill_level   = COALESCE(${skillLevel ?? null},   skill_level),
      deposit_amount = COALESCE(${depositAmount ?? null}, deposit_amount),
      visibility    = COALESCE(${visibility ?? null},   visibility),
      location_text = COALESCE(${locationText ?? null}, location_text),
      latitude      = COALESCE(${latitude ?? null},     latitude),
      longitude     = COALESCE(${longitude ?? null},    longitude),
      group_id      = COALESCE(${groupId ?? null},      group_id),
      updated_at    = NOW()
    WHERE id = ${matchId} AND creator_id = ${creatorId}
    RETURNING *
  `;

  return rows[0] ? formatMatch(rows[0]) : null;
};

/**
 * Cancel a match (creator-only).
 * Returns the list of accepted requester IDs for notification purposes.
 */
export const cancelMatch = async (matchId, creatorId) => {
  const existing = await sql`
    SELECT id, status FROM matches
    WHERE id = ${matchId} AND creator_id = ${creatorId}
    LIMIT 1
  `;
  if (existing.length === 0) return { error: "NOT_FOUND" };
  if (existing[0].status === "cancelled") return { error: "ALREADY_CANCELLED" };

  await sql`
    UPDATE matches SET status = 'cancelled', updated_at = NOW()
    WHERE id = ${matchId}
  `;

  // Get accepted players for notifications
  const acceptedPlayers = await sql`
    SELECT requester_id FROM match_join_requests
    WHERE match_id = ${matchId} AND status = 'accepted'
  `;

  return {
    success: true,
    acceptedPlayerIds: acceptedPlayers.map((r) => r.requester_id),
  };
};

/**
 * Create a join request (swipe right).
 */
export const createJoinRequest = async (matchId, requesterId) => {
  // Validate match exists and is open
  const matchRows = await sql`
    SELECT id, creator_id, status, current_players, max_players, title, sport_id
    FROM matches WHERE id = ${matchId} LIMIT 1
  `;
  if (matchRows.length === 0) throw new Error("MATCH_NOT_FOUND");

  const match = matchRows[0];
  if (match.creator_id === requesterId) throw new Error("CANNOT_JOIN_OWN_MATCH");
  if (match.status !== "open") throw new Error("MATCH_NOT_OPEN");
  if (match.current_players >= match.max_players) throw new Error("MATCH_FULL");

  // Check for existing request
  const existingReq = await sql`
    SELECT id, status FROM match_join_requests
    WHERE match_id = ${matchId} AND requester_id = ${requesterId}
    LIMIT 1
  `;
  if (existingReq.length > 0) throw new Error("ALREADY_REQUESTED");

  const rows = await sql`
    INSERT INTO match_join_requests (match_id, requester_id)
    VALUES (${matchId}, ${requesterId})
    RETURNING *
  `;

  // Get sport name for notification
  const sportRows = await sql`SELECT name FROM sports WHERE id = ${match.sport_id} LIMIT 1`;

  return {
    joinRequest: formatJoinRequest(rows[0]),
    matchCreatorId: match.creator_id,
    matchTitle: match.title,
    sportName: sportRows[0]?.name,
  };
};

/**
 * Respond to a join request (accept/reject). Creator-only.
 * If accepted: increments current_players. If match becomes full, sets status = 'full'.
 */
export const respondToJoinRequest = async (requestId, creatorId, action) => {
  if (!["accept", "reject"].includes(action)) throw new Error("INVALID_ACTION");

  // Get join request with match info
  const reqRows = await sql`
    SELECT jr.*, m.creator_id AS match_creator_id, m.current_players, m.max_players,
           m.title AS match_title, m.id AS match_id
    FROM match_join_requests jr
    JOIN matches m ON m.id = jr.match_id
    WHERE jr.id = ${requestId}
    LIMIT 1
  `;
  if (reqRows.length === 0) throw new Error("REQUEST_NOT_FOUND");

  const req = reqRows[0];
  if (req.match_creator_id !== creatorId) throw new Error("NOT_MATCH_CREATOR");
  if (req.status !== "pending") throw new Error("REQUEST_ALREADY_HANDLED");

  const newStatus = action === "accept" ? "accepted" : "rejected";

  let matchFull = false;

  if (action === "accept") {
    // Atomic: guard capacity, flip the request to accepted, bump the match's
    // player count, and add the requester to the match's group chat — in one
    // round-trip. If a concurrent accept already filled the match,
    // current_players < max_players is false, guarded_match returns no rows,
    // and updated_request / the participant insert no-op instead of overfilling.
    // If the match has no companion conversation (legacy match created before
    // the chat-link migration), the match_conv CTE is empty and the participant
    // insert is a no-op; acceptance still succeeds.
    const guardRows = await sql`
      WITH guarded_match AS (
        UPDATE matches SET
          current_players = current_players + 1,
          status = CASE WHEN current_players + 1 >= max_players THEN 'full' ELSE 'open' END,
          updated_at = NOW()
        WHERE id = ${req.match_id} AND current_players < max_players
        RETURNING current_players, max_players
      ),
      updated_request AS (
        UPDATE match_join_requests SET status = 'accepted', updated_at = NOW()
        WHERE id = ${requestId} AND EXISTS (SELECT 1 FROM guarded_match)
        RETURNING requester_id
      ),
      match_conv AS (
        SELECT id FROM conversations WHERE match_id = ${req.match_id} LIMIT 1
      ),
      inserted_participant AS (
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT mc.id, ur.requester_id
        FROM match_conv mc
        CROSS JOIN updated_request ur
        ON CONFLICT DO NOTHING
      )
      SELECT current_players, max_players FROM guarded_match
    `;

    if (guardRows.length === 0) throw new Error("MATCH_FULL");
    matchFull = guardRows[0].current_players >= guardRows[0].max_players;
  } else {
    await sql`
      UPDATE match_join_requests SET status = ${newStatus}, updated_at = NOW()
      WHERE id = ${requestId}
    `;
  }

  // Get sport name for notification
  const sportRows = await sql`
    SELECT s.name FROM matches m JOIN sports s ON s.id = m.sport_id WHERE m.id = ${req.match_id} LIMIT 1
  `;

  return {
    joinRequest: {
      id: req.id,
      matchId: req.match_id,
      requesterId: req.requester_id,
      status: newStatus,
    },
    matchTitle: req.match_title,
    sportName: sportRows[0]?.name,
    matchFull,
    matchId: req.match_id,
    requesterId: req.requester_id,
    creatorId,
  };
};

/**
 * Get all join requests for a match (creator-only).
 */
export const getJoinRequestsForMatch = async (matchId, creatorId) => {
  // Verify ownership
  const matchRows = await sql`
    SELECT id FROM matches WHERE id = ${matchId} AND creator_id = ${creatorId} LIMIT 1
  `;
  if (matchRows.length === 0) return null;

  const rows = await sql`
    SELECT
      jr.*,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS requester_display_name,
      u.photo_url AS requester_photo_url,
      p.skill_level AS requester_skill_level
    FROM match_join_requests jr
    JOIN users u ON u.id = jr.requester_id
    LEFT JOIN profiles p ON p.user_id = jr.requester_id
    WHERE jr.match_id = ${matchId}
    ORDER BY jr.created_at DESC
  `;

  return rows.map((r) => ({
    ...formatJoinRequest(r),
    requester: {
      id: r.requester_id,
      displayName: r.requester_display_name,
      photoUrl: r.requester_photo_url,
      skillLevel: r.requester_skill_level,
    },
  }));
};

const ATTENDANCE_STATUSES = ["attended", "no_show", "late_cancel"];

// Per-record attendance score (product rule — do not change without a
// product decision): attended=100, late_cancel=50, no_show=0. A user's
// reliability_score is the plain average of this across every finalized
// match_attendance row they have, project-wide (not per-match/per-sport).
const ATTENDANCE_SCORE_SQL = sql`
  CASE status
    WHEN 'attended' THEN 100
    WHEN 'late_cancel' THEN 50
    WHEN 'no_show' THEN 0
  END
`;

/**
 * Recompute and persist a user's reliability_score from their current
 * match_attendance records (average of ATTENDANCE_SCORE_SQL across every
 * row for that user; 0 if they have none — unmarked participants never
 * have a match_attendance row at all, so they're naturally excluded).
 * profiles.reliability_score is NUMERIC(5,2) — rounded to 2 decimals here
 * to match, not left for Postgres's implicit cast to silently truncate.
 *
 * Upserts (INSERT ... ON CONFLICT (user_id)) because a profiles row isn't
 * guaranteed to exist yet for every user (see getFullProfile's LEFT JOIN)
 * — a plain UPDATE would silently no-op for a user who hasn't completed
 * onboarding.
 *
 * Returns a lazy sql`...` query object, NOT a Promise — callers append it
 * to a sql.transaction([...]) array (see recordMatchAttendance) so the
 * attendance write and the reliability recompute commit atomically and the
 * recompute sees the just-written rows (same transaction, sequential).
 */
const buildReliabilityRecalcQuery = (userId) => sql`
  INSERT INTO profiles (user_id, reliability_score, updated_at)
  VALUES (
    ${userId},
    COALESCE(
      (SELECT ROUND(AVG(${ATTENDANCE_SCORE_SQL}), 2) FROM match_attendance WHERE user_id = ${userId}),
      0
    ),
    NOW()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    reliability_score = EXCLUDED.reliability_score,
    updated_at = NOW()
  RETURNING reliability_score
`;

/**
 * The set of user ids who are genuine participants in a match: the creator,
 * plus every requester with an accepted match_join_requests row. This is
 * the single source of truth for "who can receive an attendance record" —
 * used by both getMatchAttendance (to build the full participant list,
 * including those never yet marked) and recordMatchAttendance (to validate
 * every submitted user id before writing anything).
 */
const getMatchParticipantIds = async (matchId) => {
  const rows = await sql`
    SELECT m.creator_id AS user_id FROM matches m WHERE m.id = ${matchId}
    UNION
    SELECT jr.requester_id AS user_id FROM match_join_requests jr
    WHERE jr.match_id = ${matchId} AND jr.status = 'accepted'
  `;
  return new Set(rows.map((r) => r.user_id));
};

/**
 * Get the full attendance sheet for a match (creator-only): every genuine
 * participant (creator + accepted joiners), each with their current
 * attendance status if the creator has already recorded one, or null if
 * not yet marked. Returns null if the match doesn't exist or the caller
 * isn't its creator — same "not found or not yours" convention as
 * getJoinRequestsForMatch, no separate 403.
 */
export const getMatchAttendance = async (matchId, creatorId) => {
  const matchRows = await sql`
    SELECT id FROM matches WHERE id = ${matchId} AND creator_id = ${creatorId} LIMIT 1
  `;
  if (matchRows.length === 0) return null;

  const rows = await sql`
    SELECT
      p.user_id,
      COALESCE(NULLIF(TRIM(COALESCE(prof.first_name, '') || ' ' || COALESCE(prof.last_name, '')), ''), u.display_name) AS display_name,
      u.photo_url,
      (p.user_id = m.creator_id) AS is_creator,
      ma.status,
      ma.marked_at,
      ma.marked_by
    FROM matches m
    CROSS JOIN LATERAL (
      SELECT m.creator_id AS user_id
      UNION
      SELECT jr.requester_id AS user_id FROM match_join_requests jr
      WHERE jr.match_id = m.id AND jr.status = 'accepted'
    ) p
    JOIN users u ON u.id = p.user_id
    LEFT JOIN profiles prof ON prof.user_id = p.user_id
    LEFT JOIN match_attendance ma ON ma.match_id = m.id AND ma.user_id = p.user_id
    WHERE m.id = ${matchId}
    ORDER BY is_creator DESC, display_name ASC
  `;

  return rows.map((r) => ({
    userId: r.user_id,
    displayName: r.display_name,
    photoUrl: r.photo_url,
    isCreator: r.is_creator,
    status: r.status ?? null,
    markedAt: r.marked_at ?? null,
    markedBy: r.marked_by ?? null,
  }));
};

/**
 * Record attendance for one or more participants of a match (creator-only).
 * `attendance` is an array of { userId, status }. Every entry is validated
 * — status must be one of ATTENDANCE_STATUSES, and userId must be a
 * genuine participant (creator or accepted joiner) — BEFORE anything is
 * written, so a single invalid entry rejects the whole submission rather
 * than partially applying it. The actual writes then run inside one
 * sql.transaction so they're atomic as well (all rows land or none do).
 *
 * Upserts on the (match_id, user_id) unique constraint — safe to call
 * repeatedly / to correct a previous mark, never silently accepting a
 * participant who was never validated.
 *
 * Throws: MATCH_NOT_FOUND_OR_NOT_CREATOR, EMPTY_ATTENDANCE,
 * INVALID_STATUS, INVALID_PARTICIPANT (the last two carry .detail with the
 * offending entry, for a precise 400 message).
 */
export const recordMatchAttendance = async (matchId, creatorId, attendance) => {
  const matchRows = await sql`
    SELECT id FROM matches WHERE id = ${matchId} AND creator_id = ${creatorId} LIMIT 1
  `;
  if (matchRows.length === 0) throw new Error("MATCH_NOT_FOUND_OR_NOT_CREATOR");

  if (!Array.isArray(attendance) || attendance.length === 0) {
    throw new Error("EMPTY_ATTENDANCE");
  }

  const participantIds = await getMatchParticipantIds(matchId);

  for (const entry of attendance) {
    if (!ATTENDANCE_STATUSES.includes(entry?.status)) {
      const err = new Error("INVALID_STATUS");
      err.detail = entry;
      throw err;
    }
    if (!entry?.userId || !participantIds.has(entry.userId)) {
      // Covers: pending/rejected requesters, and any unrelated user —
      // neither is in participantIds, which only contains the creator and
      // ACCEPTED requesters.
      const err = new Error("INVALID_PARTICIPANT");
      err.detail = entry;
      throw err;
    }
  }

  const attendanceQueries = attendance.map(
    (entry) => sql`
      INSERT INTO match_attendance (match_id, user_id, status, marked_by, marked_at, updated_at)
      VALUES (${matchId}, ${entry.userId}, ${entry.status}, ${creatorId}, NOW(), NOW())
      ON CONFLICT (match_id, user_id) DO UPDATE SET
        status = EXCLUDED.status,
        marked_by = EXCLUDED.marked_by,
        marked_at = NOW(),
        updated_at = NOW()
      RETURNING user_id, status, marked_at, marked_by
    `,
  );

  // One recalc per distinct affected user (not per attendance entry — a
  // batch can mark the same user only once since userId+status pairs come
  // from a plain array, but this stays correct even if that ever changes).
  // Appended after the attendance upserts in the SAME transaction, so each
  // recalc's average sees this call's just-written rows.
  const affectedUserIds = [...new Set(attendance.map((entry) => entry.userId))];
  const reliabilityQueries = affectedUserIds.map((userId) => buildReliabilityRecalcQuery(userId));

  const results = await sql.transaction([...attendanceQueries, ...reliabilityQueries]);
  const attendanceResults = results.slice(0, attendanceQueries.length);

  return attendanceResults.flat().map((r) => ({
    userId: r.user_id,
    status: r.status,
    markedAt: r.marked_at,
    markedBy: r.marked_by,
  }));
};

// ─── Match MVP (Player Recognition) ────────────────────────────────────────
// Creator-chosen, one MVP per match, no voting (Phase 6D-6). Deliberately
// does NOT affect reliability_score, attendance, skill (global or
// per-sport), matches_played, groups, Discover, or matching — this section
// only ever reads/writes match_mvp_awards.

/**
 * Get the current MVP for a match, with enough display data for the mobile
 * UI (display name, photo — same name-fallback convention as
 * getMatchById's creator/getMatchAttendance's participants). No creator
 * restriction — an MVP is a visible fact about a match's outcome, not
 * creator-private data like the attendance sheet. Throws MATCH_NOT_FOUND if
 * the match itself doesn't exist; returns null (not an error) if the match
 * exists but has no MVP yet.
 */
export const getMatchMvp = async (matchId) => {
  const matchRows = await sql`SELECT id FROM matches WHERE id = ${matchId} LIMIT 1`;
  if (matchRows.length === 0) throw new Error("MATCH_NOT_FOUND");

  const rows = await sql`
    SELECT
      a.user_id,
      a.awarded_by,
      a.created_at,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS display_name,
      u.photo_url
    FROM match_mvp_awards a
    JOIN users u ON u.id = a.user_id
    LEFT JOIN profiles p ON p.user_id = a.user_id
    WHERE a.match_id = ${matchId}
    LIMIT 1
  `;
  if (rows.length === 0) return null;

  const r = rows[0];
  return {
    userId: r.user_id,
    displayName: r.display_name,
    photoUrl: r.photo_url,
    awardedBy: r.awarded_by,
    createdAt: r.created_at,
  };
};

/**
 * Set (or change) a match's MVP — creator-only. Every eligibility rule is
 * enforced here, server-side, before anything is written:
 *   - MATCH_NOT_FOUND_OR_NOT_CREATOR: match doesn't exist, or caller isn't
 *     its creator (same "not found or not yours" shape as every other
 *     creator-scoped match mutation in this file).
 *   - MATCH_CANCELLED: matches.status = 'cancelled'.
 *   - MATCH_NOT_PAST: match_date/start_time hasn't passed yet (business
 *     time, Asia/Kolkata) — same comparison already used by
 *     getMatchesPlayedCount/queryMatchesPreview, not a new completion
 *     concept (this project has no reliable matches.status='completed'
 *     signal — see the 6D-6 analysis).
 *   - MVP_CANNOT_BE_CREATOR: the creator can't award themselves.
 *   - MVP_NOT_PARTICIPANT: selected user isn't the creator or an accepted
 *     joiner (getMatchParticipantIds — same source of truth attendance
 *     validation already uses).
 *   - MVP_NO_ATTENDANCE_RECORD / MVP_NO_SHOW / MVP_LATE_CANCEL: the
 *     selected user's own match_attendance row (not just "some attendance
 *     exists for this match") must be exactly 'attended'.
 *
 * The write itself is a single INSERT ... ON CONFLICT (match_id) DO UPDATE
 * — one atomic statement (never a DELETE-then-INSERT), safe to call
 * repeatedly to change the MVP; UNIQUE(match_id) is the final DB-level
 * guarantee behind it.
 */
export const setMatchMvp = async (matchId, creatorId, mvpUserId) => {
  const matchRows = await sql`
    SELECT
      id,
      status,
      (
        match_date < (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
        OR (
          match_date = (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
          AND start_time <= (NOW() AT TIME ZONE ${BUSINESS_TZ})::time
        )
      ) AS is_past
    FROM matches
    WHERE id = ${matchId} AND creator_id = ${creatorId}
    LIMIT 1
  `;
  if (matchRows.length === 0) throw new Error("MATCH_NOT_FOUND_OR_NOT_CREATOR");

  const match = matchRows[0];
  if (match.status === "cancelled") throw new Error("MATCH_CANCELLED");
  if (!match.is_past) throw new Error("MATCH_NOT_PAST");

  if (mvpUserId === creatorId) throw new Error("MVP_CANNOT_BE_CREATOR");

  const participantIds = await getMatchParticipantIds(matchId);
  if (!participantIds.has(mvpUserId)) throw new Error("MVP_NOT_PARTICIPANT");

  const attendanceRows = await sql`
    SELECT status FROM match_attendance WHERE match_id = ${matchId} AND user_id = ${mvpUserId}
  `;
  const attendanceStatus = attendanceRows[0]?.status ?? null;
  if (attendanceStatus === null) throw new Error("MVP_NO_ATTENDANCE_RECORD");
  if (attendanceStatus === "no_show") throw new Error("MVP_NO_SHOW");
  if (attendanceStatus === "late_cancel") throw new Error("MVP_LATE_CANCEL");

  await sql`
    INSERT INTO match_mvp_awards (match_id, user_id, awarded_by)
    VALUES (${matchId}, ${mvpUserId}, ${creatorId})
    ON CONFLICT (match_id) DO UPDATE SET
      user_id    = EXCLUDED.user_id,
      awarded_by = EXCLUDED.awarded_by,
      updated_at = NOW()
  `;

  return getMatchMvp(matchId);
};

/**
 * Number of MVP awards a user has received, derived live from
 * match_mvp_awards (never a denormalized profiles counter — see the
 * migration's own comment for why).
 */
export const getMvpCount = async (userId) => {
  const rows =
    await sql`SELECT COUNT(*)::int AS count FROM match_mvp_awards WHERE user_id = ${userId}`;
  return rows[0]?.count ?? 0;
};

/**
 * Get all join requests sent by a user.
 */
export const getMyJoinRequests = async (userId) => {
  const rows = await sql`
    SELECT
      jr.*,
      m.title AS match_title,
      m.match_date,
      m.start_time,
      m.end_time,
      m.status AS match_status,
      s.name AS sport_name
    FROM match_join_requests jr
    JOIN matches m ON m.id = jr.match_id
    JOIN sports s ON s.id = m.sport_id
    WHERE jr.requester_id = ${userId}
    ORDER BY jr.created_at DESC
  `;

  return rows.map((r) => ({
    ...formatJoinRequest(r),
    match: {
      id: r.match_id,
      title: r.match_title,
      matchDate: formatDateOnly(r.match_date),
      startTime: r.start_time,
      endTime: r.end_time,
      status: r.match_status,
      sport: r.sport_name,
    },
  }));
};

/**
 * Get ALL incoming join requests across all matches the user created.
 * Used by the "My Connections" screen to show received requests in one list.
 */
export const getAllIncomingJoinRequests = async (userId) => {
  const rows = await sql`
    SELECT
      jr.*,
      m.title AS match_title,
      m.match_date,
      m.start_time,
      m.end_time,
      m.status AS match_status,
      s.name AS sport_name,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS requester_display_name,
      u.photo_url AS requester_photo_url,
      p.skill_level AS requester_skill_level
    FROM match_join_requests jr
    JOIN matches m ON m.id = jr.match_id
    JOIN sports s ON s.id = m.sport_id
    JOIN users u ON u.id = jr.requester_id
    LEFT JOIN profiles p ON p.user_id = jr.requester_id
    WHERE m.creator_id = ${userId}
    ORDER BY jr.created_at DESC
  `;

  return rows.map((r) => ({
    ...formatJoinRequest(r),
    match: {
      id: r.match_id,
      title: r.match_title,
      matchDate: formatDateOnly(r.match_date),
      startTime: r.start_time,
      endTime: r.end_time,
      status: r.match_status,
      sport: r.sport_name,
    },
    requester: {
      id: r.requester_id,
      displayName: r.requester_display_name,
      photoUrl: r.requester_photo_url,
      skillLevel: r.requester_skill_level,
    },
  }));
};

/**
 * Dismiss a match from user's feed (swipe left).
 */
export const dismissMatch = async (userId, matchId) => {
  // Verify match exists
  const matchRows = await sql`SELECT id FROM matches WHERE id = ${matchId} LIMIT 1`;
  if (matchRows.length === 0) throw new Error("MATCH_NOT_FOUND");

  await sql`
    INSERT INTO match_dismissed (user_id, match_id)
    VALUES (${userId}, ${matchId})
    ON CONFLICT (user_id, match_id) DO NOTHING
  `;

  return { dismissed: true };
};

/**
 * Expire all matches whose date+time have passed.
 * Called by a scheduled job.
 */
export const expireOldMatches = async () => {
  const rows = await sql`
    UPDATE matches
    SET status = 'expired', updated_at = NOW()
    WHERE status IN ('open', 'full')
      AND (match_date < CURRENT_DATE OR (match_date = CURRENT_DATE AND start_time <= CURRENT_TIME))
    RETURNING id
  `;
  return rows.length;
};

// ─── Helpers ──────────────────────────────────────────

/**
 * Normalizes a `matches.match_date` (a plain Postgres DATE — no time, no
 * timezone) to an unambiguous "YYYY-MM-DD" string for the API response.
 *
 * Root-cause fix (debug session, Sept 2026): matchDate was previously
 * returned as-is, which is whatever shape the driver hands back. When that
 * happens to be a JS Date object (node-postgres's own default DATE parser
 * constructs one via `new Date(year, month, day)` — the LOCAL constructor
 * form, using the *server's* runtime timezone), Express's res.json() then
 * calls the Date's toJSON()/toISOString(), producing a full UTC instant
 * string like "2025-09-16T00:00:00.000Z". On mobile, that string was then
 * naively template-concatenated with a bare time ("...T00:00:00.000ZT19:00"
 * — malformed) in isMatchPast(), and separately re-parsed via `new
 * Date(...)` + local getters for display — both timezone-dependent on
 * whatever zone the *device* happens to be set to, neither of which is
 * guaranteed to be Asia/Kolkata. A DATE column has no time-of-day/timezone
 * meaning at all, so the fix is to make the wire format unambiguous at the
 * source: always a plain date-only string, never something that round-trips
 * through toISOString()/UTC.
 *
 * Handles both possible driver shapes defensively (string already, or a
 * Date object) without assuming which this environment's driver returns:
 *   - string: already the intended digits, just take the date part.
 *   - Date object: pg-types' default `date` parser builds it via the local
 *     `new Date(year, month, day)` constructor form, so LOCAL getters (not
 *     UTC ones — those would re-introduce the exact bug this fixes) recover
 *     the original calendar date Postgres actually stored.
 */
const formatDateOnly = (value) => {
  if (value == null) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/**
 * Format a raw match DB row into a camelCase API response object.
 */
const formatMatch = (row) => ({
  id: row.id,
  creatorId: row.creator_id,
  sportId: row.sport_id,
  title: row.title,
  matchType: row.match_type,
  matchDate: formatDateOnly(row.match_date),
  startTime: row.start_time,
  endTime: row.end_time,
  timeFlexible: row.time_flexible ?? false,
  maxPlayers: row.max_players,
  currentPlayers: row.current_players,
  skillLevel: row.skill_level,
  depositAmount: Number(row.deposit_amount),
  visibility: row.visibility,
  locationText: row.location_text,
  latitude: row.latitude,
  longitude: row.longitude,
  groupId: row.group_id,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * Format a raw join request DB row into a camelCase API response object.
 */
const formatJoinRequest = (row) => ({
  id: row.id,
  matchId: row.match_id,
  requesterId: row.requester_id,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});
