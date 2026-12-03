const { roles, pgRoles } = require("../auth/roles");

// Runs after protect has verified the role and scope against the current account.
function requirePgRole(allowedRoles, message) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: "Unauthorized" });
    if (!req.user.stayId || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message });
    }
    next();
  };
}

const requirePgAdmin = requirePgRole([roles.PG_ADMIN], "PG admin access only");
const requirePgMember = requirePgRole(pgRoles, "PG member access only");

module.exports = { requirePgAdmin, requirePgMember };
