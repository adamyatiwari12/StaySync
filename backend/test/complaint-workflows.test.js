const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const mongoose = require("mongoose");
const Complaint = require("../src/models/Complaint");
const Room = require("../src/models/Room");
const User = require("../src/models/User");
const generateToken = require("../src/utils/generateToken");

const uri = process.env.TEST_MONGO_URI;

test("complaint workflows", { skip: !uri && "Set TEST_MONGO_URI", timeout: 15000 }, async t => {
  process.env.JWT_SECRET = randomUUID();
  process.env.OPENAI_API_KEY = "unused-test-key";
  process.env.OPENAI_TRIAGE_MODEL = "test-triage-model";
  const modelRequests = [];
  const modelOutputs = [];
  const localFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url !== "https://api.openai.com/v1/responses") return localFetch(url, options);
    modelRequests.push(JSON.parse(options.body));
    const output = modelOutputs.shift();
    assert.ok(output, "Unexpected request to the model");
    return Response.json({ status: "completed", output });
  });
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
  app.use("/api/complaints", require("../src/routes/complaint.routes"));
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

  const toolCall = (name, id, args = {}) => [{ type: "function_call", name, call_id: id, arguments: JSON.stringify(args) }];
  const recommendation = evidenceIds => [{
    type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({
      priority: "high", reason: "Multiple rooms report the issue", nextAction: "Inspect the shared supply",
      draftReply: "Thanks for reporting this. Can you confirm which taps are affected?", evidenceIds,
    }) }],
  }];

  await t.test("triage uses model-selected lookups with evidence scoped to the admin's property", async () => {
    const triageRoom = await Room.create({ stayId, roomNumber: "201", capacity: 2, rentAmount: 100 });
    const report = (tenant, room, override) => Complaint.create({
      stayId: tenant.stayId, tenantId: tenant._id, roomId: room._id, category: "Water supply",
      description: "No water at the taps", ...override,
    });
    const [selected, related, history] = await Promise.all([
      report(resident, triageRoom, { description: "No water. Contact resident@example.test or +91 98765 43210." }),
      report(peer, localRoom),
      report(resident, triageRoom, { category: "Plumbing", status: "resolved" }),
      report(foreignResident, triageRoom),
      report(peer, triageRoom, { createdAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000) }),
    ]);
    const before = modelRequests.length;
    const path = `/${selected.id}/triage`;
    assert.equal((await request("POST", path, resident)).status, 403);
    assert.equal((await request("POST", path, foreignAdmin)).status, 404);
    assert.equal(modelRequests.length, before);

    modelOutputs.push(
      toolCall("find_related_open_complaints", "call_related"),
      toolCall("get_recent_room_history", "call_history"),
      recommendation([related.id, history.id]),
    );
    const response = await request("POST", path, admin, { stayId: otherStayId });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.evidence.map(item => item.id), [related.id, history.id]);
    assert.equal(response.body.priority, "high");

    const [first, second, third] = modelRequests.slice(before);
    assert.equal(modelRequests.length - before, 3);
    assert.equal(first.model, "test-triage-model");
    assert.equal(first.store, false);
    const original = JSON.parse(first.input[0].content).complaint;
    assert.equal(original.description, "No water. Contact [email removed] or [phone removed].");
    assert.equal(original.tenantId, undefined);
    assert.equal(original.roomId, undefined);
    assert.equal(original.stayId, undefined);
    const toolResults = input => JSON.parse(input.at(-1).output).complaints;
    assert.deepEqual(toolResults(second.input).map(item => item.id), [related.id]);
    assert.deepEqual(toolResults(third.input).map(item => item.id), [history.id]);
    assert.deepEqual(third.tools, []);
    assert.equal((await Complaint.findById(selected.id)).status, "open");
  });

  await t.test("triage rejects invented citations and tool arguments outside its contract", async () => {
    const selected = await fixture(resident, localRoom);
    const path = `/${selected.id}/triage`;
    const before = modelRequests.length;

    modelOutputs.push(recommendation([new mongoose.Types.ObjectId().toString()]));
    assert.equal((await request("POST", path, admin)).status, 502);
    modelOutputs.push(toolCall("get_recent_room_history", "call_invalid", { stayId: otherStayId }));
    assert.equal((await request("POST", path, admin)).status, 502);
    assert.equal(modelRequests.length - before, 2);
  });
});
