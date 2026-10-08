import { sql } from "../config/db.js";
import { decideSwipeOutcome } from "./connectionRequest.logic.js";
import {
  updateActionStatusByReference,
  deleteNotificationsByReference,
} from "./notifications.service.js";

// Create the connection row for a pair (idempotent).
// Returns { id, created } where `created` is true only if THIS call inserted it.
const createConnection = async (aId, bId, initiatorId) => {
  const [u1, u2] = [aId, bId].sort();
  const [inserted] = await sql`
    INSERT INTO player_connections (user1_id, user2_id, initiator_id)
    VALUES (${u1}::uuid, ${u2}::uuid, ${initiatorId}::uuid)
    ON CONFLICT (user1_id, user2_id) DO NOTHING
    RETURNING id
  `;
  if (inserted) return { id: inserted.id, created: true };
  const [existing] = await sql`
    SELECT id FROM player_connections WHERE user1_id = ${u1}::uuid AND user2_id = ${u2}::uuid
  `;
  return { id: existing?.id ?? null, created: false };
};

const firstNameOf = async (userId) => {
  const [row] = await sql`SELECT first_name FROM profiles WHERE user_id = ${userId}::uuid`;
  return row?.first_name || "Someone";
};

export const getDiscoverPlayers = async (userId, limit = 30) => {
  const [caller] = await sql`
    SELECT latitude, longitude FROM profiles WHERE user_id = ${userId}::uuid
  `;
  // Pass through as nullable floats so the SQL distance is computed only when
  // BOTH the caller and the candidate have coordinates.
  const callerLat = caller?.latitude ?? null;
  const callerLon = caller?.longitude ?? null;

  // Discover is ranked by the two signals that matter for finding someone to play
  // with: LOCATION and SPORTS.
  //   1. distance_km (haversine, computed in SQL) — nearest first; coordinate-less
  //      users sink to the bottom (NULLS LAST) instead of being randomly mixed in.
  //   2. shared_sports — among players at a similar/unknown distance, those who play
  //      the same sports as the caller rank higher.
  //   3. recency — fresh signups rank above stale seed rows on a full tie.
  // Without an ORDER BY, a small LIMIT against a large user table almost never
  // returns the people actually near you, so the feed felt broken.
  const rows = await sql`
    WITH caller_sports AS (
      SELECT sport_id FROM user_sports WHERE user_id = ${userId}::uuid
    )
    SELECT
      u.id,
      p.first_name,
      p.last_name,
      p.age,
      p.city,
      p.bio,
      p.skill_level,
      p.reliability_score,
      p.respect_score,
      p.matches_played,
      CASE
        WHEN ${callerLat}::float8 IS NOT NULL
         AND ${callerLon}::float8 IS NOT NULL
         AND p.latitude IS NOT NULL
         AND p.longitude IS NOT NULL
        THEN 6371 * 2 * asin(sqrt(
          power(sin(radians(p.latitude - ${callerLat}::float8) / 2), 2) +
          cos(radians(${callerLat}::float8)) * cos(radians(p.latitude)) *
          power(sin(radians(p.longitude - ${callerLon}::float8) / 2), 2)
        ))
        ELSE NULL
      END AS distance_km,
      COUNT(DISTINCT us.sport_id) FILTER (
        WHERE us.sport_id IN (SELECT sport_id FROM caller_sports)
      ) AS shared_sports,
      COALESCE(
        json_agg(s.name ORDER BY s.name) FILTER (WHERE s.name IS NOT NULL),
        '[]'
      ) AS sports
    FROM users u
    JOIN profiles p ON p.user_id = u.id
    LEFT JOIN user_sports us ON us.user_id = u.id
    LEFT JOIN sports s ON s.id = us.sport_id
    WHERE u.id != ${userId}::uuid
      AND u.id NOT IN (
        SELECT swipee_id FROM player_swipes WHERE swiper_id = ${userId}::uuid
      )
      -- Phase P11.8: a blocked relationship (either direction) must never
      -- surface as a Discover/Play Call target — this used to be enforced
      -- only at Play Call creation time, which meant a blocked user could
      -- still be *shown* in the feed even though calling them would fail.
      AND u.id NOT IN (
        SELECT blocked_id FROM user_blocks WHERE blocker_id = ${userId}::uuid
        UNION
        SELECT blocker_id FROM user_blocks WHERE blocked_id = ${userId}::uuid
      )
      AND p.first_name IS NOT NULL
    GROUP BY u.id, p.first_name, p.last_name, p.age, p.city, p.latitude, p.longitude,
             p.bio, p.skill_level, p.reliability_score, p.respect_score, p.matches_played
    HAVING COUNT(s.id) > 0
    ORDER BY distance_km ASC NULLS LAST, shared_sports DESC, u.created_at DESC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    id: r.id,
    displayName: [r.first_name, r.last_name].filter(Boolean).join(" "),
    firstName: r.first_name,
    age: r.age,
    city: r.city,
    distance: r.distance_km != null ? Math.round(r.distance_km * 10) / 10 : null,
    sharedSports: Number(r.shared_sports) || 0,
    sports: r.sports,
    bio: r.bio || "",
    reliabilityScore: r.reliability_score ?? 0,
    respectScore: r.respect_score ?? 0,
    matchesPlayed: r.matches_played ?? 0,
    skillLevel: r.skill_level || "",
  }));
};

export const recordSwipe = async (swiperId, swipeeId, direction) => {
  await sql`
    INSERT INTO player_swipes (swiper_id, swipee_id, direction)
    VALUES (${swiperId}::uuid, ${swipeeId}::uuid, ${direction})
    ON CONFLICT (swiper_id, swipee_id) DO UPDATE SET direction = ${direction}
  `;

  // Gather relationship facts (actor = swiper, target = swipee). These four reads
  // are independent, so run them in parallel to keep a swipe to one round-trip.
  const [u1, u2] = [swiperId, swipeeId].sort();
  const [[conn], [incoming], [targetPositive], [outgoing]] = await Promise.all([
    sql`SELECT id FROM player_connections WHERE user1_id = ${u1}::uuid AND user2_id = ${u2}::uuid`,
    sql`SELECT id FROM connection_requests
        WHERE requester_id = ${swipeeId}::uuid AND recipient_id = ${swiperId}::uuid AND status = 'pending'`,
    sql`SELECT 1 FROM player_swipes
        WHERE swiper_id = ${swipeeId}::uuid AND swipee_id = ${swiperId}::uuid
          AND direction IN ('like', 'superlike')`,
    sql`SELECT status FROM connection_requests
        WHERE requester_id = ${swiperId}::uuid AND recipient_id = ${swipeeId}::uuid`,
  ]);

  const { outcome } = decideSwipeOutcome({
    direction,
    alreadyConnected: !!conn,
    targetRequestedMe: !!incoming,
    targetLikesMe: !!targetPositive,
    myExistingRequestStatus: outgoing?.status ?? null,
  });

  if (outcome === "already_connected") {
    return { status: "connected", matched: true, connectionId: conn.id, notify: [] };
  }

  if (outcome === "recorded") {
    return { status: "recorded", matched: false, connectionId: null, notify: [] };
  }

  if (outcome === "accept_incoming") {
    // The target asked to connect; this positive swipe accepts it.
    await sql`UPDATE connection_requests SET status = 'accepted', updated_at = NOW() WHERE id = ${incoming.id}`;
    await updateActionStatusByReference(incoming.id, "accepted");
    const { id: connectionId, created } = await createConnection(swiperId, swipeeId, swipeeId);
    const notify = [];
    if (created) {
      const actorName = await firstNameOf(swiperId);
      notify.push({
        userId: swipeeId, // the original requester
        type: "connection_accepted",
        title: `🎉 ${actorName} accepted your connection request!`,
        message: "You're connected — say hi and set up a game!",
        referenceId: connectionId,
        referenceType: "connection",
        actorId: swiperId,
      });
    }
    return { status: "connected", matched: true, connectionId, notify };
  }

  if (outcome === "mutual_match") {
    const { id: connectionId, created } = await createConnection(swiperId, swipeeId, swiperId);
    const notify = [];
    if (created) {
      const swiperName = await firstNameOf(swiperId);
      const swipeeName = await firstNameOf(swipeeId);
      // Notify BOTH players — only the call that actually inserted the connection
      // reaches here, so there are no duplicate notifications on simultaneous likes.
      notify.push({
        userId: swipeeId,
        type: "connection_accepted",
        title: `🎉 You have a new connection with ${swiperName}!`,
        message: "You both want to play. Say hi and set up a game!",
        referenceId: connectionId,
        referenceType: "connection",
        actorId: swiperId,
      });
      notify.push({
        userId: swiperId,
        type: "connection_accepted",
        title: `🎉 You have a new connection with ${swipeeName}!`,
        message: "You both want to play. Say hi and set up a game!",
        referenceId: connectionId,
        referenceType: "connection",
        actorId: swipeeId,
      });
    }
    return { status: "connected", matched: true, connectionId, notify };
  }

  // outcome === "new_request" — create (or keep) a pending request.
  const [request] = await sql`
    INSERT INTO connection_requests (requester_id, recipient_id, status)
    VALUES (${swiperId}::uuid, ${swipeeId}::uuid, 'pending')
    ON CONFLICT (requester_id, recipient_id)
    DO UPDATE SET status = 'pending', updated_at = NOW()
    WHERE connection_requests.status <> 'pending'
    RETURNING id
  `;
  if (!request) {
    // Already pending — don't send a duplicate notification.
    return { status: "request_sent", matched: false, connectionId: null, notify: [] };
  }
  const actorName = await firstNameOf(swiperId);
  return {
    status: "request_sent",
    matched: false,
    connectionId: null,
    notify: [
      {
        userId: swipeeId,
        type: "connection_request",
        title: `⭐ ${actorName} wants to connect with you!`,
        message: "Accept to start playing together.",
        actionStatus: "pending",
        referenceId: request.id,
        referenceType: "connection_request",
        actorId: swiperId,
      },
    ],
  };
};

/**
 * Undo a swipe: remove the swipe row so the player returns to the caller's feed,
 * and drop any connection that swipe had formed (the match is no longer mutual).
 * Idempotent — deleting a non-existent swipe/connection is a no-op.
 */
export const removeSwipe = async (swiperId, swipeeId) => {
  await sql`
    DELETE FROM player_swipes
    WHERE swiper_id = ${swiperId}::uuid AND swipee_id = ${swipeeId}::uuid
  `;
  const [u1, u2] = [swiperId, swipeeId].sort();
  const [removedConn] = await sql`
    DELETE FROM player_connections
    WHERE user1_id = ${u1}::uuid AND user2_id = ${u2}::uuid
    RETURNING id
  `;
  // If a connection existed, drop the "new connection" notifications it produced
  // (both users) so undo doesn't leave a stale notification pointing at nothing.
  if (removedConn) {
    await deleteNotificationsByReference(removedConn.id);
  }
  // Retract a still-pending Super Like request + its notification.
  const [pending] = await sql`
    DELETE FROM connection_requests
    WHERE requester_id = ${swiperId}::uuid AND recipient_id = ${swipeeId}::uuid AND status = 'pending'
    RETURNING id
  `;
  if (pending) {
    await deleteNotificationsByReference(pending.id);
  }
  return { removed: true };
};

/**
 * Recipient accepts a pending connection request → create the connection and a
 * reciprocal like swipe (keeps decks consistent). Throws domain errors the
 * controller maps to HTTP codes.
 */
export const acceptConnectionRequest = async (requestId, recipientId) => {
  const [reqRow] = await sql`
    SELECT id, requester_id, recipient_id, status FROM connection_requests WHERE id = ${requestId}::uuid
  `;
  if (!reqRow) throw new Error("REQUEST_NOT_FOUND");
  if (reqRow.recipient_id !== recipientId) throw new Error("NOT_RECIPIENT");
  if (reqRow.status !== "pending") throw new Error("ALREADY_HANDLED");

  await sql`UPDATE connection_requests SET status = 'accepted', updated_at = NOW() WHERE id = ${requestId}::uuid`;
  const { id: connectionId } = await createConnection(
    reqRow.requester_id,
    reqRow.recipient_id,
    reqRow.requester_id,
  );
  await sql`
    INSERT INTO player_swipes (swiper_id, swipee_id, direction)
    VALUES (${recipientId}::uuid, ${reqRow.requester_id}::uuid, 'like')
    ON CONFLICT (swiper_id, swipee_id) DO UPDATE SET direction = 'like'
  `;
  const recipientName = await firstNameOf(recipientId);
  return { requesterId: reqRow.requester_id, recipientName, connectionId };
};

/**
 * Recipient declines a pending request → no connection; record a reciprocal pass
 * so the requester also leaves the recipient's deck. No notification to requester.
 */
export const declineConnectionRequest = async (requestId, recipientId) => {
  const [reqRow] = await sql`
    SELECT id, requester_id, recipient_id, status FROM connection_requests WHERE id = ${requestId}::uuid
  `;
  if (!reqRow) throw new Error("REQUEST_NOT_FOUND");
  if (reqRow.recipient_id !== recipientId) throw new Error("NOT_RECIPIENT");
  if (reqRow.status !== "pending") throw new Error("ALREADY_HANDLED");

  await sql`UPDATE connection_requests SET status = 'declined', updated_at = NOW() WHERE id = ${requestId}::uuid`;
  await sql`
    INSERT INTO player_swipes (swiper_id, swipee_id, direction)
    VALUES (${recipientId}::uuid, ${reqRow.requester_id}::uuid, 'pass')
    ON CONFLICT (swiper_id, swipee_id) DO UPDATE SET direction = 'pass'
  `;
  return { requesterId: reqRow.requester_id };
};

export const getUserConnections = async (userId) => {
  const rows = await sql`
    SELECT
      c.id            AS connection_id,
      c.created_at    AS connected_at,
      u.id            AS partner_id,
      p.first_name,
      p.last_name,
      p.city,
      p.reliability_score,
      p.respect_score,
      p.matches_played,
      COALESCE(
        json_agg(s.name ORDER BY s.name) FILTER (WHERE s.name IS NOT NULL),
        '[]'
      ) AS sports
    FROM player_connections c
    JOIN users u ON u.id = CASE
      WHEN c.user1_id = ${userId}::uuid THEN c.user2_id
      ELSE c.user1_id
    END
    JOIN profiles p ON p.user_id = u.id
    LEFT JOIN user_sports us ON us.user_id = u.id
    LEFT JOIN sports s ON s.id = us.sport_id
    WHERE c.user1_id = ${userId}::uuid OR c.user2_id = ${userId}::uuid
    GROUP BY c.id, c.created_at, u.id, p.first_name, p.last_name, p.city,
             p.reliability_score, p.respect_score, p.matches_played
    ORDER BY c.created_at DESC
  `;

  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const now = Date.now();

  return rows.map((r) => ({
    connectionId: r.connection_id,
    connectedAt: r.connected_at,
    isNew: now - new Date(r.connected_at).getTime() < ONE_DAY_MS,
    partner: {
      id: r.partner_id,
      displayName: [r.first_name, r.last_name].filter(Boolean).join(" "),
      city: r.city,
      sports: r.sports,
      reliabilityScore: r.reliability_score ?? 0,
      respectScore: r.respect_score ?? 0,
      matchesPlayed: r.matches_played ?? 0,
    },
  }));
};
