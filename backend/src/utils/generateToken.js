const jwt = require("jsonwebtoken");

const generateToken = ({ userId, role, stayId, sessionVersion = 0 }) => {
  const payload = {
    userId,
    role,
    stayId: stayId || null,
    sessionVersion,
  };

  const secret = process.env.JWT_SECRET;

  return jwt.sign(payload, secret, { algorithm: "HS256", expiresIn: "24h" });
};

module.exports = generateToken;
module.exports.issueUserToken = user => generateToken({
  userId: user._id,
  role: user.role,
  stayId: user.stayId,
  sessionVersion: user.sessionVersion ?? 0,
});
