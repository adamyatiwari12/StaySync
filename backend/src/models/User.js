const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    stayId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Stay",
      required: true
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
      enum: ["admin", "tenant", "super_admin"],
      default: "tenant"
    },

    sessionVersion: { type: Number, default: 0, select: false },
    googleSubject: { type: String, select: false },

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
userSchema.index(
  { stayId: 1, googleSubject: 1 },
  { unique: true, partialFilterExpression: { googleSubject: { $type: "string" } } }
);

module.exports = mongoose.model("User", userSchema);
