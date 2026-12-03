const { timingSafeEqual } = require("node:crypto");
const mongoose = require("mongoose");

const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hasValidRequestId(value) {
  return typeof value === "string" && requestIdPattern.test(value);
}

class QueueError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function queueEnabled() {
  return Boolean(process.env.KRONOS_URL);
}

async function requestKronos(path, options = {}) {
  const baseUrl = process.env.KRONOS_URL?.replace(/\/$/, "");
  const token = process.env.KRONOS_SERVICE_TOKEN;
  if (!baseUrl || !token) throw new QueueError(503, "The triage queue is not configured");

  let response;
  try {
    response = await fetch(baseUrl + "/internal/triage/jobs" + path, {
      ...options,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new QueueError(503, "The triage queue is temporarily unavailable");
  }
  if (response.status === 404 && path) throw new QueueError(404, "Triage job not found");
  if (!response.ok) throw new QueueError(503, "The triage queue could not accept or read the job");
  return response.json();
}

function jobView(job) {
  return { jobId: job.id, status: job.status, workerId: job.worker_id, attempts: job.attempts };
}

async function enqueueTriage(stayId, complaintId, requestId) {
  const job = await requestKronos("", {
    method: "POST",
    body: JSON.stringify({ stay_id: stayId, complaint_id: complaintId, request_id: requestId }),
  });
  return jobView(job);
}

function recommendationKey(stayId, complaintId, requestId) {
  return [stayId, complaintId, requestId].join("/");
}

function results() {
  return mongoose.connection.collection("complaint_triage_results");
}

async function getTriageJob(stayId, complaintId, jobId) {
  const query = new URLSearchParams({ stay_id: stayId, complaint_id: complaintId });
  const job = await requestKronos("/" + jobId + "?" + query);
  const view = jobView(job);
  if (job.status === "succeeded") {
    const saved = await results().findOne({ _id: recommendationKey(stayId, complaintId, job.request_id) });
    if (!saved) throw new QueueError(503, "The saved recommendation could not be loaded");
    view.recommendation = saved.recommendation;
  }
  return view;
}

function workerAuthorized(authorization) {
  const token = process.env.STAYSYNC_WORKER_TOKEN;
  if (!token || typeof authorization !== "string") return false;
  const expected = Buffer.from("Bearer " + token);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function processTriage(stayId, complaintId, requestId, review) {
  const _id = recommendationKey(stayId, complaintId, requestId);
  const collection = results();
  if (await collection.findOne({ _id }, { projection: { _id: 1 } })) return;
  const recommendation = await review(stayId, complaintId);
  try {
    await collection.updateOne(
      { _id },
      { $setOnInsert: { recommendation, createdAt: new Date() } },
      { upsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
}

module.exports = {
  QueueError, hasValidRequestId, queueEnabled, enqueueTriage, getTriageJob, workerAuthorized, processTriage,
};
