import API from "@/lib/axios";
import type { AdminInvitation, AdminInvitationPage, IssuedAdminInvitation } from "@/types/adminInvitation";

export function createAdminInvitationApi(path: string) {
  return {
    list(before?: string, signal?: AbortSignal) {
      return API.get<AdminInvitationPage>(path, { params: { before }, signal });
    },
    issue(email: string) {
      return API.post<IssuedAdminInvitation>(path, { email });
    },
    revoke(id: string) {
      return API.post<AdminInvitation>(`${path}/${id}/revoke`);
    },
  };
}

export type AdminInvitationApi = ReturnType<typeof createAdminInvitationApi>;

export const pgOnboardingInvitations = createAdminInvitationApi("/superadmin/invitations");
export const coAdminInvitations = createAdminInvitationApi("/pg-admins/invitations");
