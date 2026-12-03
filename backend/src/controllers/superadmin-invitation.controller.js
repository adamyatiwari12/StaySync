const { isObjectIdOrHexString } = require("mongoose");
const PgAdminInvitation = require("../models/PgAdminInvitation");
const { PgAdminInvitationService, InvitationError } = require("../services/pg-admin-invitation.service");

const invitationService = new PgAdminInvitationService(PgAdminInvitation);
const statusCodes = { invalid_email: 400, not_found: 404, pending_exists: 409, not_pending: 409 };

function sendError(res, error) {
  if (error instanceof InvitationError) return res.status(statusCodes[error.code]).json({ message: error.message });
  return res.status(500).json({ message: "Invitation request failed" });
}

async function listInvitations(req, res) {
  const { before } = req.query;
  if (before !== undefined && !isObjectIdOrHexString(before)) {
    return res.status(400).json({ message: "Invalid invitation cursor" });
  }

  try {
    return res.json(await invitationService.list(before));
  } catch (error) {
    return sendError(res, error);
  }
}

async function issueInvitation(req, res) {
  try {
    return res.status(201).json(await invitationService.issue(req.body?.email, req.user.userId));
  } catch (error) {
    return sendError(res, error);
  }
}

async function revokeInvitation(req, res) {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) return res.status(400).json({ message: "Invalid invitation ID" });

  try {
    return res.json(await invitationService.revoke(id, req.user.userId));
  } catch (error) {
    return sendError(res, error);
  }
}

module.exports = { listInvitations, issueInvitation, revokeInvitation };
