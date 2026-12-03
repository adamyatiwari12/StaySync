"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AxiosError } from "axios";
import { RefreshCw } from "lucide-react";
import InvitationManager from "@/components/admin-invitations/InvitationManager";
import Navbar from "@/components/layout/Navbar";
import { clearAuthSession, hasAuthSession } from "@/lib/authSession";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { useAuthRole } from "@/lib/useAuthRole";
import { coAdminInvitations } from "@/services/admin-invitation.services";
import { listCoAdmins, removeCoAdmin, type CoAdminPage } from "@/services/pg-admin.services";

export default function PgTeamPage() {
  const router = useRouter();
  const hasAccess = useAuthRole("admin");
  const [page, setPage] = useState<CoAdminPage | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; forbidden: boolean } | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const busy = refreshing || loadingMore || removingId !== null;

  const handleSessionError = useCallback((error: unknown) => {
    if (!(error instanceof AxiosError) || error.response?.status !== 401) return false;
    if (hasAuthSession("admin")) clearAuthSession();
    router.replace("/signin");
    return true;
  }, [router]);

  useEffect(() => {
    if (hasAccess === false) router.replace("/signin");
    if (!hasAccess) return;

    const controller = new AbortController();
    listCoAdmins(undefined, controller.signal).then(({ data }) => setPage(data)).catch((error: unknown) => {
      if (controller.signal.aborted || handleSessionError(error)) return;
      setLoadError({
        message: getErrorMessage(error),
        forbidden: error instanceof AxiosError && error.response?.status === 403,
      });
    }).finally(() => {
      if (!controller.signal.aborted) setRefreshing(false);
    });
    return () => controller.abort();
  }, [hasAccess, handleSessionError, refresh, router]);

  function refreshTeam() {
    setRefreshing(true);
    setLoadError(null);
    setActionError("");
    setNotice("");
    setRefresh(value => value + 1);
  }

  async function loadMore() {
    if (busy || !page?.nextCursor) return;
    setLoadingMore(true);
    setActionError("");
    try {
      const { data } = await listCoAdmins(page.nextCursor);
      setPage(current => {
        if (!current) return data;
        const known = new Set(current.admins.map(admin => admin.id));
        return { ...data, admins: [...current.admins, ...data.admins.filter(admin => !known.has(admin.id))] };
      });
    } catch (error: unknown) {
      if (!handleSessionError(error)) setActionError(getErrorMessage(error));
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleRemove(id: string, username: string) {
    if (busy || !window.confirm(`Remove co-admin access for ${username}?`)) return;
    setRemovingId(id);
    setActionError("");
    setNotice("");
    try {
      const { data } = await removeCoAdmin(id);
      setPage(current => current && { ...current, admins: current.admins.filter(admin => admin.id !== data.id) });
      setNotice(data.role === "tenant" ? `${username} now has resident access.` : `Co-admin access removed for ${username}.`);
    } catch (error: unknown) {
      if (!handleSessionError(error)) setActionError(getErrorMessage(error));
    } finally {
      setRemovingId(null);
    }
  }

  if (!hasAccess) return <p role="status" className="p-6 text-sm text-text-secondary">Checking access…</p>;

  return (
    <div className="min-h-screen bg-background">
      <Navbar role="admin" />
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6 sm:py-9">
        <header>
          <h1 className="text-3xl font-semibold tracking-tight">PG team</h1>
          <p className="mt-2 text-sm text-text-secondary">Manage co-admin access for this PG.</p>
        </header>

        {loadError && (!page || loadError.forbidden) ? (
          <div className="space-y-3 rounded-xl border border-border bg-background-card p-5 text-sm">
            <p role="alert" className="text-red-800">{loadError.message}</p>
            {loadError.forbidden ? (
              <Link href="/admin/dashboard" className="inline-block rounded font-medium text-primary-dark hover:underline">Back to dashboard</Link>
            ) : (
              <button type="button" onClick={refreshTeam} className="rounded font-medium text-primary-dark hover:underline">Try again</button>
            )}
          </div>
        ) : page ? (
          <>
            <section aria-labelledby="co-admins-title" className="rounded-xl border border-border bg-background-card">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
                <h2 id="co-admins-title" className="text-lg font-semibold">Active co-admins</h2>
                <button
                  type="button"
                  onClick={refreshTeam}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border-muted px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-background-muted disabled:opacity-50"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {refreshing ? "Refreshing…" : "Refresh team"}
                </button>
              </header>
              {loadError && <p role="alert" className="mx-5 my-3 rounded-lg bg-error/10 px-3 py-2 text-sm text-red-800">{loadError.message}</p>}
              {actionError && <p role="alert" className="mx-5 my-3 rounded-lg bg-error/10 px-3 py-2 text-sm text-red-800">{actionError}</p>}
              {notice && <p role="status" className="mx-5 my-3 rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary-dark">{notice}</p>}
              {page.admins.length ? (
                <ul className="divide-y divide-border">
                  {page.admins.map(admin => (
                    <li key={admin.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                      <div className="min-w-0 wrap-break-word">
                        <p className="text-sm font-medium">{admin.username}</p>
                        <p className="text-xs text-text-secondary">{admin.email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemove(admin.id, admin.username)}
                        disabled={busy}
                        aria-label={`Remove access for ${admin.username}`}
                        className="rounded-md border border-error/25 px-2.5 py-1.5 text-xs font-semibold text-red-800 hover:bg-error/5 disabled:opacity-50"
                      >
                        {removingId === admin.id ? "Removing…" : "Remove access"}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-6 text-sm text-text-secondary">No co-admins yet.</p>
              )}
              {page.nextCursor && (
                <div className="border-t border-border px-5 py-3">
                  <button type="button" onClick={loadMore} disabled={busy} className="rounded text-sm font-medium text-primary-dark hover:underline disabled:opacity-50">
                    {loadingMore ? "Loading…" : "Load more co-admins"}
                  </button>
                </div>
              )}
            </section>
            <InvitationManager api={coAdminInvitations} redemptionPath="/join/co-admin" onSessionError={handleSessionError} />
          </>
        ) : (
          <p role="status" className="text-sm text-text-secondary">Loading co-admins…</p>
        )}
      </main>
    </div>
  );
}
