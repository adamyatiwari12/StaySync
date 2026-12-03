const statuses = new Set(["open", "in_progress", "resolved"]);
const triageFields = "category description status createdAt roomId";
const dayMs = 24 * 60 * 60 * 1000;

class ComplaintError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class ComplaintService {
  constructor({ complaintModel, userModel, roomModel }) {
    this.complaintModel = complaintModel;
    this.userModel = userModel;
    this.roomModel = roomModel;
  }

  listPropertyComplaints(stayId) {
    return this.#complaintQuery({ stayId })
      .populate({ path: "tenantId", match: { stayId }, select: "username email" })
      .exec();
  }

  listResidentComplaints(stayId, tenantId) {
    return this.#complaintQuery({ stayId, tenantId }).exec();
  }

  #complaintQuery(filter) {
    return this.complaintModel.find(filter)
      .populate({ path: "roomId", match: { stayId: filter.stayId }, select: "roomNumber floor" })
      .sort({ createdAt: -1 });
  }

  getForTriage(stayId, complaintId) {
    return this.complaintModel.findOne({ _id: complaintId, stayId }).select(triageFields).lean().exec();
  }

  findRelatedOpenComplaints(stayId, complaint) {
    if (!complaint.category) return [];
    return this.#recentTriageRecords(stayId, complaint._id, {
      category: complaint.category,
      status: { $in: ["open", "in_progress"] },
      createdAt: { $gte: new Date(Date.now() - 14 * dayMs) },
    });
  }

  getRoomHistory(stayId, complaint) {
    if (!complaint.roomId) return [];
    return this.#recentTriageRecords(stayId, complaint._id, {
      roomId: complaint.roomId,
      createdAt: { $gte: new Date(Date.now() - 30 * dayMs) },
    });
  }

  #recentTriageRecords(stayId, complaintId, criteria) {
    return this.complaintModel.find({ ...criteria, stayId, _id: { $ne: complaintId } })
      .select(triageFields).sort({ createdAt: -1 }).limit(5).lean().exec();
  }

  async submitComplaint(stayId, tenantId, { category, description }) {
    const tenant = await this.userModel.findOne({ _id: tenantId, stayId, role: "tenant" }).select("roomId");
    if (!tenant) throw new ComplaintError("access_denied", "Access denied");

    if (!tenant.roomId || !(await this.roomModel.exists({ _id: tenant.roomId, stayId }))) {
      throw new ComplaintError("missing_room", "You are not assigned to any room");
    }

    return this.complaintModel.create({ stayId, tenantId: tenant._id, roomId: tenant.roomId, category, description });
  }

  async updateStatus(stayId, complaintId, status) {
    if (!statuses.has(status)) throw new ComplaintError("invalid_status", "Invalid status");

    const complaint = await this.complaintModel.findOneAndUpdate(
      { _id: complaintId, stayId },
      { $set: { status, resolvedAt: status === "resolved" ? new Date() : null } },
      { returnDocument: "after" }
    );
    if (!complaint) throw new ComplaintError("not_found", "Complaint not found");
    return complaint;
  }
}

module.exports = { ComplaintService, ComplaintError };
