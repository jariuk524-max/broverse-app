/**
 * Погода и таймзоны для виджета города.
 * Основной провайдер — Open-Meteo (WMO-коды), резервный — met.no
 * (symbol_code). Оба без ключей; оба могут быть недоступны — тогда
 * виджет показывает время/дату, а погоду помечает как недоступную.
 */

export type Weather = {
  temp: number;
  /** «ощущается как», если провайдер отдаёт */
  apparent?: number;
  wind: number;
  /** состояние по-русски: «Ясно», «Дождь», «Снег»… */
  condition: string;
  emoji: string;
  /** IANA-таймзона города (Open-Meteo) — часы и дата считаются в ней */
  timezone?: string;
  /** смещение локального времени от UTC в минутах (fallback) */
  offsetMinutes?: number;
  updated: number;
};

/** WMO weather code → краткое описание и эмодзи */
export function weatherLabel(code: number): string {
  if (code === 0) return 'Ясно';
  if (code === 1) return 'Малооблачно';
  if (code === 2) return 'Переменная облачность';
  if (code === 3) return 'Пасмурно';
  if (code === 45 || code === 48) return 'Туман';
  if (code >= 51 && code <= 55) return 'Морось';
  if (code >= 56 && code <= 57) return 'Ледяная морось';
  if (code >= 61 && code <= 65) return 'Дождь';
  if (code >= 66 && code <= 67) return 'Ледяной дождь';
  if (code >= 71 && code <= 75) return 'Снег';
  if (code === 77) return 'Снежные зёрна';
  if (code >= 80 && code <= 82) return 'Ливень';
  if (code >= 85 && code <= 86) return 'Снегопад';
  if (code >= 95) return 'Гроза';
  return 'Облачно';
}

export function weatherEmoji(code: number): string {
  if (code === 0) return '☀️';
  if (code === 1) return '🌤️';
  if (code === 2) return '⛅';
  if (code === 3) return '☁️';
  if (code === 45 || code === 48) return '🌫️';
  if ((code >= 51 && code <= 57) || (code >= 66 && code <= 67)) return '🌦️';
  if (code >= 61 && code <= 65) return '🌧️';
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return '❄️';
  if (code >= 80 && code <= 82) return '🌧️';
  if (code >= 95) return '⛈️';
  return '☁️';
}

/** met.no symbol_code (clearsky_day, rainshowers, …) → состояние по-русски */
export function metSymbolInfo(symbol: string): { condition: string; emoji: string } {
  const base = (symbol || '').split('_')[0];
  switch (base) {
    case 'clearsky': return { condition: 'Ясно', emoji: '☀️' };
    case 'fair': return { condition: 'Малооблачно', emoji: '🌤️' };
    case 'partlycloudy': return { condition: 'Переменная облачность', emoji: '⛅' };
    case 'cloudy': return { condition: 'Пасмурно', emoji: '☁️' };
    case 'fog': return { condition: 'Туман', emoji: '🌫️' };
    case 'lightrain': return { condition: 'Небольшой дождь', emoji: '🌦️' };
    case 'rain': return { condition: 'Дождь', emoji: '🌧️' };
    case 'heavyrain': return { condition: 'Сильный дождь', emoji: '🌧️' };
    case 'rainshowers': return { condition: 'Ливень', emoji: '🌧️' };
    case 'sleet': return { condition: 'Мокрый снег', emoji: '🌧️' };
    case 'lightsnow': return { condition: 'Небольшой снег', emoji: '🌨️' };
    case 'snow': return { condition: 'Снег', emoji: '❄️' };
    case 'snowshowers': return { condition: 'Снегопад', emoji: '❄️' };
    case 'thunderstorm': return { condition: 'Гроза', emoji: '⛈️' };
    default: return { condition: 'Облачно', emoji: '☁️' };
  }
}

/**
 * Таймзона региона для часов: по id из справочника «Города», затем по
 * нормализованному названию, фолбэк — Москва (все регионы по умолчанию
 * в московском поясе; для новых городов админ может править id-слаги).
 */
const REGION_TZ: Record<string, string> = {
  moscow: 'Europe/Moscow',
  'moscow-oblast': 'Europe/Moscow',
  spb: 'Europe/Moscow',
  kazan: 'Europe/Moscow',
  nn: 'Europe/Moscow',
  krasnodar: 'Europe/Moscow',
  samara: 'Europe/Samara',
  ufa: 'Asia/Yekaterinburg',
  ekb: 'Asia/Yekaterinburg',
  novosibirsk: 'Asia/Novosibirsk',
};

const NAME_TZ: Record<string, string> = {
  'москва': 'Europe/Moscow',
  'московская область': 'Europe/Moscow',
  'санкт-петербург': 'Europe/Moscow',
  'казань': 'Europe/Moscow',
  'нижний новгород': 'Europe/Moscow',
  'краснодар': 'Europe/Moscow',
  'самара': 'Europe/Samara',
  'уфа': 'Asia/Yekaterinburg',
  'екатеринбург': 'Asia/Yekaterinburg',
  'новосибирск': 'Asia/Novosibirsk',
};

export function regionTimezone(regionId?: string, regionName?: string): string {
  if (regionId && REGION_TZ[regionId]) return REGION_TZ[regionId];
  if (regionName) {
    const key = regionName.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
    if (NAME_TZ[key]) return NAME_TZ[key];
  }
  return 'Europe/Moscow';
}
