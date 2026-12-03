class BillingService {
  constructor({ paymentModel, roomModel, userModel }) {
    this.paymentModel = paymentModel;
    this.roomModel = roomModel;
    this.userModel = userModel;
  }

  async createBill(stayId, { tenantId, roomId, amount, month, year }) {
    const [tenant, room] = await Promise.all([
      this.userModel.exists({ _id: tenantId, stayId, role: "tenant", roomId }),
      this.roomModel.exists({ _id: roomId, stayId }),
    ]);
    if (!tenant || !room) return null;

    return this.paymentModel.create({ stayId, tenantId, roomId, amount, month, year });
  }

  listPropertyBills(stayId) {
    return this.#billQuery({ stayId })
      .populate({ path: "tenantId", match: { stayId }, select: "username email" })
      .exec();
  }

  listResidentBills(stayId, tenantId) {
    return this.#billQuery({ stayId, tenantId }).exec();
  }

  #billQuery(filter) {
    return this.paymentModel.find(filter)
      .populate({ path: "roomId", match: { stayId: filter.stayId }, select: "roomNumber" })
      .sort({ year: -1, month: -1 });
  }

  async markAsPaid(stayId, paymentId) {
    const filter = { _id: paymentId, stayId };
    const updated = await this.paymentModel.findOneAndUpdate(
      { ...filter, status: "pending" },
      { $set: { status: "paid", paidAt: new Date(), paymentMethod: "manual" } },
      { returnDocument: "after" }
    );
    return updated ?? this.paymentModel.findOne(filter);
  }

  async deleteBill(stayId, paymentId) {
    return this.paymentModel.findOneAndDelete({ _id: paymentId, stayId });
  }
}

module.exports = BillingService;
