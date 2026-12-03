"use client";

import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { saveAuthSession } from "@/lib/authSession";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { redeemCoAdminInvitation, redeemPgInvitation } from "@/services/auth.services";
import type { PgRedemptionResponse } from "@/types/auth";

type Completed = { pg: PgRedemptionResponse["stay"] } | { pg: null };

function Field({ label, hint, ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <input
        {...props}
        id={id}
        aria-describedby={hint ? hintId : undefined}
        className="w-full rounded-lg border border-border-muted bg-background px-3 py-2.5 text-sm"
      />
      {hint && <span id={hintId} className="block text-xs text-text-secondary">{hint}</span>}
    </div>
  );
}

export default function InvitationRedemptionForm({ purpose }: { purpose: "pg" | "co-admin" }) {
  const tokenInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<Completed | null>(null);
  const createPg = purpose === "pg";

  useEffect(() => {
    function readToken() {
      const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
      if (!token || !tokenInput.current) return;
      tokenInput.current.value = token;
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    readToken();
    window.addEventListener("hashchange", readToken);
    return () => window.removeEventListener("hashchange", readToken);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    const fields = new FormData(event.currentTarget);
    const text = (name: string) => String(fields.get(name) ?? "");
    const invitation = { token: text("token").trim(), username: text("username").trim(), password: text("password") };
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (createPg) {
        const address = text("address").trim();
        const { data } = await redeemPgInvitation({
          ...invitation, stayName: text("stayName").trim(), stayCode: text("stayCode").trim(), address: address || undefined,
        });
        saveAuthSession(data);
        setCompleted({ pg: data.stay });
      } else {
        const { data } = await redeemCoAdminInvitation(invitation);
        saveAuthSession(data);
        setCompleted({ pg: null });
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:py-12">
      <Link href="/signin" className="mb-5 inline-flex items-center gap-2 rounded text-sm font-medium text-primary-dark hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to sign-in
      </Link>
      <section className="overflow-hidden rounded-2xl border border-border bg-background-card shadow-sm">
        <header className="bg-primary-dark px-6 py-6 text-white sm:px-8">
          <h1 className="text-2xl font-semibold tracking-tight">
            {completed ? (completed.pg ? "Your PG is ready" : "Co-admin access is active") : (createPg ? "Create your PG" : "Join as a co-admin")}
          </h1>
          {!completed && (
            <p className="mt-2 text-sm text-white/85">
              {createPg ? "Use your invitation to set up a new PG." : "Use your invitation to manage an existing PG."}
            </p>
          )}
        </header>

        {completed ? (
          <div className="space-y-5 p-6 sm:p-8">
            <p role="status" className="flex items-center gap-2 text-sm font-medium text-primary-dark">
              <CheckCircle2 className="size-5" aria-hidden="true" />
              You’re signed in as a PG admin.
            </p>
            {completed.pg && (
              <div className="rounded-lg border border-border bg-background p-4">
                <h2 className="wrap-break-word text-base font-semibold">{completed.pg.name}</h2>
                <dl className="mt-3">
                  <dt className="text-xs font-medium text-text-secondary">PG code</dt>
                  <dd className="mt-1 wrap-break-word font-mono text-lg font-semibold">{completed.pg.code}</dd>
                </dl>
              </div>
            )}
            <Link href="/admin/dashboard" className="inline-flex items-center gap-2 rounded-lg bg-primary-dark px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary">
              Open admin dashboard
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 p-6 sm:p-8">
            <Field label="Invitation token" name="token" ref={tokenInput} autoComplete="off" autoCapitalize="off" spellCheck={false} required />
            {createPg && (
              <>
                <Field label="PG name" name="stayName" maxLength={120} required />
                <Field label="PG code" name="stayCode" maxLength={32} hint="Use letters, numbers, hyphens, or underscores. This code is case-sensitive." required />
                <Field label="PG address (optional)" name="address" maxLength={240} />
              </>
            )}
            <Field label={createPg ? "Your name" : "Your name (new accounts only)"} name="username" autoComplete="name" maxLength={80} required={createPg} />
            <Field
              label="Password"
              name="password"
              type="password"
              autoComplete={createPg ? "new-password" : "current-password"}
              hint={createPg ? "Use at least eight characters with uppercase, lowercase, a digit, and a symbol." : "Use your current password if you already have an account at this PG."}
              required
            />
            {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-red-800">{error}</p>}
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-primary-dark px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary disabled:opacity-60">
              {busy ? "Accepting invitation…" : createPg ? "Create PG" : "Accept invitation"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
