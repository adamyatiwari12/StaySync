import API from "@/lib/axios";
import type { AdminInvitation, AdminInvitationPage, IssuedAdminInvitation } from "@/types/adminInvitation";

const invitationPath = "/superadmin/invitations";

export function listPgInvitations(before?: string, signal?: AbortSignal) {
  return API.get<AdminInvitationPage>(invitationPath, { params: { before }, signal });
}

export function issuePgInvitation(email: string) {
  return API.post<IssuedAdminInvitation>(invitationPath, { email });
}

export function revokePgInvitation(id: string) {
  return API.post<AdminInvitation>(`${invitationPath}/${id}/revoke`);
}
