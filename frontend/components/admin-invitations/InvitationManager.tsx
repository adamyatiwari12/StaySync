"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, Link as LinkIcon, RefreshCw } from "lucide-react";
import InvitationHistory from "@/components/admin-invitations/InvitationHistory";
import { getErrorMessage } from "@/lib/getErrorMessage";
import type { AdminInvitationApi } from "@/services/admin-invitation.services";
import type { AdminInvitation, AdminInvitationPage, IssuedAdminInvitation } from "@/types/adminInvitation";

type PendingAction = "issuing" | "loading-more" | { revokingId: string } | null;

interface Props {
  api: AdminInvitationApi;
  redemptionPath: string;
  onSessionError: (error: unknown) => boolean;
}

export default function InvitationManager({ api, redemptionPath, onSessionError }: Props) {
  const [page, setPage] = useState<AdminInvitationPage | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [email, setEmail] = useState("");
  const [issued, setIssued] = useState<IssuedAdminInvitation | null>(null);
  const [copyFeedback, setCopyFeedback] = useState("");
  const [error, setError] = useState("");
  const busy = pendingAction !== null || page === null;

  const reportError = useCallback((err: unknown) => {
    if (!onSessionError(err)) setError(getErrorMessage(err));
  }, [onSessionError]);

  useEffect(() => {
    const controller = new AbortController();
    api.list(undefined, controller.signal).then(({ data }) => setPage(data)).catch((err: unknown) => {
      if (!controller.signal.aborted) reportError(err);
    });
    return () => controller.abort();
  }, [api, refresh, reportError]);

  function reload() {
    setPage(null);
    setError("");
    setRefresh(value => value + 1);
  }

  async function handleIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setError("");
    setPendingAction("issuing");
    try {
      const { data } = await api.issue(email.trim());
      setPage(current => current && { ...current, invitations: [data.invitation, ...current.invitations] });
      setIssued(data);
      setCopyFeedback("");
      setEmail("");
    } catch (err: unknown) {
      reportError(err);
    } finally {
      setPendingAction(null);
    }
  }

  async function loadMore() {
    if (busy || !page?.nextCursor) return;

    setError("");
    setPendingAction("loading-more");
    try {
      const { data } = await api.list(page.nextCursor);
      setPage(current => {
        if (!current) return data;
        const known = new Set(current.invitations.map(invitation => invitation.id));
        return {
          nextCursor: data.nextCursor,
          invitations: [...current.invitations, ...data.invitations.filter(invitation => !known.has(invitation.id))],
        };
      });
    } catch (err: unknown) {
      reportError(err);
    } finally {
      setPendingAction(null);
    }
  }

  async function handleRevoke(invitation: AdminInvitation) {
    if (busy || !window.confirm(`Revoke the invitation for ${invitation.email}?`)) return;

    setError("");
    setPendingAction({ revokingId: invitation.id });
    try {
      const { data } = await api.revoke(invitation.id);
      setPage(current => current && {
        ...current,
        invitations: current.invitations.map(item => item.id === data.id ? data : item),
      });
      setIssued(current => current?.invitation.id === data.id ? null : current);
    } catch (err: unknown) {
      reportError(err);
    } finally {
      setPendingAction(null);
    }
  }

  async function copy(text: string, success: string) {
    if (!navigator.clipboard) {
      setCopyFeedback("Select and copy the token manually.");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback(success);
    } catch {
      setCopyFeedback("Select and copy the token manually.");
    }
  }

  function copyInvitationLink(token: string) {
    const url = new URL(redemptionPath, window.location.origin);
    url.hash = new URLSearchParams({ token }).toString();
    void copy(url.toString(), "Invitation link copied.");
  }

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-lg border border-error/20 bg-error/10 px-4 py-3 text-sm text-red-800">{error}</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,21rem)]">
        <section aria-labelledby="issue-invitation-title" className="rounded-xl border border-border bg-background-card p-5 lg:col-start-2 lg:row-start-1">
          <h2 id="issue-invitation-title" className="text-lg font-semibold">New invitation</h2>
          <form onSubmit={handleIssue} className="mt-4 space-y-3">
            <div>
              <label htmlFor="invitation-email" className="mb-1.5 block text-sm font-medium">Admin email</label>
              <input
                id="invitation-email"
                type="email"
                maxLength={254}
                required
                value={email}
                onChange={event => setEmail(event.target.value)}
                className="w-full rounded-lg border border-border-muted bg-background px-3 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-primary-dark px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary disabled:opacity-60"
            >
              {pendingAction === "issuing" ? "Creating…" : "Create invitation"}
            </button>
          </form>

          {issued && (
            <div className="mt-5 space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <label htmlFor="issued-token" className="block text-sm font-semibold">Invitation token</label>
              <p className="wrap-break-word text-xs text-text-secondary">
                Share the link or token privately with {issued.invitation.email}. The invitation expires in 72 hours.
              </p>
              <input
                id="issued-token"
                readOnly
                value={issued.token}
                onFocus={event => event.currentTarget.select()}
                className="w-full rounded-md border border-border-muted bg-background-card px-2 py-2 font-mono text-xs"
              />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => copyInvitationLink(issued.token)}
                  disabled={pendingAction === "issuing"}
                  className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-background-card px-2.5 py-1.5 text-xs font-medium text-primary-dark hover:bg-primary/10 disabled:opacity-50"
                >
                  <LinkIcon className="size-3.5" aria-hidden="true" />
                  Copy invitation link
                </button>
                <button
                  type="button"
                  onClick={() => copy(issued.token, "Token copied.")}
                  disabled={pendingAction === "issuing"}
                  className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-background-card px-2.5 py-1.5 text-xs font-medium text-primary-dark hover:bg-primary/10 disabled:opacity-50"
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  Copy token
                </button>
                <button type="button" onClick={() => setIssued(null)} className="rounded text-xs font-medium text-text-secondary hover:underline">
                  Dismiss
                </button>
              </div>
              <p role="status" className="text-xs text-text-secondary">{copyFeedback}</p>
            </div>
          )}
        </section>

        <section aria-labelledby="invitation-history-title" className="rounded-xl border border-border bg-background-card lg:col-start-1 lg:row-start-1">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
            <h2 id="invitation-history-title" className="text-lg font-semibold">Invitation history</h2>
            <button
              type="button"
              onClick={reload}
              disabled={pendingAction !== null || (!page && !error)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border-muted px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-background-muted disabled:opacity-50"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>
          {page ? (
            <InvitationHistory
              invitations={page.invitations}
              busy={busy}
              revokingId={pendingAction && typeof pendingAction === "object" ? pendingAction.revokingId : undefined}
              onRevoke={handleRevoke}
            />
          ) : (
            <p role="status" className="px-5 py-8 text-center text-sm text-text-secondary">
              {error ? "Invitation history is unavailable." : "Loading invitations…"}
            </p>
          )}
          {page?.nextCursor && (
            <div className="border-t border-border px-5 py-3">
              <button
                type="button"
                onClick={loadMore}
                disabled={busy}
                className="rounded text-sm font-medium text-primary-dark hover:underline disabled:opacity-50"
              >
                {pendingAction === "loading-more" ? "Loading…" : "Load more invitations"}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
