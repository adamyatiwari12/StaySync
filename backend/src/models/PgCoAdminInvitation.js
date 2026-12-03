const mongoose = require("mongoose");
const createAdminInvitationSchema = require("./admin-invitation.schema");

module.exports = mongoose.model("PgCoAdminInvitation", createAdminInvitationSchema({ pgScoped: true }));
