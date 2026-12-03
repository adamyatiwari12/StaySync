const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const app = require("../src/app");
const PgAdminInvitation = require("../src/models/PgAdminInvitation");
const Stay = require("../src/models/Stay");
const User = require("../src/models/User");
const { issueUserToken } = require("../src/utils/generateToken");

const mongoUri = process.env.TEST_MONGO_URI;

test("PG onboarding with an invitation", { skip: !mongoUri && "Set TEST_MONGO_URI", timeout: 15000 }, async t => {
  process.env.JWT_SECRET = randomUUID();
  await mongoose.connect(mongoUri, { dbName: `staysync_onboarding_${randomUUID()}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([PgAdminInvitation.init(), Stay.init(), User.init()]);

  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  const password = "LocalOnboarding!123";
  const operator = await User.create({
    email: "operator@example.test", username: "operator", password: await bcrypt.hash(password, 4), role: "super_admin",
  });
  const operatorToken = issueUserToken(operator);
  const invitationPath = "/superadmin/invitations";

  async function request(method, path, { body, token } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json(), headers: response.headers };
  }

  async function invite(email) {
    const result = await request("POST", invitationPath, { token: operatorToken, body: { email } });
    assert.equal(result.status, 201);
    return result.body;
  }

  const revoke = id => request("POST", `${invitationPath}/${id}/revoke`, { token: operatorToken });
  const redeem = (token, stayCode, fields) => request("POST", "/auth/pg-onboarding", {
    body: { token, stayCode, username: "Priya", password, stayName: "Maple PG", ...fields },
  });

  await t.test("legacy bootstrap closes when the first platform admin is provisioned", async () => {
    const previous = process.env.ENABLE_BOOTSTRAP;
    process.env.ENABLE_BOOTSTRAP = "true";
    try {
      const result = await request("POST", "/bootstrap", {
        body: { stayName: "Demo", stayCode: "DEMO", email: "demo@example.test", password },
      });
      assert.equal(result.status, 403);
      assert.equal(await Stay.countDocuments(), 0);
    } finally {
      if (previous === undefined) delete process.env.ENABLE_BOOTSTRAP;
      else process.env.ENABLE_BOOTSTRAP = previous;
    }
  });

  await t.test("a redeemed invitation creates the PG and signs in its first admin", async () => {
    const email = "pg-admin@example.test";
    const { token, invitation } = await invite(email);
    const response = await redeem(token, "MAPLE", { email: "other@example.test", address: " 44 Main Road " });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { stay, user, token: sessionToken } = response.body;
    assert.deepEqual(stay, { id: stay.id, name: "Maple PG", code: "MAPLE", address: "44 Main Road" });
    assert.equal(user.email, email);
    assert.equal(user.role, "admin");
    assert.equal(user.stayId, stay.id);
    assert.equal(user.password, undefined);

    const storedAdmin = await User.findById(user.id);
    assert.notEqual(storedAdmin.password, password);
    assert.equal(await bcrypt.compare(password, storedAdmin.password), true);
    assert.equal(String((await Stay.findById(stay.id)).createdBy), user.id);
    const listing = await request("GET", invitationPath, { token: operatorToken });
    const accepted = listing.body.invitations.find(item => item.id === invitation.id);
    assert.equal(accepted.status, "accepted");
    assert.equal(accepted.acceptedBy, user.id);
    assert.equal(accepted.stayId, stay.id);
    assert.ok(accepted.acceptedAt);

    assert.equal((await request("GET", "/rooms", { token: sessionToken })).status, 200);
    assert.equal((await request("GET", invitationPath, { token: sessionToken })).status, 403);
    const signIn = await request("POST", "/auth/signin", {
      body: { email, code: stay.code, password },
    });
    assert.equal(signIn.status, 200);
    assert.equal(signIn.body.user.stayId, stay.id);
    assert.equal((await revoke(invitation.id)).status, 409);
    assert.equal((await redeem(token, "SECOND-USE")).status, 410);
  });

  await t.test("invalid submissions and expired or revoked invitations cannot onboard", async () => {
    assert.equal((await redeem("invalid", "INVALID")).status, 400);
    const expired = await invite("expired@example.test");
    const revoked = await invite("revoked@example.test");
    assert.equal((await redeem(expired.token, "INVALID", { password: "weak" })).status, 400);
    assert.equal((await PgAdminInvitation.findById(expired.invitation.id)).status, "pending");
    await PgAdminInvitation.updateOne({ _id: expired.invitation.id }, { $set: { expiresAt: new Date(0) } });
    assert.equal((await revoke(revoked.invitation.id)).status, 200);
    assert.equal((await redeem(expired.token, "INVALID")).status, 410);
    assert.equal((await redeem(revoked.token, "INVALID")).status, 410);
    assert.equal(await Stay.countDocuments({ code: "INVALID" }), 0);
    assert.equal(await User.countDocuments({ email: { $in: [expired.invitation.email, revoked.invitation.email] } }), 0);
  });

  await t.test("a conflicting PG code leaves the invitation available for a retry", async () => {
    await Stay.create({ name: "Existing PG", code: "DUPLICATE" });
    const { token, invitation } = await invite("retry@example.test");
    assert.equal((await redeem(token, "DUPLICATE")).status, 409);
    assert.equal((await PgAdminInvitation.findById(invitation.id)).status, "pending");
    assert.equal(await User.countDocuments({ email: invitation.email }), 0);
    assert.equal((await redeem(token, "AVAILABLE")).status, 201);
  });

  await t.test("onboarding leaves the invitation pending when a session cannot be issued", async () => {
    const { token, invitation } = await invite("session-required@example.test");
    const jwtSecret = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    try {
      assert.equal((await redeem(token, "SESSION-REQUIRED")).status, 503);
      assert.equal((await PgAdminInvitation.findById(invitation.id)).status, "pending");
      assert.equal(await Stay.countDocuments({ code: "SESSION-REQUIRED" }), 0);
    } finally {
      process.env.JWT_SECRET = jwtSecret;
    }
  });

  await t.test("a failed admin write rolls back PG creation and invitation acceptance", async subtest => {
    const { token, invitation } = await invite("rollback@example.test");
    const fail = subtest.mock.method(User.prototype, "save", async () => { throw new Error("Simulated admin write failure"); });
    try {
      assert.equal((await redeem(token, "ROLLBACK")).status, 500);
      const stored = await PgAdminInvitation.findById(invitation.id);
      assert.equal(stored.status, "pending");
      assert.equal(stored.acceptedAt, null);
      assert.equal(stored.stayId, null);
      assert.equal(await Stay.countDocuments({ code: "ROLLBACK" }), 0);
      assert.equal(await User.countDocuments({ email: invitation.email }), 0);
    } finally {
      fail.mock.restore();
    }
    assert.equal((await redeem(token, "ROLLBACK")).status, 201);
  });

  await t.test("two requests cannot redeem the same invitation", async () => {
    const { token, invitation } = await invite("race@example.test");
    const codes = ["RACE-1", "RACE-2"];
    const results = await Promise.all(codes.map(code => redeem(token, code)));
    assert.deepEqual(results.map(result => result.status).sort(), [201, 410]);
    assert.equal(await Stay.countDocuments({ code: { $in: codes } }), 1);
    assert.equal(await User.countDocuments({ email: invitation.email }), 1);
  });

  await t.test("revoking a co-admin in one newly onboarded PG leaves their other PG account active", async () => {
    const email = "shared-co-admin@example.test";
    async function onboard(code) {
      const { token } = await invite(`owner-${code.toLowerCase()}@example.test`);
      const owner = await redeem(token, code, { stayName: `${code} PG` });
      assert.equal(owner.status, 201);

      const invitation = await request("POST", "/pg-admins/invitations", {
        token: owner.body.token, body: { email },
      });
      assert.equal(invitation.status, 201);
      const admin = await request("POST", "/auth/co-admin-onboarding", {
        body: { token: invitation.body.token, username: "Shared co-admin", password },
      });
      assert.equal(admin.status, 201);
      assert.equal(admin.body.user.stayId, owner.body.stay.id);

      const room = await request("POST", "/rooms", {
        token: admin.body.token, body: { roomNumber: "101", floor: 1, capacity: 2, rentAmount: 5000 },
      });
      assert.equal(room.status, 201);
      return { owner: owner.body, admin: admin.body, roomId: room.body.room._id };
    }

    const [maple, oak] = await Promise.all([onboard("MULTI-MAPLE"), onboard("MULTI-OAK")]);
    assert.notEqual(maple.admin.user.id, oak.admin.user.id);
    const listRoomIds = async token => {
      const rooms = await request("GET", "/rooms", { token });
      assert.equal(rooms.status, 200);
      return rooms.body.map(room => room._id);
    };
    assert.deepEqual(await listRoomIds(maple.admin.token), [maple.roomId]);
    assert.deepEqual(await listRoomIds(oak.admin.token), [oak.roomId]);

    const revokePath = `/pg-admins/${maple.admin.user.id}/revoke`;
    assert.equal((await request("POST", revokePath, { token: oak.owner.token })).status, 404);
    assert.equal((await request("POST", revokePath, { token: maple.owner.token })).status, 200);
    assert.equal((await request("GET", "/rooms", { token: maple.admin.token })).status, 401);
    assert.deepEqual(await listRoomIds(oak.admin.token), [oak.roomId]);

    const signIn = code => request("POST", "/auth/signin", { body: { code, email, password } });
    assert.equal((await signIn(maple.owner.stay.code)).status, 401);
    const oakLogin = await signIn(oak.owner.stay.code);
    assert.equal(oakLogin.status, 200);
    assert.equal(oakLogin.body.user.id, oak.admin.user.id);
  });
});
