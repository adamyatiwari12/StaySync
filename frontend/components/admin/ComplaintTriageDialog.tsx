"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { requestComplaintTriage } from "@/services/complaint.services";
import type { Complaint, ComplaintTriagePriority, ComplaintTriageRecommendation } from "@/types/complaint";

const priorityColors: Record<ComplaintTriagePriority, string> = {
  low: "bg-background-muted text-text-secondary",
  normal: "bg-primary/10 text-primary-dark",
  high: "bg-warning/15 text-amber-900",
  urgent: "bg-error/10 text-red-800",
};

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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    if (recommendation) priorityHeading.current?.focus();
  }, [recommendation]);

  async function generateRecommendation() {
    if (request.current) return;

    const controller = new AbortController();
    request.current = controller;
    setError("");
    setLoading(true);
    try {
      const { data } = await requestComplaintTriage(complaint._id, controller.signal);
      setRecommendation(data);
    } catch (err: unknown) {
      if (!controller.signal.aborted) setError(getErrorMessage(err));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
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
        </div>
      ) : (
        <div className="mt-5">
          <p className="text-sm text-text-secondary">
            Generate a suggestion for your review. StaySync sends limited complaint excerpts to OpenAI.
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
              {error ? "Retry triage" : "Generate recommendation"}
            </button>
            {loading && <p role="status" className="text-sm text-text-secondary">Reviewing complaint…</p>}
          </div>
        </div>
      )}
    </dialog>
  );
}
