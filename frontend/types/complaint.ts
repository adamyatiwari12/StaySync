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

export type ComplaintTriagePriority = "low" | "normal" | "high" | "urgent";

export type ComplaintTriageEvidence = Pick<Complaint, "category" | "description" | "status" | "createdAt"> & {
  id: string;
  sameRoom: boolean;
};

export interface ComplaintTriageRecommendation {
  priority: ComplaintTriagePriority;
  reason: string;
  nextAction: string;
  draftReply: string;
  evidence: ComplaintTriageEvidence[];
}

export interface ComplaintTriageJob {
  jobId: number;
  status: "pending" | "claimed" | "running" | "retrying" | "succeeded" | "failed";
  workerId: string | null;
  attempts: number;
  recommendation?: ComplaintTriageRecommendation;
}

export interface CreateComplaintData {
  category: string;
  description: string;
}

