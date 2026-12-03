import type { AdminInvitation } from "@/types/adminInvitation";

const statusColors: Record<AdminInvitation["status"], string> = {
  pending: "bg-warning/15 text-amber-900",
  accepted: "bg-primary/10 text-primary-dark",
  expired: "bg-background-muted text-text-secondary",
  revoked: "bg-error/10 text-red-800",
};

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

interface Props {
  invitations: AdminInvitation[];
  busy: boolean;
  revokingId?: string;
  onRevoke: (invitation: AdminInvitation) => void;
}

export default function InvitationHistory({ invitations, busy, revokingId, onRevoke }: Props) {
  if (!invitations.length) {
    return <p className="px-5 py-10 text-center text-sm text-text-secondary">No invitations yet.</p>;
  }

  return (
    <ul className="divide-y divide-border">
      {invitations.map(invitation => {
        const { status } = invitation;
        const date = invitation.acceptedAt ?? invitation.revokedAt ?? invitation.expiresAt;
        const dateLabel = { pending: "Expires", accepted: "Accepted", revoked: "Revoked", expired: "Expired" }[status];

        return (
          <li key={invitation.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_9.5rem_4rem] sm:items-center">
            <div className="min-w-0">
              <p className="wrap-break-word text-sm font-medium">{invitation.email}</p>
              <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${statusColors[status]}`}>
                {status}
              </span>
            </div>
            <p className="text-xs text-text-secondary">
              {dateLabel}
              <time dateTime={date} className="mt-0.5 block text-text-primary">{dateFormatter.format(new Date(date))}</time>
            </p>
            {status === "pending" && (
              <button
                type="button"
                onClick={() => onRevoke(invitation)}
                disabled={busy}
                aria-label={`Revoke invitation for ${invitation.email}`}
                className="justify-self-start rounded px-1 py-1 text-xs font-semibold text-red-800 hover:underline disabled:opacity-50"
              >
                {revokingId === invitation.id ? "Revoking…" : "Revoke"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
