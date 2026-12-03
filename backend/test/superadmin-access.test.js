const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const app = require("../src/app");
const PgAdminInvitation = require("../src/models/PgAdminInvitation");
const Room = require("../src/models/Room");
const Stay = require("../src/models/Stay");
const User = require("../src/models/User");
const { issueUserToken } = require("../src/utils/generateToken");

const mongoUri = process.env.TEST_MONGO_URI;

test("superadmin and PG admin access", { skip: !mongoUri && "Set TEST_MONGO_URI", timeout: 15000 }, async t => {
  process.env.JWT_SECRET = randomUUID();
  await mongoose.connect(mongoUri, { dbName: `staysync_roles_${randomUUID()}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([User.init(), Stay.init(), Room.init()]);

  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  const password = "LocalTester!123";
  const passwordHash = await bcrypt.hash(password, 4);
  const [stay, otherStay] = await Stay.create([{ name: "First PG", code: "FIRST" }, { name: "Second PG", code: "SECOND" }]);
  const createUser = (name, role, stayId) => User.create({
    email: `${name}@example.test`, username: name, role, stayId, password: passwordHash,
  });
  const [superAdmin, firstAdmin, coAdmin, otherAdmin, resident] = await Promise.all([
    createUser("global-admin", "super_admin"),
    createUser("first-admin", "admin", stay._id),
    createUser("co-admin", "admin", stay._id),
    createUser("other-admin", "admin", otherStay._id),
    createUser("resident", "tenant", stay._id),
  ]);
  await Room.create([
    { stayId: stay._id, roomNumber: "101", floor: 1, capacity: 2, rentAmount: 5000 },
    { stayId: otherStay._id, roomNumber: "202", floor: 2, capacity: 2, rentAmount: 5000 },
  ]);

  async function request(method, path, { body, token } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json(), headers: response.headers };
  }

  const platformSignIn = (user, inputPassword = password) =>
    request("POST", "/auth/superadmin/signin", { body: { email: user.email, password: inputPassword } });
  const pgSignIn = (user, code) =>
    request("POST", "/auth/signin", { body: { email: user.email, password, code } });
  const invitations = "/superadmin/invitations";
  const invite = (token, email) => request("POST", invitations, { token, body: { email } });
  const revoke = (token, id) => request("POST", `${invitations}/${id}/revoke`, { token });

  await t.test("accounts are validated against their role's PG scope", async () => {
    await assert.rejects(createUser("unscoped-admin", "admin"), { name: "ValidationError" });
    await assert.rejects(createUser("unscoped-resident", "tenant"), { name: "ValidationError" });
    await assert.rejects(createUser("scoped-global-admin", "super_admin", stay._id), { name: "ValidationError" });
  });

  await t.test("only a platform account can sign in without a PG", async () => {
    assert.equal((await platformSignIn(firstAdmin)).status, 401);
    assert.equal((await platformSignIn(resident)).status, 401);
    assert.equal((await platformSignIn(superAdmin, "WrongPassword!123")).status, 401);
    assert.equal((await pgSignIn(superAdmin, stay.code)).status, 401);

    const login = await platformSignIn(superAdmin);
    assert.equal(login.status, 200);
    assert.equal(login.headers.get("cache-control"), "no-store");
    assert.equal(login.body.user.role, "super_admin");
    assert.equal(login.body.user.stayId, null);
    assert.equal((await request("GET", "/users/profile", { token: login.body.token })).status, 200);
  });

  await t.test("platform sessions have no access to PG operations", async () => {
    const { body: { token } } = await platformSignIn(superAdmin);
    const operations = [
      ["GET", "/rooms"],
      ["GET", "/users/tenants"],
      ["GET", "/payments"],
      ["GET", "/payments/me"],
      ["GET", "/complaints"],
      ["GET", "/complaints/my"],
      ["GET", "/auth/google/status"],
    ];
    for (const [method, path] of operations) {
      assert.equal((await request(method, path, { token })).status, 403, path);
    }
    const scopedToken = issueUserToken({ _id: superAdmin._id, role: "super_admin", stayId: stay._id });
    assert.equal((await request("GET", "/users/profile", { token: scopedToken })).status, 401);
  });

  await t.test("existing PG admins can share access while records stay isolated between PGs", async () => {
    for (const [admin, code, expectedRoom] of [
      [firstAdmin, stay.code, "101"],
      [coAdmin, stay.code, "101"],
      [otherAdmin, otherStay.code, "202"],
    ]) {
      const login = await pgSignIn(admin, code);
      assert.equal(login.status, 200);
      const rooms = await request("GET", "/rooms", { token: login.body.token });
      assert.equal(rooms.status, 200);
      assert.deepEqual(rooms.body.map(room => room.roomNumber), [expectedRoom]);
    }
    assert.equal((await pgSignIn(firstAdmin, otherStay.code)).status, 401);
  });

  await t.test("invitation management is restricted to platform superadmins", async () => {
    const admin = await pgSignIn(firstAdmin, stay.code);
    const tenant = await pgSignIn(resident, stay.code);
    const unusedId = String(new mongoose.Types.ObjectId());
    for (const [token, expected] of [[undefined, 401], [admin.body.token, 403], [tenant.body.token, 403]]) {
      assert.equal((await request("GET", invitations, { token })).status, expected);
      assert.equal((await invite(token, "blocked@example.test")).status, expected);
      assert.equal((await revoke(token, unusedId)).status, expected);
    }
    assert.equal(await PgAdminInvitation.countDocuments(), 0);
  });

  await t.test("concurrent requests produce one active invitation and only its creator sees the token", async () => {
    const { body: { token } } = await platformSignIn(superAdmin);
    assert.equal((await invite(token, "missing-domain")).status, 400);
    const [first, second] = await Promise.all([
      invite(token, " future-admin@EXAMPLE.TEST "),
      invite(token, "future-admin@example.test"),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [201, 409]);
    const created = first.status === 201 ? first : second;
    const { invitation, token: secret } = created.body;
    assert.equal(created.headers.get("cache-control"), "no-store");
    assert.equal(invitation.email, "future-admin@example.test");
    assert.equal(invitation.issuedBy, superAdmin.id);
    assert.equal(invitation.status, "pending");
    assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(invitation.tokenHash, undefined);
    const stored = await PgAdminInvitation.findById(invitation.id).select("+tokenHash").lean();
    assert.equal(stored.tokenHash, createHash("sha256").update(secret).digest("hex"));
    assert.equal(stored.token, undefined);

    const listed = await request("GET", invitations, { token });
    assert.equal(listed.status, 200);
    assert.deepEqual(listed.body, { invitations: [invitation], nextCursor: null });
  });

  await t.test("revocation is repeatable and revoked or expired invitations can be replaced", async () => {
    const { body: { token } } = await platformSignIn(superAdmin);
    assert.equal((await revoke(token, "invalid")).status, 400);
    assert.equal((await revoke(token, new mongoose.Types.ObjectId())).status, 404);
    const first = await invite(token, "replacement@example.test");
    const firstId = first.body.invitation.id;
    const revoked = await revoke(token, firstId);
    assert.equal(revoked.status, 200);
    assert.equal(revoked.body.status, "revoked");
    assert.equal(revoked.body.revokedBy, superAdmin.id);
    assert.ok(revoked.body.revokedAt);
    assert.deepEqual((await revoke(token, firstId)).body, revoked.body);

    const second = await invite(token, "replacement@example.test");
    assert.equal(second.status, 201);
    assert.notEqual(second.body.token, first.body.token);
    const secondId = second.body.invitation.id;
    await PgAdminInvitation.updateOne({ _id: secondId }, { $set: { expiresAt: new Date(0) } });
    const listed = await request("GET", invitations, { token });
    assert.equal(listed.body.invitations.find(item => item.id === secondId).status, "expired");
    assert.equal((await revoke(token, secondId)).status, 409);
    assert.equal((await invite(token, "replacement@example.test")).status, 201);
    assert.equal((await PgAdminInvitation.findById(secondId)).status, "expired");
  });

  await t.test("invitation history is paginated and accepts a valid cursor only", async () => {
    const { body: { token } } = await platformSignIn(superAdmin);
    await PgAdminInvitation.insertMany(Array.from({ length: 26 }, (_, i) => {
      const email = `page-${i}@example.test`;
      return {
        email,
        tokenHash: createHash("sha256").update(email).digest("hex"),
        expiresAt: new Date(Date.now() + 60000),
        issuedBy: superAdmin._id,
      };
    }));
    assert.equal((await request("GET", `${invitations}?before=invalid`, { token })).status, 400);
    const first = await request("GET", invitations, { token });
    assert.equal(first.body.invitations.length, 25);
    assert.equal(first.body.nextCursor, first.body.invitations.at(-1).id);
    const second = await request("GET", `${invitations}?before=${first.body.nextCursor}`, { token });
    assert.equal(second.body.nextCursor, null);
    const ids = [...first.body.invitations, ...second.body.invitations].map(item => item.id);
    assert.equal(ids.length, await PgAdminInvitation.countDocuments());
    assert.equal(new Set(ids).size, ids.length);
  });
});
