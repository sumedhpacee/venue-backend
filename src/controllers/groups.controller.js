import {
  createGroup as createGroupService,
  getMyGroups as getMyGroupsService,
  addMemberToGroup as addMemberToGroupService,
} from "../services/groups.service.js";

export const createGroup = async (req, res) => {
  const { name, sportName, description, avatarColor } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "name is required" });
  }
  try {
    const group = await createGroupService({
      creatorId: req.userId,
      name: name.trim(),
      sportName: sportName || null,
      description: description || null,
      avatarColor: avatarColor || null,
    });
    return res.status(201).json({ group });
  } catch (err) {
    console.error("createGroup error:", err);
    return res.status(500).json({ error: err.message || "Failed to create group" });
  }
};

export const getMyGroups = async (req, res) => {
  try {
    const groups = await getMyGroupsService(req.userId);
    return res.json({ groups });
  } catch (err) {
    console.error("getMyGroups error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch groups" });
  }
};

const ADD_MEMBER_ERROR_MAP = {
  GROUP_NOT_FOUND: { status: 404, message: "Group not found" },
  USER_NOT_FOUND: { status: 404, message: "User not found" },
  CANNOT_ADD_SELF: { status: 400, message: "You cannot add yourself" },
  NOT_A_MEMBER: { status: 403, message: "Only group members can add others" },
  NOT_CONNECTED: { status: 403, message: "You can only add players you are connected with" },
  GROUP_FULL: { status: 400, message: "This group is full" },
};

export const addMember = async (req, res) => {
  const { groupId } = req.params;
  const { userId } = req.body;
  if (!userId) {
    return res.status(400).json({ error: "userId is required" });
  }
  try {
    const result = await addMemberToGroupService(groupId, req.userId, userId);
    if (result.alreadyMember) {
      return res.status(200).json({ alreadyMember: true });
    }
    return res.status(201).json(result);
  } catch (err) {
    const mapped = ADD_MEMBER_ERROR_MAP[err.message];
    if (mapped) return res.status(mapped.status).json({ error: mapped.message });
    console.error("addMember error:", err);
    return res.status(500).json({ error: "Failed to add member" });
  }
};
