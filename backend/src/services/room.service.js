class RoomService {
  constructor(roomModel) {
    this.roomModel = roomModel;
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
}

module.exports = RoomService;
