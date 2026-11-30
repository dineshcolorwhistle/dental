export type ProductionActionType = 'start' | 'pause' | 'resume' | 'end';

export interface TaskWhatsAppPayload {
  recipientName: string;
  recipientPhone: string;
  workOrderData: {
    workOrderId: string;
    folioNumber: string;
    boxNumber?: string | null;
  };
}
