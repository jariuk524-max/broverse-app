import { AGREEMENT_VERSION } from '@/lib/agreements';

export type ContractRecord = { ok: boolean; at?: string; version?: string };

/**
 * Запись подписи договора в реестр (сервер фиксирует дату, IP, UA).
 * Идемпотентно — одна подпись на субъекта на документ.
 * Вызывается в момент установки галочки (акцепт) перед отправкой формы.
 * Возвращает дату/версию подписи — для фиксации в metadata заявки.
 */
export async function recordContract(
  type: 'client' | 'master',
  phone: string,
  label: string,
  source: string,
): Promise<ContractRecord> {
  try {
    const res = await fetch('/api/contracts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type,
        contract: type,
        key: phone,
        label,
        source,
        version: AGREEMENT_VERSION,
      }),
    });
    const data = await res.json().catch(() => null);
    // Сигнал открытой в другой вкладке странице договора — закрыть после акцепта
    if (res.ok) {
      try {
        window.localStorage.setItem(
          'bv_contract_signed',
          JSON.stringify({ type, at: data?.at || new Date().toISOString() }),
        );
      } catch { /* приватный режим */ }
    }
    return { ok: res.ok, at: data?.at, version: data?.version };
  } catch {
    return { ok: false };
  }
}
