import {
  getDiscoverPlayers,
  recordSwipe,
  removeSwipe,
  getUserConnections,
} from "../services/discover.service.js";
import { notifyUser } from "../utils/notify.js";
import { validateSwipeInput, validateSwipeTarget } from "../utils/discoverValidation.js";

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
  const inputError = validateSwipeInput(req.userId, swipeeId, direction);
  if (inputError) {
    return res.status(400).json({ error: inputError });
  }
  try {
    const result = await recordSwipe(req.userId, swipeeId, direction);

    // recordSwipe decides who (if anyone) to notify in real time: the recipient
    // of a new Super Like request, or the other party of an instant connection.
    if (result.notify) {
      notifyUser(result.notify.userId, result.notify).catch((err) =>
        console.error("swipe notify error:", err.message),
      );
    }

    res.json(result);
  } catch (err) {
    console.error("swipe error:", err);
    res.status(500).json({ error: "Failed to record swipe" });
  }
};

export const unswipe = async (req, res) => {
  const { swipeeId } = req.params;
  const targetError = validateSwipeTarget(req.userId, swipeeId);
  if (targetError) {
    return res.status(400).json({ error: targetError });
  }
  try {
    const result = await removeSwipe(req.userId, swipeeId);
    res.json(result);
  } catch (err) {
    console.error("unswipe error:", err);
    res.status(500).json({ error: "Failed to undo swipe" });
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
