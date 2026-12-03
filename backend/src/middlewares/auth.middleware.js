const jwt = require("jsonwebtoken");
const { isObjectIdOrHexString } = require("mongoose");
const User = require("../models/User");
const { roles, pgRoles } = require("../auth/roles");

function hasValidScope({ role, stayId }) {
  if (role === roles.SUPER_ADMIN) return stayId == null;
  return pgRoles.includes(role) && isObjectIdOrHexString(stayId);
}

const protect = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Not authorized, no token" });
  }

  let decoded;
  try {
    decoded = jwt.verify(authHeader.slice(7), process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }

  const sessionVersion = decoded?.sessionVersion ?? 0;
  if (!isObjectIdOrHexString(decoded?.userId) || !hasValidScope(decoded) || !Number.isFinite(decoded.exp) ||
      !Number.isSafeInteger(sessionVersion) || sessionVersion < 0) {
    return res.status(401).json({ message: "Invalid token payload" });
  }

  let user;
  try {
    user = await User.findById(decoded.userId).select("role stayId +sessionVersion +disabledAt").lean();
  } catch {
    return res.status(500).json({ message: "Unable to verify session" });
  }

  if (!user || user.disabledAt != null || (user.sessionVersion ?? 0) !== sessionVersion || user.role !== decoded.role ||
      String(user.stayId ?? "") !== String(decoded.stayId ?? "")) {
    return res.status(401).json({ message: "Session no longer valid; sign in again" });
  }

  req.user = {
    userId: String(user._id),
    role: user.role,
    stayId: user.stayId ? String(user.stayId) : null,
  };
  next();
};

module.exports = protect;
