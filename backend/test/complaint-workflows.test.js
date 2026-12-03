const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const mongoose = require("mongoose");
const Complaint = require("../src/models/Complaint");
const Room = require("../src/models/Room");
const User = require("../src/models/User");
const complaintRoutes = require("../src/routes/complaint.routes");
const generateToken = require("../src/utils/generateToken");

const uri = process.env.TEST_MONGO_URI;

test("complaint workflows", { skip: !uri && "Set TEST_MONGO_URI", timeout: 15000 }, async t => {
  process.env.JWT_SECRET = randomUUID();
  await mongoose.connect(uri, { dbName: `staysync_complaints_${randomUUID()}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([Complaint.init(), Room.init(), User.init()]);

  const app = express();
  app.use(express.json());
  app.use("/api/complaints", complaintRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  const stayId = new mongoose.Types.ObjectId();
  const otherStayId = new mongoose.Types.ObjectId();
  const [localRoom, foreignRoom] = await Room.create([
    { stayId, roomNumber: "101", capacity: 2, rentAmount: 100 },
    { stayId: otherStayId, roomNumber: "101", capacity: 1, rentAmount: 100 },
  ]);
  const createUser = (username, property, role, roomId) =>
    User.create({ username, email: `${username}@test.example`, password: "unused", stayId: property, role, roomId });
  const [resident, peer, unassigned, foreignResident, admin, foreignAdmin] = await Promise.all([
    createUser("resident", stayId, "tenant", localRoom._id),
    createUser("peer", stayId, "tenant", localRoom._id),
    createUser("unassigned", stayId, "tenant"),
    createUser("foreign", otherStayId, "tenant", foreignRoom._id),
    createUser("admin", stayId, "admin"),
    createUser("foreign-admin", otherStayId, "admin"),
  ]);
  const details = { category: "Maintenance", description: "The light is out" };
  const fixture = (owner, room, property = owner.stayId) =>
    Complaint.create({ ...details, stayId: property, tenantId: owner._id, roomId: room._id });

  async function request(method, path, user, body) {
    const token = generateToken({ userId: user._id, role: user.role, stayId: user.stayId });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/complaints${path}`, {
      method, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    return { status: response.status, body: await response.json() };
  }

  await t.test("a submission is tied to the authenticated resident's current room", async () => {
    assert.equal((await request("POST", "", admin, details)).status, 403);
    assert.equal((await request("POST", "", unassigned, details)).status, 400);
    assert.equal((await request("POST", "", resident, { ...details, description: "  " })).status, 400);
    const submitted = await request("POST", "", resident, {
      ...details, stayId: otherStayId, tenantId: foreignResident.id, roomId: foreignRoom.id,
    });
    assert.equal(submitted.status, 201);
    assert.equal(submitted.body.stayId, stayId.toString());
    assert.equal(submitted.body.tenantId, resident.id);
    assert.equal(submitted.body.roomId, localRoom.id);
    assert.equal(submitted.body.status, "open");
  });

  await t.test("complaint lists scope the records and their linked details", async () => {
    const own = await fixture(resident, localRoom);
    const peerComplaint = await fixture(peer, localRoom);
    const foreign = await fixture(foreignResident, foreignRoom);
    const legacy = await fixture(foreignResident, foreignRoom, stayId);

    const personal = await request("GET", "/my", resident);
    assert.equal(personal.status, 200);
    assert.ok(personal.body.some(complaint => complaint._id === own.id));
    assert.ok(personal.body.every(complaint => complaint.tenantId === resident.id));

    const all = await request("GET", "", admin);
    assert.equal(all.status, 200);
    assert.ok(all.body.some(complaint => complaint._id === peerComplaint.id));
    assert.ok(!all.body.some(complaint => complaint._id === foreign.id));
    const scoped = all.body.find(complaint => complaint._id === own.id);
    assert.equal(scoped.roomId.roomNumber, localRoom.roomNumber);
    assert.equal(scoped.tenantId.username, resident.username);
    const stale = all.body.find(complaint => complaint._id === legacy.id);
    assert.equal(stale.roomId, null);
    assert.equal(stale.tenantId, null);
  });

  await t.test("only the property's admin can resolve a complaint", async () => {
    const complaint = await fixture(resident, localRoom);
    const path = `/${complaint.id}/status`;
    assert.equal((await request("PUT", path, resident, { status: "resolved" })).status, 403);
    assert.equal((await request("PUT", path, foreignAdmin, { status: "resolved" })).status, 404);
    assert.equal((await request("PUT", path, admin, { status: "invalid" })).status, 400);
    assert.equal((await Complaint.findById(complaint.id)).resolvedAt, null);

    const resolved = await request("PUT", path, admin, { status: "resolved" });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.body.status, "resolved");
    assert.equal(resolved.body.resolvedAt, (await Complaint.findById(complaint.id)).resolvedAt.toISOString());

    const reopened = await request("PUT", path, admin, { status: "open" });
    assert.equal(reopened.status, 200);
    assert.equal(reopened.body.status, "open");
    assert.equal(reopened.body.resolvedAt, null);
    assert.equal((await Complaint.findById(complaint.id)).resolvedAt, null);
  });
});
