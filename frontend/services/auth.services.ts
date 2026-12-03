import API from "@/lib/axios";
import type {
  SignupData,
  LoginData,
  AuthResponse,
  CoAdminRedemptionData,
  PgRedemptionData,
  PgRedemptionResponse,
} from "@/types/auth";
import { AxiosResponse } from "axios";

export const signup = (data: SignupData): Promise<AxiosResponse<AuthResponse>> => {
  return API.post("/auth/signup", data);
};

export const signin = (data: LoginData): Promise<AxiosResponse<AuthResponse>> => {
  return API.post("/auth/signin", data);
};

export const signinAsSuperadmin = (data: Pick<LoginData, "email" | "password">) => {
  return API.post<AuthResponse>("/auth/superadmin/signin", data);
};

export function redeemPgInvitation(data: PgRedemptionData) {
  return API.post<PgRedemptionResponse>("/auth/pg-onboarding", data);
}

export function redeemCoAdminInvitation(data: CoAdminRedemptionData) {
  return API.post<AuthResponse>("/auth/co-admin-onboarding", data);
}

export const signinWithGoogle = (data: { code: string; credential: string }): Promise<AxiosResponse<AuthResponse>> => {
  return API.post("/auth/google", data);
};

export const getGoogleLinkStatus = (signal: AbortSignal): Promise<AxiosResponse<{ linked: boolean }>> => {
  return API.get("/auth/google/status", { signal });
};

export const linkGoogleAccount = (data: { password: string; credential: string }): Promise<AxiosResponse<{ linked: boolean }>> => {
  return API.post("/auth/google/link", data);
};
