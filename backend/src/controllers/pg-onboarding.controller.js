const PgAdminInvitation = require("../models/PgAdminInvitation");
const Stay = require("../models/Stay");
const User = require("../models/User");
const { PgOnboardingService, PgOnboardingError } = require("../services/pg-onboarding.service");
const createUserSession = require("../utils/createUserSession");

const service = new PgOnboardingService({ invitationModel: PgAdminInvitation, stayModel: Stay, userModel: User });
const statusCodes = { invalid_input: 400, unavailable_invitation: 410, pg_code_taken: 409 };

async function redeemPgInvitation(req, res) {
  if (!process.env.JWT_SECRET) {
    return res.status(503).json({ message: "PG onboarding is temporarily unavailable" });
  }

  try {
    const { stay, admin } = await service.redeem(req.body || {});
    res.set("Cache-Control", "no-store");
    return res.status(201).json({
      stay: { id: stay.id, name: stay.name, code: stay.code, address: stay.address },
      ...createUserSession(admin),
    });
  } catch (error) {
    if (error instanceof PgOnboardingError) {
      return res.status(statusCodes[error.code]).json({ message: error.message });
    }
    return res.status(500).json({ message: "PG onboarding failed" });
  }
}

module.exports = redeemPgInvitation;
