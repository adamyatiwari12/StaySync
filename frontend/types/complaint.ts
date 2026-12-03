export type ComplaintStatus = "open" | "in_progress" | "resolved";

export interface Complaint {
  _id: string;
  category: string;
  description: string;
  status: ComplaintStatus;
  resolvedAt: string | null;
  createdAt: string;

  tenantId: {
    _id: string;
    username: string;
    email: string;
  } | null;

  roomId: {
    _id: string;
    roomNumber: string;
    floor?: number;
  } | null;
}

export type ResidentComplaint = Omit<Complaint, "tenantId"> & { tenantId: string };

export type ComplaintStatusUpdate = Pick<Complaint, "status" | "resolvedAt"> & { message: string };

export interface CreateComplaintData {
  category: string;
  description: string;
}

