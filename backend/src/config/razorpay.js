const Razorpay = require("razorpay");

const keyId = process.env.RAZORPAY_KEY_ID?.trim();
const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

module.exports = keyId && keySecret
  ? new Razorpay({ key_id: keyId, key_secret: keySecret })
  : null;
