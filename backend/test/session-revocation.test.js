const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const bcrypt = require("bcrypt");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Room = require("../src/models/Room");
const Stay = require("../src/models/Stay");
const User = require("../src/models/User");
const authRoutes = require("../src/routes/auth.routes");
const userRoutes = require("../src/routes/user.routes");

const mongoUri = process.env.TEST_MONGO_URI;

test("session revocation", { skip: !mongoUri && "Set TEST_MONGO_URI", timeout: 15000 }, async t => {
  const secret = randomUUID();
  process.env.JWT_SECRET = secret;
  await mongoose.connect(mongoUri, { dbName: `staysync_sessions_${randomUUID()}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([User.init(), Stay.init(), Room.init()]);

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  const [stay, otherStay] = await Stay.create([{ name: "First PG", code: "FIRST" }, { name: "Second PG", code: "SECOND" }]);
  const oldPassword = "PreviousPass1!";
  const newPassword = "ReplacementPass2!";
  const passwordHash = await bcrypt.hash(oldPassword, 4);
  const createUser = (username, role = "tenant") => User.create({
    username, email: `${username}@test.example`, role, password: passwordHash, stayId: stay._id,
  });

  async function request(method, path, { body, token } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, body: JSON.stringify(body), headers, signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json() };
  }

  const signIn = (user, password = oldPassword, code = stay.code) =>
    request("POST", "/auth/signin", { body: { email: user.email, password, code } });
  const profile = token => request("GET", "/users/profile", { token });
  const changePassword = (token, password) => request("PUT", "/users/password", {
    token, body: { currentPassword: oldPassword, newPassword: password },
  });

  await t.test("password change revokes old tokens and issues a usable replacement", async () => {
    const user = await createUser("legacy");
    await User.collection.updateOne({ _id: user._id }, { $unset: { sessionVersion: "" } });
    const legacy = jwt.sign({ userId: user.id, role: user.role, stayId: stay.id }, secret, { expiresIn: "24h" });
    assert.equal((await profile(legacy)).status, 200);

    const login = await signIn(user);
    assert.equal(login.status, 200);
    assert.equal((await profile(login.body.token)).status, 200);
    const changed = await changePassword(login.body.token, newPassword);
    assert.equal(changed.status, 200);
    assert.equal((await profile(login.body.token)).status, 401);
    assert.equal((await profile(legacy)).status, 401);

    const replacement = await profile(changed.body.token);
    assert.equal(replacement.status, 200);
    assert.equal(replacement.body._id, user.id);
    assert.equal(replacement.body.sessionVersion, undefined);
    assert.equal((await signIn(user)).status, 401);

    const signedInAgain = await signIn(user, newPassword);
    assert.equal(signedInAgain.status, 200);
    assert.equal((await profile(signedInAgain.body.token)).status, 200);
  });

  await t.test("the token's role and PG must match the current account", async () => {
    const account = await createUser("changing-role", "admin");
    const signedIn = await signIn(account);
    assert.equal((await profile(signedIn.body.token)).status, 200);

    await User.updateOne({ _id: account._id }, { $set: { role: "tenant" } });
    assert.equal((await profile(signedIn.body.token)).status, 401);

    const tenant = await signIn(account);
    assert.equal((await profile(tenant.body.token)).status, 200);
    await User.updateOne({ _id: account._id }, { $set: { stayId: otherStay._id } });
    assert.equal((await profile(tenant.body.token)).status, 401);

    const moved = await signIn(account, oldPassword, otherStay.code);
    assert.equal(moved.body.user.stayId, otherStay.id);
    assert.equal((await profile(moved.body.token)).status, 200);
  });

  await t.test("two password changes from the same session can only commit once", async () => {
    const user = await createUser("concurrent");
    const login = await signIn(user);
    const attempts = [newPassword, "OtherReplacement3!"];
    const results = await Promise.all(attempts.map(password => changePassword(login.body.token, password)));
    const winner = results.findIndex(result => result.status === 200);
    assert.notEqual(winner, -1);
    assert.ok([401, 409].includes(results[1 - winner].status));
    const account = await User.findById(user.id).select("+sessionVersion");
    assert.equal(account.sessionVersion, 1);
    assert.equal((await signIn(user, attempts[winner])).status, 200);
    assert.equal((await signIn(user, attempts[1 - winner])).status, 401);
  });
});
