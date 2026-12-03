const express = require("express");
const { signUp, signIn } = require("../controllers/auth.controller");
const { signInWithGoogle, linkGoogle, getGoogleLink } = require("../controllers/google-auth.controller");
const protect = require("../middlewares/auth.middleware");

const router = express.Router();

router.post("/signup", signUp);
router.post("/signin", signIn);
router.post("/google", signInWithGoogle);
router.get("/google/status", protect, getGoogleLink);
router.post("/google/link", protect, linkGoogle);

module.exports = router;
