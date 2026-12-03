const { randomBytes } = require("node:crypto");
const { hashInvitationToken } = require("../auth/invitation-token");

const lifetimeMs = 72 * 60 * 60 * 1000;
const pageSize = 25;

function normalizeInvitationEmail(email) {
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (address.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
    throw new InvitationError("invalid_email", "A valid invitation email is required");
  }
  return address;
}

class InvitationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function summarize(invitation, now) {
  const { _id, email, status, expiresAt, issuedBy, createdAt, revokedBy, revokedAt, acceptedBy, acceptedAt, stayId } = invitation;
  return {
    id: String(_id),
    email,
    status: status === "pending" && expiresAt <= now ? "expired" : status,
    expiresAt,
    issuedBy,
    createdAt,
    revokedBy,
    revokedAt,
    acceptedBy: acceptedBy ?? null,
    acceptedAt: acceptedAt ?? null,
    stayId: stayId ?? null,
  };
}

class PgAdminInvitationService {
  constructor(invitationModel) {
    this.invitationModel = invitationModel;
  }

  async list(before, scope = {}) {
    const filter = before ? { ...scope, _id: { $lt: before } } : scope;
    const rows = await this.invitationModel.find(filter).sort({ _id: -1 }).limit(pageSize + 1).lean();
    const page = rows.slice(0, pageSize);
    const now = new Date();
    return {
      invitations: page.map(invitation => summarize(invitation, now)),
      nextCursor: rows.length > pageSize ? String(page.at(-1)._id) : null,
    };
  }

  async issue(email, issuedBy, scope = {}) {
    const address = normalizeInvitationEmail(email);
    await this.invitationModel.init();
    const now = new Date();
    await this.invitationModel.updateOne(
      { ...scope, email: address, status: "pending", expiresAt: { $lte: now } },
      { $set: { status: "expired" } }
    );

    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashInvitationToken(token);
    try {
      const invitation = await this.invitationModel.create({
        ...scope, email: address, tokenHash, issuedBy, expiresAt: new Date(now.getTime() + lifetimeMs),
      });
      return { invitation: summarize(invitation, now), token };
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.email) {
        throw new InvitationError("pending_exists", "A pending invitation already exists for this email");
      }
      throw error;
    }
  }

  async revoke(id, revokedBy, scope = {}) {
    const now = new Date();
    const filter = { ...scope, _id: id };
    const revoked = await this.invitationModel.findOneAndUpdate(
      { ...filter, status: "pending", expiresAt: { $gt: now } },
      { $set: { status: "revoked", revokedAt: now, revokedBy } },
      { returnDocument: "after" }
    ).lean();
    if (revoked) return summarize(revoked, now);

    const current = await this.invitationModel.findOne(filter).lean();
    if (!current) throw new InvitationError("not_found", "Invitation not found");
    if (current.status === "revoked") return summarize(current, now);
    throw new InvitationError("not_pending", "Only pending invitations can be revoked");
  }
}

module.exports = { PgAdminInvitationService, InvitationError, normalizeInvitationEmail };
