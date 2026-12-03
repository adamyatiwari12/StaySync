const express = require("express");
const router = express.Router();
const protect = require("../middlewares/auth.middleware");
const { requirePgAdmin, requirePgMember } = require("../middlewares/role.middleware");

const {
  createPayment,
  markPaymentAsPaid,
  getMyPayments,
  getAllPayments,
  deletePayment,
  createRazorpayOrder,
  verifyRazorpayPayment,
} = require("../controllers/payment.controller");

router.post("/", protect, requirePgAdmin, createPayment);
router.patch("/:id/pay", protect, requirePgAdmin, markPaymentAsPaid);
router.get("/", protect, requirePgAdmin, getAllPayments);
router.delete("/:id", protect, requirePgAdmin, deletePayment);

router.get("/me", protect, requirePgMember, getMyPayments);

router.post("/:id/razorpay/order", protect, requirePgMember, createRazorpayOrder);
router.post("/razorpay/verify", protect, requirePgMember, verifyRazorpayPayment);

module.exports = router;
