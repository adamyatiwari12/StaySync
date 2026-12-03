require("dotenv").config();

const { readFileSync } = require("node:fs");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const { roles } = require("../auth/roles");
const User = require("../models/User");
const connectDB = require("../config/db");
const { validateSuperAdminPassword } = require("../utils/passwordValidator");

async function createSuperAdmin() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || process.stdin.isTTY) {
    throw new Error("Usage: pipe the password on stdin to node src/scripts/create-superadmin.js <email>");
  }

  const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
  const { isValid, errors } = validateSuperAdminPassword(password);
  if (!isValid) throw new Error(errors.join("\n"));

  await connectDB();
  try {
    await User.init();
    await User.create({
      email,
      username: "superadmin",
      password: await bcrypt.hash(password, 12),
      role: roles.SUPER_ADMIN,
    });
    console.log("Superadmin account created.");
  } catch (error) {
    if (error.code === 11000) throw new Error("A platform account with this email already exists");
    throw new Error("Unable to create the superadmin account");
  } finally {
    await mongoose.disconnect();
  }
}

createSuperAdmin().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
