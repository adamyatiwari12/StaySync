import type { AuthResponse } from "@/types/auth";

export function saveAuthSession({ token, user }: AuthResponse) {
  localStorage.setItem("user", JSON.stringify(user));
  localStorage.setItem("token", token);
}
