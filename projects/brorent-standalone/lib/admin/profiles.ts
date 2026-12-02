import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const BUCKET = 'catalog-photos';
const FILE = 'admin/admin_profiles.json';

function client(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export type AdminProfile = { title?: string; phone?: string };

/** Все профили: login → { title, phone } */
export async function getProfiles(): Promise<Record<string, AdminProfile>> {
  const db = client();
  if (!db) return {};
  const { data } = await db.storage.from(BUCKET).download(FILE);
  if (!data) return {};
  try {
    const json = JSON.parse(await data.text());
    return json && typeof json === 'object' && !Array.isArray(json)
      ? (json as Record<string, AdminProfile>)
      : {};
  } catch {
    return {};
  }
}

/** Установить поле профиля; пустое значение — удалить поле */
async function setField(login: string, key: 'title' | 'phone', value: string): Promise<boolean> {
  const db = client();
  if (!db) return false;
  const profiles = await getProfiles();
  if (value) {
    profiles[login] = { ...(profiles[login] || {}), [key]: value };
  } else if (profiles[login]) {
    delete profiles[login][key];
    if (Object.keys(profiles[login]).length === 0) delete profiles[login];
  }
  const { error } = await db.storage.from(BUCKET).upload(FILE, JSON.stringify(profiles, null, 2), {
    contentType: 'application/json',
    upsert: true,
  });
  return !error;
}

/** Установить должность (title = '' — удалить) */
export async function setTitle(login: string, title: string): Promise<boolean> {
  return setField(login, 'title', title);
}

/** Установить телефон сотрудника для SMS-входа (phone = '' — удалить) */
export async function setPhone(login: string, phone: string): Promise<boolean> {
  return setField(login, 'phone', phone);
}
