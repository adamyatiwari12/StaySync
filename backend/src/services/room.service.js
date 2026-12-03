class RoomOperationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class RoomService {
  constructor(roomModel, userModel) {
    this.roomModel = roomModel;
    this.userModel = userModel;
  }

  listRooms(stayId, { availableOnly = false } = {}) {
    const filter = { stayId };
    if (availableOnly) filter.isAvailable = true;

    return this.roomModel.find(filter).populate({
      path: "tenants",
      match: { stayId },
      select: "username email",
    }).exec();
  }

  async createRoom(stayId, { roomNumber, floor, capacity, rentAmount }) {
    const existingRoom = await this.roomModel.exists({ stayId, roomNumber });
    if (existingRoom) return null;

    try {
      return await this.roomModel.create({
        stayId,
        roomNumber,
        floor,
        capacity,
        rentAmount,
        tenants: [],
        occupiedCount: 0,
        isAvailable: true,
      });
    } catch (error) {
      // Another request can insert the room after the existence check.
      if (error.code === 11000 && error.keyPattern?.stayId && error.keyPattern?.roomNumber) {
        return null;
      }
      throw error;
    }
  }

  async assignTenant(stayId, { roomId, tenantId }) {
    await this.roomModel.db.transaction(async (session) => {
      const room = await this.roomModel.findOne({ _id: roomId, stayId }).session(session);
      const tenant = await this.userModel.findOne({ _id: tenantId, stayId, role: "tenant" }).session(session);

      if (!room || !tenant) {
        throw new RoomOperationError("not_found", "Room or tenant not found");
      }
      if (Math.max(room.occupiedCount, room.tenants.length) >= room.capacity) {
        throw new RoomOperationError("room_full", "Room is already full");
      }
      if (tenant.roomId || room.tenants.some(id => id?.equals(tenant._id))) {
        throw new RoomOperationError("already_assigned", "Tenant already has a room");
      }

      room.tenants.push(tenant._id);
      tenant.roomId = room._id;
      await this.#saveAssignment(room, tenant, session);
    });
  }

  async removeTenant(stayId, tenantId) {
    await this.roomModel.db.transaction(async (session) => {
      const tenant = await this.userModel.findOne({ _id: tenantId, stayId, role: "tenant" }).session(session);
      if (!tenant?.roomId) {
        throw new RoomOperationError("not_found", "Tenant or assigned room not found");
      }

      const room = await this.roomModel.findOne({ _id: tenant.roomId, stayId }).session(session);
      if (!room) {
        throw new RoomOperationError("not_found", "Tenant or assigned room not found");
      }

      room.tenants = room.tenants.filter(id => !id?.equals(tenant._id));
      tenant.roomId = null;
      await this.#saveAssignment(room, tenant, session);
    });
  }

  async #saveAssignment(room, tenant, session) {
    room.occupiedCount = room.tenants.length;
    room.isAvailable = room.occupiedCount < room.capacity;
    await room.save({ session });
    await tenant.save({ session });
  }

  async deleteRoom(stayId, roomId) {
    const filter = { _id: roomId, stayId };
    const deleted = await this.roomModel.findOneAndDelete({
      ...filter,
      occupiedCount: { $not: { $gt: 0 } },
      "tenants.0": { $exists: false },
    });
    if (deleted) return;

    if (!(await this.roomModel.exists(filter))) {
      throw new RoomOperationError("not_found", "Room not found");
    }
    throw new RoomOperationError(
      "room_occupied",
      "Cannot delete room with assigned tenants. Please remove tenants first."
    );
  }
}

module.exports = { RoomService, RoomOperationError };
