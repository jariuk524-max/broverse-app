import { createClient } from '@supabase/supabase-js';
import type { ProfileChangeRequest } from './client-profile-changes';

/**
 * Хранилище запросов на изменение ФИО клиента:
 * Storage catalog-photos/client_profile_changes.json (массив записей).
 * Только сервер (API-роуты).
 */

const BUCKET = 'catalog-photos';
const FILE = 'client_profile_changes.json';
const MAX_ITEMS = 5000;

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function readChanges(): Promise<ProfileChangeRequest[]> {
  try {
    const { data } = await getSupabase().storage.from(BUCKET).download(FILE);
    if (!data) return [];
    const parsed = JSON.parse(await data.text());
    return Array.isArray(parsed) ? (parsed as ProfileChangeRequest[]) : [];
  } catch {
    return [];
  }
}

async function writeChanges(items: ProfileChangeRequest[]): Promise<boolean> {
  try {
    const blob = new Blob([JSON.stringify(items)], { type: 'application/json' });
    const { error } = await getSupabase().storage.from(BUCKET).upload(FILE, blob, {
      upsert: true,
      contentType: 'application/json',
    });
    return !error;
  } catch (e) {
    console.error('[client-profile-changes] save failed:', e);
    return false;
  }
}

export async function appendChange(req: ProfileChangeRequest): Promise<boolean> {
  const items = await readChanges();
  items.push(req);
  // Старые решённые записи отсекаем, pending не трогаем
  const trimmed = items.length > MAX_ITEMS
    ? items.filter((x) => x.status === 'pending').concat(items.filter((x) => x.status !== 'pending').slice(-(MAX_ITEMS - items.filter((x) => x.status === 'pending').length)))
    : items;
  return writeChanges(trimmed);
}

export async function updateChange(
  id: string,
  patch: Partial<Pick<ProfileChangeRequest, 'status' | 'decided_at' | 'decided_by' | 'decision_comment'>>,
): Promise<ProfileChangeRequest | null> {
  const items = await readChanges();
  const idx = items.findIndex((x) => x.id === id);
  if (idx < 0) return null;
  items[idx] = { ...items[idx], ...patch };
  const ok = await writeChanges(items);
  return ok ? items[idx] : null;
}
