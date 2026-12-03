const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const bcrypt = require("bcrypt");
const express = require("express");
const { OAuth2Client } = require("google-auth-library");
const mongoose = require("mongoose");
const Room = require("../src/models/Room");
const Stay = require("../src/models/Stay");
const User = require("../src/models/User");

const mongoUri = process.env.TEST_MONGO_URI;

test("Google account linking and sign-in", { skip: !mongoUri && "Set TEST_MONGO_URI", timeout: 15000 }, async t => {
  const clientId = "test-client.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_ID = clientId;
  process.env.JWT_SECRET = randomUUID();
  await mongoose.connect(mongoUri, { dbName: `staysync_google_${randomUUID()}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([User.init(), Stay.init(), Room.init()]);

  const email = "resident@example.test";
  const newEmail = "new-address@example.test";
  const identity = { sub: "google-user-1", email, email_verified: true };
  const credentials = {
    matching: identity,
    differentEmail: { ...identity, email: newEmail },
    differentSubject: { ...identity, sub: "google-user-2" },
    unverified: { ...identity, email_verified: false },
  };
  const verify = t.mock.method(OAuth2Client.prototype, "verifyIdToken", async ({ idToken }) => {
    if (!Object.hasOwn(credentials, idToken)) throw new Error("Invalid test token");
    return { getPayload: () => credentials[idToken] };
  });

  const app = express();
  app.use(express.json());
  app.use("/api/auth", require("../src/routes/auth.routes"));
  app.use("/api/users", require("../src/routes/user.routes"));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  const [stay, otherStay] = await Stay.create([{ name: "First PG", code: "FIRST" }, { name: "Second PG", code: "SECOND" }]);
  const password = "LocalPassword1!";
  const passwordHash = await bcrypt.hash(password, 4);
  const [resident] = await User.create([
    { username: "resident", email, stayId: stay._id, password: passwordHash, sessionVersion: 2 },
    { username: "resident-other-pg", email, stayId: otherStay._id, password: passwordHash },
    { username: "second-resident", email: newEmail, stayId: stay._id, password: passwordHash },
  ]);

  async function request(method, route, { body, token } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${route}`, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json() };
  }

  const googleSignIn = (credential, code = stay.code) => request("POST", "/auth/google", { body: { code, credential } });
  const passwordSignIn = accountEmail => request("POST", "/auth/signin", { body: { code: stay.code, email: accountEmail, password } });
  const link = (token, credential, currentPassword = password) =>
    request("POST", "/auth/google/link", { token, body: { credential, password: currentPassword } });

  await t.test("an unlinked identity or invalid credential cannot sign in", async () => {
    assert.equal((await googleSignIn("invalid")).status, 401);
    assert.equal((await googleSignIn("matching")).status, 403);
    assert.equal((await googleSignIn("matching", { $ne: null })).status, 400);
    assert.equal(await User.countDocuments(), 3);
    assert.deepEqual(verify.mock.calls[0].arguments[0], { idToken: "invalid", audience: clientId });
  });

  await t.test("linking requires a session, the correct password, and a matching verified email", async () => {
    assert.equal((await link(undefined, "matching")).status, 401);
    const login = await passwordSignIn(email);
    assert.equal(login.status, 200);
    const token = login.body.token;
    assert.deepEqual((await request("GET", "/auth/google/status", { token })).body, { linked: false });
    assert.equal((await link(token, "matching", "incorrect")).status, 401);
    assert.equal((await link(token, "unverified")).status, 400);
    assert.equal((await link(token, "differentEmail")).status, 400);
    assert.deepEqual((await link(token, "matching")).body, { linked: true });
    assert.deepEqual((await link(token, "matching")).body, { linked: true });
    assert.deepEqual((await request("GET", "/auth/google/status", { token })).body, { linked: true });
    assert.equal((await link(token, "differentSubject")).status, 409);
  });

  await t.test("the Google subject and PG select a linked account and issue a regular session", async () => {
    assert.equal((await googleSignIn("matching", otherStay.code)).status, 403);
    assert.equal((await googleSignIn("differentSubject")).status, 403);
    const login = await googleSignIn("differentEmail");
    assert.equal(login.status, 200);
    assert.equal(login.body.user.id, resident.id);
    assert.equal(login.body.user.email, email);
    assert.equal(login.body.user.googleSubject, undefined);
    const profile = await request("GET", "/users/profile", { token: login.body.token });
    assert.equal(profile.status, 200);
    assert.equal(profile.body.googleSubject, undefined);

    const secondUser = await passwordSignIn(newEmail);
    assert.equal((await link(secondUser.body.token, "differentEmail")).status, 409);
  });

  await t.test("a linked but disabled account cannot sign in through Google or reuse its session", async () => {
    const login = await googleSignIn("matching");
    assert.equal(login.status, 200);
    await User.updateOne({ _id: resident._id }, { $set: { disabledAt: new Date() } });
    assert.equal((await googleSignIn("matching")).status, 403);
    assert.equal((await request("GET", "/users/profile", { token: login.body.token })).status, 401);
  });
});
