const Payment = require("../models/Payment");
const Room = require("../models/Room");
const User = require("../models/User");
const razorpay = require("../config/razorpay");
const { isObjectIdOrHexString } = require("mongoose");
const BillingService = require("../services/billing.service");
const { CheckoutService, CheckoutError } = require("../services/checkout.service");

const billingService = new BillingService({ paymentModel: Payment, roomModel: Room, userModel: User });
const checkoutService = razorpay && new CheckoutService(Payment, razorpay, process.env.RAZORPAY_KEY_SECRET?.trim());
const checkoutErrorStatus = { not_found: 404, invalid_amount: 400, invalid_payment: 400, bill_changed: 409 };

function sendCheckoutError(res, error, message) {
  if (error instanceof CheckoutError) {
    return res.status(checkoutErrorStatus[error.code]).json({ message: error.message });
  }
  console.error(message, error.message);
  return res.status(500).json({ message });
}

const createPayment = async (req, res) => {
  try {
    const { tenantId, roomId, amount, month, year } = req.body || {};
    if (!isObjectIdOrHexString(tenantId) || !isObjectIdOrHexString(roomId)) {
      return res.status(400).json({ message: "Valid resident and room IDs are required" });
    }

    const payment = await billingService.createBill(req.user.stayId, { tenantId, roomId, amount, month, year });
    if (!payment) {
      return res.status(400).json({ message: "The resident must be assigned to this room in your property" });
    }

    res.status(201).json(payment);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({
        message: "Payment already exists for this month",
      });
    }
    res.status(500).json({ message: "Failed to create payment" });
  }
};

const getMyPayments = async (req, res) => {
  const payments = await billingService.listResidentBills(req.user.stayId, req.user.userId);
  res.json(payments);
};

const getAllPayments = async (req, res) => {
  const payments = await billingService.listPropertyBills(req.user.stayId);
  res.json(payments);
};

const markPaymentAsPaid = async (req, res) => {
  const payment = await billingService.markAsPaid(req.user.stayId, req.params.id);

  if (!payment) {
    return res.status(404).json({ message: "Payment not found" });
  }

  res.json(payment);
};

const deletePayment = async (req, res) => {
  const payment = await billingService.deleteBill(req.user.stayId, req.params.id);

  if (!payment) {
    return res.status(404).json({ message: "Payment not found" });
  }

  res.json({ message: "Payment deleted" });
};

const createRazorpayOrder = async (req, res) => {
  if (!checkoutService) return res.status(503).json({ message: "Online checkout is not configured" });

  try {
    const order = await checkoutService.createOrder({
      paymentId: req.params.id,
      stayId: req.user.stayId,
      tenantId: req.user.userId,
    });

    res.json({ ...order, key: process.env.RAZORPAY_KEY_ID?.trim() });
  } catch (error) {
    sendCheckoutError(res, error, "Failed to create order");
  }
};

const verifyRazorpayPayment = async (req, res) => {
  if (!checkoutService) return res.status(503).json({ message: "Online checkout is not configured" });

  try {
    const {
      paymentId,
      razorpay_payment_id: razorpayPaymentId,
      razorpay_order_id: orderId,
      razorpay_signature: signature,
    } = req.body || {};
    if (!isObjectIdOrHexString(paymentId)) {
      return res.status(400).json({ message: "Invalid payment ID" });
    }

    const outcome = await checkoutService.verifyPayment({
      paymentId, stayId: req.user.stayId, tenantId: req.user.userId, orderId, razorpayPaymentId, signature,
    });

    res.json({ message: outcome === "already_paid" ? "Already paid" : "Payment successful" });
  } catch (error) {
    sendCheckoutError(res, error, "Payment verification failed");
  }
};

module.exports = {
  createPayment,
  getMyPayments,
  getAllPayments,
  markPaymentAsPaid,
  deletePayment,
  createRazorpayOrder,
  verifyRazorpayPayment,
};
