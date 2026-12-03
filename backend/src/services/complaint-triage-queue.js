const { timingSafeEqual } = require("node:crypto");
const mongoose = require("mongoose");

const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jobStatuses = new Set(["pending", "claimed", "running", "retrying", "succeeded", "failed"]);

function hasValidRequestId(value) {
  return typeof value === "string" && requestIdPattern.test(value);
}

class QueueError extends Error {
  constructor(status, message, retryable = false) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

function queueEnabled() {
  return Boolean(process.env.KRONOS_URL?.trim());
}

async function requestKronos(path, options = {}) {
  const baseUrl = process.env.KRONOS_URL?.trim().replace(/\/$/, "");
  const token = process.env.KRONOS_SERVICE_TOKEN?.trim();
  if (!baseUrl || !token || !process.env.STAYSYNC_WORKER_TOKEN?.trim()) {
    throw new QueueError(503, "The triage queue is not configured");
  }

  let response;
  try {
    response = await fetch(baseUrl + "/internal/triage/jobs" + path, {
      ...options,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new QueueError(503, "The triage queue is temporarily unavailable", true);
  }
  if (response.status === 404 && path) throw new QueueError(404, "Triage job not found");
  if (response.status === 408 || response.status === 429 || response.status >= 500) {
    throw new QueueError(503, "The triage queue is temporarily unavailable", true);
  }
  if (!response.ok) throw new QueueError(503, "The triage queue could not accept or read the job");

  let job;
  try {
    job = await response.json();
  } catch {
    throw new QueueError(503, "The triage queue returned an invalid job response", true);
  }
  if (!Number.isSafeInteger(job?.id) || job.id < 1 || job.id > 9_999_999_999 ||
      !jobStatuses.has(job.status) || !Number.isSafeInteger(job.attempts) || job.attempts < 0 ||
      (job.worker_id !== null && typeof job.worker_id !== "string") || !hasValidRequestId(job.request_id)) {
    throw new QueueError(503, "The triage queue returned an invalid job response", true);
  }
  return job;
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
  const token = process.env.STAYSYNC_WORKER_TOKEN?.trim();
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
