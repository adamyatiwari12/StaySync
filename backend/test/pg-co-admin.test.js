const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
const app = require("../src/app");
const PgAdminInvitation = require("../src/models/PgAdminInvitation");
const PgCoAdminInvitation = require("../src/models/PgCoAdminInvitation");
const Stay = require("../src/models/Stay");
const User = require("../src/models/User");
const { issueUserToken } = require("../src/utils/generateToken");

const uri = process.env.TEST_MONGO_URI;

test("PG co-admin management", { skip: !uri && "Set TEST_MONGO_URI", timeout: 15000 }, async t => {
  process.env.JWT_SECRET = randomUUID();
  await mongoose.connect(uri, { dbName: `staysync_coadmin_${randomUUID()}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([PgAdminInvitation.init(), PgCoAdminInvitation.init(), Stay.init(), User.init()]);

  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  const password = "LocalCoAdmin!123";
  const passwordHash = await bcrypt.hash(password, 4);
  const [stay, otherStay] = await Stay.create([{ name: "Maple", code: "MAPLE" }, { name: "Oak", code: "OAK" }]);
  const createUser = (name, role, stayId) => User.create({
    email: `${name}@example.test`, username: name, role, stayId, password: passwordHash,
  });
  const owner = await createUser("owner", "admin", stay._id);
  await Stay.updateOne({ _id: stay._id }, { $set: { createdBy: owner._id } });
  const legacyOwner = await createUser("legacy-owner", "admin", otherStay._id);
  const legacyCoAdmin = await createUser("legacy-other-admin", "admin", otherStay._id);
  await User.collection.updateMany(
    { stayId: otherStay._id },
    { $unset: { disabledAt: "", restoreTenantOnAdminRemoval: "" } }
  );
  const resident = await createUser("resident", "tenant", stay._id);
  const operator = await createUser("platform", "super_admin");
  const ownerToken = issueUserToken(owner);
  const legacyOwnerToken = issueUserToken(legacyOwner);
  const operatorToken = issueUserToken(operator);
  const adminPath = "/pg-admins";
  const invitationPath = `${adminPath}/invitations`;

  async function request(method, path, { body, token } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json(), headers: response.headers };
  }

  const issue = (email, token = ownerToken, body) => request("POST", invitationPath, { token, body: { email, ...body } });
  const redeem = (token, body) => request("POST", "/auth/co-admin-onboarding", {
    body: { token, username: "Co-admin", password, ...body },
  });
  const revokeInvitation = (id, token = ownerToken) => request("POST", `${invitationPath}/${id}/revoke`, { token });
  const removeAdmin = (id, token = ownerToken) => request("POST", `${adminPath}/${id}/revoke`, { token });
  const signIn = (email, code = stay.code) => request("POST", "/auth/signin", { body: { email, password, code } });

  await t.test("management is restricted to each PG's first admin, including older PGs", async () => {
    for (const token of [issueUserToken(resident), issueUserToken(legacyCoAdmin), operatorToken]) {
      assert.equal((await issue("blocked@example.test", token)).status, 403);
    }
    const legacyLogin = await signIn(legacyOwner.email, otherStay.code);
    assert.equal(legacyLogin.status, 200);
    assert.deepEqual((await request("GET", adminPath, { token: legacyLogin.body.token })).body.admins, [
      { id: legacyCoAdmin.id, username: legacyCoAdmin.username, email: legacyCoAdmin.email },
    ]);
    assert.equal((await removeAdmin(owner.id.toUpperCase())).status, 403);
    assert.equal((await removeAdmin(legacyCoAdmin.id)).status, 404);
    assert.equal((await issue(owner.email)).status, 409);
  });

  await t.test("invitation records and tokens stay within the intended PG and purpose", async () => {
    const email = "shared@example.test";
    const first = await issue(email, ownerToken, { stayId: otherStay.id });
    const second = await issue(email, legacyOwnerToken);
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.equal(first.body.invitation.stayId, stay.id);
    assert.equal(second.body.invitation.stayId, otherStay.id);
    assert.equal((await issue(email)).status, 409);
    assert.equal((await revokeInvitation(second.body.invitation.id)).status, 404);
    assert.equal((await revokeInvitation(first.body.invitation.id, legacyOwnerToken)).status, 404);

    const ownInvitations = await request("GET", invitationPath, { token: ownerToken });
    assert.deepEqual(ownInvitations.body.invitations, [first.body.invitation]);
    const platform = await request("POST", "/superadmin/invitations", { token: operatorToken, body: { email } });
    assert.equal(platform.status, 201);
    assert.equal((await redeem(platform.body.token)).status, 410);
    assert.equal((await request("POST", "/auth/pg-onboarding", {
      body: { token: first.body.token, username: "Founder", password, stayName: "Extra PG", stayCode: "EXTRA" },
    })).status, 410);
    assert.equal((await revokeInvitation(first.body.invitation.id)).status, 200);
    assert.equal((await redeem(first.body.token)).status, 410);
  });

  await t.test("new co-admins can run the PG, and removal disables their sign-in and sessions", async () => {
    const email = "coadmin@example.test";
    const created = await issue(email);
    const responses = await Promise.all([
      redeem(created.body.token, { stayId: otherStay.id, email: "uninvited@example.test" }),
      redeem(created.body.token),
    ]);
    assert.deepEqual(responses.map(result => result.status).sort(), [201, 410]);
    const { body: { user, token } } = responses.find(result => result.status === 201);
    assert.equal(user.email, email);
    assert.equal(user.stayId, stay.id);
    assert.equal(user.role, "admin");
    assert.equal(await User.countDocuments({ email, stayId: stay._id }), 1);
    assert.equal((await request("GET", "/rooms", { token })).status, 200);
    assert.equal((await issue("blocked-coadmin@example.test", token)).status, 403);
    assert.ok((await request("GET", adminPath, { token: ownerToken })).body.admins.some(admin => admin.id === user.id));

    const dropped = await removeAdmin(user.id);
    assert.equal(dropped.status, 200);
    assert.ok(dropped.body.disabledAt);
    assert.equal((await request("GET", "/rooms", { token })).status, 401);
    assert.equal((await signIn(email)).status, 401);
    assert.equal((await request("GET", adminPath, { token: ownerToken })).body.admins.some(admin => admin.id === user.id), false);

    const reinvite = await issue(email);
    const reactivated = await redeem(reinvite.body.token);
    assert.equal(reactivated.status, 201);
    assert.equal(reactivated.body.user.id, user.id);
    assert.equal((await request("GET", "/rooms", { token: reactivated.body.token })).status, 200);
    assert.equal((await request("GET", "/rooms", { token })).status, 401);
  });

  await t.test("a resident keeps their credentials and regains resident access when removed", async () => {
    const tenantToken = issueUserToken(resident);
    const { body: invitation } = await issue(resident.email);
    const wrong = await redeem(invitation.token, { password: "BadPassword!123" });
    assert.equal(wrong.status, 401);
    assert.equal((await PgCoAdminInvitation.findById(invitation.invitation.id)).status, "pending");

    const promoted = await redeem(invitation.token, { username: undefined });
    assert.equal(promoted.status, 201);
    assert.equal(promoted.body.user.id, resident.id);
    assert.equal(promoted.body.user.username, resident.username);
    assert.equal((await request("GET", "/users/profile", { token: tenantToken })).status, 401);
    const restored = await removeAdmin(resident.id);
    assert.equal(restored.status, 200);
    assert.equal(restored.body.role, "tenant");
    assert.equal(restored.body.disabledAt, null);
    assert.equal((await request("GET", "/rooms", { token: promoted.body.token })).status, 401);
    const signedIn = await signIn(resident.email);
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.body.user.role, "tenant");
    assert.equal((await request("GET", "/rooms", { token: signedIn.body.token })).status, 403);
  });
});
