import {
  getDiscoverPlayers,
  recordSwipe,
  getUserConnections,
} from "../services/discover.service.js";
import { notifyUser } from "../utils/notify.js";

export const listPlayers = async (req, res) => {
  try {
    const players = await getDiscoverPlayers(req.userId);
    res.json({ players });
  } catch (err) {
    console.error("listPlayers error:", err);
    res.status(500).json({ error: "Failed to fetch players" });
  }
};

export const swipe = async (req, res) => {
  const { swipeeId, direction } = req.body;
  if (!swipeeId || !["like", "pass", "superlike"].includes(direction)) {
    return res.status(400).json({ error: "swipeeId and direction (like/pass/superlike) required" });
  }
  try {
    const result = await recordSwipe(req.userId, swipeeId, direction);

    // On a mutual match, the *other* user (who liked earlier) gets no API
    // response — notify them in real time so the match isn't silent for them.
    if (result.matched) {
      notifyUser(swipeeId, {
        type: "connection_accepted",
        title: "It's a match! 🎉",
        message: "You both want to play. Say hi and set up a game!",
        referenceId: result.connectionId,
        referenceType: "connection",
        actorId: req.userId,
      }).catch((err) => console.error("match notify error:", err.message));
    }

    res.json(result);
  } catch (err) {
    console.error("swipe error:", err);
    res.status(500).json({ error: "Failed to record swipe" });
  }
};

export const listConnections = async (req, res) => {
  try {
    const connections = await getUserConnections(req.userId);
    res.json({ connections });
  } catch (err) {
    console.error("listConnections error:", err);
    res.status(500).json({ error: "Failed to fetch connections" });
  }
};
