const express = require("express");
const router = express.Router();
const { getAllComplaints, updateComplaintStatus, createComplaint, getMyComplaints, triageComplaint, getComplaintTriageJob } = require("../controllers/complaint.controller");
const protect = require("../middlewares/auth.middleware");
const { requirePgAdmin, requirePgMember } = require("../middlewares/role.middleware");

router.get("/", protect, requirePgAdmin, getAllComplaints);
router.put("/:id/status", protect, requirePgAdmin, updateComplaintStatus);
router.post("/:id/triage", protect, requirePgAdmin, triageComplaint);
router.get("/:id/triage/:jobId", protect, requirePgAdmin, getComplaintTriageJob);
router.post("/", protect, requirePgMember, createComplaint);
router.get("/my", protect, requirePgMember, getMyComplaints);

module.exports = router;
