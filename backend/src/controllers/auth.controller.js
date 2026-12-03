const bcrypt = require("bcrypt");
const { roles, pgRoles } = require("../auth/roles");
const User = require("../models/User");
const Stay = require("../models/Stay");
const createUserSession = require("../utils/createUserSession");
const { validatePasswordStrength } = require("../utils/passwordValidator");

function hasCredentials(email, password) {
  return typeof email === "string" && email.trim() && typeof password === "string" && password.length > 0;
}

async function sendPasswordSession(res, user, password) {
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  res.set("Cache-Control", "no-store");
  return res.json({ message: "Login successful", ...createUserSession(user) });
}

const signUp = async (req, res) => {
  try {
    const { username, email, password, code } = req.body || {};

    if (!hasCredentials(email, password) || typeof username !== "string" || !username.trim() ||
        typeof code !== "string" || !code) {
      return res.status(400).json({ message: "All required fields missing" });
    }

    // Validate password strength
    const validation = validatePasswordStrength(password);
    if (!validation.isValid) {
      return res.status(400).json({ 
        message: "Password does not meet security requirements",
        errors: validation.errors 
      });
    }

    const stay = await Stay.findOne({ code });
    if (!stay) {
      return res.status(404).json({ message: "Invalid PG code" });
    }

    const existingUser = await User.findOne({
      email,
      stayId: stay._id
    });

    if (existingUser) {
      return res.status(409).json({ message: "User already exists in this PG" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      username,
      email,
      password: hashedPassword,
      role: roles.TENANT,
      stayId: stay._id
    });

    return res.status(201).json({
      message: "User registered successfully",
      ...createUserSession(user),
    });

  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Server error" });
  }
};


const signIn = async (req, res) => {
  try {
    const { email, password, code } = req.body || {};

    if (!hasCredentials(email, password) || typeof code !== "string" || !code) {
      return res.status(400).json({ message: "Email, password and PG code required" });
    }

    const stay = await Stay.findOne({ code });
    if (!stay) {
      return res.status(404).json({ message: "Invalid PG code" });
    }

    const user = await User.findOne({
      email,
      stayId: stay._id,
      role: { $in: pgRoles },
      disabledAt: null,
    }).select("+sessionVersion");

    return await sendPasswordSession(res, user, password);

  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Server error" });
  }
};

const signInAsSuperAdmin = async (req, res) => {
  const { email, password } = req.body || {};
  if (!hasCredentials(email, password) || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ message: "Valid email and password required" });
  }

  try {
    const user = await User.findOne({
      email: email.trim().toLowerCase(),
      role: roles.SUPER_ADMIN,
      stayId: null,
      disabledAt: null,
    }).select("+sessionVersion");
    return await sendPasswordSession(res, user, password);
  } catch {
    return res.status(500).json({ message: "Login failed" });
  }
};

module.exports = { signUp, signIn, signInAsSuperAdmin };
