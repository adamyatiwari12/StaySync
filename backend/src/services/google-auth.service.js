const { pgRoles } = require("../auth/roles");

class GoogleAuthError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class GoogleAuthService {
  constructor({ userModel, stayModel, googleClient, clientId, comparePassword }) {
    this.userModel = userModel;
    this.stayModel = stayModel;
    this.googleClient = googleClient;
    this.clientId = clientId;
    this.comparePassword = comparePassword;
  }

  async signIn({ code, credential }) {
    if (typeof code !== "string" || !code.trim()) {
      throw new GoogleAuthError("invalid_input", "PG code is required");
    }
    const identity = await this.#verifyCredential(credential);
    const stay = await this.stayModel.findOne({ code }).select("_id");
    if (!stay) throw new GoogleAuthError("invalid_pg", "Invalid PG code");

    const user = await this.userModel.findOne({
      stayId: stay._id, role: { $in: pgRoles }, googleSubject: identity.sub, disabledAt: null,
    })
      .select("username email role stayId +sessionVersion");
    if (!user) {
      throw new GoogleAuthError("not_linked", "Sign in with your password and link Google in your profile first");
    }
    return user;
  }

  async isLinked({ userId, stayId }) {
    return Boolean(await this.userModel.exists({ _id: userId, stayId, disabledAt: null, googleSubject: { $type: "string" } }));
  }

  async linkAccount({ userId, stayId, password, credential }) {
    if (typeof password !== "string" || !password) {
      throw new GoogleAuthError("invalid_input", "Your current StaySync password is required");
    }
    const identity = await this.#verifyCredential(credential);
    const user = await this.userModel.findOne({ _id: userId, stayId, disabledAt: null }).select("email password +googleSubject");
    if (!user || !(await this.comparePassword(password, user.password))) {
      throw new GoogleAuthError("invalid_password", "Current password is incorrect");
    }

    if (user.googleSubject === identity.sub) return;
    if (user.googleSubject) throw new GoogleAuthError("link_conflict", "A Google account is already linked");
    if (identity.email_verified !== true || typeof identity.email !== "string" ||
        identity.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
      throw new GoogleAuthError("invalid_input", "Use a verified Google email that matches this StaySync account");
    }

    const currentAccount = { _id: userId, stayId, disabledAt: null, email: user.email, password: user.password };
    try {
      const result = await this.userModel.updateOne(
        { ...currentAccount, googleSubject: null },
        { $set: { googleSubject: identity.sub } }
      );
      if (result.modifiedCount) return;
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.googleSubject) {
        throw new GoogleAuthError("link_conflict", "This Google account is already linked in this PG");
      }
      throw error;
    }

    if (await this.userModel.exists({ ...currentAccount, googleSubject: identity.sub })) return;
    throw new GoogleAuthError("link_conflict", "The account changed while linking Google; try again");
  }

  async #verifyCredential(credential) {
    if (!this.clientId) throw new GoogleAuthError("unavailable", "Google sign-in is not configured");
    if (typeof credential !== "string" || !credential || credential.length > 8192) {
      throw new GoogleAuthError("invalid_input", "Google credential is required");
    }

    let identity;
    try {
      const ticket = await this.googleClient.verifyIdToken({ idToken: credential, audience: this.clientId });
      identity = ticket.getPayload();
    } catch {
      throw new GoogleAuthError("invalid_credential", "Google could not verify this sign-in");
    }
    if (typeof identity?.sub !== "string" || !identity.sub) {
      throw new GoogleAuthError("invalid_credential", "Google could not verify this sign-in");
    }
    return identity;
  }
}

module.exports = { GoogleAuthService, GoogleAuthError };
