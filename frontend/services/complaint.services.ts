import API from "@/lib/axios";
import type {
    Complaint,
    ComplaintStatusUpdate,
    ComplaintTriageRecommendation,
    CreateComplaintData,
    ResidentComplaint,
} from "@/types/complaint";
import { AxiosResponse } from "axios";

export const getComplaints = (): Promise<AxiosResponse<Complaint[]>> => {
    return API.get("/complaints");
}

export const updateComplaintStatus = (
    id: string,
    status: Complaint["status"],
): Promise<AxiosResponse<ComplaintStatusUpdate>> => {
    return API.put(`/complaints/${id}/status`, { status });
}

export const requestComplaintTriage = (id: string, signal: AbortSignal) => {
    return API.post<ComplaintTriageRecommendation>(`/complaints/${id}/triage`, undefined, { signal });
}

export const createComplaint = (data: CreateComplaintData) => {
    return API.post("/complaints", data);
}

export const getMyComplaints = (): Promise<AxiosResponse<ResidentComplaint[]>> => {
    return API.get("/complaints/my")
}
