const { isObjectIdOrHexString } = require("mongoose");
const PgCoAdminInvitation = require("../models/PgCoAdminInvitation");
const User = require("../models/User");
const { InvitationError } = require("../services/pg-admin-invitation.service");
const { PgCoAdminService, PgCoAdminError } = require("../services/pg-co-admin.service");
const createUserSession = require("../utils/createUserSession");

const service = new PgCoAdminService({ invitationModel: PgCoAdminInvitation, userModel: User });
const statusCodes = {
  invalid_input: 400,
  invalid_email: 400,
  invalid_password: 401,
  owner_protected: 403,
  not_found: 404,
  already_admin: 409,
  pending_exists: 409,
  not_pending: 409,
  account_changed: 409,
  unavailable_invitation: 410,
};

function validatedId(id) {
  if (!isObjectIdOrHexString(id)) throw new PgCoAdminError("invalid_input", "Invalid ID");
  return id;
}

function manage(status, action) {
  return async (req, res) => {
    try {
      return res.status(status).json(await action(req));
    } catch (error) {
      if (error instanceof PgCoAdminError || error instanceof InvitationError) {
        return res.status(statusCodes[error.code]).json({ message: error.message });
      }
      return res.status(500).json({ message: "Co-admin request failed" });
    }
  };
}

function cursor(req) {
  return req.query.before === undefined ? undefined : validatedId(req.query.before);
}

const listCoAdmins = manage(200, req => service.listAdmins(req.user, cursor(req)));
const issueCoAdminInvitation = manage(201, req => service.issueInvitation(req.user, req.body?.email));
const listCoAdminInvitations = manage(200, req => service.invitations.list(cursor(req), { stayId: req.user.stayId }));
const revokeCoAdminInvitation = manage(200, req => service.invitations.revoke(
  validatedId(req.params.id), req.user.userId, { stayId: req.user.stayId }
));
const removeCoAdmin = manage(200, req => service.removeAdmin(req.user, validatedId(req.params.id)));

function redeemCoAdminInvitation(req, res) {
  if (!process.env.JWT_SECRET) return res.status(503).json({ message: "Co-admin onboarding is temporarily unavailable" });
  res.set("Cache-Control", "no-store");
  return redeem(req, res);
}

const redeem = manage(201, async req => createUserSession(await service.redeem(req.body || {})));

module.exports = {
  listCoAdmins,
  issueCoAdminInvitation,
  listCoAdminInvitations,
  revokeCoAdminInvitation,
  removeCoAdmin,
  redeemCoAdminInvitation,
};
