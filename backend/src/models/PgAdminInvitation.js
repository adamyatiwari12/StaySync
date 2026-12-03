const mongoose = require("mongoose");
const createAdminInvitationSchema = require("./admin-invitation.schema");

module.exports = mongoose.model("PgAdminInvitation", createAdminInvitationSchema());
