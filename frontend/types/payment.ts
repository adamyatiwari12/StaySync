export type PaymentStatus = "pending" | "paid";

export interface Payment {
  _id: string;
  amount: number;
  month: number;
  year: number;
  status: PaymentStatus;
  paidAt?: string | null;

  tenantId: {
    _id: string;
    username: string;
    email: string;
  } | null;

  roomId: {
    _id: string;
    roomNumber: string;
  } | null;
}

export type ResidentPayment = Omit<Payment, "tenantId"> & { tenantId: string };

export type PaymentRecord = Omit<Payment, "tenantId" | "roomId"> & {
  tenantId: string;
  roomId: string;
};

export interface CreatePaymentData {
  tenantId: string;
  roomId: string;
  amount: number;
  month: number;
  year: number;
}
