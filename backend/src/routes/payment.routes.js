const express = require("express");
const router = express.Router();
const protect = require("../middlewares/auth.middleware");
const isAdmin = require("../middlewares/role.middleware");

const {
  createPayment,
  markPaymentAsPaid,
  getMyPayments,
  getAllPayments,
  deletePayment,
  createRazorpayOrder,
  verifyRazorpayPayment,
} = require("../controllers/payment.controller");

router.post("/", protect, isAdmin, createPayment);
router.patch("/:id/pay", protect, isAdmin, markPaymentAsPaid);
router.get("/", protect, isAdmin, getAllPayments);
router.delete("/:id", protect, isAdmin, deletePayment);

router.get("/me", protect, getMyPayments);

router.post("/:id/razorpay/order", protect, createRazorpayOrder);
router.post("/razorpay/verify", protect, verifyRazorpayPayment);

module.exports = router;
