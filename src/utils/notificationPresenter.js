/**
 * notificationPresenter.js
 *
 * Single source of truth for how every notification type is presented.
 *
 * Responsibilities:
 *  - Compute `actions[]`  — buttons the frontend renders (label, style, actionKey)
 *  - Compute `iconType`   — semantic icon name the frontend maps to a real icon
 *  - Compute `tap`        — screen + params for card-body navigation
 *  - Compute `timeAgo`    — human-readable relative time (replaces the stored `meta` string)
 *
 * The frontend card is a dumb renderer:
 *   actions.map(a => <Button label={a.label} style={a.style}
 *                            onPress={() => callAction(notif.id, a.actionKey)} />)
 *
 * Action styles:
 *   "positive"    → green  (accept, confirm, join)
 *   "destructive" → red    (decline, cancel)
 *   "neutral"     → grey   (dismiss, view, chat)
 *
 * Icon types (frontend maps these to lucide-react-native icons):
 *   "match"       → CalendarClock / Trophy
 *   "chat"        → MessageSquare
 *   "connection"  → Users
 *   "venue"       → MapPin
 *   "system"      → Bell
 */

// ─── Time helper ──────────────────────────────────────────────────────────────

const timeAgo = (date) => {
  const diff = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

// ─── Action builders ──────────────────────────────────────────────────────────

const action = (actionKey, label, style) => ({ actionKey, label, style });

/**
 * Compute the actions array for a given notification type + current actionStatus.
 * Returns [] when the notification has already been acted upon.
 */
const computeActions = (type, actionStatus) => {
  // Already handled — show chat button for notifications that have a chat destination
  if (actionStatus && actionStatus !== "pending") {
    switch (type) {
      // Connection — opens personal DM
      case "connection_accepted":
      case "connection_request": // after you accept → chat with them
        return actionStatus === "accepted" || type === "connection_accepted"
          ? [action("chat", "Chat", "neutral")]
          : [];

      // Match/merge — opens the match group chat
      case "match_join_request": // after creator accepts → group chat
      case "match_request_accepted": // your request was accepted → group chat
      case "merge_accepted": // merge approved → group chat
        return [action("chat", "Chat", "neutral")];

      // Play Call — after you accept, its own record already carries the
      // planning conversationId (see playCalls.service.js); "chat" here
      // is resolved the same generic way as every other type via
      // _resolveChatTarget's referenceType-aware lookup.
      case "play_call_received":
        return actionStatus === "accepted" ? [action("chat", "Chat", "neutral")] : [];

      default:
        return [];
    }
  }

  switch (type) {
    case "match_join_request":
      return [action("accept", "Accept", "positive"), action("decline", "Decline", "destructive")];

    case "connection_request":
      return [action("accept", "Accept", "positive"), action("decline", "Decline", "destructive")];

    case "connection_accepted":
      return [action("chat", "Chat", "neutral")];

    case "play_call_received":
      return [action("accept", "Accept", "positive"), action("decline", "Decline", "destructive")];

    case "play_call_accepted":
      return [action("chat", "Chat", "neutral")];

    case "merge_request":
      return [
        action("accept", "Accept Merge", "positive"),
        action("decline", "Decline", "destructive"),
      ];

    case "match_request_accepted":
    case "merge_accepted":
      return [action("chat", "Chat", "neutral")];

    case "match_request_rejected":
    case "merge_declined":
    case "match_cancelled":
    case "match_updated":
    case "match_full":
    case "booking_confirmed":
    case "booking_cancelled":
    case "new_message":
    case "group_joined_via_invite":
    case "system":
    default:
      return [];
  }
};

// ─── Icon type map ─────────────────────────────────────────────────────────────

const computeIconType = (type) => {
  switch (type) {
    case "match_join_request":
    case "match_request_accepted":
    case "match_request_rejected":
    case "match_cancelled":
    case "match_updated":
    case "match_full":
    case "merge_request":
    case "merge_accepted":
    case "merge_declined":
      return "match";

    case "new_message":
      return "chat";

    case "booking_confirmed":
    case "booking_cancelled":
      return "venue";

    case "connection_request":
    case "play_call_received":
      return "connection";

    case "connection_accepted":
    case "group_joined_via_invite":
    case "play_call_accepted":
      return "chat"; // show chat icon since they can now message

    case "play_call_declined":
    case "play_call_expired":
      return "system";

    default:
      return "system";
  }
};

// ─── Tap navigation map ────────────────────────────────────────────────────────

/**
 * Returns a `tap` object that tells the frontend which screen to navigate to
 * when the notification card body is tapped (not a button).
 *
 * screen values are route names the mobile app understands.
 * params are passed as query params / route params.
 */
const computeTap = (type, referenceId, actorId) => {
  switch (type) {
    case "match_join_request":
      // Tapping a join-request opens the requester's public profile
      return actorId ? { screen: "user-profile", params: { userId: actorId } } : null;

    case "match_request_accepted":
    case "match_request_rejected":
      // Takes the requester to My Connections → My Matches tab (sent requests)
      return { screen: "my-connections", params: { tab: "my-matches", subTab: "sent" } };

    case "connection_accepted":
    case "connection_request":
      // "It's a match!" / new connection — tap opens the other player's profile.
      return actorId ? { screen: "user-profile", params: { userId: actorId } } : null;

    // Play Call (Phase P11.2) — "play-call" is a new tap.screen value,
    // following the exact same dispatch-table extension pattern as every
    // entry above. No mobile screen consumes it yet (P11.2 is
    // backend-only); a future phase wires the actual navigation.
    case "play_call_received":
    case "play_call_accepted":
    case "play_call_declined":
    case "play_call_expired":
      return referenceId ? { screen: "play-call", params: { playCallId: referenceId } } : null;

    case "match_cancelled":
    case "match_updated":
    case "match_full":
      // Takes the user to My Matches screen (created tab for creator, joined for others)
      return { screen: "my-matches", params: {} };

    case "booking_confirmed":
    case "booking_cancelled":
      return referenceId ? { screen: "booking-detail", params: { bookingId: referenceId } } : null;

    case "new_message":
    case "group_joined_via_invite":
      // referenceId is the conversationId
      return referenceId
        ? { screen: "conversation", params: { conversationId: referenceId } }
        : null;

    default:
      return null;
  }
};

// ─── Main presenter function ───────────────────────────────────────────────────

/**
 * Takes a raw notification DB row (already camelCased by formatNotification)
 * plus optional actor info, and returns the full presentation-ready object.
 *
 * @param {object} notification - Output of formatNotification()
 * @param {object|null} actor   - { id, displayName, photoUrl } or null
 * @returns {object} Presentation-ready notification
 */
export const presentNotification = (notification, actor = null) => {
  const { id, type, title, message, isRead, actionStatus, referenceId, actorId, createdAt } =
    notification;

  return {
    id,
    type,
    title,
    message,
    isRead,
    actionStatus: actionStatus ?? null,
    timeAgo: timeAgo(createdAt),
    createdAt,

    // Presentation computed fields
    iconType: computeIconType(type),
    actions: computeActions(type, actionStatus),
    tap: computeTap(type, referenceId, actorId),

    // Actor (who triggered the notification)
    actor: actor
      ? { id: actor.id ?? actorId, displayName: actor.displayName, photoUrl: actor.photoUrl }
      : null,
  };
};
