/**
 * Тайминг заказа: взятие → выполнение и опоздание относительно
 * выбранного клиентом интервала визита (например, «12:00 — 15:00»).
 *
 * Для новых заявок интервал пишется в metadata.visit_date / visit_time.
 * Для старых — разбираем строку «Визит: Сегодня 12:00 — 15:00» из комментария.
 */

export type ScheduleWindow = {
  start: number;
  end: number;
  label: string;
};

export type OrderTiming = {
  acceptedAt: number | null;
  finishedAt: number | null;
  workMs: number | null;
  schedule: ScheduleWindow | null;
  lateMs: number | null;
  isLate: boolean;
  state: 'none' | 'in_progress' | 'done';
};

type TimingMeta = {
  visit_date?: unknown;
  visit_time?: unknown;
  visit_time_slot?: unknown;
  comment?: unknown;
  description?: unknown;
  city_id?: unknown;
  city?: unknown;
} | null | undefined;

const MSK = 3 * 60 * 60 * 1000;
export const LATE_GRACE_MS = 15 * 60 * 1000;

/** Часовой пояс города заказа (минуты от UTC) — интервал визита трактуем
 *  в часовом поясе города, а не всегда в московском (152-ФЗ: точность данных) */
const REGION_TZ_MIN: Record<string, number> = {
  moscow: 180,
  'moscow-oblast': 180,
  spb: 180,
  kazan: 180,
  nn: 180,
  krasnodar: 180,
  samara: 240,
  ufa: 300,
  ekb: 300,
  novosibirsk: 420,
};
const NAME_TZ_MIN: Record<string, number> = {
  москва: 180,
  'московская область': 180,
  'санкт-петербург': 180,
  казань: 180,
  'нижний новгород': 180,
  краснодар: 180,
  самара: 240,
  уфа: 300,
  екатеринбург: 300,
  новосибирск: 420,
};

function tzMinutes(meta: TimingMeta): number {
  const id = String(meta?.city_id || '').toLowerCase().trim();
  if (id && REGION_TZ_MIN[id] !== undefined) return REGION_TZ_MIN[id];
  const name = String(meta?.city || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
  if (name && NAME_TZ_MIN[name] !== undefined) return NAME_TZ_MIN[name];
  return 180;
}

function offsetStr(min: number): string {
  const sign = min < 0 ? '-' : '+';
  const abs = Math.abs(min);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

const MONTHS: Record<string, number> = {
  янв: 0, января: 0, январь: 0,
  фев: 1, февраля: 1, февраль: 1,
  мар: 2, марта: 2, март: 2,
  апр: 3, апреля: 3, апрель: 3,
  май: 4, мая: 4,
  июн: 5, июня: 5, июнь: 5,
  июл: 6, июля: 6, июль: 6,
  авг: 7, августа: 7, август: 7,
  сен: 8, сентября: 8, сентябрь: 8,
  окт: 9, октября: 9, октябрь: 9,
  ноя: 10, ноября: 10, ноябрь: 10,
  дек: 11, декабря: 11, декабрь: 11,
};

const WEEKDAYS: Record<string, number> = {
  вс: 0, воскресенье: 0,
  пн: 1, понедельник: 1,
  вт: 2, вторник: 2,
  ср: 3, среда: 3,
  чт: 4, четверг: 4,
  пт: 5, пятница: 5,
  сб: 6, суббота: 6,
};

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
    const n = Number(v);
    if (Number.isFinite(n) && n > 1_000_000_000_000) return n;
  }
  return null;
}

function baseIso(createdAt: number | string | null | undefined): string {
  const t = num(createdAt) ?? Date.now();
  return new Date(t + MSK).toISOString().slice(0, 10);
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDate(Date.UTC(y, m - 1, d) + days * 86400000);
}

function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function resolveDate(raw: string | null, fallbackIso: string): string {
  const value = (raw || '').trim().toLowerCase();
  if (!value) return fallbackIso;

  if (value === 'сегодня' || value === 'today') return fallbackIso;
  if (value === 'завтра' || value === 'tomorrow') return addDays(fallbackIso, 1);

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const dotted = value.match(/^(\d{1,2})[.\/](\d{1,2})(?:[.\/](\d{2,4}))?$/);
  if (dotted) {
    const day = Number(dotted[1]);
    const month = Number(dotted[2]) - 1;
    const yearRaw = Number(dotted[3] || fallbackIso.slice(0, 4));
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    return isoDate(Date.UTC(year, month, day));
  }

  const dayMonth = value.match(/^(\d{1,2})\s+([а-яё]+)\.?$/);
  if (dayMonth) {
    const day = Number(dayMonth[1]);
    const month = MONTHS[dayMonth[2]];
    if (month !== undefined) {
      const year = Number(fallbackIso.slice(0, 4));
      return isoDate(Date.UTC(year, month, day));
    }
  }

  const wd = WEEKDAYS[value.replace(/\./g, '')];
  if (wd !== undefined) {
    const base = weekdayOf(fallbackIso);
    return addDays(fallbackIso, (wd - base + 7) % 7);
  }

  return fallbackIso;
}

function parseTimeRange(raw: string | null, slot: string | null): { start: number; end: number } | null {
  const time = (raw || '').trim();
  const range = time.match(/(\d{1,2}):?(\d{2})?\s*[—–-]\s*(\d{1,2}):?(\d{2})?/);
  if (range) {
    const start = Number(range[1]);
    const end = Number(range[3]);
    if (start >= 0 && start < 24 && end >= 0 && end <= 24) return { start, end };
  }
  const single = time.match(/(\d{1,2}):(\d{2})/);
  if (single) {
    const start = Number(single[1]);
    return { start, end: Math.min(24, start + 3) };
  }
  const id = (slot || '').trim().match(/^(\d{1,2})[-:](\d{1,2})$/);
  if (id) return { start: Number(id[1]), end: Number(id[2]) };
  return null;
}

function commentSchedule(meta: TimingMeta): { date: string; time: string } | null {
  const text = String(meta?.comment || meta?.description || '');
  const visit = text.match(/Визит:\s*(.+?)\s+(\d{1,2}:\d{2}\s*[—–-]\s*\d{1,2}:\d{2})/i);
  if (!visit) return null;
  return { date: visit[1].trim(), time: visit[2].trim() };
}

export function parseSchedule(
  meta: TimingMeta,
  createdAt: number | string | null | undefined,
): ScheduleWindow | null {
  const base = baseIso(createdAt);
  const fallback = commentSchedule(meta);

  const rawDate = typeof meta?.visit_date === 'string' && meta.visit_date.trim()
    ? meta.visit_date
    : fallback?.date ?? null;
  const rawTime = typeof meta?.visit_time === 'string' && meta.visit_time.trim()
    ? meta.visit_time
    : fallback?.time ?? null;
  const rawSlot = typeof meta?.visit_time_slot === 'string' ? meta.visit_time_slot : null;

  const range = parseTimeRange(rawTime, rawSlot);
  if (!range) return null;
  if (range.end <= range.start) return null;

  const date = resolveDate(rawDate, base);
  const offset = offsetStr(tzMinutes(meta));
  const start = Date.parse(`${date}T${String(range.start).padStart(2, '0')}:00:00${offset}`);
  const end = Date.parse(`${date}T${String(range.end).padStart(2, '0')}:00:00${offset}`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;

  const [y, m, d] = date.split('-');
  return {
    start,
    end,
    label: `${d}.${m}.${y.slice(2)} · ${String(range.start).padStart(2, '0')}:00–${String(range.end).padStart(2, '0')}:00`,
  };
}

export function computeOrderTiming(
  input: {
    createdAt?: number | string | null;
    acceptedAt?: number | string | null;
    finishedAt?: number | string | null;
    completedAt?: number | string | null;
    metadata?: TimingMeta;
  },
  now = Date.now(),
): OrderTiming {
  const acceptedAt = num(input.acceptedAt);
  const finishedAt = num(input.finishedAt) ?? num(input.completedAt);
  const schedule = parseSchedule(input.metadata, input.createdAt);
  const workMs = acceptedAt && finishedAt ? Math.max(0, finishedAt - acceptedAt) : null;

  let lateMs: number | null = null;
  if (schedule && acceptedAt) {
    const reference = finishedAt ?? now;
    const late = reference - (schedule.end + LATE_GRACE_MS);
    if (late > 0) lateMs = late;
  }

  return {
    acceptedAt,
    finishedAt,
    workMs,
    schedule,
    lateMs,
    isLate: lateMs !== null,
    state: finishedAt ? 'done' : acceptedAt ? 'in_progress' : 'none',
  };
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  const totalMin = Math.max(0, Math.round(ms / 60000));
  if (totalMin < 1) return 'меньше минуты';
  if (totalMin < 60) return `${totalMin} мин`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h < 24) return m ? `${h} ч ${m} мин` : `${h} ч`;
  const d = Math.floor(h / 24);
  const restH = h % 24;
  return restH ? `${d} д ${restH} ч` : `${d} д`;
}

export function formatLate(ms: number | null): string {
  if (ms === null || ms <= 0) return '';
  return `+${formatDuration(ms)}`;
}

export function formatClock(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('ru-RU', {
    timeZone: 'Europe/Moscow',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateTime(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
