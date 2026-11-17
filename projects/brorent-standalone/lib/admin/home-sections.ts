import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFile, writeFile } from 'fs/promises';
import path from 'path';

const BUCKET = 'catalog-photos';
const FILE = 'admin/home_sections.json';
const FS_FILE = path.join(process.cwd(), 'data', 'home-sections.json');

/** Правка карточки раздела на главной (6 сайтов): тексты + фото */
export type HomeSectionEdit = {
  label?: string;
  tagline?: string;
  desc?: string;
  chips?: string[];
  image?: string;
};

export type HomeSections = Record<string, HomeSectionEdit>;

function client(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

function cleanSections(json: unknown): HomeSections {
  const raw =
    json && typeof json === 'object' && (json as { sections?: unknown }).sections !== undefined
      ? (json as { sections?: unknown }).sections
      : json;
  if (!raw || typeof raw !== 'object') return {};
  const out: HomeSections = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const e = value as Record<string, unknown>;
    const edit: HomeSectionEdit = {};
    if (typeof e.label === 'string' && e.label.trim()) edit.label = e.label.trim().slice(0, 60);
    if (typeof e.tagline === 'string' && e.tagline.trim()) edit.tagline = e.tagline.trim().slice(0, 120);
    if (typeof e.desc === 'string' && e.desc.trim()) edit.desc = e.desc.trim().slice(0, 300);
    if (Array.isArray(e.chips)) {
      const chips = e.chips
        .filter((x): x is string => typeof x === 'string' && !!x.trim())
        .map((x) => x.trim().slice(0, 50))
        .slice(0, 8);
      if (chips.length) edit.chips = chips;
    }
    if (typeof e.image === 'string' && e.image.trim()) edit.image = e.image.trim().slice(0, 500);
    if (Object.keys(edit).length) out[id] = edit;
  }
  return out;
}

/** Правки карточек 6 разделов на главной клиентской страницы */
export async function getHomeSections(): Promise<HomeSections> {
  const db = client();
  if (db) {
    const { data } = await db.storage.from(BUCKET).download(FILE);
    if (data) {
      try {
        return cleanSections(JSON.parse(await data.text()));
      } catch {
        return {};
      }
    }
  }
  try {
    return cleanSections(JSON.parse(await readFile(FS_FILE, 'utf-8')));
  } catch {
    return {};
  }
}

export async function setHomeSections(sections: HomeSections): Promise<boolean> {
  const clean = cleanSections(sections);
  const db = client();
  if (db) {
    const { error } = await db.storage
      .from(BUCKET)
      .upload(FILE, JSON.stringify({ sections: clean }, null, 2), {
        contentType: 'application/json',
        upsert: true,
      });
    return !error;
  }
  try {
    await writeFile(FS_FILE, JSON.stringify({ sections: clean }, null, 2));
    return true;
  } catch {
    return false;
  }
}
