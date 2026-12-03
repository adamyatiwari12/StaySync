const express = require("express");
const protect = require("../middlewares/auth.middleware");
const { requireSuperAdmin } = require("../middlewares/role.middleware");
const {
  listInvitations,
  issueInvitation,
  revokeInvitation,
} = require("../controllers/superadmin-invitation.controller");

const router = express.Router();

router.use(protect, requireSuperAdmin, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/invitations", listInvitations);
router.post("/invitations", issueInvitation);
router.post("/invitations/:id/revoke", revokeInvitation);

module.exports = router;
