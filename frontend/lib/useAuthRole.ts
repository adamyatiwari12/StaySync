"use client";

import { useSyncExternalStore } from "react";
import { hasAuthSession } from "@/lib/authSession";
import type { AuthUser } from "@/types/auth";

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

export function useAuthRole(role: AuthUser["role"]) {
  return useSyncExternalStore<boolean | null>(subscribe, () => hasAuthSession(role), () => null);
}
