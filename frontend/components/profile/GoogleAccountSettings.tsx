"use client";

import { useEffect, useState } from "react";
import GoogleIdentityButton from "@/components/auth/GoogleIdentityButton";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { getGoogleLinkStatus, linkGoogleAccount } from "@/services/auth.services";

export default function GoogleAccountSettings() {
  const [linked, setLinked] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    getGoogleLinkStatus(controller.signal).then(({ data }) => setLinked(data.linked)).catch((error: unknown) => {
      if (!controller.signal.aborted) setError(getErrorMessage(error));
    });
    return () => controller.abort();
  }, []);

  async function handleCredential(credential: string) {
    if (!password || linking) return;

    setLinking(true);
    setError("");
    try {
      await linkGoogleAccount({ credential, password });
      setPassword("");
      setLinked(true);
    } catch (error: unknown) {
      setError(getErrorMessage(error));
    } finally {
      setLinking(false);
    }
  }

  return (
    <section aria-labelledby="google-account-heading" className="rounded-3xl border border-border bg-background-card p-8">
      <h2 id="google-account-heading" className="text-xl font-bold text-text-primary">Google account</h2>

      {error && <p role="alert" className="mt-3 text-sm text-error">{error}</p>}
      {linked === null && !error && <p role="status" className="mt-3 text-sm text-text-secondary">Checking link status…</p>}
      {linked && <p role="status" className="mt-3 text-sm text-text-secondary">Google account linked. You can sign in with Google and your PG code.</p>}

      {linked === false && (
        <div className="mt-3 space-y-4">
          <p className="text-sm text-text-secondary">Confirm your current StaySync password and choose the Google account with the same email.</p>
          <div className="max-w-sm">
            <label htmlFor="link-google-password" className="mb-2 block text-sm font-medium text-text-primary">
              Current StaySync password
            </label>
            <input
              id="link-google-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              disabled={linking}
              className="w-full rounded-xl border border-border bg-background-muted px-4 py-2 text-text-primary"
            />
          </div>
          {password && (
            <div className="flex items-start">
              <GoogleIdentityButton text="continue_with" busy={linking} onCredential={handleCredential} />
            </div>
          )}
          {linking && <p role="status" className="text-sm text-text-secondary">Linking Google account…</p>}
        </div>
      )}
    </section>
  );
}
