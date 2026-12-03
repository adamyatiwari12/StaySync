export interface AdminInvitation {
  id: string;
  email: string;
  status: "pending" | "accepted" | "expired" | "revoked";
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export interface AdminInvitationPage {
  invitations: AdminInvitation[];
  nextCursor: string | null;
}

export interface IssuedAdminInvitation {
  invitation: AdminInvitation;
  token: string;
}
