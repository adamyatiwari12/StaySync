const express = require("express");
const { signUp, signIn, signInAsSuperAdmin } = require("../controllers/auth.controller");
const { signInWithGoogle, linkGoogle, getGoogleLink } = require("../controllers/google-auth.controller");
const redeemPgInvitation = require("../controllers/pg-onboarding.controller");
const { redeemCoAdminInvitation } = require("../controllers/pg-co-admin.controller");
const protect = require("../middlewares/auth.middleware");
const { requirePgMember } = require("../middlewares/role.middleware");

const router = express.Router();

router.post("/signup", signUp);
router.post("/signin", signIn);
router.post("/superadmin/signin", signInAsSuperAdmin);
router.post("/pg-onboarding", redeemPgInvitation);
router.post("/co-admin-onboarding", redeemCoAdminInvitation);
router.post("/google", signInWithGoogle);
router.get("/google/status", protect, requirePgMember, getGoogleLink);
router.post("/google/link", protect, requirePgMember, linkGoogle);

module.exports = router;
