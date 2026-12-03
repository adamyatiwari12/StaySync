const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");

const currency = "INR";

class CheckoutError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function billAmountInPaise(bill) {
  const amount = Math.round(bill.amount * 100);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new CheckoutError("invalid_amount", "Invalid bill amount");
  }
  return amount;
}

class CheckoutService {
  constructor(paymentModel, gateway, keySecret) {
    this.paymentModel = paymentModel;
    this.gateway = gateway;
    this.keySecret = keySecret;
  }

  async createOrder({ paymentId, stayId, tenantId }) {
    const pendingBill = { _id: paymentId, stayId, tenantId, status: "pending" };
    const bill = await this.paymentModel.findOne(pendingBill);
    if (!bill) {
      throw new CheckoutError("not_found", "Payment not found");
    }

    const amount = billAmountInPaise(bill);
    if (bill.razorpayOrderId) {
      return { orderId: bill.razorpayOrderId, amount, currency };
    }

    const order = await this.gateway.orders.create({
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

  async verifyPayment({ paymentId, stayId, tenantId, orderId, razorpayPaymentId, signature }) {
    if (typeof orderId !== "string" || !orderId ||
        typeof razorpayPaymentId !== "string" || !razorpayPaymentId ||
        typeof signature !== "string" || signature.length !== 64 || /[^a-f0-9]/i.test(signature)) {
      throw new CheckoutError("invalid_payment", "Invalid payment confirmation");
    }

    const ownedBill = { _id: paymentId, stayId, tenantId };
    const bill = await this.paymentModel.findOne(ownedBill);
    if (!bill) throw new CheckoutError("not_found", "Payment not found");

    if (!bill.razorpayOrderId || bill.razorpayOrderId !== orderId) {
      throw new CheckoutError("invalid_payment", "Order does not match this bill");
    }
    const expectedSignature = createHmac("sha256", this.keySecret)
      .update(`${bill.razorpayOrderId}|${razorpayPaymentId}`).digest();
    if (!timingSafeEqual(expectedSignature, Buffer.from(signature, "hex"))) {
      throw new CheckoutError("invalid_payment", "Invalid signature");
    }

    if (bill.status === "paid") {
      if (bill.razorpayPaymentId === razorpayPaymentId) return "already_paid";
      throw new CheckoutError("bill_changed", "Bill is already marked as paid");
    }

    const amount = billAmountInPaise(bill);
    const payment = await this.gateway.payments.fetch(razorpayPaymentId);
    if (payment?.id !== razorpayPaymentId || payment.order_id !== bill.razorpayOrderId ||
        payment.amount !== amount || payment.currency !== currency) {
      throw new CheckoutError("invalid_payment", "Payment details do not match this bill");
    }
    if (payment.status !== "captured" || payment.amount_refunded !== 0) {
      throw new CheckoutError("bill_changed", "Payment must be captured and unrefunded to settle the bill");
    }

    try {
      const settled = await this.paymentModel.findOneAndUpdate(
        { ...ownedBill, status: "pending", razorpayOrderId: bill.razorpayOrderId, amount: bill.amount },
        { $set: { status: "paid", paidAt: new Date(), paymentMethod: "razorpay", razorpayPaymentId } }
      );
      if (settled) return "settled";
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.razorpayPaymentId) {
        throw new CheckoutError("bill_changed", "Payment has already been applied to a bill");
      }
      throw error;
    }

    const current = await this.paymentModel.findOne(ownedBill);
    if (current?.status === "paid" && current.razorpayPaymentId === razorpayPaymentId) {
      return "already_paid";
    }
    throw new CheckoutError("bill_changed", "Bill changed; refresh payment status");
  }
}

module.exports = { CheckoutService, CheckoutError };
