"use client";

import { useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { AxiosError } from "axios";
import { LogOut, ShieldCheck } from "lucide-react";
import InvitationManager from "@/components/admin-invitations/InvitationManager";
import { clearAuthSession, hasAuthSession } from "@/lib/authSession";
import { useAuthRole } from "@/lib/useAuthRole";
import { pgOnboardingInvitations } from "@/services/admin-invitation.services";

export default function SuperadminDashboardPage() {
  const router = useRouter();
  const hasAccess = useAuthRole("super_admin");

  useEffect(() => {
    if (hasAccess === false) router.replace("/superadmin/signin");
  }, [hasAccess, router]);

  const handleSessionError = useCallback((error: unknown) => {
    if (!(error instanceof AxiosError) || (error.response?.status !== 401 && error.response?.status !== 403)) return false;
    if (hasAuthSession("super_admin")) clearAuthSession();
    router.replace("/superadmin/signin");
    return true;
  }, [router]);

  if (!hasAccess) return <p role="status" className="p-6 text-sm text-text-secondary">Checking access…</p>;

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-background-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="size-6 text-primary" aria-hidden="true" />
            <p className="text-base font-bold">StaySync</p>
            <span className="border-l border-border-muted pl-2.5 text-sm text-text-secondary">Superadmin</span>
          </div>
          <button
            type="button"
            onClick={() => { clearAuthSession(); router.replace("/superadmin/signin"); }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border-muted px-2.5 py-2 text-sm font-medium text-text-secondary hover:bg-background-muted"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6 sm:py-9">
        <div className="rounded-2xl bg-primary-dark px-5 py-6 text-white sm:px-7">
          <h1 className="text-3xl font-semibold tracking-tight">PG onboarding</h1>
          <p className="mt-2 text-sm text-white/85">Invite the first admin for a new PG and track their invitation.</p>
        </div>
        <InvitationManager api={pgOnboardingInvitations} redemptionPath="/join/pg" onSessionError={handleSessionError} />
      </main>
    </div>
  );
}
