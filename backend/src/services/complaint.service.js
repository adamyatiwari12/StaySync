const statuses = new Set(["open", "in_progress", "resolved"]);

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
