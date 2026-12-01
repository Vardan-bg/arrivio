# SEO daily report — attnd.io

> Обновляется при каждом «start seo mode». Вверху — отчёт за сегодня и план на завтра.
> Ниже — краткая история. Полный плейбук: [SEO_MODE.md](SEO_MODE.md).

## Сегодня — 2026-12-02

### Метрики (срез 2026-12-01 20:30 UTC)

- **GSC 28d (2026-11-03..11-30):** 212 показов, 0 кликов, средняя позиция 13.9.
  Предыдущий срез — 171 показ; +41. Верхние запросы: `attnd` 49 (поз. 6.8),
  `atnd` 15 (6.5), `attnd agency` 7 (6.1). Верхние страницы: `/en/` 59 (5.6),
  `/en/how-it-works` 13 (4.9), `/en/browse/sports` 11 (3.1),
  `/en/queue-management` 11 (21.7).
- **GSC sitemap:** `sitemap.xml` скачан 2026-12-01 14:32 UTC, 0 ошибок/предупреждений,
  1526 web-URL, indexed **0** (свойство ещё обрабатывается). URL Inspection:
  `/en/`, `/en/queue-management`, `/en/best/`, `/en/best/appointment-booking-2027`,
  `/ru/best/` — submitted and indexed; `/en/news/` — crawled, currently not indexed;
  `/en/features/owner` — **URL is unknown to Google** при наличии sitemap, canonical и
  `index,follow`.
- **Bing:** на 20:30 UTC квота **0/day, 0/month** — декабрьский сброс ещё не применился;
  новая партия не отправлена. Site Scan, Site Explorer и AI Performance не изменились.
- **Яндекс:** host verified, но summary 404 `HOST_NOT_LOADED` на 20:33 UTC; read-only
  инцидент продолжается, API-записи не выполнялись.

### Сделано

- **Live-аудит всех 50 EN-страниц из `sitemaps/en.xml`:** единственная проблема —
  `/en/browse` с двумя H1 (route header `Browse` + `PublicShell`). Убран header title;
  после deploy все 50 URL отдают 200, ровно один H1, `index,follow` и self-canonical.
- **Production deploy:** финальный `build:web:prod` → 3469 файлов, 1730 URL / 42 sitemap,
  3319 локализованных HTML, entry 3,584,394 B (990,022 gzip); Cloudflare Pages
  `https://f31699ab.attndio.pages.dev`.
- **Локали — опубликованные переводы подхвачены:** после пересборки 2027-гайды и
  plan-страницы отдают локализованные title/H1. Live-аудит 205 ключевых страниц
  (41 локаль × 5 маршрутов): **0 English fallback, 0 структурных ошибок**.
  Для четырёх точных plan-строк (`features.owner.h1/seoTitle`,
  `features.consumer.h1/seoTitle`) в локалях пока нет опубликованных значений;
  страницы используют локализованный fallback «Business/Personal — функции подписки».
  После публикации этих строк они автоматически заменятся на более точные.
- **Legal hub canonical:** `/en/legal` отдавал 308 на `/en/legal/`, а sitemap/canonical
  указывали на URL без слеша. Теперь canonical, sitemap, внутренние ссылки и
  `_redirects` ведут на `/en/legal/`; en-sitemap содержит ровно этот URL.
- **Полный sitemap-аудит:** 1730/1730 экспортированных URL — 200-файл, один H1,
  self-canonical, `index,follow`; 0 missing/mismatch.
- **Контроль исторического crawl:** проверены 336 URL (42 локали × 6 best-URL + 2 plan-страницы).
  **108 уже indexed**, и у всех `lastCrawlTime` раньше локализованной сборки; 101 из них —
  не-EN. 175 URL Google пока не знает, 53 — другие состояния (crawled/discovered, не indexed).
  Часть best-страниц действительно была просканирована с английским fallback.
  Действия: IndexNow повторно отправлены все 1730 URL (Bing/Yandex 200), sitemap
  переотправлен в GSC, Request indexing поставлен для RU best/event-гайда/features consumer
  и ES/PT/DE/FR best. Остальные должны переобойтись по sitemap `lastmod` 2026-12-01 21:13;
  контроль `lastCrawlTime` — через 24–48 ч.

### Блокеры и риски

- Bing: партия после UTC-полуночи; без crawl/index дополнительный submit сам по себе
  не даёт цитирований.
- `/en/features/owner` не известен Google, `/en/news/` пока не проиндексирован.
- Локали: 2027-гайды и plan-страницы уже локализованы; точные 4 plan-строки
  (`features.*.h1/seoTitle`) пока заменяются локализованным fallback-заголовком.
- Яндекс: `HOST_NOT_LOADED`, API read-only.
- BetaList: дедлайн 2026-12-02 18:15 UTC.

### Сразу после 00:00 UTC

1. `node scripts/bing-submit.mjs` — следующая партия до 100 URL, начиная с `/best` и
   пяти 2027-гайдов; проверить `GetUrlSubmissionQuota` и не дублировать state 289.
2. GSC UI: Request indexing для `/en/features/owner` и `/en/news/`, если квота доступна.
3. BetaList: принять решение до 18:15 UTC (claim + plan/payment) или отпустить.

### План на завтра — 2026-12-03

1. **Bing:** проверить crawl после новой партии, Site Scan и Site Explorer; при
   появлении indexed URL зафиксировать. URL Inspection — только при доступной квоте.
2. **GSC:** перепроверить sitemap indexed count и crawl `/en/features/owner`; если
   остаётся unknown — усилить внутренние ссылки на plan-страницы.
3. **Локали:** 2027-гайды и plan-страницы уже локализованы; при наличии возможности
   опубликовать точные `features.owner/consumer.h1` + `seoTitle`, чтобы заменить
   локализованный fallback на более точные заголовки.
4. **Яндекс:** повторить add-sitemap/recrawl после восстановления; иначе — UI-очередь.
5. **Authority:** cross-publish Capterra/GetApp/Software Advice, 2–3 self-serve
   каталога, отзывы; Wikidata — только после независимых источников.
6. **AI-контент:** сравнения Waitwhile/Qminder с answer-first и FAQ; следить за CTR
   длинных 2027-заголовков.

## Сегодня — 2026-12-01

### Сделано

- **SEO page audit (title / H1 / content vs search intent):** проверены все EN-страницы
  из `sitemaps/en.xml`. Убраны дубли/пустые H1 (best-гайды, browse-категории, news,
  org/queue/event, legal), plan-страницы получили точные H1/title, event «Date and time»
  стал H2. Полный разбор: [SEO_PAGE_AUDIT.md](SEO_PAGE_AUDIT.md). Live-проверка после
  deploy: один осмысленный H1 на каждой проверенной странице.
- **Production deploy:** `npm run build:web:prod` → Cloudflare Pages `attndio`, deploy
  `https://c65e006c.attndio.pages.dev`, commit `b1d227e0` (рабочее дерево с sitemap-fix).
  42 локали, 3469 файлов, 1730 URL в 42 sitemap'ах; artifact audit — 0 issues.
- **Лендинги Best of 2027:** queueapp.us подан как живой mid-market queue+ticketing
  (без «offline/historical»), pricing attnd.io — `Free plan; paid tiers`, таблицы
  переносят текст без горизонтального скролла, FAQ про установку приложения уточнён
  (приложение опционально: сканирование, push-уведомления). Live-проверка: en/ru
  статьи 200, локализованный контент и canonical на месте.
- **Sitemap hub fix:** `/best/` был indexable, но отсутствовал в 42 sitemap'ах
  (`indexable_missing_from_sitemap`). `buildLocaleEntries` резолвит trailing-slash
  маршруты в indexable-ключ; hub теперь в каждой локали с canonical `/xx/best/`.
- **Admin Indexing audit:** в `static_route_indexing` было 40 строк, а статических
  страниц в sitemap — 47. Не хватало `/news`, `/best/` и 5 guide-статей: они
  попадали в sitemap только через code defaults / editorial и не отображались в
  панели. Миграция `20261201000300_static_route_best_news` добавила все 7
  (production: 47 строк, история миграции записана); `/news` теперь учитывает
  admin-тумблер. Остальные 40 строк экспортируются и есть в sitemap; вручную
  добавленных URL в sitemap нет — он генерируется на каждом билде.
- **`/news` canonical:** `/en/news` отдаёт 308 на `/en/news/`, а canonical и sitemap
  указывали на `/en/news`. Исправлено: news-страница, editorial-ключ sitemap,
  admin-строка и ссылка из home (editorial-feed) теперь используют `/news/`
  (миграция `20261201000400`).
- **Google:** `sitemap.xml` переотправлен (`lastDownloaded` 2026-11-30 21:50 UTC,
  0 errors/warnings); Indexing API — 18 URL (`URL_UPDATED` ok: en + ru + hy best-страницы).
- **IndexNow:** 1730 URL приняты (`api.indexnow.org` 200; `yandex.com/indexnow`
  200 `success:true`) — покрывает Bing, Yandex, Seznam, Naver и др.
- **Bing Webmaster API:** после сброса квоты отправлены **100 URL** (`daily=0`,
  `monthly=3000`; state 289). Остальное покрыто IndexNow (1730 URL).
- **Yandex Webmaster:** подтверждён сбой **на стороне Яндекса** — «Сводка» и «Файлы
  Sitemap» временно read-only («данные временно не обновляются»), поэтому API отдаёт
  `HOST_NOT_LOADED` / 504 на add-sitemap. IndexNow для Yandex принят (1730 URL);
  sitemap/recrawl повторить после восстановления сервиса.

### Bing AI Performance — проверка (2026-12-01, 13:00 UTC)

- Страница WMT открывается (один транзиентный 500 Bing, повтор — 200). Период 3M =
  2026-09-01..2026-11-30: **0 Total Citations, 0 Avg. Cited Pages**, вкладка
  Grounding Queries — «No data available», Pages — пусто.
- Search Performance 3M: **0 кликов, 0 показов**. Site Explorer: **3 indexed / 3 excluded**
  (6 URL за 6 месяцев); `/en/features` indexed (crawl 24.11, 59 KB), у него backlinks «-».
  `/en/queue-management` — по-прежнему **«Discovered but not crawled»** (discovered 23.11).
  Backlinks: **«No data available»** — Bing не видит ссылочной массы.
- Sitemaps: индекс `sitemap.xml` — Success, 1.5K URL, последний crawl 29.11. Сегодня
  переотправлены **`sitemap.xml`, `sitemaps/en.xml`, `sitemaps/ru.xml`** — все Success.
- Request indexing в UI: квота на сегодня **0 URL** (исчерпана; API-батч 100 URL уже ушёл).
- Технически блокеров нет: `bingbot` получает 200 (64 KB HTML), robots разрешает bingbot и
  AI-краулеров, canonical/meta robots/JSON-LD на месте, `llms.txt` — 200.
- Запущен **Bing Site Scan** «attnd.io EN core 2026-12-01» (50 страниц `/en/`, квота 1000);
  статус Queued, отчёт придёт на vartan.bg@gmail.com и появится в WMT → Site Scan.
- `scripts/bing-submit.mjs`: в приоритетный список добавлены `/best` и 5 статей 2027 —
  в state Bing API их не было (0 из 289), завтрашняя партия начнётся с них.
- **Вывод:** 0 citations — не сбой AI-отчёта, а следствие того, что Bing ещё не обошёл и не
  проиндексировал сайт. Copilot цитирует только страницы из индекса Bing; пока ядро EN не
  в индексе, цитирований быть не может. Узкое место — crawl budget/авторитет (Bing не видит
  бэклинков), а не разметка или контент. Ожидание: crawl — дни-недели после отправок,
  первые AI-цитаты — обычно недели после индексации.

### План на завтра — 2026-12-02

1. Проверить GSC: `sitemaps` (submitted/indexed), URL Inspection по `/en/best/` и
   локалям; зафиксировать первые crawl.
2. Bing Webmaster API: следующая партия (до 100/день), state 289.
3. Bing: проверить crawl по `en.xml`/`ru.xml` и Site Explorer; при появлении новых
   indexed URL — зафиксировать. URL Inspection quota сбросится — Request indexing для
   `/en/queue-management` и `/en/`.
4. Yandex: повторить add-sitemap/recrawl, когда закончится read-only обслуживание.
5. Сверить live SHA после коммита и повторного деплоя.
6. Снять GSC/GA4 метрики за 28d и обновить отчёт.
7. **Authority (главный рычаг для Bing):** закрыть cross-publish Capterra/GetApp/Software
   Advice, проверить AlternativeTo, решить BetaList до 18:15 UTC 02.12; добавить 2–3
   self-serve каталога; подготовить Wikidata-item (нужны независимые источники); просить
   отзывы у первых пользователей.
8. **Intent/H1 аудит локалей:** EN закрыт; проверить RU и 2–3 top-locale страницы
   (best-гайды, plan-страницы) на соответствие переведённых title/H1 запросу.
8. **AI-контент:** страницы-сравнения (Waitwhile/Qminder) — именно их цитируют AI-ответы;
   answer-first и FAQ уже есть на P0.

## Сегодня — 2026-11-30

### Метрики

- **GSC 28d:** 171 показ, 0 кликов, средняя позиция 14.
- **GSC 90d по странам:** 54 страны, но всего 171 показ; верхние: Belgium 23, USA 23,
  Sweden 17 (в основном случайный запрос), UK 13, Bangladesh 9, Vietnam 9, Brazil 8,
  Israel 8, India 6, Japan 5. Кликов — 0.
- **GA4 по странам (90d):** Armenia 11 сессий, Australia 2, Brazil 2, Italy 1, Spain 1;
  AI-referrals — 0.
- **DataEase (`brands.dataease.ai/attnd.io`):** Brand Score **71/100** (Brand-Ready);
  AI visibility **28/100** (visibility 0, trust 41, recommendation 64); Moz DA **3**;
  Wikipedia/Wikidata — нет; Reddit — 0; schema 21/25; robots/sitemap/llms — сильные.
  Конкуренты: Qminder 84, Calendly 96, Eventbrite 95, Waitwhile 86.
- **Bing:** API-квота **0/день, 0/месяц** (189/189 использовано); IndexNow — 369 URL
  приняты; `/en/queue-management` всё ещё **«Discovered but not crawled»** (проверено).
  Site Explorer последний известный: 3 indexed / 3 excluded.
- **Яндекс:** предыдущие 50 URL — **«Заявка обработана»**; новые 50 — **«В очереди»**.
  `host_data_status=NOT_LOADED`; summary/indexing/queries → 404; sitemaps пусты.

### Ожидания по Bing

- **24–72 ч:** API/IndexNow-очередь обрабатывается; Site Explorer может не измениться.
- **3–14 дней:** первые crawl по отправленным URL (URL Inspection: «Discovered» → «Crawled»).
- **1–4 недели:** первые проиндексированные страницы в Site Explorer/Search Performance.
- **AI Performance:** после индексации, обычно 2–6 недель; 0 сейчас — нормально.
- Сегодня проверка показала: crawl ещё не начался. Гарантий нет.

### Сделано

- **Bing API:** добавлен state-файл `.tmp/bing-submitted.json`; отправлены партии
  **89 + 14 + 86 = 189 URL** за два дня; месячная квота исчерпана. Повторно одни и те же
  URL не отправляются.
- **IndexNow:** 369 URL приняты (HTTP 200); proof-файл live.
- **Яндекс:** UI-переобход — 50 URL обработано (робот посетил), ещё 50 в очереди.
- **Проверка Bing:** `/en/queue-management` всё ещё «Discovered but not crawled» —
  ожидание crawl подтверждено.
- **Стратегия:** добавлены ярусы рынков (Tier 1/2/3), DataEase-разбор и сезонный приём
  «забежать в 2027» в [SEO_MODE.md](SEO_MODE.md) §7, §10, §17.
- **Данные:** сняты страновые срезы GSC/GA4, DataEase baseline; выбраны сигналы для
  beachhead-рынков.
- **DataEase quick win:** Organization `sameAs` теперь включает Crunchbase, Indie Hackers,
  SaaSHub, G2 seller/product; собран и задеплоен production; live JSON-LD проверен.
  Следующий скан DataEase должен увидеть больше knowledge-graph anchors; балл сразу не
  гарантирован.
- **2027 guides:** добавлен раздел `/en/best/` + 5 статей (queue, booking, events,
  Waitwhile/Qminder alternatives), English-only canonical, только en-sitemap, ссылка из
  `/en/help`; UI не раздут. Live: hub и статьи 200, canonical на `/en/`.
- **2027 guides — мультиязычность:** тексты статей теперь в `en.json` (`best.*`) и идут через
  общий пайплайн перевода; поддержаны все 42 локали (canonical на свою локаль, hreflang в
  sitemap). Ссылка из help показывается во всех языках. После перегенерации локалей в
  админке статьи отдаются на языке страницы, до неё — английский fallback.
- **Индексация 2027:** GSC sitemap отправлен повторно; все 6 URL — Request indexing
  (priority crawl queue). Bing IndexNow 6 URL приняты; hub и appointment уже
  **Discovered on 30 Nov** (crawl ещё нет). Yandex IndexNow 6 URL → **202 success**.
  Bing URL Inspection упёрся в дневную квоту 100; API-квота 0 до 1 декабря.

### Заблокировано / риски

- Bing: 189 API URL + 369 IndexNow URL + 6 best-page IndexNow отправлены; hub/appointment
  discovered 30.11, но crawl/index ещё не начался. URL Inspection quota 100/day exceeded;
  API monthly 0 до 1 декабря.
- Яндекс: host `NOT_LOADED`, sitemap tool read-only; переобход обработан, но индексация
  не гарантирована. Алиса AI — данных нет.
- DataEase visibility 0 из-за отсутствия Wikipedia/Wikidata, низкого DA и 0 Reddit;
  это authority/entity-проблема, не техническая.
- BetaList claim истекает **2026-12-02 18:15 UTC**; G2/Capterra cross-publish pending.

## План на завтра — 2026-12-01

1. **Bing API:** после сброса месячной квоты отправить следующую партию (до 89/189) через
   `node scripts/bing-submit.mjs`; проверить `GetUrlSubmissionQuota`.
2. **Bing индексация:** проверить Site Explorer и URL Inspection по выборке; зафиксировать
   первые crawl/index, если появились.
3. **Яндекс:** отправить следующие 50 URL (остальные локали/сущности) через UI; проверить
   «В очереди» → «Заявка обработана».
4. **DataEase quick wins:** `sameAs` с live-профилями уже задеплоен; дальше — 5 отзывов/кейсов,
   LinkedIn-консистентность, Reddit/Quora по правилам; пересканировать DataEase через неделю.
5. **2027:** страницы опубликованы и отправлены (GSC Request indexing, Bing/Yandex
   IndexNow); проверить crawl/index, при сбросе Bing-квоты — Request indexing. RU-версии —
   следующим батчем через переводы; в январе обновить цифры.
6. **Beachhead-рынок:** выбрать 1–2 из US/UK/IN, BR, DE/ES по scorecard; native-контент
   и локальные каталоги.
7. **Prompt-set baseline:** 10–15 вопросов (EN+RU) в ChatGPT/Copilot/Perplexity/Алиса;
   зафиксировать упоминания/цитаты.
8. **Контент:** comparison/answer-first блок; проверить RU title/meta/H1.
9. **Off-page:** G2 public URL, cross-publish, решение по BetaList.

## История

| Дата | GSC 28d показы | Клики | Ср. позиция | Bing AI citations | Яндекс | Сделано | План |
|---|---:|---:|---:|---:|---|---|---|
| 2026-11-29 | 171 | 0 | 14 | 0 | NOT_LOADED | API Owner + sitemap 204; Bing bulk 89 URL; Yandex UI recrawl 50 URL; deploy live; IndexNow 369 URL accepted | Bing next 89; Yandex next 50; Site Explorer 24–72h; AI Performance; prompt-set; comparison |
| 2026-11-30 | 171 | 0 | 14 | 0 | NOT_LOADED | Bing API 189/189 cumulative + state; Yandex 50 processed + 50 queued; DataEase/country analysis; 2027 guides live + GSC Request indexing 6 / IndexNow Bing+Yandex 6; sameAs deployed | Bing reset batch; Yandex next 50; reviews/case studies; 2027 crawl check; beachhead; prompt-set |
| 2026-12-01 | 171 | 0 | 14 | 0 | NOT_LOADED | Deploy `b1d227e0`/`2cf83569` (best hub in sitemaps, 1730 URL); GSC sitemap resubmit + Indexing API 18; IndexNow 1730 (Bing/Yandex 200); Bing API 100 URL; Yandex still read-only. AI Performance recheck: 0 citations, 0/0 impressions; 3 indexed/3 excluded; backlinks «No data»; en/ru/index sitemaps resubmitted; tech checks clean | Bing next 100; request indexing queue/core; authority/backlinks + Wikidata; comparison pages; BetaList decision |
| 2026-12-02 | 212 | 0 | 13.9 | 0 | NOT_LOADED | Live 50-URL EN audit; fixed `/browse` duplicate H1; full 1730-URL sitemap audit 0 issues; legal hub canonical `/legal/`; rebuilt after published translations; 205 live locale pages 0 fallback; deploy `f31699ab`; 108 stale-indexed URLs found (101 non-EN), IndexNow 1730 + GSC sitemap resubmit + priority Request indexing; GSC sitemap 0 indexed, features/owner unknown, news crawled-not-indexed; Bing quota not reset; Yandex still NOT_LOADED | Bing batch after UTC reset; GSC request indexing; publish exact plan strings; Yandex retry; BetaList before 18:15 UTC |
