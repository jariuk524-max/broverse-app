import { AGREEMENT_VERSION } from '@/lib/agreements';

/**
 * Запись подписи договора в реестр (сервер фиксирует дату, IP, UA).
 * Идемпотентно — одна подпись на субъекта на документ.
 * Вызывается в момент установки галочки (акцепт) перед отправкой формы.
 */
export async function recordContract(
  type: 'client' | 'master',
  phone: string,
  label: string,
  source: string,
): Promise<boolean> {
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
    return res.ok;
  } catch {
    return false;
  }
}
