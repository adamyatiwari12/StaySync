const mongoose = require("mongoose");
const { roles } = require("../auth/roles");

const userSchema = new mongoose.Schema(
  {
    stayId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Stay",
      default: null,
      required() {
        return this.role !== roles.SUPER_ADMIN;
      },
      validate: {
        validator(stayId) {
          return stayId == null || this.role !== roles.SUPER_ADMIN;
        },
        message: "Superadmins cannot belong to a PG",
      },
    },

    username: {
      type: String,
      required: true,
      trim: true
    }, 

    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true
    },

    password: {
      type: String,
      required: true
    },

    role: {
      type: String,
      enum: Object.values(roles),
      default: roles.TENANT
    },

    sessionVersion: { type: Number, default: 0, select: false },
    googleSubject: { type: String, select: false },
    disabledAt: { type: Date, default: null, select: false },
    restoreTenantOnAdminRemoval: { type: Boolean, default: false, select: false },

    phone: String,

    roomId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Room",
      default: null
    }
  },
  { timestamps: true }
);

userSchema.index({ email: 1, stayId: 1 }, { unique: true });
userSchema.index({ stayId: 1, role: 1, _id: 1 });
userSchema.index(
  { stayId: 1, googleSubject: 1 },
  { unique: true, partialFilterExpression: { googleSubject: { $type: "string" } } }
);

module.exports = mongoose.model("User", userSchema);
