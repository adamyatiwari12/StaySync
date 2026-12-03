"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { saveAuthSession } from "@/lib/authSession";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { signinAsSuperadmin } from "@/services/auth.services";

export default function SuperadminSigninPage() {
  const router = useRouter();
  const submitting = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    submitting.current = true;
    setLoading(true);
    setError("");
    try {
      const { data } = await signinAsSuperadmin({ email: email.trim(), password });
      if (data.user.role !== "super_admin") {
        setError("This account does not have superadmin access.");
        return;
      }
      saveAuthSession(data);
      router.replace("/superadmin/dashboard");
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <Link href="/signin" className="mb-5 inline-flex items-center gap-2 rounded text-sm font-medium text-primary-dark hover:underline">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to PG sign-in
        </Link>
        <section className="overflow-hidden rounded-2xl border border-border bg-background-card shadow-sm">
          <div className="bg-primary-dark px-6 py-7 text-white sm:px-8">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="size-5" aria-hidden="true" />
              StaySync
            </p>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">Superadmin sign-in</h1>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 p-6 sm:p-8">
            <div>
              <label htmlFor="superadmin-email" className="mb-2 block text-sm font-medium">Email address</label>
              <input
                id="superadmin-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={event => setEmail(event.target.value)}
                className="w-full rounded-lg border border-border-muted bg-background px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="superadmin-password" className="mb-2 block text-sm font-medium">Password</label>
              <input
                id="superadmin-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={event => setPassword(event.target.value)}
                className="w-full rounded-lg border border-border-muted bg-background px-3 py-2.5 text-sm"
              />
            </div>

            {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-red-800">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-primary-dark px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary disabled:opacity-60"
            >
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
