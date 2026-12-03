const { isObjectIdOrHexString } = require("mongoose");
const Complaint = require("../models/Complaint");
const Room = require("../models/Room");
const User = require("../models/User");
const OpenAIResponsesClient = require("../integrations/openai-responses");
const { ComplaintService, ComplaintError } = require("../services/complaint.service");
const { ComplaintTriageService, TriageError } = require("../services/complaint-triage.service");
const {
  QueueError, hasValidRequestId, queueEnabled, enqueueTriage, getTriageJob, workerAuthorized, processTriage,
} = require("../services/complaint-triage-queue");

const complaintService = new ComplaintService({ complaintModel: Complaint, userModel: User, roomModel: Room });
const triageService = new ComplaintTriageService({
  complaintService,
  responsesClient: new OpenAIResponsesClient({
    apiKey: process.env.OPENAI_API_KEY?.trim(),
    model: process.env.OPENAI_TRIAGE_MODEL?.trim() || "gpt-5.4-mini",
  }),
});
const complaintErrorStatus = { access_denied: 403, invalid_status: 400, missing_room: 400, not_found: 404 };
const triageErrorStatus = { not_found: 404, unavailable: 503, provider_error: 502, invalid_response: 502 };

function sendComplaintError(res, error) {
  if (error instanceof ComplaintError) {
    return res.status(complaintErrorStatus[error.code]).json({ message: error.message });
  }
  return res.status(500).json({ message: "Server error" });
}

function sendQueueError(res, error) {
  return res.status(error.status).json({ message: error.message, retryable: error.retryable });
}

const getAllComplaints = async (req, res) => {
  try {
    res.json(await complaintService.listPropertyComplaints(req.user.stayId));
  } catch (error) {
    sendComplaintError(res, error);
  }
};

const updateComplaintStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};
    if (!isObjectIdOrHexString(id)) return res.status(400).json({ message: "Invalid complaint ID" });

    const complaint = await complaintService.updateStatus(req.user.stayId, id, status);
    res.json({ message: "Complaint updated successfully", status: complaint.status, resolvedAt: complaint.resolvedAt });
  } catch (error) {
    sendComplaintError(res, error);
  }
};

const createComplaint = async (req, res) => {
  try {
    const { category, description } = req.body || {};
    if (typeof category !== "string" || !category.trim() || typeof description !== "string" || !description.trim()) {
      return res.status(400).json({ message: "Category and description are required" });
    }

    const complaint = await complaintService.submitComplaint(req.user.stayId, req.user.userId, { category, description });
    res.status(201).json(complaint);
  } catch (error) {
    sendComplaintError(res, error);
  }
};

const getMyComplaints = async (req, res) => {
  try {
    res.json(await complaintService.listResidentComplaints(req.user.stayId, req.user.userId));
  } catch (error) {
    sendComplaintError(res, error);
  }
};

const triageComplaint = async (req, res) => {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) return res.status(400).json({ message: "Invalid complaint ID" });
  if (!req.user.stayId) return res.status(403).json({ message: "A property is required for AI triage" });

  res.set("Cache-Control", "no-store");
  try {
    if (!queueEnabled()) return res.json(await triageService.review(req.user.stayId, id));

    const requestId = req.body?.requestId;
    if (!hasValidRequestId(requestId)) return res.status(400).json({ message: "A request ID is required" });
    if (!(await complaintService.getForTriage(req.user.stayId, id))) {
      return res.status(404).json({ message: "Complaint not found" });
    }
    res.status(202).json(await enqueueTriage(req.user.stayId, id, requestId));
  } catch (error) {
    if (error instanceof QueueError) return sendQueueError(res, error);
    if (error instanceof TriageError) {
      return res.status(triageErrorStatus[error.code]).json({ message: error.message, retryable: false });
    }
    sendComplaintError(res, error);
  }
};

const getComplaintTriageJob = async (req, res) => {
  const { id, jobId } = req.params;
  if (!isObjectIdOrHexString(id) || !/^[1-9]\d{0,9}$/.test(jobId)) {
    return res.status(400).json({ message: "Invalid complaint or job ID" });
  }
  res.set("Cache-Control", "no-store");
  try {
    res.json(await getTriageJob(req.user.stayId, id, jobId));
  } catch (error) {
    if (error instanceof QueueError) return sendQueueError(res, error);
    sendComplaintError(res, error);
  }
};

const runComplaintTriageJob = async (req, res) => {
  if (!workerAuthorized(req.headers.authorization)) return res.sendStatus(401);
  const { stay_id: stayId, complaint_id: complaintId, request_id: requestId } = req.body || {};
  if (!isObjectIdOrHexString(stayId) || !isObjectIdOrHexString(complaintId) || !hasValidRequestId(requestId)) {
    return res.sendStatus(400);
  }
  try {
    await processTriage(stayId, complaintId, requestId, (pg, id) => triageService.review(pg, id));
    res.sendStatus(204);
  } catch (error) {
    if (error instanceof TriageError) {
      const status = { not_found: 404, provider_error: 503, unavailable: 422, invalid_response: 422 };
      return res.sendStatus(status[error.code] ?? 500);
    }
    res.sendStatus(500);
  }
};

module.exports = {
  getAllComplaints, updateComplaintStatus, createComplaint, getMyComplaints, triageComplaint,
  getComplaintTriageJob, runComplaintTriageJob,
};
