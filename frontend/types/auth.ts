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
