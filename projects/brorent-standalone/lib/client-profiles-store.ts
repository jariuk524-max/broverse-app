import { createClient } from '@supabase/supabase-js';
import type { ClientProfile } from './client-profiles';

/**
 * Хранилище профилей клиентов: Storage catalog-photos/client_profiles.json
 * (один файл, ключ — канонический телефон). Только сервер (API-роуты).
 */

const BUCKET = 'catalog-photos';
const FILE = 'client_profiles.json';

type Store = Record<string, ClientProfile>;

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function loadProfiles(): Promise<Store> {
  try {
    const { data } = await getSupabase().storage.from(BUCKET).download(FILE);
    if (!data) return {};
    const parsed = JSON.parse(await data.text());
    return parsed && typeof parsed === 'object' ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

export async function loadProfile(phone: string): Promise<ClientProfile | null> {
  const store = await loadProfiles();
  return store[phone] || null;
}

export async function saveProfile(profile: ClientProfile): Promise<boolean> {
  try {
    const store = await loadProfiles();
    const prev = store[profile.phone];
    store[profile.phone] = {
      ...profile,
      created_at: prev?.created_at || profile.created_at,
    };
    const blob = new Blob([JSON.stringify(store)], { type: 'application/json' });
    const { error } = await getSupabase().storage.from(BUCKET).upload(FILE, blob, {
      upsert: true,
      contentType: 'application/json',
    });
    return !error;
  } catch (e) {
    console.error('[client-profiles] save failed:', e);
    return false;
  }
}
