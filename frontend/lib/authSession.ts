import type { AuthResponse, AuthUser } from "@/types/auth";

export function saveAuthSession({ token, user }: AuthResponse) {
  localStorage.setItem("user", JSON.stringify(user));
  localStorage.setItem("token", token);
}

export function hasAuthSession(role: AuthUser["role"]) {
  const storedUser = localStorage.getItem("user");
  if (!storedUser || !localStorage.getItem("token")) return false;

  try {
    return JSON.parse(storedUser)?.role === role;
  } catch {
    return false;
  }
}

export function clearAuthSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
}
