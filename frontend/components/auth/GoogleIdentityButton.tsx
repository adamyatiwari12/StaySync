"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type ButtonText = "signin_with" | "continue_with";

interface GoogleIdentity {
  initialize(options: {
    client_id: string;
    callback: (response: { credential?: string; state?: string }) => void;
  }): void;
  renderButton(container: HTMLElement, options: {
    theme: "outline";
    size: "large";
    text: ButtonText;
    state: string;
  }): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } };
  }
}

export const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();

interface Props {
  onCredential: (credential: string) => void;
  text?: ButtonText;
  busy?: boolean;
}

export default function GoogleIdentityButton({ onCredential, text = "signin_with", busy = false }: Props) {
  const buttonContainer = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  if (!googleClientId) return null;

  function initializeButton(clientId: string) {
    const container = buttonContainer.current;
    const identity = window.google?.accounts.id;
    if (!container || !identity) {
      setStatus("error");
      return;
    }
    if (container.hasChildNodes()) return;

    const state = crypto.randomUUID();
    identity.initialize({
      client_id: clientId,
      callback: ({ credential, state: responseState }) => {
        if (container.isConnected && credential && responseState === state) {
          onCredentialRef.current(credential);
        }
      },
    });
    identity.renderButton(container, { theme: "outline", size: "large", text, state });
    setStatus("ready");
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <Script
        id="google-identity-services"
        src="https://accounts.google.com/gsi/client"
        onReady={() => initializeButton(googleClientId)}
        onError={() => setStatus("error")}
      />
      <div ref={buttonContainer} hidden={busy || status === "error"} />
      {status === "loading" && <p role="status" className="text-sm text-text-secondary">Loading Google sign-in…</p>}
      {status === "error" && <p role="alert" className="text-sm text-error">Google sign-in is unavailable. Try again after reloading.</p>}
    </div>
  );
}
