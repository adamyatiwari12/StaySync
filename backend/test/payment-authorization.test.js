const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const Payment = require("../src/models/Payment");
const Room = require("../src/models/Room");
const User = require("../src/models/User");
const generateToken = require("../src/utils/generateToken");

test("billing authorization", async t => {
  process.env.JWT_SECRET = randomUUID();
  process.env.RAZORPAY_KEY_ID = "unused-test-key";
  process.env.RAZORPAY_KEY_SECRET = "unused-test-secret";

  const stayId = "507f1f77bcf86cd799439011";
  const tenantId = "507f1f77bcf86cd799439012";
  const adminId = "507f1f77bcf86cd799439013";
  const roomId = "507f1f77bcf86cd799439014";
  const paymentId = "507f1f77bcf86cd799439015";
  const otherResidentId = "507f1f77bcf86cd799439016";
  const otherPropertyId = "507f1f77bcf86cd799439017";
  const foreignResidentId = "507f1f77bcf86cd799439018";
  const accounts = new Map([
    [tenantId, { _id: tenantId, role: "tenant", stayId }],
    [adminId, { _id: adminId, role: "admin", stayId }],
    [otherResidentId, { _id: otherResidentId, role: "tenant", stayId }],
    [foreignResidentId, { _id: foreignResidentId, role: "tenant", stayId: otherPropertyId }],
  ]);
  t.mock.method(User, "findById", userId => ({
    select() { return this; },
    async lean() { return accounts.get(userId) ?? null; },
  }));
  t.mock.method(User, "exists", async () => ({}));
  t.mock.method(Room, "exists", async () => ({}));
  const create = t.mock.method(Payment, "create", async payment => payment);
  const find = t.mock.method(Payment, "find", () => ({
    populate() { return this; },
    sort() { return this; },
    async exec() { return []; },
  }));
  const findOne = t.mock.method(Payment, "findOne", async () => null);
  const findOneAndUpdate = t.mock.method(Payment, "findOneAndUpdate", async () => ({ status: "paid" }));
  const findOneAndDelete = t.mock.method(Payment, "findOneAndDelete", async () => ({}));

  const app = express();
  app.use(express.json());
  app.use("/api/payments", require("../src/routes/payment.routes"));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  async function request(method, path, {
    role, body, userId = role === "admin" ? adminId : tenantId, propertyId = stayId,
  } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (role) {
      headers.Authorization = `Bearer ${generateToken({ userId, role, stayId: propertyId })}`;
    }

    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/payments${path}`, {
      method,
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json() };
  }

  const adminOperations = [
    { method: "POST", path: "", modelMethod: create, success: 201,
      body: { tenantId, roomId, amount: 100, month: 1, year: 2026 } },
    { method: "GET", path: "", modelMethod: find, success: 200 },
    { method: "PATCH", path: `/${paymentId}/pay`, modelMethod: findOneAndUpdate, success: 200 },
    { method: "DELETE", path: `/${paymentId}`, modelMethod: findOneAndDelete, success: 200 },
  ];

  for (const { method, path, modelMethod, success, body } of adminOperations) {
    await t.test(`${method} /api/payments${path} checks the role before accessing data`, async () => {
      assert.equal((await request(method, path, { body })).status, 401);
      assert.equal((await request(method, path, { role: "tenant", body })).status, 403);
      assert.equal(modelMethod.mock.callCount(), 0);

      assert.equal((await request(method, path, { role: "admin", body })).status, success);
      assert.equal(modelMethod.mock.callCount(), 1);
      assert.equal(modelMethod.mock.calls[0].arguments[0].stayId, stayId);
    });
  }

  await t.test("residents can still list their own bills", async () => {
    assert.deepEqual(await request("GET", "/me", { role: "tenant" }), { status: 200, body: [] });
    assert.deepEqual(find.mock.calls.at(-1).arguments[0], { stayId, tenantId });
  });

  await t.test("only the resident who owns a pending bill can start checkout", async checkout => {
    const bill = { _id: paymentId, stayId, tenantId, status: "pending", amount: 100 };
    const matchesBill = filter => Object.entries(filter).every(([key, value]) => (bill[key] ?? null) === value);
    findOne.mock.mockImplementation(async filter => matchesBill(filter) ? bill : null);
    findOneAndUpdate.mock.mockImplementation(async (filter, update) => {
      if (!matchesBill(filter)) return null;
      Object.assign(bill, update.$set);
      return bill;
    });

    const razorpay = require("../src/config/razorpay");
    const createOrder = checkout.mock.method(razorpay.orders, "create", async ({ amount, currency }) => ({
      id: "order_test", amount, currency,
    }));
    const path = `/${paymentId}/razorpay/order`;
    assert.equal((await request("POST", path, { role: "tenant", userId: foreignResidentId, propertyId: otherPropertyId })).status, 404);
    assert.equal((await request("POST", path, { role: "tenant", userId: otherResidentId })).status, 404);
    assert.equal(createOrder.mock.callCount(), 0);

    const result = await request("POST", path, { role: "tenant" });
    assert.equal(result.status, 200);
    assert.equal(result.body.orderId, "order_test");
    assert.equal(createOrder.mock.callCount(), 1);

    bill.status = "paid";
    assert.equal((await request("POST", path, { role: "tenant" })).status, 404);
    assert.equal(createOrder.mock.callCount(), 1);
  });
});
