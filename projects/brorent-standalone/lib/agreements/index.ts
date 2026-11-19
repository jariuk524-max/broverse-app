/**
 * Единый источник текстов договоров BroVerse.
 * Версии согласованы с /privacy (152-ФЗ) и концепцией площадки:
 * Оператор — ИП, сервис-агрегатор (не исполнитель и не платёжный агент),
 * отношения Клиент ↔ Мастер — прямые, оплата напрямую мастеру.
 *
 * TODO (перед публичным запуском): подставить реальные реквизиты ИП
 * в AGREEMENT_OPERATOR_REQUISITES.
 */

export type AgreementId = 'client' | 'master' | 'staff';

export type AgreementSection = {
  no: string;
  title: string;
  paras: string[];
};

export type Agreement = {
  id: AgreementId;
  title: string;
  short: string;
  checkboxLabel: string;
  version: string;
  effective: string;
  sections: AgreementSection[];
};

/** Реквизиты Оператора и версии — из consts.ts (без цикла с текстами) */
export {
  AGREEMENT_OPERATOR_REQUISITES,
  AGREEMENT_VERSION,
  AGREEMENT_EFFECTIVE,
} from './consts';

import { CLIENT_AGREEMENT } from './client';
import { MASTER_AGREEMENT } from './master';
import { STAFF_AGREEMENT } from './staff';

export const AGREEMENTS: Record<AgreementId, Agreement> = {
  client: CLIENT_AGREEMENT,
  master: MASTER_AGREEMENT,
  staff: STAFF_AGREEMENT,
};

export const AGREEMENT_LIST: Agreement[] = [CLIENT_AGREEMENT, MASTER_AGREEMENT, STAFF_AGREEMENT];

export function getAgreement(id: string): Agreement | null {
  return (AGREEMENTS as Record<string, Agreement>)[id] || null;
}

export function agreementPath(id: AgreementId): string {
  return `/agreements/${id}`;
}
