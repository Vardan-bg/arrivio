# SEO daily report — attnd.io

> Обновляется при каждом «start seo mode». Вверху — отчёт за сегодня и план на завтра.
> Ниже — краткая история. Полный плейбук: [SEO_MODE.md](SEO_MODE.md).

## Сегодня — 2026-12-03 20:57 UTC (04.12 +04)

### Где мы сейчас / привлечение

- **GSC 28d (05.11–02.12):** **290 показов, 0 кликов, средняя позиция 16.5**.
  7d: **169 показов против 99 (+70.7%)**, 0 кликов, позиция 18.8.
  Показы растут, но кликов всё ещё нет.
- **Появились первые non-brand сигналы:** `waitwell alternative` (2, поз. 55),
  `virtual waiting room software for events` (2, 85), `best queue management software` (1, 71),
  `best waitlist app for events` (1, 86), `event waitlist software` (1, 87),
  `qless alternative` (1, 58), `scanqueue alternative` (1, 77), `queuing app` (1, 10).
  Бренд всё ещё главный: `attnd` 24, `atnd` 8, `attnd agency` 3.
- **Страницы:** `/en/` 35 (5.5), `/da/queue-management` 9 (6.0), `/en/best/` 7 (74.7),
  `/en/download` 7, `/en/queue-management` 5 (7.6, улучшился с 20.9),
  `/en/best/queue-management-2027` 4 (81), `/en/best/waitwhile-alternatives-2027` 2 (23.5).
- **GA4:** 7d 13 сессий (Direct 8, Unassigned 3, Organic 2 — Google Play);
  28d 27 сессий (direct 14, not set 11, google-play/organic 2). **AI-referrals: 0.**
- **Индексация:** `/en/features/owner` после robots-фикса **проиндексирован**
  (crawl 02.12 12:59, `robotsTxtState=ALLOWED`), `/en/features/consumer` indexed.
  `/en/news/` — **Soft 404** (пустой editorial-хаб), нужно noindex/убрать из sitemap
  до появления статей. 117/336 localized key URLs indexed; 18 fresh, 99 stale.
- **Bing:** квота 100/day, 2900/month; отправлены последние 10 priority URL
  (state 399), остаток 90/2890. Priority-список исчерпан; дальше — long-tail или IndexNow.
- **Off-page:** **Capterra, GetApp и Software Advice теперь live** (nofollow), но все три
  описывают attnd.io как attendance/workforce tracking, а не queues/bookings/events.
  Это надо исправить в vendor-портале. AlternativeTo pending; BetaList claim истёк
  02.12; Product Hunt — черновик; SourceForge — reCAPTCHA.

### Сделано в этом запуске

- **Robots/features owner:** после деплоя `68b4f3bd` Google переобошёл
  `/en/features/owner` и проиндексировал; robots `ALLOWED`. Баг `/*/owner` закрыт.
- **Bing:** отправлены оставшиеся 10 priority URL (state 399); всего 399, остаток
  90/2890. Следующая партия — long-tail или после расширения скрипта.
- **GSC/GA4:** снят свежий срез; 7d impressions +70.7%, кликов 0.
- **Off-page:** получен доступ к G2 seller portal; **Capterra и Software Advice
  исправлены и проверены live** — теперь queues/bookings/events, не attendance.
  GetApp long/short description, benefits и tagline сохранены в портале; публичная
  проверка упёрлась в Cloudflare. Во все три листинга добавлены по 2 скриншота
  (главная + событие). Заполненность: Capterra 4/5, GetApp 5/6, Software Advice 2/3;
  осталось только видео. BetaList expired; `sameAs` уже содержит все три профиля.
- **WaitWell-кластер:** в `waitwhile-alternatives-2027` добавлены WaitWell в title/H1,
  отдельный H2 «WaitWell alternative: when it makes sense» и FAQ «What is a good WaitWell
  alternative?». Request indexing принят; live-страница обновлена.
- **News/sitemap:** пустой `/en/news/` остаётся `noindex,follow`; хаб убран из всех
  sitemap-файлов. Причина была не только в глобальном editorial-счётчике: `static:/news/`
  с `is_indexable=true` обходил проверку ленты. Теперь news-хаб добавляется только при
  upcoming published article и не добавляется пустым/прошлым фидом. Добавлены regression
  tests; sitemap 1730 → **1688 URL** (42 локали × хаб).
- **Production deploy:** `bd2daa5e`; live проверены news/noindex, отсутствие `/news/`
  в `en.xml`, WaitWell-guide и features owner. Sitemap повторно отправлен в GSC,
  `lastDownloaded` 16:50 UTC, 0 warnings/errors; счётчик ещё показывает старые 1724
  до переобхода дочерних sitemap.

### Блокеры и риски

- **GetApp** — copy исправлена в G2 seller portal (long/short, benefits, tagline),
  но публичная страница сейчас отдаёт Cloudflare 403/redirect loop; перепроверить.
  Capterra и Software Advice уже подтверждены live с правильным copy.
- **`/en/news/`** — корректно `noindex` и больше не в sitemap, пока нет upcoming
  published статьи. Первую статью делать только под подтверждённый спрос/событие.
- **Нет кликов** при 290 показах: бренд + низкие позиции non-brand; authority всё ещё
  главный ограничитель.
- **Bing** 399 URL submitted, но crawl/index/клики не подтверждены.
- **Яндекс** `HOST_NOT_LOADED`; API read-only, только UI-переобход.
- **99 stale localized URLs**; Google переобход медленный.

### План на 2026-12-05

1. **Off-page (P0):** перепроверить публичный GetApp после Cloudflare; добавить короткое
   demo-видео (последнее missing-поле) и собрать первые честные отзывы на G2/Capterra
   (нужно 5 для grid/badge).
2. **News:** sitemap-баг закрыт; не открывать хаб, пока нет upcoming published статьи.
3. **Bing:** расширить очередь на long-tail (100/день) или ограничиться IndexNow;
   проверить Site Explorer/AI Performance.
4. **Google:** перепроверить fresh/stale; следить за WaitWell-запросами и CTR обновлённого
   guide; не спамить Request indexing.
5. **Яндекс:** повторить API/UI после восстановления; зафиксировать `host_data_status`.
6. **Контент:** если WaitWell-запросы дадут показы/клики, сделать отдельную
   WaitWell-alternative страницу; иначе не плодить страницы без спроса.

## 2026-12-02 (SEO mode, 15:50 +04) — предыдущий срез

### Где мы сейчас / привлечение

- **GSC 28d (04.11–01.12):** **241 показ, 0 кликов, средняя позиция 14.4**.
  Предыдущее окно почти пустое (свойство ещё обрабатывается), поэтому сравниваем 7d:
  **147 показов против 73 (+101%)**, 0 кликов, позиция 15.5. Показы растут, привлечения нет.
- **Запросы всё ещё брендовые:** `attnd` 31 (поз. 7.2), `atnd` 9 (2.2),
  `attnd agency` 5 (6.2); non-brand — только `queue monitoring` и `queuing app` по 1 показу,
  `täckning för eventavbokningar` 15 показов на поз. 76.9. Коммерческого кластера нет.
- **GA4 28d:** Direct 12 сессий / 5 users, Unassigned 11 / 10, Organic Search 2 / 1
  (это `google-play / organic`, не веб-поиск). 90d: direct 12, not set 11,
  google-play/organic 2. Страны 28d: Armenia 14, not set 3, Australia 3, Brazil 3,
  Italy 1, Spain 1. **AI-referrals: 0.**
- **Bing:** квота сброшена — 100/day, 3000/month; сегодня отправлено **100 URL**
  (state 389), остаток 0/2900. Прошлый crawl: 3 indexed / 3 excluded, 0 кликов,
  0 AI citations; нового привлечения нет.
- **Яндекс:** `HOST_NOT_LOADED` сохраняется, данных и трафика нет.
- **Индексация локалей:** 336 ключевых URL проверены: **117 indexed**, **18 fresh**
  после локализации, **99 stale**, 175 unknown, 59 other. Google уже переобошёл
  RU/ES/PT/DE/FR best и RU features consumer (22:29–22:35 UTC), но это пока не клики.
- **Off-page:** live-профили Crunchbase, Indie Hackers, SaaSHub, G2 — все `nofollow`;
  AlternativeTo и Capterra/GetApp/Software Advice pending; BetaList не подтверждён;
  Product Hunt — черновик; SourceForge — reCAPTCHA; dofollow-редакционных ссылок нет.
  DataEase: Brand 71/100, AI visibility 28/100; authority остаётся главным ограничением.

### Сделано в этом запуске

- **Критический robots-баг:** `Disallow: /*/owner` ошибочно матчил публичный
  `/features/owner`; GSC live test показывал **«Blocked by robots.txt»**, поэтому страница
  была unknown. Добавлены более специфичные `Allow: /*/features/owner` и
  `Allow: /*/features/consumer`, пересобрано и задеплоено `68b4f3bd`; live `robots.txt`
  содержит Allow. GSC live test сразу после deploy ещё показывает старый robots —
  вероятно, кэш Google (до 24 ч); проверить повторно.
- **Bing:** отправлены 100 URL (EN legal + 2027 guides + PL/PT/TR/UK/VI и др.);
  квота после — 0/2900.
- **GSC:** Request indexing для `/en/news/` принят; запрос для `/en/features/owner`
  отклонён до robots-фикса — повторить после обновления кэша.
- **2027 / локали / legal / sitemap:** локализованные best/plan-страницы,
  `/legal/` canonical и 1730 URL уже задеплоены; 205 live key-страниц без fallback.

### Блокеры и риски

- **Google robots cache** может держать `/features/owner` заблокированным до 24 ч;
  Request indexing недоступен, пока live test не станет «Crawl allowed: Yes».
- **99 локализованных URL всё ещё stale** в Google; переобход идёт, но медленно.
- **Нет non-brand спроса/кликов:** 241 показ и 0 кликов — это не проблема индексации,
  а authority/содержания/позиций. Нужны сравнения, answer-first и внешние упоминания.
- **Bing** ещё не показал crawl/index/клики после 100 URL; **Яндекс** не загружен.
- **Off-page:** BetaList истекает сегодня 18:15 UTC; Capterra/GetApp/Software Advice
  ждут верификацию; нужны первые dofollow/editorial ссылки.

### План на 2026-12-03

1. **Robots:** проверить GSC live test `/en/features/owner`; после «Crawl allowed: Yes»
   отправить Request indexing; проверить `/en/features/consumer`.
2. **Bing:** следующая партия 100 URL после 00:00 UTC; проверить Site Explorer и
   AI Performance вручную; зафиксировать первые crawl/index.
3. **Google:** перепроверить fresh/stale по 336 URL; не спамить переобходом.
4. **Яндекс:** повторить add-sitemap/recrawl при восстановлении; иначе UI-очередь.
5. **Authority:** решение по BetaList до дедлайна; добить Capterra/GetApp/Software Advice,
   AlternativeTo; выбрать 1–2 self-serve каталога и первые отзывы.
6. **Контент:** выбрать один non-brand кластер (RU/ES/PT comparison или
   queue/booking alternatives) и усилить answer-first/FAQ/внутренние ссылки; измерять
   показы, а не только позиции.

## 2026-12-02 — предыдущий срез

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
| 2026-12-02 (SEO mode) | 241 | 0 | 14.4 | 0 | NOT_LOADED | GSC 7d 147 imp (+101% WoW); GA4 28d 25 sessions, 2 organic (Play), 0 AI; 336 locale URLs: 117 indexed/18 fresh/99 stale; Bing 100 URL (state 389, quota 0/2900); found robots `/*/owner` blocking `/features/owner`, added Allow + deploy `68b4f3bd`; news Request indexing accepted | Recheck robots cache; Bing next 100; Yandex retry; authority/BetaList; one non-brand content cluster |
| 2026-12-03 | 290 | 0 | 16.5 | 0 | NOT_LOADED | GSC 7d 169 (+70.7% WoW); new non-brand signals at pos 55–87; features owner indexed after robots fix; news Soft 404; Bing 10 remaining priority URLs (state 399; 90/2890); Capterra/GetApp/Software Advice live but wrong attendance copy; BetaList expired | Fix vendor copy; noindex news until content; Bing long-tail/IndexNow; Yandex retry; strengthen WaitWell/virtual waiting room cluster |
| 2026-12-04 | 290 | 0 | 16.5 | 0 | NOT_LOADED | WaitWhile/WaitWell guide updated (title/H1/H2/FAQ) + Request indexing; empty news now noindex; Capterra/GetApp/Software Advice added to Organization sameAs; deploy `03a531e2`; Bing 10 submitted (state 399); vendor copy blocked by DataDome/no mailbox | Vendor portal access; sitemap news cleanup; Bing long-tail; Yandex retry; monitor WaitWell queries |
