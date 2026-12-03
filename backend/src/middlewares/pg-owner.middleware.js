const { roles } = require("../auth/roles");
const Stay = require("../models/Stay");
const User = require("../models/User");

// Runs after requirePgAdmin. Older PGs can predate the createdBy field.
async function requirePgOwner(req, res, next) {
  const { userId, stayId } = req.user;
  try {
    const stay = await Stay.findById(stayId).select("createdBy").lean();
    if (!stay) return res.status(404).json({ message: "PG not found" });

    const ownerId = stay.createdBy ?? (await User.findOne({ stayId, role: roles.PG_ADMIN, disabledAt: null })
      .sort({ _id: 1 }).select("_id").lean())?._id;
    if (String(ownerId) !== userId) {
      return res.status(403).json({ message: "Only the first PG admin can manage co-admins" });
    }
    next();
  } catch {
    return res.status(500).json({ message: "Unable to check PG ownership" });
  }
}

module.exports = requirePgOwner;
