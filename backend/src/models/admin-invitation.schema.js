const mongoose = require("mongoose");

function createAdminInvitationSchema({ pgScoped = false } = {}) {
  const schema = new mongoose.Schema(
    {
      email: { type: String, required: true, trim: true, lowercase: true },
      tokenHash: { type: String, required: true, select: false, unique: true },
      status: { type: String, enum: ["pending", "revoked", "expired", "accepted"], default: "pending", required: true },
      expiresAt: { type: Date, required: true },
      issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      revokedAt: { type: Date, default: null },
      acceptedAt: { type: Date, default: null },
      acceptedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      stayId: { type: mongoose.Schema.Types.ObjectId, ref: "Stay", default: null, required: pgScoped },
    },
    { timestamps: true }
  );

  const pendingFields = pgScoped ? { stayId: 1, email: 1 } : { email: 1 };
  schema.index(pendingFields, { unique: true, partialFilterExpression: { status: "pending" } });
  if (pgScoped) schema.index({ stayId: 1, _id: -1 });
  return schema;
}

module.exports = createAdminInvitationSchema;
