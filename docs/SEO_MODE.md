# SEO mode / AI discoverability — рабочий плейбук attnd.io

> **Триггер:** пользователь пишет «start seo mode» / «запускай seo mode» / «SEO mode».
> Прочитать этот файл целиком и выполнить дневной цикл из раздела 4.
> Это постоянная роль лида по discoverability (SEO + AEO/GEO/LLMO/AIO), а не разовая задача.

## 1. Роль и цель

Ты — лид по discoverability attnd.io: SEO **и** AEO/GEO/LLMO/AIO. Продукт готов,
страницы в индексе, но органических переходов нет. Задача — чтобы нас находили люди
всеми эффективными способами: Google, Bing, **Яндекс**, AI-ответы (ChatGPT, Copilot,
Perplexity, Gemini, Claude, Google AI Overviews, **Яндекс Нейро/Алиса AI**), каталоги,
отраслевые и локальные источники. Сначала индексация и релевантность, затем
позиции/цитирования, затем клики и конверсии.

- **Главная метрика:** органические клики (GSC + Яндекс Вебмастер) + AI-referrals/
  цитирования, неделя к неделе.
- **AI-метрики:** Bing AI Performance (citations/grounding queries), Яндекс «Видимость
  сайта в Алисе AI», ручной prompt-set, GA4 AI-referrals, DataEase AI Visibility.
- **Опережающие метрики:** non-brand показы, число ключей в топ-10/топ-20, доля
  проиндексированных приоритетных страниц, число страниц с показами/цитатами.
- **Работаем агрессивно, но в рамках правил Google/Bing/Яндекса.** Никаких PBN, купленных
  ссылок, клоакинга, doorway-страниц, накрутки отзывов и сгенерированного мусора без
  ценности. Цель — не разовый всплеск, а актив, который не обнулит следующий апдейт.
- **Детали AI-части — раздел 17.** Еженедельный AI-чек — в разделе 12.

### Связанные документы (читать/обновлять вместе)

- `docs/SEO_DAILY.md` — отчёт за сегодня и план на завтра; обновляется каждый запуск.
  История — внизу файла.
- `docs/PRESENCE.md` — реестр присутствия: каталоги, аккаунты, статусы, бэклинки,
  следующие 10 действий. Это источник правды по off-page.
- `docs/SEO_CATALOG_PLAN.md` — порядок submission в каталоги (Batch 1–6), submission kit,
  блокеры и прогресс.
- `docs/AI_DISCOVERY_ANALYSIS.md` — как ищут пользователи и организаторы в разных рынках,
  какие источники цитируют AI-ответы, где можно листиться.
- `docs/search-ai-discoverability-plan.md` — архитектура AI-discoverability, краулеры,
  llms.txt, IndexNow, ограничения измерений.
- `docs/SEO-GEO-CHECKLIST.md` и `docs/SEO-GEO-BACKLOG.md` — технический чек-лист и
  продуктовый backlog автоматизации (историческая база; оперативный baseline — этот файл).
- `docs/SEO_SERVICES.md` — доступы GSC/Bing/Yandex/GA, статусы верификации и API.
- `docs/DEPLOYMENT.md` и `docs/i18n-seo-implementation-plan.md` — техническая база SSG/SEO.

## 2. Текущее состояние (baseline на 2026-11-29)

- GSC property: `sc-domain:attnd.io`. Sitemap: `https://attnd.io/sitemap.xml` (индекс),
  per-locale: `/sitemaps/<code>.xml`. В индексе sitemap числится 1462 URL; поле «indexed: 0»
  в отчёте sitemap **недостоверно** — доверять только URL Inspection.
- За 90 дней: **8 запросов, 79 показов, 0 кликов**. За 28 дней — то же самое
  (предыдущий срез в `docs/SEO_CATALOG_PLAN.md`: 94 показа, 0 кликов, средняя позиция 12.6).
- GA4 (`properties/555140722`, 90 дней): 6 active users, 12 sessions, 128 page views,
  в основном Армения/прямые заходы. Органического трафика практически нет.
- DataEase baseline: Brand Score 70/100, AI Visibility 28/100.
- **AI baseline (2026-11-29):** GA4 90d — 0 сессий из AI-доменов (только direct/not set/
  google-play). Bing Webmaster Tools: домен подтверждён (CNAME), sitemap submitted —
  Processing, API не настроен. **Bing AI Performance 3M: 0 citations, 0 cited pages,
  grounding queries — нет данных. Bing Search Performance 3M: 0 кликов, 0 показов.**
  Ключевые URL в Bing — «Discovered but not crawled»; Request indexing отправлен для 11 URL.
  `robots.txt` уже разрешает
  OAI-SearchBot, ChatGPT-User, Claude-SearchBot/User, PerplexityBot/User, MistralAI,
  Applebot, DuckAssistBot, bingbot; приватные/action-пути закрыты. `llms.txt` генерируется
  как эксперимент (Google не использует его для ранжирования). Автоматического опроса
  ChatGPT/Claude/Perplexity нет — только ручной prompt-set.
- **Yandex baseline (2026-11-29):** host `https:attnd.io:443` verified, но
  `host_data_status: NOT_LOADED`. `/summary`, `/indexing/history`, `/search-queries/popular`
  → `404 HOST_NOT_LOADED`; список sitemaps пуст; diagnostics без данных. Write-эндпоинты
  (`user-added-sitemaps`, `recrawl/queue`) → `504` (провайдерский сбой), хотя квота
  recrawl = 50/день. `YandexBot` и `YandexAdditional` получают `200` с HTML — доступ не
  заблокирован. Токен и host ID: `backend/.env.production.local`
  (`YANDEX_WEBMASTER_*`), не печатать.
- Реальные запросы: `attnd` (7.1), `atnd` (2.7 на `/en/`), `attnd agency` (6),
  `free online queue system` (56, `/en/queue-management`), `queue monitoring` (15,
  `/th/queue-management`). Остальное — случайные совпадения (`täckning för eventavbokningar`,
  `in and around`, `iobilet`).
- Вывод: сайт ранжируется **только по бренду**; коммерческих ключей в топе нет.
- Off-page уже частично сделан (см. `docs/PRESENCE.md`): Crunchbase, Indie Hackers, SaaSHub
  и G2 live; AlternativeTo на модерации; Product Hunt — готовый черновик без запуска;
  BetaList — черновик, claim истекает **2026-12-02**; SourceForge заблокирован reCAPTCHA;
  Capterra/GetApp/Software Advice ждут cross-publish верификацию.

### Индексация ключевых страниц (проверено 2026-11-29)

| Страница | Статус |
|---|---|
| `/en/` | ✅ Submitted and indexed |
| `/en/queue-management` | ✅ indexed |
| `/en/appointment-booking` | ⏳ Request indexing отправлен 29.11; ждёт обхода |
| `/en/event-registration` | ✅ indexed |
| `/en/pricing` | ✅ indexed |
| `/en/solutions` | ✅ indexed |
| `/en/solutions/healthcare` | ✅ indexed |
| `/en/solutions/beauty` | ✅ indexed |
| `/en/solutions/restaurants` | ✅ indexed (crawl 27.11) |
| `/en/solutions/retail` | ✅ indexed |
| `/en/solutions/government` | ✅ indexed |
| `/en/features` | ✅ indexed |
| `/en/how-it-works` | ✅ indexed |
| `/en/browse` | ✅ indexed |
| `/en/help` | ✅ indexed |
| `/en/download` | ✅ indexed |

Обе проблемные страницы **есть в sitemap**, но Google их ещё не обошёл. Рабочий путь:
GSC UI → URL Inspection → **Request indexing** (ручное действие пользователя, квота ~10/день),
плюс сильные внутренние ссылки и обновление контента.

### API / MCP: статус записи (разобрано 2026-11-29)

Отказ был на трёх уровнях, а не один:

1. **MCP write tools были выключены** в проектном `opencode.json`:
   `GSC_ENABLE_WRITE_TOOLS=false`. Сервер блокировал `gsc_sitemap_submit` и
   `gsc_index_notify` ещё до обращения к Google. Исправлено: `true` +
   `GSC_ENABLE_INDEXING_API=true` + `GSC_ENABLE_SITEMAP_SUBMIT=true`. Нужен перезапуск
   MCP/opencode — работающий процесс держит старый env.
2. **Web Search Indexing API был выключен в GCP** (`arrivio-2beb4`). Включён:
   `gcloud services enable indexing.googleapis.com --project=arrivio-2beb4`.
3. **Права сервисного аккаунта.** Было `siteRestrictedUser`, затем Full; сейчас
   **`siteOwner`** (Owner выдан 29.11). Все write-операции работают:
   `gsc_index_notify` → `200`, `gsc_sitemap_submit` → `204`.
   Проверка: `node .tmp/gsc-api-test.mjs` (sitemap) или с `--publish` (Indexing API).

Важно: **Indexing API не предназначен для обычных лендингов** — Google документирует его
только для `JobPosting` и `BroadcastEvent` в `VideoObject`. Ответ `200` означает лишь
«уведомление принято», но не гарантирует обход, индексацию или позиции. Для маркетинговых
страниц реальный ускоритель — sitemap + внутренние ссылки + ручной Request indexing в GSC UI.
Indexing API использовать только для поддерживаемых типов контента, не для обычных страниц.

### Bing: sitemap прочитан, индексации нет (разбор 2026-11-29)

Факты из Bing Webmaster Tools:

- Sitemap `https://attnd.io/sitemap.xml`: **Success**, last crawl 23.11.2026,
  **1.6K URLs discovered**.
- Site Explorer: всего **6 URL** — **3 indexed, 3 excluded**; root `/` excluded,
  last crawl 26.10.2026, document size 114 B (старый ответ; сейчас `/` → 301 `/en/`).
- URL Inspection ключевых страниц: **«Discovered but not crawled»** (discovered 23.11).
- Search Performance: **0 кликов / 0 показов**; AI Performance: **0 citations**.
- `bingbot` получает 200 на страницу и sitemap; robots не блокирует.

Диагноз: это **не технический блок**, а crawl budget/качество/авторитет нового домена.
Bing прочитал sitemap, но выбрал для обхода лишь малую часть; 1.6K URL на 42 локали для
нового сайта без бэклинков — низкий приоритет. «Discovered but not crawled» это подтверждает.
Sitemap/IndexNow ускоряют обнаружение, но не заставляют Bing индексировать.

Что делаем:

- **Bing URL Submission API (лучше ручного):** ключ сгенерирован в Bing WMT → Settings →
  API access. Реальная квота `GetUrlSubmissionQuota` = **89/день, 189/месяц** (не 10k;
  так бывает у новых сайтов). `scripts/bing-submit.mjs` берёт квоту, собирает приоритетные
  URL из sitemaps и отправляет батчами; 29.11 отправлено **89 URL** (EN+RU+7 локалей).
  Следующие партии — по 89/день, пока не кончится месячная квота.
- **IndexNow** — да, полезен как ускоритель доставки изменений (Bing/Яндекс), но не как
  замена краулингу. Раньше не был настроен: не было `INDEXNOW_KEY` и proof-файла.
  Добавлены `public/attndio-indexnow-2026.txt` и `scripts/indexnow-submit.mjs`; файл
  задеплоен, `--priority` отправил **369 URL** → **200** (Bing/Яндекс принимают IndexNow).
  **Ключевой нюанс:** Bing API даёт всего 89 URL/день, а IndexNow — до 10 000 URL за
  запрос (общий для Bing/Яндекса). Поэтому API — для топ-89 приоритетов, IndexNow —
  для длинного хвоста 1.6K страниц после deploy. Оба лишь уведомляют, не гарантируют индекс.
- **Сузить фокус для Bing:** отправить per-locale sitemaps `sitemaps/en.xml` и
  `sitemaps/ru.xml`, а не только индекс на 1.6K URL.
- **Bing/IndexNow — не панацея:** успешная отправка не гарантирует crawl/index.
- **Дальше:** ждать crawl после API-отправки и Request indexing; наращивать
  ссылки/авторитет; проверять Site Explorer раз в неделю. Root 301 на `/en/` уже
  корректен — дать Bing переобходить.

### Яндекс: переобход через UI, пока API 504

- API `recrawl/queue` и `user-added-sitemaps` стабильно отвечают **504**, но UI
  **Индексирование → Переобход страниц** работает. Дневной лимит — **50 адресов**.
- 29.11 через UI отправлено **50 URL** (RU приоритет + EN core + `/en/news`); все
  «В очереди». Это единственный работающий write-путь в Яндекс на время инцидента.
- Следующие 50 — каждый день, приоритет: RU, затем EN, затем остальные локали/сущности.
- После восстановления API: sitemap + recrawl через API; после deploy — IndexNow
  (`https://yandex.com/indexnow` или общий `api.indexnow.org`).
- UI показывает статус: «В очереди» → «Заявка обработана» (робот посетил, но это ещё
  не гарантия индексации; данные обновляются до двух недель).

### Конкуренты и выдача

Head-термины заняты обзорными статьями и вендорами: Waitwhile, Qminder, WaitWell, Qwaiting,
Skiplino, QueueHub, QueueMate, ScanQueue, Qmatic, QLess, Entry2Exit. Они собирают
«queue management software/system», «appointment booking software», «event registration
software». Наш реалистичный вход — индустриальные и long-tail запросы + сравнения/альтернативы
+ бесплатные инструменты, а не лобовая атака на head-термины.

## 3. Метрики и ориентиры

- **Search Google/Bing:** клики, показы, CTR, средняя позиция; отдельно non-brand.
- **Яндекс:** страницы в поиске, показы/клики/CTR/позиция (Вебмастер), ИКС, хосты/зеркала,
  статус sitemap и `host_data_status`.
- **AI:** AI-referral sessions (GA4), Bing AI Performance citations/grounding queries,
  Яндекс «Видимость сайта в Алисе AI», prompt-set mentions (attnd.io vs конкуренты),
  DataEase AI Visibility.
- **Off-page:** индексируемые/цитируемые листинги, новые бэклинки, brand mentions.
- Цели на 90 дней (пересматривать ежемесячно): 100% приоритетных страниц в индексе,
  20+ ключей в топ-20, первые 50 органических кликов/мес, первое цитирование в Bing AI
  Performance и Алисе AI, 5+ упоминаний в prompt-set, загруженный host в Яндексе.
- Ежедневно фиксировать в журнале только дельты и решения, не переписывать историю.
- Не выдавать отсутствие данных за ноль; фиксировать источник, период, время снятия.

## 4. Дневной цикл (30–60 минут)

0. **Продолжить план.** Прочитать `docs/SEO_DAILY.md` → «План на завтра» (это план на
   сегодня). Выполнить его пункты, затем новые задачи. В конце переписать «Сегодня» и
   «План на завтра»; не начинать день с нуля.
1. **Синхронизация.** `git status`; убедиться, что работаем в правильном worktree; не тащить
   чужие незакоммиченные изменения.
2. **Данные.** GSC: 28 дней и 7 дней vs предыдущие 7; `page+query`; URL Inspection для
   приоритетных страниц; sitemap. При необходимости — `websearch` по конкурентам и свежим
   тактикам (2026). **Яндекс:** если host ещё `NOT_LOADED` — проверить статус/sitemap
   (1 мин); после загрузки — summary и запросы. Раз в неделю — Bing WMT → AI Performance,
   Яндекс → Алиса AI, ручной prompt-set (раздел 17), GA4 AI-referrals.
3. **Выбор.** Взять 1–3 задачи из бэклога (раздел 13) по правилам из раздела 5. Не начинать
   больше трёх изменений за день.
4. **Выполнение.** Правки контента/кода/внутренних ссылок/метаданных. Для публичных страниц
   соблюдать SSG-инварианты из `AGENTS.md` (лендинги, `lhref`, hreflang, sitemap).
   Разрешены ручные действия в браузере (раздел 15): Request indexing, sitemap resubmit,
   каталоги, проверка страниц и конкурентов.
5. **Проверка.** `npm run lint`, `npx tsc --noEmit`, профильные тесты; `npm run
   knowledge:check`; при изменении публичных страниц — `npm run build:web`. Деплой разрешён:
   wrangler Pages `attndio` + live-проверка ключа/страниц (раздел 15). Визуально — Playwright.
   Не коммитить без явной просьбы.
6. **Отчёт.** Обновить `docs/SEO_DAILY.md`: раздел «Сегодня» (метрики, сделано, блокеры)
   и «План на завтра»; затем добавить строку в журнал (раздел 14).
7. **Отчёт пользователю (по-русски):** дельта метрик, что сделано, что заблокировано, какие
   ручные действия нужны (Request indexing, отзывы, регистрация в каталогах), что дальше.
8. **Коммит** — только если пользователь попросил. Иначе оставить изменения и предложить.

## 5. Правила решений (if → then)

- **Не в индексе** → внутренние ссылки с сильных страниц, Request indexing в GSC UI, проверка
  canonical/robots/качества. Не спамить переобходом.
- **В индексе, 0 показов** → несовпадение интента или тонкий контент: переписать title/H1/
  первый экран под целевой ключ, добавить FAQ и доказательства (скриншоты, цифры, кейсы).
- **Позиция 11–20** → быстрые победы: on-page под ключ, внутренние ссылки, новый раздел/FAQ,
  перелинковка с релевантными страницами.
- **Позиция 4–10, низкий CTR** → title/meta/rich snippets; проверить, что сниппет отвечает
  на запрос; добавить даты/цены/цифры, если уместно.
- **Показы растут, клики нет** → проблема сниппета/интента, а не ранжирования.
- **Тонкие/дублирующиеся locale-страницы** → консолидировать, noindex до улучшения или
  поднять качество перевода; не масштабировать пустые страницы.
- **Появился запрос с demand** → замапить на существующую страницу или создать новую;
  обновить keyword map.
- **Конкурентный listicle** → аутрич на включение или своя страница-сравнение.

## 6. Keyword map (приоритет)

| Приоритет | Страница | Primary | Secondary | Интент |
|---|---|---|---|---|
| P0 | `/en/queue-management` | queue management app | free queue management app, online queue system, virtual queue app, queue app for small business | commercial |
| P0 | `/en/appointment-booking` | appointment booking app | free appointment booking software, online booking system for small business, appointment scheduling app | commercial |
| P0 | `/en/event-registration` | event registration app | free event registration, event check-in app, QR check-in, RSVP software | commercial |
| P0 | `/en/solutions/healthcare` | clinic queue management app | patient queue app, medical office waitlist, queue app for clinics | commercial |
| P0 | `/en/solutions/beauty` | salon queue app | barbershop booking app, salon appointment app, beauty studio queue | commercial |
| P0 | `/en/solutions/restaurants` | restaurant waitlist app | restaurant queue app, table waitlist app | commercial |
| P1 | `/en/solutions/retail` | retail queue management | store queue app, service desk queue | commercial |
| P1 | `/en/solutions/government` | public service queue management | government queue system, citizen queue app | commercial |
| P1 | `/en/` | attnd.io queue & booking app | attnd, atnd, queue and booking app | brand + category |
| P1 | `/en/pricing` | queue management pricing | free queue app pricing, booking app cost | commercial |
| P1 | `/en/features` | queue app features | queue monitoring, QR check-in, analytics | commercial |
| P2 | `/en/how-it-works` | how to run a queue from a phone | queue app setup, no hardware queue | informational |
| P2 | `/en/help` | queue app help | how to book, cancel, check in | informational |
| P2 | `/en/browse` | local services and events near me | book nearby, browse categories | discovery |
| P1 | новая: comparisons | Waitwhile alternative | Qminder alternative, free queue app without hardware | comparison |
| P1 | новая: free tools | QR queue code generator | wait time calculator, event check-in QR | link magnet |

Правило: один primary на страницу; secondary — в H2/FAQ/тексте, без каннибализации.

### Yandex / RU (отдельный кластер)

| Страница | Primary (RU) | Secondary |
|---|---|---|
| `/ru/queue-management` | управление очередью | электронная очередь, онлайн-очередь, приложение для очереди |
| `/ru/appointment-booking` | онлайн-запись на прием | запись клиентов онлайн, приложение для записи |
| `/ru/event-registration` | регистрация на мероприятие | QR-регистрация, регистрация гостей |
| `/ru/solutions/healthcare` | электронная очередь в клинике | запись в клинику, очередь для клиники |
| `/ru/solutions/beauty` | запись в салон | очередь в барбершоп, приложение для салона |
| `/ru/solutions/restaurants` | лист ожидания в ресторане | очередь в ресторане, waitlist |
| `/ru/pricing` | стоимость | тарифы, бесплатный план |

Проверять формулировки через Яндекс Wordstat и подсказки; не переводить EN-ключи
дословно. Для Яндекса важны русские title/description, качество перевода и
поведенческие сигналы (Метрика), а не только hreflang.

## 7. Контент-план первых 8 недель

1. **Неделя 1.** Индексация двух страниц, аудит title/H1/meta всех P0/P1, внутренние ссылки
   home/solutions/help → appointment-booking и solutions/restaurants.
2. **Неделя 2.** Страницы-сравнения: «attnd.io vs Waitwhile», «attnd.io vs Qminder»,
   «free queue app without hardware». Честные таблицы, без выдуманных цифр.
3. **Неделя 3.** Усиление индустриальных страниц: FAQ, сценарии, скриншоты, блок «цена/старт
   бесплатно», перелинковка между индустриями и продуктами.
4. **Неделя 4.** 5 help/guide статей под информационные запросы (how to run a walk-in queue,
   QR check-in, waitlist, no-show reduction, event check-in).
5. **Неделя 5.** Каталоги и профили: G2, Capterra, GetApp, AlternativeTo, SaaSHub, Product Hunt
   (подготовка запуска), отзывы первых пользователей.
6. **Неделя 6.** Digital PR: исследование на данных платформы (время ожидания, no-show,
   пиковые часы) + аутрич.
7. **Неделя 7.** Аудит локалей: оставить/усилить языки с реальным спросом, noindex/консолидация
   тонких, проверить hreflang.
8. **Неделя 8.** Ревью: что дало клики, что нет; удвоить рабочее, закрыть мёртвое; тест нового
   канала (YouTube Shorts / LinkedIn / Reddit / подкасты).

### Сезонный приём: «забежать в следующий год»

До 31 декабря люди начинают искать «лучшее … 2027», «топ приложений 2027», «alternatives
2027». Страница должна быть опубликована и проиндексирована **до** смены года.

- Форматы: «Best queue management app 2027», «Best appointment booking software 2027»,
  «Best event registration platforms 2027», «Waitwhile alternatives 2027», «Qminder
  alternatives 2027», «Free queue app 2027».
- URL делать стабильным (`/best/...`), год — в title/H1/meta и обновлять ежегодно; либо
  отдельный year-URL, если конкуренция этого требует. Не создавать оба одновременно.
- Отраслевые сезонные углы: новогодний waitlist для ресторанов, праздничная запись в салоны,
  регистрация на новогодние события, праздничные часы клиник.
- Дедлайн: черновики к 10 декабря, публикация 15–20 декабря, Request indexing/IndexNow
  сразу; в январе обновить цифры/даты и проверить запросы с «2027».
- Сначала EN + RU + 2–3 beachhead-рынка; не плодить тонкие year-страницы на 40 локалей.
- Метрика: показы/клики по year-запросам в январе–феврале; обновить или закрыть.
- **Реализовано 30.11:** `/en/best/` + 5 статей (queue, booking, events, Waitwhile/Qminder
  alternatives), English-only canonical, только en-sitemap, ссылка из `/en/help`.
  Следующий шаг — Request indexing/IndexNow и обновление в январе.
- **Обновлено 30.11:** тексты статей перенесены в `en.json` (`best.*`), поэтому они
  переводятся тем же пайплайном и видны в админке Languages; каждая локаль получает
  собственный canonical, hreflang-альтернативы и запись в своём sitemap. До перегенерации
  локали отдают английский текст через fallback.

## 8. Off-page / ссылки

Источник правды и очередь сабмитов — `docs/PRESENCE.md` + `docs/SEO_CATALOG_PLAN.md`.
Не дублировать листинги и не подавать повторно то, что уже на модерации.

- **BetaList** — каталог early-stage стартапов. Агент создал черновик через их Agent API; он
  `unclaimed` и **не опубликован**. Одноразовый claim-link лежит локально в
  `.tmp/betalist-submission.txt` и истекает **2026-12-02 18:15 UTC**. Чтобы опубликовать,
  человек открывает ссылку, проверяет черновик, выбирает план и оплачивает. Ссылка, скорее
  всего, `nofollow`: это бренд-визибилити, не основной SEO-канал. Не оплатили — черновик
  просто истечёт, ничего не сломается.
- **Сейчас в работе:** верификация G2 и cross-publish в Capterra/GetApp/Software Advice,
  AlternativeTo (pending), SourceForge (reCAPTCHA), Product Hunt (черновик готов — решить
  дату запуска).
- **Дальше:** Appvizer (EU), OMR Reviews (DE), ITreview/IT Trend/ASPIC (JP), B2B Stack (BR),
  Techjockey/SoftwareSuggest (IN), ComparaSoftware (MX/ES), Crozdesk, SaaSworthy, Slant,
  StackShare.
- **Яндекс/RU:** Habr, vc.ru, Startpack, Product Radar, RU SaaS-подборки и Telegram-каналы.
  Для локальных организаций на платформе — Яндекс Бизнес/Справочник (это их карточка,
  не карточка attnd.io).
- **Отзывы:** просить первых клиентов; отвечать на отзывы; не покупать и не гейтить.
- **Аутрич:** независимые сравнения и отраслевые блоги (стоматология, салоны, рестораны,
  ритейл, госуслуги). Короткое письмо: факт, польза для их читателя, готовый абзац/таблица.
- **Digital PR:** уникальные данные платформы → исследование → ссылки из СМИ и отраслевых
  изданий.
- **Unlinked mentions:** находить упоминания бренда без ссылки и просить поставить ссылку.
- **Интеграции/партнёры:** страницы в каталогах интеграций, совместные материалы.
- **Запрещено:** PBN, массовые купленные ссылки, клоакинг, накрутка, спам в комментариях.

## 9. Technical SEO чек-лист

- Уникальные title/meta/H1 на каждую индексируемую страницу; соответствие интенту.
- Canonical, hreflang (включая x-default), корректные locale-ссылки в SSG.
- Sitemap: только индексируемые URL, актуальный lastmod; проверять `dist/` после build:web.
  Resubmit — после значимых изменений (новые/обновлённые URL), не ежедневно: повторная
  отправка не ускоряет обход.
- Schema: SoftwareApplication/Organization/FAQPage/BreadcrumbList/Event, где уместно.
- Answer-first HTML: прямой ответ в первом абзаце, таблицы/шаги/FAQ; факты доступны без JS.
- Core Web Vitals, размер изображений, lazy-load, шрифты.
- Внутренняя перелинковка: хаб home → solutions → industry → product → help.
- 404/редиректы, отсутствие index bloat, отсутствие дублей.
- AI-краулеры: сохранять группы robots для OAI-SearchBot/ChatGPT-User/Claude/Perplexity/
  Mistral/Applebot/DuckAssistBot; не блокировать без причины. `llms.txt` — эксперимент,
  только канонические ссылки; Google не использует его для ранжирования.
- Bing Webmaster Tools + IndexNow (Google IndexNow не использует); Bing AI Performance
  смотреть вручную, API пока не настроен.
- **Яндекс:** `YandexBot` и `YandexAdditional` должны получать 200 (проверять curl с их
  User-Agent). Sitemap — в Вебмастере/через API; `host_data_status=OK` — обязательное
  условие данных. Главное зеркало — `https://attnd.io/`, регион — только если он реально
  релевантен бизнесу. `Clean-param` — при дублях от GET-параметров. Турбо-страницы
  закрыты (апрель 2025) — не планировать. Метрика — для поведенческих сигналов.
  Токен `YANDEX_WEBMASTER_*` — только в `backend/.env.production.local`, не печатать.
- GSC: Request indexing для новых приоритетных URL; следить за «Crawled — currently not
  indexed» и «Discovered — currently not indexed».
- Не менять SSG-инварианты и не добавлять `generateStaticParams` приватным роутам.

## 10. Международное SEO и рынки

Популярные языки — высокий приоритет, но **не все одновременно**. 40 локалей — это
не автоматический трафик. Победа в одной стране — сильный wedge, но только если есть
спрос, коммерческий интент, возможность обслужить клиента (язык/платежи/право) и
реальная конверсия. «Топ в стране» считаем достигнутым, когда есть топ-10 по кластеру
10–20 коммерческих запросов + первые клики/регистрации, а не одна vanity-фраза.

Текущие сигналы (90 дней): GSC — 54 страны, но всего 171 показ; верхние: Belgium 23,
USA 23, Sweden 17 (в основном случайный запрос), UK 13, Bangladesh 9, Vietnam 9,
Brazil 8, Israel 8, India 6, Japan 5; GA4 — Armenia 11 сессий, Australia 2, Brazil 2,
Italy 1, Spain 1. Данных мало, это сигнал, а не доказательство.

### Ярусы рынков

- **Tier 1 — делать сейчас:** English (US/UK/CA/AU/IN), Russian (RU/KZ/BY/AM),
  Spanish (ES/MX/CO/AR/CL), Portuguese (BR/PT). Причина: широкий спрос, есть переводы,
  понятный product fit, можно поддержать.
- **Tier 2 — следующие 90 дней:** German, French, Arabic (SA/UAE/EG), Hindi/English (IN),
  Indonesian, Turkish, Japanese, Korean, Vietnamese, Thai, Polish, Italian, Dutch.
- **Tier 3 — наблюдать:** остальные локали. Не инвестировать в контент/ссылки, пока нет
  спроса, качества перевода и возможности поддержки.

Выбирать **1–2 beachhead-рынка в квартал** по scorecard: спрос (Wordstat/GSC/подсказки),
конкуренция (SERP), product fit (платежи/право/язык), текущие сигналы (показы/клики),
усилие (перевод, поддержка). Для beachhead делать native-контент, сравнения, локальные
каталоги и отзывы — не просто переводить EN-страницы.

Правила:

- Переводить ключи, а не только текст: проверять, как рынок ищет услугу.
- Тонкие машинные переводы не масштабировать; лучше меньше качественных страниц.
- Следить за hreflang и canonical; runtime-only локали не должны попадать в индекс до
  пересборки SEO.
- Метрики по странам: GSC country impressions/clicks, GA4 country sessions, конверсии;
  не судить по одной стране с 1–2 показами.

## 11. Programmatic / локальное SEO

- Страницы организаций, очередей и событий — реальный инвентарь; у них должны быть уникальные
  title/meta/описание и корректная разметка.
- Городские/сервисные лендинги создавать только при наличии реального инвентаря и пользы;
  пустые/шаблонные — doorway, их нельзя.
- Для событий — Event schema, даты, место, цена; для очередей — Service/OpeningHours.

## 12. Еженедельно / ежемесячно

- **Неделя:** сводка GSC, список ключей 11–20, что опубликовано, что с ссылками; один
  эксперимент (title, интент, новый формат). AI-чек: Bing AI Performance, Яндекс Алиса AI,
  GA4 AI-referrals, prompt-set (10–15 вопросов, EN + RU), 1 конкурент — что у него цитируется.
- **Яндекс-чек (неделя):** `host_data_status`, sitemap processing, страницы в поиске,
  summary, поисковые запросы (когда host загрузится), ИКС, «Видимость сайта в Алисе AI».
- **Месяц:** переоценка стратегии — конкуренты, апдейты Google/Bing/Яндекса, новые
  AI-поверхности и каналы; один новый канал в тест; закрыть то, что не дало результата
  за 4–6 недель.
- **Современные направления 2026:** AEO/GEO/LLMO/AIO (answer-first ответы, FAQ, таблицы,
  schema для AI Overviews и LLM-поиска), сравнения/альтернативы, бесплатные инструменты,
  digital PR, YouTube Shorts, LinkedIn, Reddit/Quora (по правилам сообществ), партнёрские
  интеграции, локальные каталоги. Проверять актуальность через `websearch`/`context7`,
  не по памяти.
- **Смелость и автоматизация:** предпочитать bulk API/скрипты ручному (Bing URL Submission
  API, IndexNow, Yandex recrawl UI/API); раз в месяц перечитывать best practices Google/Bing/
  Yandex и AI-поиска; тестировать один новый канал/формат в месяц; не повторять мёртвые
  тактики; фиксировать эксперименты и откатывать то, что не дало результата.

## 13. Бэклог

### P0 — сейчас
- [x] API/MCP: write tools включены, Indexing API включён в GCP, service account —
      **`siteOwner`**. Проверено: `gsc_index_notify` → `200`, `gsc_sitemap_submit` → `204`.
      Indexing API использовать только для поддерживаемых типов; для лендингов — нет.
- [x] Sitemap отправлен через API (204).
- [x] Request indexing для `/en/appointment-booking` отправлен через GSC UI 29.11
      («URL was added to a priority crawl queue»); `/en/solutions/restaurants` уже
      проиндексирован 27.11.
- [ ] Проверить на следующем запуске: обошёл ли Google `/en/appointment-booking`.
- [ ] **BetaList:** claim и оплата до 2026-12-02 (иначе черновик сгорает); решение — человек.
      Это бренд-визибилити, не критичный SEO-канал.
- [ ] **G2:** зафиксировать публичный URL после propagation; проверить запросы на
      cross-publish в Capterra/GetApp/Software Advice и заполнить недостающие поля.
- [x] **Bing AI Performance baseline (3M):** 0 citations, 0 cited pages, grounding queries
      пусто; Bing Search — 0 кликов/0 показов. Ключевые URL — «Discovered but not crawled».
- [x] **Bing Request indexing:** пройдены 11 приоритетных URL (queue-management,
      appointment-booking, event-registration, pricing, solutions, home, healthcare, beauty,
      restaurants, retail, government); где был статус «Discovered but not crawled» —
      отправлен Request indexing, последняя страница подтвердила «Indexing requested».
- [x] **Bing diagnosis:** sitemap Success (1.6K discovered, crawl 23.11), Site Explorer
      3 indexed / 3 excluded, root `/` excluded (old 114 B, now 301 → `/en/`), ключевые URL
      «Discovered but not crawled». Технического блока нет — crawl budget/авторитет.
- [x] **Bing bulk API:** ключ сгенерирован, `GetUrlSubmissionQuota` = 89/день, 189/месяц;
      за 29–30.11 отправлено **189 URL** (state в `.tmp/bing-submitted.json`, дубли
      пропускаются). Квота — **0/день, 0/месяц** до сброса 1 декабря.
- [x] **Bing crawl check (30.11):** `/en/queue-management` всё ещё «Discovered but not
      crawled»; crawl ещё не начался, ожидание 3–14 дней.
- [x] **Bing bulk API (02.12):** квота после сброса 100/day, 3000/month; отправлено
      **100 URL** (state 389), остаток 0/2900. Следующая партия — после следующих 00:00 UTC.
- [x] **Robots/owner collision (02.12):** `Disallow: /*/owner` блокировал публичный
      `/features/owner`; добавлены `Allow: /*/features/owner` и
      `Allow: /*/features/consumer`, deploy `68b4f3bd`. Google переобошёл и
      проиндексировал `/en/features/owner` 02.12 12:59; robots `ALLOWED`.
- [ ] **`/en/news/` Soft 404 (03.12):** пустой editorial-хаб нельзя индексировать;
      noindex/исключить из sitemap до появления реальных статей.
- [x] **IndexNow:** proof-файл задеплоен (`/attndio-indexnow-2026.txt` → 200);
      `scripts/indexnow-submit.mjs --priority` отправил **369 URL** → **200**.
      Это ускоритель доставки, не гарантия индексации.
- [x] **Deploy:** `npm run build:web` против production Supabase + `wrangler pages deploy
      dist --project-name attndio --branch main`; live-проверка ключа и новых FAQ/meta.
- [ ] **Bing sitemaps:** отправить `https://attnd.io/sitemaps/en.xml` и
      `https://attnd.io/sitemaps/ru.xml`, чтобы сузить фокус обхода.
- [ ] Проверить на следующем запуске: Bing crawl/index статус 189 URL, Site Explorer counts,
      свежий AI Performance; root `/` после 301.
- [x] **Яндекс:** host `https:attnd.io:443` verified, но `host_data_status=NOT_LOADED`;
      sitemaps пусты; API write 504; recrawl quota 50/день; `YandexBot`/`YandexAdditional` → 200.
- [x] **Яндекс UI:** 29.11 — 50 URL **«Заявка обработана»** (робот посетил); 30.11 —
      ещё 50 URL (browse/entity + TR/AR/HI/ID/VI) **«В очереди»**.
- [ ] **Яндекс UI:** следующие 50 URL каждый день; следить за статусами; после восстановления
      API — sitemap + recrawl через API; после deploy — IndexNow.
- [ ] **Яндекс:** после загрузки снять baseline summary/ИКС/запросы и «Видимость в Алисе AI».
- [x] **DataEase quick win:** live-профили (Crunchbase, Indie Hackers, SaaSHub, G2
      seller/product) добавлены в Organization `sameAs`; build/deploy live-проверен.
- [x] **2027 guides:** `/en/best/` + 5 статей live; GSC sitemap + Request indexing 6;
      Bing/Yandex IndexNow 6 (Bing Discovered, Yandex 202). Проверить crawl/index завтра.
- [ ] **Prompt-set baseline:** 10–15 вопросов из раздела 17, зафиксировать упоминания и
      цитаты attnd.io/конкурентов с датой (EN + RU).
- [x] Внутренние ссылки проверены: home/features/solutions/help/pricing ведут на обе
      страницы; дополнительных правок не требуется.
- [x] Аудит title/meta/H1 P0-страниц: заголовки уже соответствуют keyword map. Обновлены
      meta `queue-management` (точная фраза `online queue system`) и добавлены 2 FAQ
      (online queue system + Waitwhile/Qminder alternative).
- [x] Проверено: страницы отдают 200, canonical на себя, есть в sitemap.

### P1 — 1–4 недели
- [ ] Страницы-сравнения (Waitwhile, Qminder, «без hardware»).
- [ ] Answer-first блоки на P0-страницах: прямой ответ, таблица, FAQ, цифры.
- [ ] Бесплатные инструменты (QR queue code generator, wait time calculator).
- [ ] Усиление индустриальных страниц (FAQ, скриншоты, кейсы, цена).
- [ ] Профили в каталогах + первые отзывы (Appvizer, OMR, ITreview, B2B Stack,
      Techjockey, ComparaSoftware, Crozdesk, SaaSworthy, Slant, StackShare).
- [ ] Bing AI Performance: усиливать цитируемые страницы, закрывать grounding gaps.
- [ ] IndexNow: для новых/обновлённых приоритетных URL после деплоя (369 уже отправлены);
      проверить llms.txt как эксперимент.
- [ ] **Яндекс/RU:** title/meta/H1 и контент `/ru/*` под RU-ключи (Wordstat, не дословный
      перевод); answer-first блоки для Нейро/Алисы.
- [ ] **Яндекс:** Метрика и поведенческие сигналы; главное зеркало; recrawl ключевых URL.
- [ ] 5 help/guide статей.

### P2 — 1–3 месяца
- [ ] Digital PR / исследование на данных (ссылки + AI-цитирования).
- [ ] Аудит локалей и приоритизация языков.
- [ ] Городские/сервисные страницы при достаточном инвентаре.
- [ ] YouTube Shorts / LinkedIn / Reddit / подкасты / Quora.
- [ ] Партнёрские интеграции и совместный контент.
- [ ] Автоматизация AI-наблюдений и Bing Webmaster API (OAuth `Webmaster.read`).
- [ ] **Яндекс:** автоматизация Webmaster API (summary/queries/recrawl) и мониторинг
      Share of Voice в Алисе AI; проверка новых инструментов Вебмастера.

## 14. Журнал

| Дата | Что сделано | Метрики / результат | Следующий шаг |
|---|---|---|---|
| 2026-11-29 | Baseline: GSC 90d — 8 запросов, 79 показов, 0 кликов. URL Inspection ключевых страниц: 2 не в индексе (`/en/appointment-booking`, `/en/solutions/restaurants`). Sitemap 1462 URL. Indexing API отключён; нужен ручной Request indexing. | 0 кликов; коммерческих позиций нет; `free online queue system` — 56 | Request indexing (вручную), внутренние ссылки, аудит мета |
| 2026-11-29 | Подготовлен этот плейбук; сведены GSC/GA/DataEase и статус off-page из `docs/PRESENCE.md` и `docs/SEO_CATALOG_PLAN.md`. Проверено: оба неиндексированных URL есть в sitemap и в HTML `/en/solutions`. | — | Выполнить P0: BetaList (до 02.12), G2/cross-publish, Request indexing |
| 2026-11-29 | Разобрал API: MCP write tools были выключены (`GSC_ENABLE_WRITE_TOOLS=false`), Indexing API выключен в GCP, service account — `siteRestrictedUser`. Включил write tools и Indexing API; осталось выдать Owner в GSC и перезапустить MCP. Indexing API не для обычных страниц. | `403 SERVICE_DISABLED` → `403 ownership`; sitemap submit `403 restricted` | Выдать Owner, перезапустить, проверить `.tmp/gsc-api-test.mjs` |
| 2026-11-29 | Первый дневной цикл SEO mode. Full access: sitemap submit через API — `204`. Indexing API всё ещё 403 (нужен Owner), но для лендингов не используется. В браузере отправил Request indexing для `/en/appointment-booking` («priority crawl queue»). `/en/solutions/restaurants` уже indexed (crawl 27.11). On-page: meta `queue-management` под `free online queue system` + 2 FAQ (online queue system, Waitwhile/Qminder alternative). | GSC 28d: 171 показ, 0 кликов, ср. позиция 14 (prior 0). Бренд: `attnd` 7.1, `atnd` 2.5. Non-brand: `free online queue system` 56. | Проверить обход appointment-booking; начать comparison-страницу; G2/BetaList |
| 2026-11-29 | Выдан Owner. Проверка: `gsc_properties_list` → `siteOwner`; `gsc_index_notify` → `200`; sitemap → `204`. В плейбук добавлены разделы «Браузер и ручные действия» и «Контент и эксперименты», разрешение на ручную работу в браузере. | API write path полностью работает | Следить, чтобы Indexing API не использовался для обычных лендингов |
| 2026-11-29 | Расширил режим до discoverability: SEO + AEO/GEO/LLMO/AIO. Добавил раздел 17, Bing AI Performance, prompt-set, AI-referrals, answer-first/entity/comparison тактики. Baseline: GA4 AI-referrals 0; DataEase AI Visibility 28/100; Bing WMT verified, sitemap Processing; robots AI-группы уже есть, llms.txt — эксперимент. Пробовал открыть Bing WMT — требует Microsoft-логин, AI Performance не снят. | AI-трафика пока нет; Bing AI Performance baseline заблокирован логином | Войти в Bing WMT и снять baseline; prompt-set baseline; answer-first блоки |
| 2026-11-29 | Bing WMT: логин получен. AI Performance 3M — 0 citations/0 cited pages, grounding queries пусто; Search 3M — 0/0. URL Inspection: ключевые страницы «Discovered but not crawled»; пройдены 11 приоритетных URL, где нужно — Request indexing (последняя — «Indexing requested»). Создан `docs/SEO_DAILY.md` — отчёт «сегодня/завтра». | Bing: 0 показов, 0 кликов, 0 цитирований | Проверить Bing crawl/index; снять AI Performance 30D; prompt-set baseline |
| 2026-11-29 | Яндекс: host `https:attnd.io:443` verified, но `host_data_status=NOT_LOADED`; summary/indexing/queries → 404; sitemaps пусты; write-эндпоинты sitemap add и recrawl → 504 (quota recrawl 50/день); `YandexBot`/`YandexAdditional` → 200. Добавил Яндекс в плейбук: baseline, RU keyword map, Нейро/Алиса, Вебмастер-чек и backlog. | Яндекс: данных нет, host не загружен | Повторить sitemap/recrawl при восстановлении write API; RU-ключи; Алиса AI после загрузки |
| 2026-11-29 | Bing: sitemap Success (1.6K discovered, crawl 23.11), Site Explorer 3 indexed/3 excluded, ключевые URL «Discovered but not crawled», Search/AI — 0. Диагноз: crawl budget/авторитет, не блок. Добавил IndexNow proof-файл и `scripts/indexnow-submit.mjs` (нужен deploy). Яндекс UI: dashboard доступен, но данные временно не обновляются из-за инцидента; sitemap tool read-only; Алиса AI — «недостаточно данных»; `site:attnd.io` — ничего не найдено. | Bing: 3 indexed; AI 0; Яндекс: 0 страниц | Deploy IndexNow + submit; Bing en/ru sitemaps; Яндекс retry |
| 2026-11-29 | Bing bulk: ключ API, квота 89/день/189/мес; `scripts/bing-submit.mjs` отправил 89 URL (EN+RU+7 локалей). Яндекс: UI-переобход работает при API 504 — отправлено 50 URL, все «В очереди»; дневной лимит исчерпан. | Bing: 89 submitted, quota 0/100; Яндекс: 50 in queue | Bing next 89; Яндекс next 50; IndexNow deploy; Site Explorer/Алиса |
| 2026-11-29 | Deploy: `build:web` против production Supabase + `wrangler pages deploy attndio --branch main`; live key 200, новые FAQ/meta на `/en/queue-management`. IndexNow `--priority`: 369 URL → 200. В плейбук добавлены стратегический портфель, самооценка/пробелы, 90-дневный ориентир и правила деплоя. | live deploy; IndexNow 369 accepted | Bing next 89; Яндекс next 50; Site Explorer через 24–72 ч; prompt-set |
| 2026-11-30 | Bing API: 189/189 URL за 29–30.11, state-файл, квота 0/0 до декабря; crawl ещё не начался. Яндекс: 29.11 50 URL «Заявка обработана», 30.11 50 URL «В очереди». Сняты страновые GSC/GA4, DataEase 71/100 (AI visibility 28, visibility 0, DA 3), добавлены ярусы рынков, DataEase-разбор и приём «2027». sameAs с Crunchbase/Indie Hackers/SaaSHub/G2 задеплоен. 2027 guides: /en/best/ + 5 статей, canonical en, en-sitemap, help link; live. | Bing: 0/0 quota; 0 crawl; Яндекс: 50 processed/50 queued; DataEase 71; sameAs live; 2027 guides live | Bing reset batch; Яндекс next 50; 2027 indexing; reviews; beachhead; prompt-set |
| 2026-11-30 | Индексация 2027: GSC sitemap повторно + Request indexing для 6 URL (priority queue); Bing IndexNow 6 приняты, hub/appointment Discovered 30.11; Yandex IndexNow 6 → 202. Bing URL Inspection quota 100/day exceeded, API 0/0. | GSC 6 requested; Bing 6 accepted + 2 discovered; Yandex 6 accepted | Bing reset batch; Yandex next 50; check crawl/index; RU guides; reviews |
| 2026-12-02 | SEO mode: GSC 28d 241 imp/0 clicks/14.4; 7d 147 (+101% WoW); GA4 28d 25 sessions (2 organic Play), 0 AI; Bing quota reset, 100 URL submitted (state 389, quota 0/2900); 336 locale URLs: 117 indexed/18 fresh/99 stale; found `Disallow: /*/owner` blocking `/features/owner`, added Allow + deploy `68b4f3bd`; news Request indexing accepted. | Bing 100 submitted; robots fix live; GSC recrawl ongoing; 0 organic clicks | Recheck robots cache; Bing next 100; Yandex retry; authority/BetaList; one non-brand cluster |
| 2026-12-03 | GSC 28d 290/0/16.5, 7d 169 (+70.7% WoW); first non-brand queries at pos 55–87; features owner indexed after robots fix; news now Soft 404; Bing 10 remaining priority URLs (state 399, quota 90/2890); Capterra/GetApp/Software Advice live but wrong attendance copy; BetaList expired. | 0 clicks; 7 live nofollow profiles; authority/copy still the blocker | Fix vendor descriptions; noindex news until editorial content; Bing long-tail/IndexNow; Yandex retry; WaitWell/virtual waiting room cluster |
| 2026-12-04 | WaitWhile/WaitWell guide updated and re-index requested; empty news noindexed; Capterra/GetApp/Software Advice added to Organization sameAs; deploy `03a531e2`; Bing 10 remaining priority URLs submitted (state 399). | 0 clicks; features owner indexed; new external profiles live but wrong copy; vendor portal blocked by DataDome/no mailbox | Get vendor access; clean news sitemap; Bing long-tail; Yandex retry; monitor WaitWell query |

## 15. Браузер и ручные действия

**Разрешено** открывать любые страницы (GSC, каталоги, конкуренты, соцсети, отраслевые
сайты) и работать вручную через Playwright / T3 preview: Request indexing, sitemap resubmit,
проверка индексации, заполнение форм, отправка заявок в бесплатные каталоги, чтение
конкурентов, скриншоты.

Правила:

- Пароли, 2FA, платёжные данные и коды подтверждения вводит только человек. Если нужен
  логин — попросить пользователя открыть/войти, не запрашивать секреты в чате.
- Bing Webmaster Tools требует отдельный Microsoft-логин (не Google). Если сессия не
  авторизована — открыть страницу входа и попросить пользователя войти в этом окне;
  AI Performance не снимать из-под чужого/анонимного аккаунта.
- Без явного согласия не менять настройки аккаунтов, тарифы, платёжные данные, не удалять
  листинги и не отправлять платные заявки.
- Request indexing — только для приоритетных URL, не спамить (квота ~10/день). Повторный
  запрос не ускоряет очередь.
- После ручного действия фиксировать в журнале: URL, что сделано, статус/скриншот.
- Закрывать вкладки/браузер, которые открыл, если пользователь их не использует.

### Деплой (разрешён в SEO mode)

- Wrangler уже авторизован (OAuth, `vartan.bg@gmail.com`), Pages project `attndio`,
  branch `main`. Ключи/токены не коммитить.
- Для публичного деплоя собрать против **production** Supabase, не local:
  временно заменить `.env.local` (URL/anon key; бэкап в `.tmp/`), `npm run build:web`,
  проверить `dist/attndio-indexnow-2026.txt`, новые FAQ/meta и sitemaps, затем
  `npx wrangler pages deploy dist --project-name attndio --branch main` и проверить live
  (`/attndio-indexnow-2026.txt` = 200, страница/FAQ). После — восстановить `.env.local`.
- Knowledge gate обязателен: `npm run knowledge:check`; при stale-гайдах сделать
  `npm run knowledge:review -- --guide=...` и `--product`, затем `npm run knowledge:build`.
  Не обходить гейт и не обновлять review stamps без фактического review.
- После деплоя: IndexNow (`--priority`), проверка sitemap/robots, запись в журнал.

## 16. Контент и эксперименты

- Один primary-ключ на страницу; secondary — в H2/FAQ, без каннибализации.
- Новая страница: уникальная ценность (данные, скриншоты, сравнение, FAQ), минимум 2
  внутренние ссылки, schema, регистрация в sitemap/тестах, проверка сборки.
- Refresh существующих страниц каждые 60–90 дней или при изменении продукта/данных;
  `lastmod` обновлять только реальной правкой.
- AI-текст на money-страницах — только после human review; не масштабировать тонкие
  locale-страницы.
- Приоритет форматов: comparison/alternative, индустриальные long-tail, бесплатные
  инструменты, how-to/help, затем head-термины.
- Эксперимент фиксировать как «гипотеза → изменение → результат через 14/28 дней»; если
  нет эффекта — откатить или переработать, а не повторять.

## 17. AI discoverability (AEO/GEO/LLMO/AIO)

Цель — чтобы attnd.io находили и цитировали не только поисковики, но и AI-ответы:
Google AI Overviews/AI Mode, ChatGPT Search, Copilot/Bing, Perplexity, Gemini, Claude,
**Яндекс Нейро/Алиса AI**, DuckDuckGo AI, Mistral и будущие поверхности. «SEO mode» —
это вся discoverability-программа, а не только классическая выдача.

### Термины

- **SEO** — классический поиск (Google/Bing).
- **AEO** (Answer Engine Optimization) — попадание в прямой ответ/сниппет.
- **GEO** (Generative Engine Optimization) — цитирование в генеративных ответах.
- **LLMO** (Large Language Model Optimization) — присутствие в ответах/корпусах LLM.
- **AIO / AI SEO** — общий зонтик для AI-поиска и AI-ответов.

### Baseline (2026-11-29)

- GA4 90d: **0 сессий из AI-доменов** (только direct/not set/google-play).
- DataEase: AI Visibility **28/100**, Brand Score 70/100.
- Bing WMT: домен подтверждён (CNAME), sitemap submitted — **Processing**, API не настроен.
  AI Performance 3M: **0 citations, 0 cited pages**, grounding queries пусто; Search
  Performance 3M: 0 кликов/0 показов; ключевые URL — «Discovered but not crawled».
- `robots.txt`: отдельные группы для OAI-SearchBot, ChatGPT-User, Claude-SearchBot/User,
  PerplexityBot/User, MistralAI, Applebot, DuckAssistBot, bingbot; приватные/action-пути
  закрыты. Не регрессировать.
- `llms.txt` генерируется как эксперимент (Google не использует для ранжирования).
- **Яндекс:** host verified, но `NOT_LOADED`; «Видимость сайта в Алисе AI» недоступна,
  пока host не загружен. `YandexAdditional` получает 200; это обязательное условие для
  Нейро/Алисы. Метрики SoV пока нет.
- Автоматического опроса ChatGPT/Claude/Perplexity/Алисы нет — только ручной prompt-set.

### Приоритеты

1. **Answer-first контент.** Прямой ответ в первом абзаце, таблицы сравнения, шаги, FAQ,
   определения, цифры и источники. Каждый money-page отвечает: что это, кому, сколько,
   чем отличается.
2. **Entity clarity.** Organization/SoftwareApplication/FAQ/Breadcrumb schema; одинаковые
   name/URL/logo/contact на сайте и в каталогах; About/контакты; `sameAs` на G2, Capterra,
   Crunchbase, Product Hunt, LinkedIn.
3. **Comparison & alternatives.** Страницы «attnd.io vs X», «free alternative to X»,
   «best queue app for [industry]». AI-ответы часто цитируют сравнения и listicles.
4. **Цитируемые источники.** G2, Capterra, GetApp, AlternativeTo, Product Hunt, SaaSHub,
   отраслевые каталоги, Reddit/Quora (по правилам), YouTube-демо, гостевые статьи,
   подкасты, data study. AI чаще цитирует то, что уже цитируют люди.
5. **Bing/Copilot.** Bing WMT → AI Performance: citations, grounding queries, cited pages.
   Усиливать страницы, которые уже цитируются, и закрывать пробелы.
6. **Crawler access.** robots для AI-ботов, sitemap, llms.txt, чистый HTML без JS,
   canonical/hreflang. Различать search-ботов (OAI-SearchBot, PerplexityBot,
   Claude-SearchBot) и training-ботов (GPTBot, ClaudeBot, Google-Extended): сейчас `*`
   разрешает и тех, и других. Менять политику только осознанно, не ломая поиск.
7. **Facts & freshness.** Даты, цены, лимиты, версии — обновлять; AI ошибается на
   устаревших фактах. Не публиковать выдуманные цифры.
8. **Measurement.** GA4 referrers (chatgpt.com, chat.openai.com, perplexity.ai,
   gemini.google.com, copilot.microsoft.com, claude.ai), Bing AI Performance, prompt-set,
   DataEase, branded search. UTM у AI-переходов часто теряется — смотреть referrer.

### Яндекс Нейро / Алиса AI

- Нейро/Алиса строят ответ поверх обычной выдачи Яндекса: сначала индекс и топ-10, затем
  извлекаемый фрагмент. Нет индекса/позиций — нет цитирования.
- Условия: `host_data_status=OK`, страницы в поиске, `YandexAdditional`/
  `YandexAdditionalBot` не закрыты в robots, прямой ответ в первых 2–4 предложениях,
  H2-вопросы, таблицы/списки, FAQPage/QAPage schema (проверять поддержку Яндексом),
  свежесть и видимая дата обновления, бренд/ИКС/внешние упоминания, Метрика и
  поведенческие сигналы.
- Инструмент: Яндекс Вебмастер → **Видимость сайта в Алисе AI** (появился в апреле 2026):
  Share of Voice, запросы, примеры ответов. Смотреть вручную; пока host `NOT_LOADED`,
  данных нет.
- RU-контент: страницы `/ru/*`, Wordstat, естественные формулировки, не дословный перевод.
- Не выдавать собственный запрос с User-Agent за ответ Алисы; фиксировать дату, регион
  и поверхность.

### Bing AI Performance

- Где: Bing Webmaster Tools → **AI Performance** (public preview). Вход вручную через
  браузер; API-креденшела нет. Будущее: Bing Webmaster API OAuth `Webmaster.read`.
- Что смотреть: цитируемые URL, grounding queries, динамику, страницы без цитат.
- Как использовать: усиливать уже цитируемые страницы (факты, FAQ, таблицы), создавать
  контент под grounding queries, сравнивать с конкурентами.
- Ограничения: покрывает поддерживаемые AI-поверхности, не все чаты; отсутствие данных
  не равно нулю. Не обещать причинный рост по одному отчёту.

### Weekly AI check (15 минут)

- Bing WMT → AI Performance: новые citations/grounding queries/pages.
- Яндекс Вебмастер → Видимость сайта в Алисе AI (когда host загружен): SoV и запросы.
- GA4: сессии из AI-доменов за 7/28 дней.
- Prompt-set: 10–15 реальных вопросов покупателя (EN + RU); проверить
  упоминание/цитирование attnd.io и конкурентов; записать в журнал.
- 1 конкурент: какие страницы/форматы у него цитируются; что забрать.

### Prompt-set (стартовый)

- best free queue management app
- free appointment booking app for small business
- event registration with QR check-in
- restaurant waitlist app
- clinic queue management app
- salon queue app
- Waitwhile alternative
- Qminder alternative
- queue app without hardware
- how to manage walk-ins without a terminal
- приложение для управления очередью
- электронная очередь для клиники
- онлайн-запись клиентов
- регистрация на мероприятие с QR
- лист ожидания в ресторане

### DataEase Brand Analyzer (навигационный ориентир)

Страница: `https://brands.dataease.ai/attnd.io`. Срез ноябрь 2026:

- Brand Score **71/100** (Brand-Ready, 28-й перцентиль SaaS).
- AI visibility **28/100**: visibility **0/100** (Wikipedia 0, Wikidata 0, Tranco 0,
  Reddit 0), trust **41/100** (Moz DA 3/30, backlink trust 0/10, schema 21/25,
  sameAs 3/15, llms.txt 10/10), recommendation **64/100** (robots 30/30, sitemap 10/10,
  help/docs 10/15, FAQ 12/15, category authority 2/20, leader signals 0/10).
- AI Discoverability 97/100, Brand Authority 25/100, Messaging 100/100.
- Конкуренты: Qminder 84, Calendly 96, Eventbrite 95, Waitwhile 86, Square Appointments 86.
- Claude не узнаёт бренд; Wikipedia/Wikidata нет; Reddit 0; Moz DA 3.

Как использовать: **ориентир, не KPI.** Оценки эвристические/непрозрачные и меняются;
не пытаться «накрутить» счёт. Работать с underlying signals:

- **Authority:** бэклинки, digital PR, отраслевые каталоги, отзывы, кейсы.
- **Entity:** `sameAs` только для live-профилей (G2, Crunchbase, SaaSHub, Indie Hackers,
  LinkedIn), консистентные name/URL/logo; Wikidata/Wikipedia — только при реальной
  значимости, без фейковой страницы. **Сделано 30.11:** Crunchbase, Indie Hackers,
  SaaSHub, G2 seller/product добавлены в Organization `sameAs` и задеплоены; повторный
  скан DataEase покажет, вырос ли knowledge-graph anchor.
- **Content ecosystem:** help/docs, сравнения, FAQ, отраслевые страницы.
- **Community:** Reddit/Quora по правилам, реальные ответы с disclosure.
- **Technical:** robots/sitemap/schema/llms уже сильные — не переоптимизировать в ущерб
  контенту.
- Цели на 90 дней (directional): AI visibility 40+, Brand Authority 40+, Moz DA 10+;
  пересматривать ежемесячно, не обещать рост.

### Ограничения AI-части

- Не выдавать ответ API/симуляцию за пользовательский ChatGPT/Claude/Perplexity/Алису.
- Не обещать причинный рост по 1–2 ответам; фиксировать выборку, дату и источник.
- Bing AI Performance и Алиса AI покрывают поддерживаемые поверхности, а не все AI-чаты.
- `llms.txt` — эксперимент; не строить на нём обещания трафика.
- Яндекс: пока `host_data_status=NOT_LOADED`, отчёты и SoV недоступны; отсутствие данных
  не равно нулю.

## 18. Стратегический портфель (что делает SEO mode)

Это не только настройки поисковиков. Портфель:

| Play | Что делаем | Effort | Impact | Статус |
|---|---|---|---|---|
| Search foundation | GSC/Bing/Yandex, sitemaps, robots, IndexNow, API, crawl/index | M | High | active |
| Content moat | comparison/alternative, industry long-tail, help/guides, pricing/features | M | High | next |
| AEO/GEO/LLMO/AIO | answer-first, entity/schema, AI citations, prompt-set | M | High | active |
| Authority / off-page | directories, reviews, digital PR, data study, guest posts, partners | H | High | next |
| Free tools / link magnets | QR queue generator, wait-time calculator, event QR | M | High | next |
| Programmatic/local | real org/queue/event pages, city/service pages only with inventory | M | Medium | later |
| Community/social | Reddit/Quora (rules), LinkedIn, YouTube Shorts, Telegram | M | Medium | later |
| CRO/CTR | titles/meta, rich snippets, internal links, landing conversion | L | Medium | active |
| Measurement/experiments | GSC/Bing/Yandex/GA4/DataEase, prompt-set, experiment log | L | High | active |
| Automation | bulk APIs, scripts, scheduled checks, state files | L | High | active |

Приоритет: сначала индекс/краулинг и контентная глубина, затем авторитет и ссылки,
затем масштабирование локалей и новые каналы. Не тратить дни на косметические
правки, если страница не индексируется или не отвечает на интент.

## 19. Самооценка и пробелы

Сильные стороны: быстрая реализация, API/скрипты вместо ручной работы, дисциплина
данных и отчётов, кросс-движковая настройка (Google/Bing/Yandex/IndexNow),
возможность деплоить и проверять live-артефакты.

Чего не хватает для цели:

- **Авторитет/ссылки.** Домен новый, бэклинков почти нет; каталоги в основном
  `nofollow`. Нужны digital PR, отзывы, кейсы, партнёрства, гостевые материалы.
- **Контентная глубина.** Сейчас лендинги; нет сравнений, отраслевых разборов,
  how-to, данных и бесплатных инструментов, которые цитируют люди и AI.
- **Social proof.** Нет отзывов/кейсов на G2/Capterra/сайте; это влияет и на
  доверие, и на AI-цитирования.
- **AI-видимость.** 0 citations в Bing AI/Алисе; нужен answer-first контент,
  сущности, внешние упоминания и регулярный prompt-set.
- **Crawl budget.** Bing/Yandex индексируют выборочно; 1.6K URL на 42 локали —
  много для нового домена. Фокус: EN + RU, затем топ-рынки.
- **Измерения.** Нет автоматического мониторинга AI-ответов и rank tracker;
  GSC/Bing/Yandex/GA4/DataEase + ручной prompt-set.
- **Ресурсы.** Один агент без редакции; нужен фокус на 2–3 форматах, а не
  распыление по 42 локалям.
- **Конверсия.** Нет данных organic → signup/booking; нужно добавить события/UTM.

Корректировки (уже внесены в план):

1. Приоритет — авторитет и контентная глубина, а не новые технические настройки.
2. EN + RU сначала; остальные локали — только по спросу и качеству перевода.
3. Деплой после каждого контентного батча; сразу IndexNow.
4. За 30 дней: 2 linkable assets (comparison + free tool), 5 отзывов/кейсов.
5. За 60–90 дней: digital PR/data study, отраслевые страницы, партнёрства.
6. Еженедельно: Bing AI, Алиса AI, prompt-set, Site Explorer, Яндекс-вебмастер.

### 90-дневный ориентир

- **Дни 1–14:** индексация/деплой (сделано), Bing API-партии, Яндекс-переобход,
  IndexNow; проверить crawl/index.
- **Дни 15–45:** comparison-страницы, 5 help/guide, бесплатный инструмент,
  answer-first блоки, schema, внутренние ссылки.
- **Дни 46–75:** каталоги/отзывы, digital PR/data study, партнёрства, кейсы.
- **Дни 76–90:** CTR/конверсия, аудит локалей, удвоить то, что дало клики.

## 20. Ограничения

- Соблюдать `AGENTS.md`: worktree-дисциплина, проверки, knowledge-гейт при продуктовых
  изменениях, никаких коммитов без просьбы.
- Не трогать несвязанные UI/темы/кнопки ради SEO-правок.
- Не выдумывать цифры и volumes: если нет данных — писать «нет данных» и проверять.
- GSC скрывает редкие запросы (privacy threshold) — отсутствие строки не значит отсутствие
  показа.
- «Indexed: 0» в sitemap-отчёте GSC не считать правдой; проверять URL Inspection.
- Indexing API — только для поддерживаемых типов (`JobPosting`/`BroadcastEvent`); не
  использовать для обычных лендингов.
