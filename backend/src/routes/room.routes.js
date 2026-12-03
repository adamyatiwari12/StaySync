const express = require('express');
const {createRoom,
    getRooms,
    getAvailableRooms,
    assignTenant,
    removeTenant,
    deleteRoom} = require('../controllers/room.controller');
const { requirePgAdmin } = require('../middlewares/role.middleware');
const protect = require('../middlewares/auth.middleware');
const router = express.Router();

router.post("/", protect, requirePgAdmin, createRoom);
router.get("/", protect, requirePgAdmin, getRooms);
router.get("/available", protect, requirePgAdmin, getAvailableRooms);
router.post("/assign", protect, requirePgAdmin, assignTenant);
router.post("/remove", protect, requirePgAdmin, removeTenant);
router.delete("/:id", protect, requirePgAdmin, deleteRoom);

module.exports = router;
