/**
 * Socket.IO handler for match-related real-time events.
 *
 * Events emitted (server → client):
 *   match:join-request     → sent to match creator when someone requests to join
 *   match:request-accepted → sent to requester when creator accepts
 *   match:request-rejected → sent to requester when creator rejects
 *   match:cancelled        → sent to all accepted players when creator cancels
 *   match:full             → sent to match creator when match reaches max players
 *
 * Note: These events are emitted from the REST controller (matches.controller.js)
 * using getIO(). This handler file registers any client-side socket listeners
 * related to matches (e.g., joining a match room for live updates).
 */
export const registerMatchHandlers = (io, socket) => {
  /**
   * Client can join a match-specific room to receive live updates
   * about that match (e.g., new join requests, player count changes).
   */
  socket.on("match:subscribe", (matchId) => {
    if (matchId) {
      socket.join(`match:${matchId}`);
    }
  });

  /**
   * Client can leave a match-specific room.
   */
  socket.on("match:unsubscribe", (matchId) => {
    if (matchId) {
      socket.leave(`match:${matchId}`);
    }
  });
};
