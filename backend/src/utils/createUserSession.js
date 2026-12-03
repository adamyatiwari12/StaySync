const { issueUserToken } = require("./generateToken");

module.exports = function createUserSession(user) {
  return {
    token: issueUserToken(user),
    user: {
      id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      stayId: user.stayId ?? null,
    },
  };
};
