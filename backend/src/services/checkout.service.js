const { randomBytes } = require("node:crypto");

const currency = "INR";

class CheckoutError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class CheckoutService {
  constructor(paymentModel, orderGateway) {
    this.paymentModel = paymentModel;
    this.orderGateway = orderGateway;
  }

  async createOrder({ paymentId, stayId, tenantId }) {
    const pendingBill = { _id: paymentId, stayId, tenantId, status: "pending" };
    const bill = await this.paymentModel.findOne(pendingBill);
    if (!bill) {
      throw new CheckoutError("not_found", "Payment not found");
    }

    const amount = Math.round(bill.amount * 100);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new CheckoutError("invalid_amount", "Invalid bill amount");
    }
    if (bill.razorpayOrderId) {
      return { orderId: bill.razorpayOrderId, amount, currency };
    }

    const order = await this.orderGateway.create({
      amount,
      currency,
      receipt: `bill_${bill._id}_${randomBytes(5).toString("hex")}`,
    });
    if (typeof order?.id !== "string" || !order.id) {
      throw new Error("Razorpay did not return an order ID");
    }

    const unchangedBill = { ...pendingBill, amount: bill.amount };
    // A competing request can attach an order while Razorpay is responding.
    const attached = await this.paymentModel.findOneAndUpdate(
      { ...unchangedBill, razorpayOrderId: null },
      { $set: { razorpayOrderId: order.id } },
      { returnDocument: "after" }
    );
    const current = attached || await this.paymentModel.findOne(unchangedBill);
    if (!current?.razorpayOrderId) {
      throw new CheckoutError("bill_changed", "Bill changed; refresh before paying");
    }

    return { orderId: current.razorpayOrderId, amount, currency };
  }
}

module.exports = { CheckoutService, CheckoutError };
