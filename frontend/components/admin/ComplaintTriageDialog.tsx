"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { isAxiosError } from "axios";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { getComplaintTriageJob, requestComplaintTriage } from "@/services/complaint.services";
import type { Complaint, ComplaintTriageJob, ComplaintTriagePriority, ComplaintTriageRecommendation } from "@/types/complaint";

const priorityColors: Record<ComplaintTriagePriority, string> = {
  low: "bg-background-muted text-text-secondary",
  normal: "bg-primary/10 text-primary-dark",
  high: "bg-warning/15 text-amber-900",
  urgent: "bg-error/10 text-red-800",
};

const jobMessages: Record<ComplaintTriageJob["status"], string> = {
  pending: "Queued for a worker…",
  claimed: "A worker picked up the complaint…",
  running: "Generating recommendation…",
  retrying: "Waiting to retry…",
  succeeded: "Recommendation ready",
  failed: "Recommendation failed",
};

type TriageRun = { requestId: string; jobId?: number };

const retryDelayMs = 2000;
const pollDelayMs = 1000;
const followTimeoutMs = 120_000;
const followTimeout = Symbol("triage follow timeout");

function wait(ms: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();

  return new Promise<void>(resolve => {
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });

    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
  });
}

function canRetry(error: unknown, followingJob: boolean) {
  if (!isAxiosError<{ retryable?: boolean }>(error)) return false;

  const response = error.response;
  if (response?.status === 503 && response.data?.retryable === true) return true;
  if (!followingJob || response?.data?.retryable === false) return false;
  return error.code === "ERR_NETWORK" || [502, 503, 504].includes(response?.status ?? 0);
}

function isTriageJob(data: ComplaintTriageJob | ComplaintTriageRecommendation): data is ComplaintTriageJob {
  return Boolean(data && typeof data === "object" && "jobId" in data &&
    Number.isSafeInteger(data.jobId) && data.jobId > 0 && Object.hasOwn(jobMessages, data.status));
}

function isRecommendation(data: ComplaintTriageJob | ComplaintTriageRecommendation): data is ComplaintTriageRecommendation {
  return Boolean(data && typeof data === "object" && "priority" in data &&
    Object.hasOwn(priorityColors, data.priority) && Array.isArray(data.evidence));
}

function readRun(key: string): TriageRun | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved.requestId !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(saved.requestId) ||
      (saved.jobId !== undefined && (!Number.isSafeInteger(saved.jobId) || saved.jobId < 1))) return null;
    return saved;
  } catch {
    return null;
  }
}

interface Props {
  complaint: Complaint;
  onClose: () => void;
}

export default function ComplaintTriageDialog({ complaint, onClose }: Props) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const priorityHeading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const [recommendation, setRecommendation] = useState<ComplaintTriageRecommendation | null>(null);
  const storageKey = `staysync:triage:${complaint._id}`;
  const [run, setRun] = useState<TriageRun | null>(() => readRun(storageKey));
  const [job, setJob] = useState<ComplaintTriageJob | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    if (recommendation) priorityHeading.current?.focus();
  }, [recommendation]);

  function saveRun(next: TriageRun | null) {
    setRun(next);
    try {
      if (next) sessionStorage.setItem(storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The current dialog can still follow jobs if storage is unavailable.
    }
  }

  async function generateRecommendation() {
    if (request.current) return;

    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    const deadline = setTimeout(() => controller.abort(followTimeout), followTimeoutMs);
    setError("");
    setLoading(true);
    setReconnecting(false);

    let activeRun = run;
    try {
      if (!activeRun) {
        activeRun = { requestId: crypto.randomUUID() };
        saveRun(activeRun);
        setJob(null);
      }

      while (!signal.aborted) {
        try {
          const jobId: number | undefined = activeRun.jobId;
          const response: { status: number; data: ComplaintTriageJob | ComplaintTriageRecommendation } =
            jobId === undefined
              ? await requestComplaintTriage(complaint._id, activeRun.requestId, signal)
              : await getComplaintTriageJob(complaint._id, jobId, signal);
          const { status, data } = response;
          if (signal.aborted) return;
          if (jobId === undefined && status === 200 && isRecommendation(data)) {
            saveRun(null);
            setRecommendation(data);
            return;
          }
          const expectedStatus = jobId === undefined ? 202 : 200;
          if (status !== expectedStatus || !isTriageJob(data) || (jobId !== undefined && data.jobId !== jobId) ||
              (data.status === "succeeded" && (!data.recommendation || !isRecommendation(data.recommendation)))) {
            setError("StaySync returned an invalid triage response. Resume to try again.");
            return;
          }
          if (jobId === undefined) {
            activeRun = { ...activeRun, jobId: data.jobId };
            saveRun(activeRun);
          }
          setJob(data);
          setReconnecting(false);
          if (data.status === "succeeded" && data.recommendation) {
            setRecommendation(data.recommendation);
            return;
          }
          if (data.status === "failed") {
            saveRun(null);
            setError("Triage failed. Try again to start a new job.");
            return;
          }
        } catch (error) {
          if (signal.aborted) return;
          if (canRetry(error, activeRun.jobId !== undefined)) {
            setReconnecting(true);
            await wait(retryDelayMs, signal);
            continue;
          }
          if (activeRun.jobId !== undefined && isAxiosError(error) && error.response?.status === 404) {
            saveRun(null);
            setJob(null);
            setError("This triage job is no longer available. Generate a new recommendation.");
            return;
          }
          throw error;
        }
        await wait(pollDelayMs, signal);
      }
    } catch (error: unknown) {
      if (!signal.aborted) setError(getErrorMessage(error));
    } finally {
      clearTimeout(deadline);
      request.current = null;
      const timedOut = signal.reason === followTimeout;
      if (timedOut) setError("Triage is taking longer than expected. Resume to check the same request.");
      if (!signal.aborted || timedOut) {
        setLoading(false);
        setReconnecting(false);
      }
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-2xl border border-border bg-background-card p-5 text-text-primary shadow-2xl backdrop:bg-black/50 sm:p-6"
    >
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 id={titleId} className="text-xl font-semibold">AI triage</h2>
          <p className="mt-1 text-sm text-text-secondary">
            {complaint.category}{complaint.roomId && ` · Room ${complaint.roomId.roomNumber}`}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close triage"
          onClick={() => dialogRef.current?.close()}
          className="shrink-0 rounded-md border border-border p-2 text-text-secondary hover:bg-background-muted"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      <p className="mt-4 max-h-32 overflow-y-auto whitespace-pre-wrap wrap-break-word rounded-lg bg-background-muted p-3 text-sm">
        {complaint.description}
      </p>

      {job && (
        <p className="mt-2 text-xs text-text-secondary">
          Job #{job.jobId}{job.workerId ? " · " + job.workerId : ""}{job.attempts ? " · Attempt " + job.attempts : ""}
        </p>
      )}

      {recommendation ? (
        <div className="mt-5 space-y-5">
          <section className="rounded-xl border border-primary/20 bg-primary/5 p-4">
            <h3 ref={priorityHeading} tabIndex={-1} className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              Suggested priority
              <span className={`rounded-full px-2.5 py-1 text-xs capitalize ${priorityColors[recommendation.priority]}`}>
                {recommendation.priority}
              </span>
            </h3>
            <p className="mt-2 whitespace-pre-wrap wrap-break-word text-sm text-text-secondary">{recommendation.reason}</p>
          </section>

          <section>
            <h3 className="text-sm font-semibold">Next action</h3>
            <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm text-text-secondary">{recommendation.nextAction}</p>
          </section>

          <section>
            <h3 className="text-sm font-semibold">Draft reply</h3>
            <p className="mt-1 whitespace-pre-wrap wrap-break-word rounded-lg border border-border p-3 text-sm text-text-secondary">
              {recommendation.draftReply}
            </p>
          </section>

          <section>
            <h3 className="text-sm font-semibold">Supporting complaints</h3>
            {recommendation.evidence.length === 0 ? (
              <p className="mt-1 text-sm text-text-secondary">No supporting complaints were cited.</p>
            ) : (
              <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
                {recommendation.evidence.map(item => (
                  <li key={item.id} className="p-3 text-sm">
                    <p className="wrap-break-word font-medium">{item.category || "Complaint"}</p>
                    <p className="mt-0.5 text-xs text-text-secondary">
                      {new Date(item.createdAt).toLocaleDateString()} · {item.status.replace("_", " ")}
                      {item.sameRoom && " · Same room"}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap wrap-break-word text-text-secondary">{item.description}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <button
            type="button"
            onClick={() => {
              saveRun(null);
              setJob(null);
              setRecommendation(null);
            }}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-background-muted"
          >
            Start a new recommendation
          </button>
        </div>
      ) : (
        <div className="mt-5">
          <p className="text-sm text-text-secondary">
            Generate a suggestion for your review. StaySync sends limited complaint excerpts to OpenAI.
            {run && " You can reopen this dialog in this tab to resume the same request."}
          </p>
          {error && <p role="alert" className="mt-3 text-sm text-error">{error}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={generateRecommendation}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="size-4" aria-hidden="true" />
              )}
              {loading ? "Working…" : run ? "Resume triage" : error ? "Retry triage" : "Generate recommendation"}
            </button>
            {loading && (
              <p role="status" className="text-sm text-text-secondary">
                {reconnecting ? "Connecting to the triage queue. This can take a moment…" :
                  job ? jobMessages[job.status] : "Requesting recommendation…"}
              </p>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
