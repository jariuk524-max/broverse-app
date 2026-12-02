export type MasterAd = {
  id: string;
  created_at?: string;
  title: string;
  description?: string;
  price: number;
  price_variants?: string;
  photos?: string[];
  phone?: string;
  status?: string;
  master: {
    id: string;
    name: string;
    phone?: string;
    photo?: string;
    specialization?: string;
    experience?: string;
    city?: string;
    about?: string;
    /** Реальный средний рейтинг по отзывам; undefined — отзывов ещё нет */
    rating?: number;
    /** Сколько отзывов оставил клиент */
    reviews_count?: number;
    /** Пол из анкеты мастера — для правильного склонения имени в UI */
    gender?: 'male' | 'female';
  };
  domain: string;
  brand: string;
  color: string;
  /** Направление мастера (химчистка, электрика…) — из кабинета */
  direction?: string;
  directionLabel?: string;
};

/** Исключения мужского склонения (иначе правило «+у» даёт «Леву») */
const DATIVE_EXCEPT: Record<string, string> = { лев: 'льву' };

/**
 * Имя мастера в дательном падеже для кнопки «Оставить заявку {Имя}».
 * Пол берётся из анкеты; без пола — мужское правило (Евгений → Евгению).
 * Склоняется только первое слово (имя) — фамилии в кнопке не показываем.
 */
export function nameDative(name?: string | null, gender?: 'male' | 'female' | null): string {
  const raw = (name || '').trim();
  if (!raw) return '';
  const first = raw.split(/\s+/)[0];
  const lower = first.toLowerCase();
  const keep = (val: string) => (first === first.toUpperCase() && first.length > 1 ? val.toUpperCase() : val[0].toUpperCase() + val.slice(1));
  if (gender === 'female') {
    if (/ия$/.test(lower)) return keep(first.slice(0, -2) + 'ии'); // Мария → Марии, Ксения → Ксении
    if (/[ая]$/.test(lower)) return keep(first.slice(0, -1) + 'е'); // Анна → Анне, Наталья → Наталье
    if (/[йь]$/.test(lower)) return keep(first.slice(0, -1) + 'и'); // редкие на -й/-ь
    return keep(first + 'е'); // Елена → Елене, Оксана → Оксане
  }
  // мужской род (и дефолт для старых анкет без пола)
  if (DATIVE_EXCEPT[lower]) return keep(DATIVE_EXCEPT[lower]);
  if (/й$/.test(lower)) return keep(first.slice(0, -1) + 'ю'); // Евгений → Евгению, Андрей → Андрею
  if (/ь$/.test(lower)) return keep(first.slice(0, -1) + 'ю'); // Игорь → Игорю
  if (/[ая]$/.test(lower)) return keep(first.slice(0, -1) + 'е'); // Никита → Никите, Илья → Илье
  if (/о$/.test(lower)) return keep(first + 'у');
  return keep(first + 'у'); // Иван → Ивану, Максим → Максиму, Семён → Семёну
}

/** Понятные направления из кабинета мастеров (lib/directions.ts монолита) */
export const MASTER_DIRECTIONS: Record<string, { label: string; icon: string }> = {
  cleaning: { label: 'Химчистка', icon: '🛋️' },
  plumbing: { label: 'Сантехника', icon: '🚿' },
  electric: { label: 'Электрика', icon: '⚡' },
  repair: { label: 'Стройка и ремонт', icon: '🔨' },
  appliance: { label: 'Ремонт техники', icon: '🔧' },
  electronics: { label: 'Гаджеты', icon: '📱' },
  moving: { label: 'Переезды', icon: '📦' },
  rental: { label: 'Аренда оборудования', icon: '🧰' },
  garden: { label: 'Сад и участок', icon: '🌿' },
};

export const MASTER_BRAND: Record<string, { brand: string; color: string; label: string }> = {
  wash: { brand: 'BroWash', color: '#4285F4', label: 'Химчистка мебели' },
  build: { brand: 'BroBuild', color: '#EA4335', label: 'Ремонт и установка' },
  frame: { brand: 'BroFrame', color: '#FBBC05', label: 'Техника и электроника' },
  move: { brand: 'BroMove', color: '#34A853', label: 'Переезды и грузоперевозки' },
  rent: { brand: 'BroRent', color: '#00BCD4', label: 'Аренда оборудования' },
  garden: { brand: 'BroGarden', color: '#16A34A', label: 'Сад и участок' },
};

const DOMAIN_IDS = Object.keys(MASTER_BRAND);

const DOMAIN_RULES: { domain: string; re: RegExp }[] = [
  { domain: 'wash', re: /(химчист|диван|кресло|матрас|ков[её]р|штор|тюль|мойк[аи]? ?окон|салон[а]? авто|чистк[аи]? ?мебел)/i },
  { domain: 'frame', re: /(экран|дисплей|iphone|телефон|смартфон|ноутбук|батаре|аккумулят|робот|wi-?fi|камер[ыа]?|планшет|консол)/i },
  { domain: 'move', re: /(переезд|грузоперев|таксомотор|манипулятор|сборк[аи]? ?мебел|груз)/i },
  { domain: 'garden', re: /(газон|озелен|снег|стрижк|участок|садов|дерев|кустарник)/i },
  { domain: 'rent', re: /(аренд|инструмент|оборудован|пылесос)/i },
  { domain: 'build', re: /(ремонт|установ|сантехник|электр|техник|стиральн|холодиль|микроволн|розетк|смесител|унитаз|двер|потолк|проводк|кондиционер|кофемаш)/i },
];

/** Определяет домен/бренд объявления: work_types → keywords названия/описания */
export function detectMasterAdDomain(ad: {
  title?: string;
  description?: string;
  work_types?: string[];
}): string {
  for (const raw of ad.work_types || []) {
    const w = String(raw).toLowerCase().trim();
    if (!w) continue;
    const byId = DOMAIN_IDS.find((id) => w === id || w.includes(id));
    if (byId) return byId;
    const byLabel = DOMAIN_IDS.find((id) => w.includes(MASTER_BRAND[id].label.toLowerCase()) || w.includes(MASTER_BRAND[id].brand.toLowerCase()));
    if (byLabel) return byLabel;
  }
  const text = `${ad.title || ''} ${ad.description || ''}`;
  const rule = DOMAIN_RULES.find((r) => r.re.test(text));
  return rule ? rule.domain : '';
}

export function masterBrandFor(domain: string): { brand: string; color: string } {
  const hit = MASTER_BRAND[domain];
  return hit ? { brand: hit.brand, color: hit.color } : { brand: 'BroVerse', color: '#18181b' };
}

export function masterAdFallbackImage(domain: string): string {
  return `/hero/${DOMAIN_IDS.includes(domain) ? domain : 'wash'}-hero.jpg`;
}

/**
 * Человекочитаемый опыт для чипа «Опыт: …»: голое число из анкеты («3»)
 * получает единицы измерения (3 года), текст с единицами («8 лет») — как есть.
 * Нет данных → undefined (чип не показывается, без выдуманных значений).
 */
export function formatExperience(value?: string | number): string | undefined {
  if (value === undefined || value === null) return undefined;
  const raw = String(value).trim();
  if (!raw) return undefined;
  if (!/^\d+$/.test(raw)) return raw; // уже с единицами: «8 лет», «Более 3 лет»
  const n = Number(raw);
  if (n <= 0) return 'менее 1 года'; // junior из анкеты (0 лет)
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word = mod10 === 1 && mod100 !== 11
    ? 'год'
    : mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)
      ? 'года'
      : 'лет';
  return `${n} ${word}`;
}

/** Разбирает description анкеты: «Специализация: … · Опыт: … · Город: … · О себе: …» */
export function parseMasterProfileDescription(description?: string | null): {
  specialization?: string;
  experience?: string;
  city?: string;
  about?: string;
} {
  const out: Record<string, string> = {};
  for (const chunk of String(description || '').split(' · ')) {
    const idx = chunk.indexOf(':');
    if (idx === -1) continue;
    const key = chunk.slice(0, idx).trim();
    const value = chunk.slice(idx + 1).trim();
    if (key && value) out[key] = value;
  }
  return {
    specialization: out['Специализация'],
    experience: out['Опыт'],
    city: out['Город'],
    about: out['О себе'],
  };
}
