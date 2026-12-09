/**
 * Профиль клиента (кабинет): ФИО, фото, контакты, тип лица, пол.
 * Файл чистый (без node/Supabase) — типы и помощники импортируются
 * и клиентскими компонентами, и API-роутами.
 * Хранение — Storage catalog-photos/client_profiles.json (см. client-profiles-store).
 */

import type { OrderFeedback, RequestStatus } from './requests';

export type ClientEntityType = 'individual' | 'legal';
export type ClientGender = 'male' | 'female' | '';

export type ClientProfileConsent = {
  personal_data: boolean;
  cookies: boolean;
  at: string;
};

export type ClientProfile = {
  /** Канонический телефон 7XXXXXXXXXX — ключ профиля и сессии */
  phone: string;
  name: string;
  last_name: string;
  /** Отчество — необязательно (не у всех есть) */
  patronymic?: string;
  /** Аватар: dataURL (клиент ужимает до 256×256 JPEG) */
  photo?: string | null;
  /** Доп. контакт: Telegram или email */
  contact?: string;
  entity_type: ClientEntityType;
  /** Организация — для юридического лица */
  org?: string;
  gender: ClientGender;
  created_at: string;
  updated_at: string;
  consent?: ClientProfileConsent;
  contract?: { type: string; version: string; at: string };
};

/** «8999…» / «999…» → канон «7999…»; иначе null */
export function normProfilePhone(raw: unknown): string | null {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1);
  if (d.length === 10 && d.startsWith('9')) d = '7' + d;
  if (d.length !== 11 || !d.startsWith('7')) return null;
  return d;
}

/** «79001234567» → «+7 (900) 123-45-67» */
export function formatProfilePhone(phone: string): string {
  const d = String(phone || '').replace(/\D/g, '').slice(0, 11);
  if (d.length < 11) return phone || '';
  const core = d.slice(1);
  return `+7 (${core.slice(0, 3)}) ${core.slice(3, 6)}-${core.slice(6, 8)}-${core.slice(8, 10)}`;
}

const NAME_RE = /^[\p{L}][\p{L}\s'-]{1,59}$/u;

/** Имя/фамилия/отчество: 2–60 символов, буквы, пробелы, дефис, апостроф */
export function isValidPersonName(v: string): boolean {
  return NAME_RE.test(String(v || '').trim().replace(/\s+/g, ' '));
}

export type ProfileInput = {
  name: unknown;
  last_name: unknown;
  patronymic?: unknown;
  photo?: unknown;
  contact?: unknown;
  entity_type?: unknown;
  org?: unknown;
  gender?: unknown;
  consent?: { personal_data?: unknown; cookies?: unknown; at?: unknown };
  contract?: { type?: unknown; version?: unknown; at?: unknown };
};

/** Валидация формы профиля → { ok, value } или { error } (сообщения для клиента) */
export function validateProfileInput(input: ProfileInput):
  | { ok: true; value: Pick<ClientProfile, 'name' | 'last_name' | 'patronymic' | 'photo' | 'contact' | 'entity_type' | 'org' | 'gender'> & {
      consent: ClientProfileConsent;
      contract?: ClientProfile['contract'];
    } }
  | { ok: false; error: string } {
  const name = String(input.name || '').trim().replace(/\s+/g, ' ');
  const last_name = String(input.last_name || '').trim().replace(/\s+/g, ' ');
  if (!NAME_RE.test(name)) return { ok: false, error: 'Укажите имя (2–60 символов)' };
  if (!NAME_RE.test(last_name)) return { ok: false, error: 'Укажите фамилию (2–60 символов)' };
  const patronymic = String(input.patronymic || '').trim().replace(/\s+/g, ' ');
  if (patronymic && !NAME_RE.test(patronymic)) {
    return { ok: false, error: 'Укажите отчество без ошибок (2–60 символов)' };
  }

  const entity_type: ClientEntityType = input.entity_type === 'legal' ? 'legal' : 'individual';
  const org = String(input.org || '').trim();
  if (entity_type === 'legal' && org.length < 2) {
    return { ok: false, error: 'Для юридического лица укажите организацию' };
  }
  if (org.length > 120) return { ok: false, error: 'Название организации слишком длинное' };

  const contact = String(input.contact || '').trim();
  if (contact.length > 100) return { ok: false, error: 'Контакт слишком длинный' };

  const gender: ClientGender = input.gender === 'male' ? 'male' : input.gender === 'female' ? 'female' : '';

  let photo: string | null = null;
  if (input.photo) {
    const p = String(input.photo);
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(p)) return { ok: false, error: 'Неверный формат фото' };
    if (p.length > 500_000) return { ok: false, error: 'Фото слишком большое — выберите другое' };
    photo = p;
  }

  if (!input.consent || input.consent.personal_data !== true) {
    return { ok: false, error: 'Нужно согласие на обработку персональных данных' };
  }
  const consent: ClientProfileConsent = {
    personal_data: true,
    cookies: true,
    at: String(input.consent.at || new Date().toISOString()),
  };

  const contract = input.contract && input.contract.at
    ? { type: String(input.contract.type || 'client'), version: String(input.contract.version || ''), at: String(input.contract.at) }
    : undefined;

  return { ok: true, value: { name, last_name, patronymic: patronymic || undefined, photo, contact, entity_type, org: org || undefined, gender, consent, contract } };
}

/** «Имя Отчество Фамилия» — отчество вставляется только если заполнено */
export function formatProfileFullName(
  p: Pick<ClientProfile, 'name' | 'last_name'> & { patronymic?: string }
): string {
  return [p.name, p.patronymic, p.last_name].filter(Boolean).join(' ');
}

/** Профиль заполнен (для определения «зарегистрирован») */
export function isProfileComplete(p: ClientProfile | null | undefined): boolean {
  return !!(p && p.phone && p.name && p.last_name);
}

/** Заявка клиента в кабинете (клиентский DTO из /api/client/orders) */
export type ClientOrder = {
  id: string;
  created_at: string;
  service_name: string;
  status: RequestStatus;
  address: string;
  price: number | null;
  domain: string | null;
  master_id: string | null;
  master_name: string | null;
  decline_reason: string | null;
  visit_date: string | null;
  visit_time: string | null;
  wait_pay_at: string | null;
  paid_at: string | null;
  feedback: OrderFeedback | null;
  /** Текст, ушедший мастеру (metadata.comment) — «как отправлена» */
  comment: string | null;
  /** Фото клиента из заявки (dataURL, ≤6) */
  photos: string[];
  /** Реквизиты клиента в заявке (как их видит мастер) */
  client_name: string;
  client_phone: string;
};
