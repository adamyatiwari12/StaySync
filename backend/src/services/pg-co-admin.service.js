const bcrypt = require("bcrypt");
const { Types } = require("mongoose");
const { hashInvitationToken, isInvitationToken } = require("../auth/invitation-token");
const { roles, pgRoles } = require("../auth/roles");
const { validatePasswordStrength } = require("../utils/passwordValidator");
const { PgAdminInvitationService, normalizeInvitationEmail } = require("./pg-admin-invitation.service");

const pageSize = 25;

class PgCoAdminError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function changedAccount() {
  return new PgCoAdminError("account_changed", "This account changed. Refresh and try again.");
}

function unavailableInvitation() {
  return new PgCoAdminError("unavailable_invitation", "This invitation is no longer available");
}

class PgCoAdminService {
  constructor({ invitationModel, userModel }) {
    this.invitationModel = invitationModel;
    this.userModel = userModel;
    this.invitations = new PgAdminInvitationService(invitationModel);
  }

  async listAdmins({ stayId, userId }, before) {
    const ids = { $ne: userId };
    if (before) ids.$lt = before;
    const records = await this.userModel.find({ _id: ids, stayId, role: roles.PG_ADMIN, disabledAt: null })
      .select("username email").sort({ _id: -1 }).limit(pageSize + 1).lean();
    const page = records.slice(0, pageSize);
    return {
      admins: page.map(({ _id, username, email }) => ({ id: String(_id), username, email })),
      nextCursor: records.length > pageSize ? String(page.at(-1)._id) : null,
    };
  }

  async issueInvitation({ stayId, userId }, inputEmail) {
    const email = normalizeInvitationEmail(inputEmail);
    if (await this.userModel.exists({ stayId, email, role: roles.PG_ADMIN, disabledAt: null })) {
      throw new PgCoAdminError("already_admin", "This person is already a PG admin");
    }
    return this.invitations.issue(email, userId, { stayId });
  }

  async removeAdmin({ stayId, userId }, id) {
    if (new Types.ObjectId(id).equals(userId)) {
      throw new PgCoAdminError("owner_protected", "The first PG admin cannot be removed");
    }
    const activeAdmin = { _id: id, stayId, role: roles.PG_ADMIN, disabledAt: null };
    const admin = await this.userModel.findOne(activeAdmin).select("+restoreTenantOnAdminRemoval +sessionVersion").lean();
    if (!admin) throw new PgCoAdminError("not_found", "Co-admin not found");

    const returnToTenant = admin.restoreTenantOnAdminRemoval === true;
    const update = returnToTenant
      ? { role: roles.TENANT, restoreTenantOnAdminRemoval: false }
      : { disabledAt: new Date() };
    const membership = await this.userModel.findOneAndUpdate(
      { ...activeAdmin, sessionVersion: admin.sessionVersion ?? null },
      { $set: update, $inc: { sessionVersion: 1 } },
      { returnDocument: "after" }
    ).select("role +disabledAt").lean();
    if (!membership) throw changedAccount();
    return { id: String(membership._id), role: membership.role, disabledAt: membership.disabledAt ?? null };
  }

  async redeem({ token, username, password }) {
    if (!isInvitationToken(token) || typeof password !== "string" || !password) {
      throw new PgCoAdminError("invalid_input", "An invitation token and password are required");
    }

    const pending = { tokenHash: hashInvitationToken(token), status: "pending" };
    const invitation = await this.invitationModel.findOne({ ...pending, expiresAt: { $gt: new Date() } }).lean();
    if (!invitation) throw unavailableInvitation();

    const account = await this.userModel.findOne({ stayId: invitation.stayId, email: invitation.email })
      .select("+disabledAt +sessionVersion").lean();
    if (account && !pgRoles.includes(account.role)) throw changedAccount();
    if (account?.role === roles.PG_ADMIN && !account.disabledAt) {
      throw new PgCoAdminError("already_admin", "This person is already a PG admin");
    }

    let newAdmin;
    if (account) {
      if (!(await bcrypt.compare(password, account.password))) {
        throw new PgCoAdminError("invalid_password", "Use the current password for this PG account");
      }
    } else {
      const name = typeof username === "string" ? username.trim() : "";
      if (!name || name.length > 80 || Buffer.byteLength(password, "utf8") > 72) {
        throw new PgCoAdminError("invalid_input", "Enter a name of up to 80 characters and a password of at most 72 bytes");
      }
      const validation = validatePasswordStrength(password);
      if (!validation.isValid) throw new PgCoAdminError("invalid_input", validation.errors[0]);
      newAdmin = { username: name, password: await bcrypt.hash(password, 10) };
    }

    await this.userModel.init();
    try {
      return await this.invitationModel.db.transaction(async session => {
        const acceptedBy = account?._id ?? new Types.ObjectId();
        const now = new Date();
        const accepted = await this.invitationModel.findOneAndUpdate(
          { ...pending, _id: invitation._id, expiresAt: { $gt: now } },
          { $set: { status: "accepted", acceptedAt: now, acceptedBy } },
          { session, returnDocument: "after" }
        );
        if (!accepted) throw unavailableInvitation();

        const { stayId, email } = accepted;
        if (!account) {
          const admin = new this.userModel({ ...newAdmin, _id: acceptedBy, stayId, email, role: roles.PG_ADMIN });
          return admin.save({ session });
        }

        const admin = await this.userModel.findOneAndUpdate(
          { _id: account._id, stayId, email, role: account.role, sessionVersion: account.sessionVersion ?? null },
          {
            $set: { role: roles.PG_ADMIN, disabledAt: null, restoreTenantOnAdminRemoval: account.role === roles.TENANT },
            $inc: { sessionVersion: 1 },
          },
          { session, returnDocument: "after" }
        ).select("+sessionVersion");
        if (!admin) throw changedAccount();
        return admin;
      });
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.email) throw changedAccount();
      throw error;
    }
  }
}

module.exports = { PgCoAdminService, PgCoAdminError };
