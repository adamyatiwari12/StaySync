const User = require("../models/User");
const Room = require("../models/Room");
const { RoomService, RoomOperationError } = require("../services/room.service");

const roomService = new RoomService(Room, User);

const roomOperationStatus = {
  not_found: 404,
  room_full: 400,
  already_assigned: 400,
  room_occupied: 400,
};

function sendRoomOperationError(res, error) {
  if (error instanceof RoomOperationError) {
    return res.status(roomOperationStatus[error.code]).json({ message: error.message });
  }
  return res.status(500).json({ message: "Server error" });
}

const createRoom = async (req, res) => {
  try {
    const { roomNumber, floor, capacity, rentAmount } = req.body;

    if (!roomNumber || !floor || !capacity || !rentAmount) {
      return res.status(400).json({
        message: "Room number, floor, capacity, and rent amount are required"
      });
    }

    const room = await roomService.createRoom(req.user.stayId, {
      roomNumber, floor, capacity, rentAmount
    });

    if (!room) {
      return res.status(409).json({ message: "Room already exists" });
    }

    res.status(201).json({
      message: "Room created successfully",
      room
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const getRooms = async (req, res) => {
  try {
    const rooms = await Room.find({
      stayId: req.user.stayId
    }).populate("tenants", "username email");

    res.status(200).json(rooms);
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const getAvailableRooms = async (req, res) => {
  try {
    const rooms = await Room.find({
      stayId: req.user.stayId,
      isAvailable: true
    }).populate("tenants", "username email");

    res.status(200).json(rooms);
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

const assignTenant = async (req, res) => {
  try {
    const { roomId, tenantId } = req.body;
    await roomService.assignTenant(req.user.stayId, { roomId, tenantId });
    res.json({ message: "Tenant assigned successfully" });
  } catch (error) {
    sendRoomOperationError(res, error);
  }
};

const removeTenant = async (req, res) => {
  try {
    const { tenantId } = req.body;
    await roomService.removeTenant(req.user.stayId, tenantId);
    res.json({ message: "Tenant removed successfully" });
  } catch (error) {
    sendRoomOperationError(res, error);
  }
};

const deleteRoom = async (req, res) => {
  try {
    await roomService.deleteRoom(req.user.stayId, req.params.id);
    res.json({ message: "Room deleted successfully" });
  } catch (error) {
    sendRoomOperationError(res, error);
  }
};

module.exports = {
  createRoom,
  getRooms,
  getAvailableRooms,
  assignTenant,
  removeTenant,
  deleteRoom
};
