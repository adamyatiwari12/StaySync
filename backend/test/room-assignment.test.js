const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const mongoose = require("mongoose");
const Room = require("../src/models/Room");
const User = require("../src/models/User");
const roomRoutes = require("../src/routes/room.routes");
const generateToken = require("../src/utils/generateToken");

const uri = process.env.TEST_MONGO_URI || process.env.ROOM_TEST_MONGO_URI;

test("room assignment invariants", { skip: !uri && "Set TEST_MONGO_URI", timeout: 20000 }, async t => {
  process.env.JWT_SECRET = randomUUID();
  await mongoose.connect(uri, { dbName: `staysync_room_test_${randomUUID()}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([Room.init(), User.init()]);

  const app = express();
  app.use(express.json());
  app.use("/api/rooms", roomRoutes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");

  const stayId = new mongoose.Types.ObjectId();
  const createRoom = roomNumber => Room.create({ stayId, roomNumber, capacity: 1, floor: 1, rentAmount: 100 });
  const createUser = (username, property = stayId, role = "tenant") =>
    User.create({ username, stayId: property, role, email: `${username}@test.example`, password: "unused" });
  const admin = await createUser("room-admin", stayId, "admin");
  const token = generateToken({ userId: admin._id, role: admin.role, stayId });

  async function request(method, route, body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/rooms${route}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json() };
  }

  const assign = (room, tenant) => request("POST", "/assign", { roomId: room.id, tenantId: tenant.id });
  const remove = tenant => request("POST", "/remove", { tenantId: tenant.id });

  await t.test("competing assignments cannot claim the same last bed", async () => {
    const room = await createRoom("101");
    const tenants = await Promise.all([createUser("first"), createUser("second")]);
    const originalSave = Room.prototype.save;
    let release;
    let arrivals = 0;
    const bothReady = new Promise(resolve => { release = resolve; });

    Room.prototype.save = async function (...args) {
      // Force both transactions to read the open bed before either attempts to write.
      if (this.id === room.id && arrivals < 2) {
        if (++arrivals === 2) release();
        await bothReady;
      }
      return originalSave.apply(this, args);
    };

    let results;
    try {
      results = await Promise.all(tenants.map(tenant => assign(room, tenant)));
    } finally {
      release();
      Room.prototype.save = originalSave;
    }
    assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
    const [assigned] = await User.find({ roomId: room._id });
    assert.equal(await User.countDocuments({ roomId: room._id }), 1);
    const occupied = await Room.findById(room.id);
    assert.deepEqual(occupied.tenants.map(String), [assigned.id]);
    assert.equal(occupied.occupiedCount, 1);
    assert.equal(occupied.isAvailable, false);
    assert.equal((await request("DELETE", `/${room.id}`)).status, 400);

    assert.equal((await remove(assigned)).status, 200);
    const empty = await Room.findById(room.id);
    assert.deepEqual([...empty.tenants], []);
    assert.equal(empty.occupiedCount, 0);
    assert.equal(empty.isAvailable, true);
    assert.equal((await User.findById(assigned.id)).roomId, null);
    assert.equal((await request("DELETE", `/${room.id}`)).status, 200);
  });

  await t.test("a failed tenant write rolls back room changes during assignment and removal", async () => {
    const room = await createRoom("102");
    const tenant = await createUser("rollback");
    const originalSave = User.prototype.save;
    const withFailedTenantWrite = async operation => {
      User.prototype.save = async function () { throw new Error("Simulated tenant write failure"); };
      try {
        assert.equal((await operation()).status, 500);
      } finally {
        User.prototype.save = originalSave;
      }
    };

    await withFailedTenantWrite(() => assign(room, tenant));
    assert.equal((await Room.findById(room.id)).occupiedCount, 0);
    assert.equal((await User.findById(tenant.id)).roomId, null);

    assert.equal((await assign(room, tenant)).status, 200);
    await withFailedTenantWrite(() => remove(tenant));
    const occupied = await Room.findById(room.id);
    assert.equal(occupied.occupiedCount, 1);
    assert.deepEqual(occupied.tenants.map(String), [tenant.id]);
    assert.equal((await User.findById(tenant.id)).roomId.toString(), room.id);
  });

  await t.test("assignment cannot leave a resident linked to a concurrently deleted room", async () => {
    const room = await createRoom("104");
    const tenant = await createUser("concurrent-delete");
    const originalSave = Room.prototype.save;
    let ready;
    let resume;
    const beforeSave = new Promise(resolve => { ready = resolve; });
    const deleted = new Promise(resolve => { resume = resolve; });

    Room.prototype.save = async function (...args) {
      ready();
      await deleted;
      return originalSave.apply(this, args);
    };

    const assignment = assign(room, tenant);
    try {
      await Promise.race([beforeSave, assignment.then(() => assert.fail("Assignment did not reach the room write"))]);
      assert.equal((await request("DELETE", `/${room.id}`)).status, 200);
    } finally {
      resume();
      Room.prototype.save = originalSave;
    }
    assert.equal((await assignment).status, 404);
    assert.equal(await Room.findById(room.id), null);
    assert.equal((await User.findById(tenant.id)).roomId, null);
  });

  await t.test("assignment accepts only tenants scoped to the current property", async () => {
    const room = await createRoom("103");
    const otherPropertyTenant = await createUser("different-property", new mongoose.Types.ObjectId());
    const admin = await createUser("admin-account", stayId, "admin");

    assert.equal((await assign(room, otherPropertyTenant)).status, 404);
    assert.equal((await assign(room, admin)).status, 404);
    assert.equal((await Room.findById(room.id)).occupiedCount, 0);
  });

  await t.test("room lists scope rooms and populated residents to the current property", async () => {
    const otherStayId = new mongoose.Types.ObjectId();
    const resident = await createUser("listed-resident");
    const otherResident = await createUser("other-resident", otherStayId);
    const open = await createRoom("105");
    const full = await Room.create({
      stayId, roomNumber: "106", capacity: 2, floor: 1, rentAmount: 100,
      occupiedCount: 2, isAvailable: false, tenants: [resident._id, otherResident._id],
    });
    const otherRoom = await Room.create({
      stayId: otherStayId, roomNumber: "105", capacity: 1, floor: 1, rentAmount: 100,
    });

    const all = await request("GET", "");
    assert.equal(all.status, 200);
    assert.ok(all.body.every(room => room.stayId === stayId.toString()));
    assert.deepEqual(all.body.find(room => room._id === full.id).tenants, [
      { _id: resident.id, username: resident.username, email: resident.email },
    ]);

    const available = await request("GET", "/available");
    assert.equal(available.status, 200);
    assert.ok(available.body.some(room => room._id === open.id));
    assert.ok(available.body.every(room => room.isAvailable && room.stayId === stayId.toString()));
    assert.ok(!available.body.some(room => room._id === full.id || room._id === otherRoom.id));
  });
});
