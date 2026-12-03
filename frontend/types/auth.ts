export interface SignupData {
  username: string;
  email: string;
  password: string;
  code: string;  
}

export interface LoginData {
  email: string;
  password: string;
  code: string;  
}

export type AuthUser = {
  id: string;
  username: string;
  email: string;
} & ({ role: "admin" | "tenant"; stayId: string } | { role: "super_admin"; stayId: null });

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface CoAdminRedemptionData {
  token: string;
  username: string;
  password: string;
}

export interface PgRedemptionData extends CoAdminRedemptionData {
  stayName: string;
  stayCode: string;
  address?: string;
}

export interface PgRedemptionResponse extends AuthResponse {
  stay: {
    id: string;
    name: string;
    code: string;
  };
}
