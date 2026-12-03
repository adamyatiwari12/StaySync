const assert = require("node:assert/strict");
const { createHmac, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const mongoose = require("mongoose");
const Payment = require("../src/models/Payment");
const Room = require("../src/models/Room");
const User = require("../src/models/User");
const { CheckoutService } = require("../src/services/checkout.service");
const generateToken = require("../src/utils/generateToken");

const uri = process.env.TEST_MONGO_URI || process.env.PAYMENT_TEST_MONGO_URI;

test("billing and checkout workflows", { skip: !uri && "Set TEST_MONGO_URI", timeout: 15000 }, async t => {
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
  await Promise.all([Payment.init(), Room.init(), User.init()]);

  const stayId = new mongoose.Types.ObjectId();
  const tenantId = new mongoose.Types.ObjectId();
  const roomId = new mongoose.Types.ObjectId();
  async function createBill(month, razorpayOrderId) {
    const bill = await Payment.create({ stayId, tenantId, roomId, month, year: 2026, amount: 299.29, razorpayOrderId });
    return { paymentId: bill.id, stayId, tenantId };
  }

  await t.test("the first order is persisted and a retry reuses it", async check => {
    const bill = await createBill(1);
    const create = check.mock.fn(async () => ({ id: "order_first" }));
    const checkout = new CheckoutService(Payment, { orders: { create } });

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
    const checkout = new CheckoutService(Payment, { orders: {
      async create() {
        const sequence = ++arrivals;
        if (arrivals === 2) release();
        await bothRequested;
        return { id: `order_concurrent_${sequence}` };
      },
    } });

    const [first, second] = await Promise.all([checkout.createOrder(bill), checkout.createOrder(bill)]);
    assert.equal(arrivals, 2);
    assert.deepEqual(first, second);
    assert.equal((await Payment.findById(bill.paymentId)).razorpayOrderId, first.orderId);
  });

  await t.test("an order cannot be attached after the bill is marked paid", async () => {
    const bill = await createBill(3);
    const checkout = new CheckoutService(Payment, { orders: {
      async create() {
        await Payment.updateOne({ _id: bill.paymentId }, { $set: { status: "paid" } });
        return { id: "order_after_settlement" };
      },
    } });

    await assert.rejects(checkout.createOrder(bill), { code: "bill_changed" });
    const current = await Payment.findById(bill.paymentId);
    assert.equal(current.status, "paid");
    assert.equal(current.razorpayOrderId, undefined);
  });

  await t.test("billing and checkout through the API", async api => {
    const keySecret = randomUUID();
    process.env.JWT_SECRET = randomUUID();
    process.env.RAZORPAY_KEY_ID = "unused-test-key";
    process.env.RAZORPAY_KEY_SECRET = keySecret;

    const app = express();
    app.use(express.json());
    app.use("/api/payments", require("../src/routes/payment.routes"));
    const server = app.listen(0, "127.0.0.1");
    api.after(() => new Promise(resolve => server.close(resolve)));
    await once(server, "listening");

    const provider = require("../src/config/razorpay");
    const [, adminAccount] = await User.create([
      { _id: tenantId, stayId, username: "payer", email: "payer@example.test", password: "unused" },
      { stayId, role: "admin", username: "billing-admin", email: "billing-admin@example.test", password: "unused" },
    ]);
    const resident = generateToken({ userId: tenantId, role: "tenant", stayId });
    const admin = generateToken({ userId: adminAccount._id, role: adminAccount.role, stayId });

    async function request(method, path, token, body) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/payments${path}`, {
        method, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      });
      return { status: response.status, body: await response.json() };
    }

    function confirmation(paymentId, orderId, receiptId) {
      const signature = createHmac("sha256", keySecret).update(`${orderId}|${receiptId}`).digest("hex");
      return { paymentId, razorpay_order_id: orderId, razorpay_payment_id: receiptId, razorpay_signature: signature };
    }

    const verify = body => request("POST", "/razorpay/verify", resident, body);
    const captured = (orderId, receiptId) => ({
      id: receiptId, order_id: orderId, amount: 29929, currency: "INR", status: "captured", amount_refunded: 0,
    });

    await api.test("a confirmation must match the saved order and have a valid signature", async check => {
      const { paymentId } = await createBill(4, "order_saved");
      const fetchPayment = check.mock.method(provider.payments, "fetch", async () => captured("order_saved", "pay_wrong"));

      assert.equal((await verify(confirmation(paymentId, "order_other", "pay_wrong"))).status, 400);
      const body = confirmation(paymentId, "order_saved", "pay_wrong");
      assert.equal((await verify({ ...body, razorpay_signature: "0".repeat(64) })).status, 400);
      assert.equal(fetchPayment.mock.callCount(), 0);
      assert.equal((await Payment.findById(paymentId)).status, "pending");
    });

    await api.test("the provider must confirm the order, amount, currency, and capture", async check => {
      const { paymentId } = await createBill(5, "order_expected");
      const body = confirmation(paymentId, "order_expected", "pay_expected");
      const expected = captured("order_expected", "pay_expected");
      const fetchPayment = check.mock.method(provider.payments, "fetch", async () => expected);
      for (const [override, status] of [
        [{ order_id: "order_wrong" }, 400],
        [{ amount: 1 }, 400],
        [{ currency: "USD" }, 400],
        [{ status: "authorized" }, 409],
        [{ amount_refunded: 100 }, 409],
      ]) {
        fetchPayment.mock.mockImplementation(async () => ({ ...expected, ...override }));
        assert.equal((await verify(body)).status, status);
      }
      assert.equal((await Payment.findById(paymentId)).status, "pending");
    });

    await api.test("concurrent callbacks settle once and manual settlement preserves the receipt", async check => {
      const { paymentId } = await createBill(6, "order_complete");
      const body = confirmation(paymentId, "order_complete", "pay_complete");
      let release;
      let arrivals = 0;
      const bothFetched = new Promise(resolve => { release = resolve; });
      check.mock.method(provider.payments, "fetch", async () => {
        if (++arrivals === 2) release();
        await bothFetched;
        return captured("order_complete", "pay_complete");
      });

      let results;
      try {
        results = await Promise.all([verify(body), verify(body)]);
      } finally {
        release();
      }
      assert.deepEqual(results.map(result => result.status), [200, 200]);
      assert.deepEqual(results.map(result => result.body.message).sort(), ["Already paid", "Payment successful"]);
      const settled = await Payment.findById(paymentId);
      assert.equal(settled.status, "paid");
      assert.equal(settled.razorpayPaymentId, "pay_complete");

      const manual = await request("PATCH", `/${paymentId}/pay`, admin);
      assert.equal(manual.status, 200);
      assert.equal(manual.body.paymentMethod, "razorpay");
      assert.equal(manual.body.paidAt, settled.paidAt.toISOString());
      assert.equal(manual.body.razorpayPaymentId, "pay_complete");
    });

    await api.test("creating and listing bills enforce property boundaries", async () => {
      const anotherStayId = new mongoose.Types.ObjectId();
      const [assignedRoom, otherLocalRoom, foreignRoom] = await Room.create([
        { stayId, roomNumber: "101", capacity: 1, rentAmount: 100 },
        { stayId, roomNumber: "102", capacity: 1, rentAmount: 100 },
        { stayId: anotherStayId, roomNumber: "101", capacity: 1, rentAmount: 100 },
      ]);
      const [localTenant, foreignTenant] = await User.create([
        { stayId, roomId: assignedRoom._id, username: "local", email: "local@example.test", password: "unused" },
        { stayId: anotherStayId, roomId: foreignRoom._id, username: "foreign", email: "foreign@example.test", password: "unused" },
      ]);
      const details = { amount: 100, month: 1, year: 2026 };
      const create = (person, room) => request("POST", "", admin, { ...details, tenantId: person.id, roomId: room.id });

      assert.equal((await create(foreignTenant, foreignRoom)).status, 400);
      assert.equal((await create(localTenant, otherLocalRoom)).status, 400);
      assert.equal((await create(localTenant, foreignRoom)).status, 400);
      const created = await create(localTenant, assignedRoom);
      assert.equal(created.status, 201);
      assert.equal(created.body.stayId, stayId.toString());

      const legacyBill = await Payment.create({ ...details, stayId, tenantId: foreignTenant._id, roomId: foreignRoom._id });
      const bills = await request("GET", "", admin);
      assert.equal(bills.status, 200);
      const valid = bills.body.find(bill => bill._id === created.body._id);
      assert.equal(valid.tenantId.username, localTenant.username);
      assert.equal(valid.roomId.roomNumber, assignedRoom.roomNumber);
      const legacy = bills.body.find(bill => bill._id === legacyBill.id);
      assert.equal(legacy.tenantId, null);
      assert.equal(legacy.roomId, null);
    });
  });
});
