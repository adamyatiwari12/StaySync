const bcrypt = require("bcrypt");
const { Types } = require("mongoose");
const hashInvitationToken = require("../auth/invitation-token");
const { roles } = require("../auth/roles");
const { validatePasswordStrength } = require("../utils/passwordValidator");

class PgOnboardingError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function unavailableInvitation() {
  return new PgOnboardingError("unavailable_invitation", "This invitation is no longer available");
}

function trimmed(value) {
  return typeof value === "string" ? value.trim() : "";
}

class PgOnboardingService {
  constructor({ invitationModel, stayModel, userModel }) {
    this.invitationModel = invitationModel;
    this.stayModel = stayModel;
    this.userModel = userModel;
  }

  async redeem({ token, username, password, stayName, stayCode, address }) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new PgOnboardingError("invalid_input", "A valid invitation token is required");
    }

    const adminName = trimmed(username);
    const pgName = trimmed(stayName);
    const pgCode = trimmed(stayCode);
    const pgAddress = trimmed(address);
    if (!adminName || adminName.length > 80 || !pgName || pgName.length > 120) {
      throw new PgOnboardingError("invalid_input", "Enter an admin name of up to 80 characters and a PG name of up to 120 characters");
    }
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(pgCode)) {
      throw new PgOnboardingError("invalid_input", "Use up to 32 letters, numbers, hyphens, or underscores for the PG code");
    }
    if (address !== undefined && (typeof address !== "string" || pgAddress.length > 240)) {
      throw new PgOnboardingError("invalid_input", "Enter a PG address of up to 240 characters");
    }
    if (typeof password !== "string" || Buffer.byteLength(password, "utf8") > 72) {
      throw new PgOnboardingError("invalid_input", "A password of at most 72 bytes is required");
    }
    const validation = validatePasswordStrength(password);
    if (!validation.isValid) throw new PgOnboardingError("invalid_input", validation.errors[0]);

    const pendingInvitation = { tokenHash: hashInvitationToken(token), status: "pending" };
    if (!(await this.invitationModel.exists({ ...pendingInvitation, expiresAt: { $gt: new Date() } }))) {
      throw unavailableInvitation();
    }

    await Promise.all([this.stayModel.init(), this.userModel.init()]);
    const passwordHash = await bcrypt.hash(password, 10);
    try {
      return await this.invitationModel.db.transaction(async session => {
        const now = new Date();
        const stayId = new Types.ObjectId();
        const adminId = new Types.ObjectId();
        const invitation = await this.invitationModel.findOneAndUpdate(
          { ...pendingInvitation, expiresAt: { $gt: now } },
          { $set: { status: "accepted", acceptedAt: now, acceptedBy: adminId, stayId } },
          { session, returnDocument: "after" }
        );
        if (!invitation) throw unavailableInvitation();

        const stay = new this.stayModel({
          _id: stayId, name: pgName, code: pgCode, address: pgAddress || undefined, createdBy: adminId,
        });
        await stay.save({ session });

        const admin = new this.userModel({
          _id: adminId, username: adminName, email: invitation.email, password: passwordHash, role: roles.PG_ADMIN, stayId,
        });
        await admin.save({ session });
        return { stay, admin };
      });
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.code) {
        throw new PgOnboardingError("pg_code_taken", "This PG code is already in use");
      }
      throw error;
    }
  }
}

module.exports = { PgOnboardingService, PgOnboardingError };
