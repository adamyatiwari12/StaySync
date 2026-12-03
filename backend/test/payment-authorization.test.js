const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const Payment = require("../src/models/Payment");
const generateToken = require("../src/utils/generateToken");

test("billing administration requires an admin role", async t => {
  process.env.JWT_SECRET = randomUUID();
  process.env.RAZORPAY_KEY_ID = "unused-test-key";
  process.env.RAZORPAY_KEY_SECRET = "unused-test-secret";

  const create = t.mock.method(Payment, "create", async payment => payment);
  const find = t.mock.method(Payment, "find", () => ({
    populate() { return this; },
    sort() { return []; },
  }));
  const findOne = t.mock.method(Payment, "findOne", async () => ({ save: async () => {} }));
  const findOneAndDelete = t.mock.method(Payment, "findOneAndDelete", async () => ({}));

  const app = express();
  app.use(express.json());
  app.use("/api/payments", require("../src/routes/payment.routes"));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  const stayId = "507f1f77bcf86cd799439011";
  const tenantId = "507f1f77bcf86cd799439012";
  const adminId = "507f1f77bcf86cd799439013";
  const roomId = "507f1f77bcf86cd799439014";
  const paymentId = "507f1f77bcf86cd799439015";

  async function request(method, path, role, body) {
    const headers = { "Content-Type": "application/json" };
    if (role) {
      const userId = role === "admin" ? adminId : tenantId;
      headers.Authorization = `Bearer ${generateToken({ userId, role, stayId })}`;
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
    { method: "PATCH", path: `/${paymentId}/pay`, modelMethod: findOne, success: 200 },
    { method: "DELETE", path: `/${paymentId}`, modelMethod: findOneAndDelete, success: 200 },
  ];

  for (const { method, path, modelMethod, success, body } of adminOperations) {
    await t.test(`${method} /api/payments${path} checks the role before accessing data`, async () => {
      assert.equal((await request(method, path, undefined, body)).status, 401);
      assert.equal((await request(method, path, "tenant", body)).status, 403);
      assert.equal(modelMethod.mock.callCount(), 0);

      assert.equal((await request(method, path, "admin", body)).status, success);
      assert.equal(modelMethod.mock.callCount(), 1);
      assert.equal(modelMethod.mock.calls[0].arguments[0].stayId, stayId);
    });
  }

  await t.test("residents can still list their own bills", async () => {
    assert.deepEqual(await request("GET", "/me", "tenant"), { status: 200, body: [] });
    assert.deepEqual(find.mock.calls.at(-1).arguments[0], { stayId, tenantId });
  });
});
