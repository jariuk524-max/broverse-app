# AGENTS.md — карта проекта Broverse (актуальная)

## Архитектура: 3 порта = 3 мини-апа (все задеплоены на Vercel)

```
ПОРТ 3000 — КАБИНЕТ МАСТЕРОВ
  Источник: /Applications/broverse/apps/monolith
  Деплой:   broverse-masters.vercel.app (корень, НЕ /master!)
  Mini-app: @BroVerse_Masters_Bot (menu → https://broverse-masters.vercel.app/)
  Вид: Титановый Монолит, вкладки Карта / Заказы / История / Профиль
  Также здесь webhook /api/admin-webhook для @Broverse_Admin_bot

ПОРТ 3001 — КЛИЕНТСКИЙ ХАБ (песочница)
  Источник: projects/brorent-standalone (этот репо, ~/Desktop/broverse)
  Деплой:   broverse-client.vercel.app (версия: apps/client-site → устарела,
            сейчас деплой идёт из песочницы через vercel CLI)
  Mini-app: @Broverse_ru_bot
  Содержит: главная с 6 сайтами, /services/*, /admin (код доступа руководителя 0021, поле «Пароль»)

ПОРТ 3002 — СТАРАЯ АДМИНКА
  Источник: /Applications/broverse/apps/admin
  Деплой:   admin-psi-two-25.vercel.app/admin-mobile?secret=broverse_admin_2024
  Mini-app: @Broverse_Admin_bot (menu button — НЕ ТРОГАТЬ)
  В admin-mobile добавлен блок «🛠 Новая админка» → broverse-client.vercel.app/admin
```

Репозитории:
- `~/Desktop/broverse` (ветка main, remote: broverse-app) — песочница.
- `/Applications/broverse` (ветка main, remote: broverse-full) — монолит, admin, masters.

## Рабочая зона
- Основная работа — в `projects/brorent-standalone/`.
- `/Applications/broverse` — только по явному запросу (там admin/masters/monolith).

## 6 клиентских сайтов (каталог редактируется из /admin)
| id | Бренд | Лендинг | Источник услуг |
|----|-------|---------|----------------|
| wash | BroWash | BroWashLanding | `data/wash-services.ts` |
| build | BroBuild | BroBuildLanding | `data/build-services.ts` |
| frame | BroFrame | BroFrameLanding | `data/frame-services.ts` |
| move | BroMove | BroMoveLanding | `data/move-services.ts` (только переезды и грузоперевозки) |
| garden | BroGarden | BroGardenLanding | `data/garden-services.ts` (озеленение, стрижка газонов, уборка снега; ассеты — SVG в public/hero/garden-*.svg) |
| rent | BroRent | BroRentLanding | `components/services/rent/` |
| verse | BroVerse | ServicePage (hub) | `lib/domains.ts` (BRO_DOMAINS) |

BroCare убран из клиентского хаба: обучение мастеров живёт в кабинете мастеров
(broverse-masters → Профиль → плашка «BroCare», компонент `apps/monolith/components/BroCareAcademy.tsx`).

## Главная клиента (клиентский хаб)
- Верх: `components/TimeWeatherPill.tsx` — город · время (таймзона города) · погода (`/api/weather`),
  выбор города через общий `lib/city`.
- Под каруселью подсказок: `components/CityMetaLine.tsx` — дата/время и смена города.
- Карточки 6 разделов: `components/DomainGrid.tsx`; тексты и фото редактируются из админки
  (вкладка с карточками главной) → `GET/POST /api/admin/home-sections`, публичный
  `GET /api/home-sections`, хранение `admin/home_sections.json` (Storage) с фолбэком в `data/`.
- Поиск: `components/SmartSearch.tsx` (+ `/api/search-index`), подсказка «Поиск в …»
  следует выбранному городу.

## Каталог: код + правки
- Оригинал — в data-модулях (см. таблицу).
- Правки админки — `data/catalog-edits.json` (per domain → per service name).
- Публичный merged: `GET /api/catalog/[domain]`.
- Админский: `GET/POST/DELETE /api/admin/catalog` (auth: `x-admin-pin`).
- Лендинги подхватывают liveEdits через `/api/catalog/{domain}`.

## Заявки и отзывы
- Все сайты → Supabase `orders`, status `'review'`, `metadata.domain`, координаты `lat/lng`
  (центр города + смещение) для карты.
- Фото клиента: в заявке мастеру (`OrderModal`) можно приложить фото (камера/файл);
  хранится в `metadata.photos[]` (страница мастера показывает галерею).
- Визит: клиент выбирает `metadata.visit_date` + `visit_time`/`visit_time_slot` (МСК) —
  из них строится график и расчёт опоздания (`lib/order-timing.ts`).
- Клиент: кнопка ⭐ «Отзыв» на главной → телефон → «решён/не решён» + оценка + комментарий
  → сохраняется в `metadata.feedback` → вкладка «Отзывы» в /admin.
- После оплаты (`payment_confirmed_at`) оценка мастера доступна через 30 минут
  (`MasterOrderStatus`); `GET /api/order-status` отдаёт `waitingPaymentAt` и `feedback`,
  чтобы показать «Спасибо» вместо формы.
- Чат по заказу закрывается вместе с заказом: `order-chat` GET отдаёт `locked`/`status`,
  POST → 423 для `completed`/`rejected` (в обоих приложениях: клиент и монолит).
- Модерация: `/admin` → «Заявки» / «Отзывы» / «Каталог».

## Telegram-боты (токены НЕ хранить в репо!)
- @Broverse_ru_bot — клиентский хаб.
- @Broverse_Admin_bot — admin-mobile + /admin-команда; webhook: broverse-masters /api/admin-webhook.
- @BroVerse_Masters_Bot — кабинет мастеров.

## Закрытый сайт (на время разработки)
- proxy.ts: весь публичный сайт (главная, /masters, /services/*, /chat, публичные API)
  → /coming-soon. Вход владельца: личная ссылка ?access=0021 → cookie bv_access (1 год;
  переопределение — env SITE_ACCESS_CODE).
- Кабинеты `/admin` и `/chief` **тоже закрыты** без `bv_access` (редирект на /coming-soon);
  в OPEN_API остаются только `/api/admin/*` (свои сессии admin-mobile/боты), клиентские
  webhook/чат/заказы, `/api/home-sections`, `/api/weather` и прокси данных кабинета мастеров.
- Перед публичным запуском — удалить proxy.ts.

## Кабинет руководителя и акции (актуально)
- `/chief`: светлая тема главной BroVerse (стекло, blur-акценты #4285F4/#34A853); иерархия хаба —
  руководящий персонал → «Создать кабинет» → карусель кабинетов мастеров с «+» (акция мастеру).
- Акции мастеров: редактор `components/PromoEditor.tsx` (шаблоны: направление / услуги / свой текст),
  аудитория — все / группа `direction:<key>` / отдельный мастер; поля `url` и `action` (brocare/services);
  хранение `admin/admin_promos.json`; в монолите фильтр групп по профилю мастера и переходы по кнопке.
- Отмена заявки мастером: заявка скрыта из общего пула до `metadata.rematch_agreed`; клиент соглашается
  кнопкой в Telegram (`rematch:<id>` → client-webhook) или на сайте (POST /api/order-status agree_rematch) —
  затем фаза «Ищем подходящего мастера для Вас» и заявка на карте у всех мастеров.

## Кабинет мастера: смена и геопозиция
- `apps/monolith/lib/shift.ts` — состояние смены `off/on/break`, выбранные профессии,
  `startedAt`/`breakUntil`, автозавершение в 00:00 (`autoEnded`, уведомление); переживает
  перезаход (localStorage по `master_id`); активный заказ при автозавершении не теряется.
- `components/StartShiftSheet.tsx` — чек-лист (телефон обязательное, геолокация — необязательна),
  направления ничего не отмечено заранее, разрешение геолокации запрашивается только по
  действию мастера. Если GPS запрещён — в presence уходит центр города
  (`location_source: 'city'`); если включён GPS — обязателен чекбокс согласия 152-ФЗ.
- Лента заказов фильтруется по профессиям смены (`lib/leads-context.tsx`); вне смены / на
  перерыве лента пустая.
- `lib/use-shift-presence.ts` шлёт присутствие в `/api/master-presence` (ПРИВАТНЫЙ Supabase
  Storage-бакет `master-presence`, `master_presence/<master>.json`: статус, координаты,
  направления, текущий заказ, `started_at`, `updated_at`) при изменении, по интервалу и на
  `pagehide`. Публичный доступа к файлам нет (анонимный запрос → 404).
  Руководитель видит мастеров через `/api/admin/presence` (поллинг 20 с; серверный фильтр
  свежести 15 мин, старые записи отбрасываются).

## Карта мастера (монолит)
- `apps/monolith/components/MapView.tsx` — MapLibre + OpenFreeMap через свой прокси
  `apps/monolith/app/api/map/*` (`lib/map-upstream.ts`); `maplibre-gl ^6.16.x`.
- Маршрут метро: `config/metro/*.geojson` + `lib/metro-route.ts` (metro + walk).
- Статусы/тайминг заказа — общий `lib/order-timing.ts` (копия в песочнице):
  «в работе», опоздание по графику визита (+15 мин), «к оплате», выполнено вовремя/с опозданием.
- Работа мастера: обязательные фото ДО/ПОСЛЕ (`OrderBar`), доп. услуги и чек в Telegram
  (`/api/admin-receipt`), история с временем завершения и опозданием (`OrderHistory`).
- Активный заказ (`OrderBar`): в шапке — домен/услуга/цена; в блоке «Клиент» — имя (если есть),
  телефон и номер заказа с копированием в один тап, телефон открывается через `tel:`
  (нормализация `phoneToTel`, короткий номер из `supabaseId`). Внизу — кнопка с номером
  клиента (звонок без ручного набора) и «Написать». На вкладках «Заказы/История/Профиль»
  карточка скрыта (`activeTab !== 'map'`), чтобы не перекрывать контент.
- Фото клиента при создании заявки: `metadata.photos` / `client_photos` / `photo` (строка,
  массив или объект `{url|src|dataUrl}`) нормализуются в `Lead.photos`, дедуп до 6; видны
  в попапе карты, свёрнутой карточке «Заказы» (до 3 превью + счётчик), при раскрытии,
  в активном заказе на шагах «Маршрут» и «Фото и чек».
- Отмена взятого заказа: неприметная кнопка «?» в шапке `OrderBar` → причина + комментарий,
  предупреждение о снижении рейтинга, ссылка в поддержку (`t.me/broverse`), подтверждение.
  `cancelLead` пишет в metadata `cancel_reason`, `cancelled_by/at`, `rating_penalty`,
  ставит `declined_by` + `rematch_agreed: true` и `status=new` — заказ сразу возвращается
  на карту (в т.ч. оптимистично в ленте отменившего) и клиенту уходит уведомление.
  После шага «Готово» (ждёт оплаты) отмена заблокирована, доступна только поддержка.
  В админке (вкладка «Заявки») на такой заявке — красный бейдж «Штраф рейтинга»
  с причиной отмены (`metadata.rating_penalty`).

## Карта руководителя (`/chief` → «Карта»)
- Карта на MapLibre + OpenFreeMap через серверный прокси `app/api/map/*`
  (`style|planet|tiles|ne|sprites|fonts|worker`, `lib/map-upstream.ts`): Carto CDN недоступен.
  `maplibre-gl@6.18.0`; в `next.config.ts` → `outputFileTracingIncludes` для воркера
  (`node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs`) и `config/metro/**/*.geojson`.
- Маркеры: заказы + мастера на смене (лента «таблеток» только при `chief`, `OrdersMap chief`).
  Плашка мастера отличается от заказа: скруглённый прямоугольник с иконкой 👤 и ромбовидным
  якорем, `zIndex` выше заказов.
- Связь мастер → заказ: пунктирная линия `order-link` **всегда зелёная** (белая обводка
  `#10B981`, dasharray) — цвет не зависит от статуса; метро-маршруты на карте руководителя
  не рисуются (metro остался только на карте мастера в монолите).
- Тап по пину мастера / пилюле в ленте → `flyTo` + панель `MasterCard`: фото, статус смены,
  ID, время смены, позиция (GPS/центр города), телефон из `master-services` (fallback —
  `metadata.master_phone` из заказов) с кнопками «Позвонить» (`tel:`) и копирования;
  тап по активному заказу в панели → карточка заказа.
- Статусы/тайминг: `lib/order-timing.ts` (`LATE_GRACE_MS = 15 мин`; график из
  `metadata.visit_date/visit_time`; таймзона региона — `REGION_TZ_MIN`/`tzMinutes`, МСК = +3 ч).
  Опоздание — красный текст/таймер в пине, пилюле, карточке и списке мастеров.
  Бейджи: «В работе · опоздание», «К оплате», «Выполнено вовремя» (зелёный),
  «Выполнено с опозданием» (красный), «Открыт спор» (`metadata.feedback.resolved === false`).
- На пине взятого заказа — живой таймер `мм:сс` от `metadata.accepted_at`: текст обновляется
  раз в секунду в существующих DOM-маркерах (без пересоздания, чтобы не закрывались попапы).
- История мастера: `apps/monolith/components/OrderHistory.tsx` — время завершения,
  «Выполнено вовремя» зелёным / «Выполнено с опозданием» красным + величина опоздания.

## Кабинет мастера: сохранение взятого заказа
- Демо-заказы `MOCK_LEADS` отключены в production (`NODE_ENV !== 'production'` только dev):
  фейковый заказ нельзя принять по-настоящему, он исчезал после выхода из мини-аппа.
- `acceptLead` (`apps/monolith/lib/leads-context.tsx`): один атомарный PATCH
  (`status: accepted` + `metadata_patch.master_id/master_name/accepted_at`) с `keepalive: true`,
  снимок заказа пишется в `localStorage` синхронно — `broverse_active_order` и
  `broverse_active_<masterId>`.
- Восстановление при входе: localStorage → сервер (`accepted`/`awaiting_payment` с моим
  `master_id`). Если PATCH не дошёл (`new`/`accepted` без `master_id`) — self-heal PATCH
  при загрузке; если заказ завершён/отклонён или его забрал другой мастер — снимок очищается.
- Тест локально на prod-сборке монолита (Playwright): восстановление, self-heal, отсутствие
  демо-заказов; `npx tsc --noEmit` и `npx next build` без ошибок.

## Стек
Next.js 16.2.4 (App Router), React 19.2.4, TS 5.4, Tailwind 4, Supabase, MapLibre GL 6
(OpenFreeMap через прокси), Socket.io в старых сервисах.

## Проверка
- `npx tsc --noEmit` — без ошибок.
- Страницы: `/`, `/admin`, `/services/{wash,build,frame,move,rent,care,verse}` → 200.
