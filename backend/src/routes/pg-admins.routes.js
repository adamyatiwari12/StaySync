const express = require("express");
const protect = require("../middlewares/auth.middleware");
const { requirePgAdmin } = require("../middlewares/role.middleware");
const requirePgOwner = require("../middlewares/pg-owner.middleware");
const {
  listCoAdmins,
  issueCoAdminInvitation,
  listCoAdminInvitations,
  revokeCoAdminInvitation,
  removeCoAdmin,
} = require("../controllers/pg-co-admin.controller");

const router = express.Router();

router.use(protect, requirePgAdmin, requirePgOwner, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", listCoAdmins);
router.get("/invitations", listCoAdminInvitations);
router.post("/invitations", issueCoAdminInvitation);
router.post("/invitations/:id/revoke", revokeCoAdminInvitation);
router.post("/:id/revoke", removeCoAdmin);

module.exports = router;
