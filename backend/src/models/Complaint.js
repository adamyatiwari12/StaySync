const mongoose = require("mongoose");

const complaintSchema = new mongoose.Schema(
  {
    stayId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Stay",
      required: true
    },

    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },

    roomId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Room",
      required: true
    },

    category: String,

    description: {
      type: String,
      required: true
    },

    status: {
      type: String,
      enum: ["open", "in_progress", "resolved"],
      default: "open"
    },

    resolvedAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

complaintSchema.index({ stayId: 1, createdAt: -1 });
complaintSchema.index({ stayId: 1, tenantId: 1, createdAt: -1 });
complaintSchema.index({ stayId: 1, category: 1, createdAt: -1 });
complaintSchema.index({ stayId: 1, roomId: 1, createdAt: -1 });

module.exports = mongoose.model("Complaint", complaintSchema);
