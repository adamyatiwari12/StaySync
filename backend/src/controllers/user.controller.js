const bcrypt = require("bcrypt");
const { roles } = require("../auth/roles");
const User = require("../models/User");
const { validatePasswordStrength, validateSuperAdminPassword } = require("../utils/passwordValidator");
const { issueUserToken } = require("../utils/generateToken");

const getTenants = async (req, res) => {
  try {
    const tenants = await User.find({
      stayId: req.user.stayId,
      role: "tenant"
    })
      .select("-password")
      .populate("roomId");

    res.status(200).json(tenants);
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const updateProfile = async (req, res) => {
  try {
    const { name, email, phone } = req.body;

    const user = await User.findById(req.user.userId || req.user._id);

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    user.name = name || user.name;
    user.email = email || user.email;
    user.phone = phone || user.phone;

    await user.save();

    res.status(200).json({
      message: "Profile updated successfully",
      user: {
        _id: user._id,
        username: user.username,
        email: user.email,
        name: user.name,
        phone: user.phone,
        role: user.role
      }
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId || req.user._id)
      .select("-password")
      .populate("roomId", "roomNumber floor rentAmount capacity");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json(user);
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (typeof currentPassword !== "string" || !currentPassword || typeof newPassword !== "string" || !newPassword) {
      return res.status(400).json({ message: "Current and new passwords are required" });
    }
    if (req.user.role === roles.SUPER_ADMIN && Buffer.byteLength(currentPassword, "utf8") > 72) {
      return res.status(400).json({ message: "Current password must be at most 72 bytes" });
    }

    const user = await User.findById(req.user.userId || req.user._id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }

    // Validate that new password is different from current password
    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      return res.status(400).json({ message: "New password must be different from current password" });
    }

    // Validate password strength
    const isSuperAdmin = user.role === roles.SUPER_ADMIN;
    const validation = isSuperAdmin
      ? validateSuperAdminPassword(newPassword)
      : validatePasswordStrength(newPassword);
    if (!validation.isValid) {
      return res.status(400).json({ 
        message: "Password does not meet security requirements",
        errors: validation.errors 
      });
    }

    const password = await bcrypt.hash(newPassword, isSuperAdmin ? 12 : 10);
    const updated = await User.findOneAndUpdate(
      { _id: user._id, password: user.password, disabledAt: null },
      { $set: { password }, $inc: { sessionVersion: 1 } },
      { returnDocument: "after" }
    ).select("role stayId +sessionVersion");
    if (!updated) {
      return res.status(409).json({ message: "Password has already changed; sign in again" });
    }

    res.status(200).json({ message: "Password updated successfully", token: issueUserToken(updated) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = {
  getTenants,
  updateProfile,
  getProfile,
  changePassword,
};
