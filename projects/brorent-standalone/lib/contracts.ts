import { createClient } from '@supabase/supabase-js';
import { AGREEMENTS, AGREEMENT_VERSION, type AgreementId } from '@/lib/agreements';

/**
 * Реестр подписей договоров BroVerse (Storage admin/contract_signatures.json).
 * Каждая запись = акцепт оферты/соглашения конкретным субъектом:
 * версия документа, дата, источник, IP, технические идентификаторы.
 * Доказательная база для защиты Оператора (см. раздел 9 договоров).
 */

const BUCKET = 'catalog-photos';
const FILE = 'admin/contract_signatures.json';

export type ContractSignType = 'client' | 'master' | 'staff';

export type ContractSignature = {
  id: string;
  type: ContractSignType;
  contract: AgreementId;
  version: string;
  subject_key: string;
  subject_label: string;
  at: string;
  ip: string;
  source: string;
  ua?: string;
};

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase service role не настроен');
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Нормализация ключа субъекта: телефон → +7XXXXXXXXXX, логин → lower */
export function normContractKey(type: ContractSignType, raw: unknown): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (type === 'staff') return s.toLowerCase().slice(0, 64);
  const d = s.replace(/\D/g, '');
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) return `+7${d.slice(1)}`;
  if (d.length === 10) return `+7${d}`;
  return null;
}

export async function readSignatures(): Promise<ContractSignature[]> {
  try {
    const { data } = await db().storage.from(BUCKET).download(FILE);
    if (!data) return [];
    const parsed = JSON.parse(await data.text());
    return Array.isArray(parsed) ? (parsed as ContractSignature[]) : [];
  } catch {
    return [];
  }
}

async function writeSignatures(list: ContractSignature[]) {
  const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
  const { error } = await db().storage.from(BUCKET).upload(FILE, blob, {
    upsert: true,
    contentType: 'application/json',
  });
  if (error) throw new Error(error.message);
}

/** Последняя подпись субъекта по типу договора (или любой, если contract не указан) */
export async function findSignature(
  type: ContractSignType,
  key: string,
  contract?: AgreementId,
): Promise<ContractSignature | null> {
  const list = await readSignatures();
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i];
    if (s.type === type && s.subject_key === key && (!contract || s.contract === contract)) return s;
  }
  return null;
}

export type SignInput = {
  type: ContractSignType;
  contract: AgreementId;
  key: string;
  label: string;
  source: string;
  ip?: string;
  ua?: string;
};

/**
 * Идемпотентная запись подписи: повтор по (type, key, contract)
 * возвращает существующую запись — одна подпись клиента на все формы.
 */
export async function signContract(input: SignInput): Promise<{ sig: ContractSignature; created: boolean }> {
  const agreement = AGREEMENTS[input.contract];
  if (!agreement) throw new Error('Неизвестный договор');
  const key = normContractKey(input.type, input.key);
  if (!key) throw new Error('Некорректный ключ подписи');

  const list = await readSignatures();
  const existing = [...list].reverse().find(
    (s) => s.type === input.type && s.subject_key === key && s.contract === input.contract,
  );
  // Подпись текущей версии уже есть — идемпотентно возвращаем её.
  // Подпись прошлой версии — не помеха: добавляем новую запись (пересогласование
  // при выходе новой редакции; findSignature вернёт последнюю запись).
  if (existing && existing.version === AGREEMENT_VERSION) return { sig: existing, created: false };

  const sig: ContractSignature = {
    id: `sig-${Date.now().toString(36)}${Math.random().toString(16).slice(2, 8)}`,
    type: input.type,
    contract: input.contract,
    version: AGREEMENT_VERSION,
    subject_key: key,
    subject_label: String(input.label || '').slice(0, 120),
    at: new Date().toISOString(),
    ip: String(input.ip || '').slice(0, 64),
    source: input.source.slice(0, 40),
    ua: input.ua ? String(input.ua).slice(0, 200) : undefined,
  };
  list.push(sig);
  // защита от разрастания реестра
  const trimmed = list.length > 5000 ? list.slice(list.length - 5000) : list;
  await writeSignatures(trimmed);
  return { sig, created: true };
}

/** Есть ли у клиента действующая подпись (для «вы уже приняли») */
export async function clientSigned(phone: unknown): Promise<ContractSignature | null> {
  const key = normContractKey('client', phone);
  if (!key) return null;
  return findSignature('client', key, 'client');
}

/** Обязательна ли подпись для операции: если нет записи и нет в payload — отказ */
export async function requireSignature(
  type: ContractSignType,
  contract: AgreementId,
  keyRaw: unknown,
  payloadVersion: unknown,
): Promise<{ ok: true; sig: ContractSignature | null } | { ok: false; error: string }> {
  const key = normContractKey(type, keyRaw);
  if (!key) return { ok: false, error: 'Некорректный идентификатор подписи' };

  const existing = await findSignature(type, key, contract);
  // Действующей считается подпись текущей версии; подпись прошлой редакции
  // требует пересогласования (зафиксировать можно из payload с актуальной версией).
  if (existing && existing.version === AGREEMENT_VERSION) return { ok: true, sig: existing };

  if (payloadVersion && String(payloadVersion) === AGREEMENT_VERSION) {
    try {
      const { sig } = await signContract({
        type,
        contract,
        key,
        label: '',
        source: 'form',
      });
      return { ok: true, sig };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Не удалось сохранить подпись' };
    }
  }
  return { ok: false, error: 'Нужно принять условия договора' };
}
