// Adapter frontend ke server actions demo; ganti dengan API resmi saat integrasi.
import type {
  KycStatus,
  PartnerSubmission,
  RegistrationDraft,
  RegistrationStatus,
  ReviewDecision,
} from './partner-types';

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: 'not_connected' | 'failed'; message: string };

export interface PartnerService {
  submitRegistration(draft: RegistrationDraft): Promise<ServiceResult<RegistrationStatus>>;
  getRegistrationStatus(): Promise<ServiceResult<RegistrationStatus | null>>;
  listSubmissions(filter?: KycStatus): Promise<ServiceResult<PartnerSubmission[]>>;
  getSubmission(id: string): Promise<ServiceResult<PartnerSubmission | null>>;
  saveDecision(id: string, decision: ReviewDecision): Promise<ServiceResult<PartnerSubmission>>;
}

import { submitMock, statusMock, listMock, detailMock, decisionMock } from './mock/actions';

export const partnerService: PartnerService = {
  submitRegistration(draft) {
    const form = new FormData();
    for (const key of ['partnerType','businessName','bankName','accountNumber','accountHolder'] as const) form.set(key, draft[key]);
    for (const [key, file] of Object.entries(draft.documents)) if (file) form.set(key, file);
    return submitMock(form);
  },
  getRegistrationStatus: statusMock,
  listSubmissions: listMock,
  getSubmission: detailMock,
  saveDecision: decisionMock,
};
