const bcrypt = require("bcrypt");
const { OAuth2Client } = require("google-auth-library");
const Stay = require("../models/Stay");
const User = require("../models/User");
const { GoogleAuthService, GoogleAuthError } = require("../services/google-auth.service");
const createUserSession = require("../utils/createUserSession");

const googleAuth = new GoogleAuthService({
  userModel: User,
  stayModel: Stay,
  googleClient: new OAuth2Client(),
  clientId: process.env.GOOGLE_CLIENT_ID?.trim(),
  comparePassword: bcrypt.compare,
});

const errorStatus = {
  invalid_input: 400,
  invalid_credential: 401,
  invalid_password: 401,
  not_linked: 403,
  invalid_pg: 404,
  link_conflict: 409,
  unavailable: 503,
};

function sendError(res, error) {
  if (error instanceof GoogleAuthError) {
    return res.status(errorStatus[error.code]).json({ message: error.message });
  }
  return res.status(500).json({ message: "Google sign-in request failed" });
}

async function signInWithGoogle(req, res) {
  if (!req.is("application/json")) return res.status(415).json({ message: "Send Google credentials as JSON" });
  try {
    const { code, credential } = req.body || {};
    const user = await googleAuth.signIn({ code, credential });
    res.json({ message: "Login successful", ...createUserSession(user) });
  } catch (error) {
    sendError(res, error);
  }
}

async function linkGoogle(req, res) {
  if (!req.is("application/json")) return res.status(415).json({ message: "Send Google credentials as JSON" });
  try {
    const { password, credential } = req.body || {};
    await googleAuth.linkAccount({ ...req.user, password, credential });
    res.json({ linked: true });
  } catch (error) {
    sendError(res, error);
  }
}

async function getGoogleLink(req, res) {
  try {
    res.json({ linked: await googleAuth.isLinked(req.user) });
  } catch (error) {
    sendError(res, error);
  }
}

module.exports = { signInWithGoogle, linkGoogle, getGoogleLink };
