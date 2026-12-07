/**
 * Запросы на изменение ФИО клиента: клиент предлагает — служба поддержки
 * одобряет или отклоняет (кабинет руководителя, вкладка «Профиль клиентов»).
 * Файл чистый (без node/Supabase) — типы и валидация импортируются
 * и клиентскими компонентами, и API-роутами.
 * Хранение — Storage catalog-photos/client_profile_changes.json
 * (см. client-profile-changes-store).
 */

import { isValidPersonName } from './client-profiles';

export type ProfileChangeField = 'name' | 'last_name' | 'patronymic';

export const PROFILE_CHANGE_FIELDS: ProfileChangeField[] = ['name', 'last_name', 'patronymic'];

export const PROFILE_CHANGE_LABEL: Record<ProfileChangeField, string> = {
  name: 'Имя',
  last_name: 'Фамилия',
  patronymic: 'Отчество',
};

export type ProfileChangeItem = {
  field: ProfileChangeField;
  from: string;
  to: string;
};

export type ProfileChangeStatus = 'pending' | 'approved' | 'rejected';

export type ProfileChangeRequest = {
  id: string;
  phone: string;
  changes: ProfileChangeItem[];
  /** Пояснение клиента (необязательно) */
  comment?: string;
  status: ProfileChangeStatus;
  requested_at: string;
  decided_at?: string;
  /** login сотрудника, одобрившего/отклонившего */
  decided_by?: string;
  decision_comment?: string;
};

export type ProfileChangeInput = {
  changes?: unknown;
  comment?: unknown;
};

/**
 * Валидация запроса от клиента → { ok, value } или { error }.
 * current — актуальный профиль (изменение только при реальном отличии).
 */
export function validateProfileChange(
  input: ProfileChangeInput,
  current: { name: string; last_name: string; patronymic?: string },
):
  | { ok: true; value: { changes: ProfileChangeItem[]; comment?: string } }
  | { ok: false; error: string } {
  if (!Array.isArray(input.changes) || input.changes.length === 0) {
    return { ok: false, error: 'Укажите, что нужно изменить' };
  }
  if (input.changes.length > PROFILE_CHANGE_FIELDS.length) {
    return { ok: false, error: 'Слишком много изменений за один запрос' };
  }

  const cur: Record<ProfileChangeField, string> = {
    name: current.name || '',
    last_name: current.last_name || '',
    patronymic: current.patronymic || '',
  };

  const changes: ProfileChangeItem[] = [];
  for (const raw of input.changes) {
    const field = String((raw as { field?: unknown })?.field || '') as ProfileChangeField;
    if (!PROFILE_CHANGE_FIELDS.includes(field)) {
      return { ok: false, error: 'Недопустимое поле для изменения' };
    }
    const to = String((raw as { to?: unknown })?.to || '').trim().replace(/\s+/g, ' ');
    if (field === 'patronymic') {
      if (to && !isValidPersonName(to)) {
        return { ok: false, error: 'Укажите отчество без ошибок (2–60 символов)' };
      }
    } else if (!isValidPersonName(to)) {
      return {
        ok: false,
        error: field === 'name' ? 'Укажите имя (2–60 символов)' : 'Укажите фамилию (2–60 символов)',
      };
    }
    if (to === cur[field]) {
      return { ok: false, error: 'Новое значение совпадает с текущим' };
    }
    if (changes.some((c) => c.field === field)) {
      return { ok: false, error: 'Дублирующееся поле в запросе' };
    }
    changes.push({ field, from: cur[field], to });
  }

  const comment = String(input.comment || '').trim();
  if (comment.length > 300) return { ok: false, error: 'Комментарий слишком длинный (до 300 символов)' };

  return { ok: true, value: { changes, comment: comment || undefined } };
}
