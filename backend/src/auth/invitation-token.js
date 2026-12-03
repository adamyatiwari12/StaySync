const { createHash } = require("node:crypto");

function hashInvitationToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function isInvitationToken(token) {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

module.exports = { hashInvitationToken, isInvitationToken };
