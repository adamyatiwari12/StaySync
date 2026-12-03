import API from "@/lib/axios";

interface CoAdmin {
  id: string;
  username: string;
  email: string;
}

export interface CoAdminPage {
  admins: CoAdmin[];
  nextCursor: string | null;
}

interface CoAdminRemoval {
  id: string;
  role: "admin" | "tenant";
  disabledAt: string | null;
}

export function listCoAdmins(before?: string, signal?: AbortSignal) {
  return API.get<CoAdminPage>("/pg-admins", { params: { before }, signal });
}

export function removeCoAdmin(id: string) {
  return API.post<CoAdminRemoval>(`/pg-admins/${id}/revoke`);
}
