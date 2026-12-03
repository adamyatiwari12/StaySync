const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const mongoose = require("mongoose");
const Payment = require("../src/models/Payment");
const { CheckoutService } = require("../src/services/checkout.service");

const uri = process.env.PAYMENT_TEST_MONGO_URI;

test("checkout order persistence", { skip: !uri && "Set PAYMENT_TEST_MONGO_URI", timeout: 15000 }, async t => {
  await mongoose.connect(uri, {
    dbName: `staysync_checkout_test_${randomUUID()}`,
    serverSelectionTimeoutMS: 5000,
  });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Payment.init();

  const stayId = new mongoose.Types.ObjectId();
  const tenantId = new mongoose.Types.ObjectId();
  const roomId = new mongoose.Types.ObjectId();
  async function createBill(month) {
    const bill = await Payment.create({ stayId, tenantId, roomId, month, year: 2026, amount: 299.29 });
    return { paymentId: bill.id, stayId, tenantId };
  }

  await t.test("the first order is persisted and a retry reuses it", async check => {
    const bill = await createBill(1);
    const create = check.mock.fn(async () => ({ id: "order_first" }));
    const checkout = new CheckoutService(Payment, { create });

    const first = await checkout.createOrder(bill);
    assert.deepEqual(first, { orderId: "order_first", amount: 29929, currency: "INR" });
    assert.equal((await Payment.findById(bill.paymentId)).razorpayOrderId, first.orderId);
    assert.deepEqual(await checkout.createOrder(bill), first);
    assert.equal(create.mock.callCount(), 1);
    assert.equal(create.mock.calls[0].arguments[0].amount, 29929);
  });

  await t.test("racing requests return the same order stored on the bill", async () => {
    const bill = await createBill(2);
    let release;
    let arrivals = 0;
    const bothRequested = new Promise(resolve => { release = resolve; });
    const checkout = new CheckoutService(Payment, {
      async create() {
        const sequence = ++arrivals;
        if (arrivals === 2) release();
        await bothRequested;
        return { id: `order_concurrent_${sequence}` };
      },
    });

    const [first, second] = await Promise.all([checkout.createOrder(bill), checkout.createOrder(bill)]);
    assert.equal(arrivals, 2);
    assert.deepEqual(first, second);
    assert.equal((await Payment.findById(bill.paymentId)).razorpayOrderId, first.orderId);
  });

  await t.test("an order cannot be attached after the bill is marked paid", async () => {
    const bill = await createBill(3);
    const checkout = new CheckoutService(Payment, {
      async create() {
        await Payment.updateOne({ _id: bill.paymentId }, { $set: { status: "paid" } });
        return { id: "order_after_settlement" };
      },
    });

    await assert.rejects(checkout.createOrder(bill), { code: "bill_changed" });
    const current = await Payment.findById(bill.paymentId);
    assert.equal(current.status, "paid");
    assert.equal(current.razorpayOrderId, undefined);
  });
});
