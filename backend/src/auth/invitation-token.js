const { createHash } = require("node:crypto");

function hashInvitationToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

module.exports = hashInvitationToken;
