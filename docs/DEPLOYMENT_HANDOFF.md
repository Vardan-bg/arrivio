# Deployment handoff — attnd.io

Сводный пакет для передачи другому агенту/оператору: что развёрнуто, какими
сервисами, где лежат доступы и как выкатывать каждый компонент. Составлено
2026-11-10 на основе live-доказательств; первоисточники — в конце. Секретные
значения здесь не приводятся — только места хранения и публичные идентификаторы.

## 1. Что сейчас развёрнуто

| Компонент | Где | Статус |
| --- | --- | --- |
| Публичный сайт `https://attnd.io` | Cloudflare Pages, проект `attndio` | Жив, деплой вручную через wrangler |
| API `https://api.attnd.io` | VPS Servitro `85.93.31.221`, systemd `attndio-api`, порт `127.0.0.1:3000` | Жив, ingress через named Cloudflare Tunnel (`cloudflared`), nginx выключен, SSH открыт отдельно |
| База/Storage/Realtime | Supabase **production** проект `fyzchsflflierppheiix` (82 миграции) | Жив; это НЕ тот проект, что был «live» во время разработки |
| Dev-плоскость | Supabase проект `rovtsngskplyehdcfarr` + локальный Docker-стек | Отдельная плоскость, не смешивать с production |
| Бэкапы | Restic → Cloudflare R2 bucket `attndio-backups` (private Standard) | Ежедневный systemd-таймер + часовой watchdog, restore-drill пройден |
| Мониторинг | UptimeRobot (2 HTTP-чека), Healthchecks.io (7 чеков: 6 воркеров + бэкап), Sentry alerts | Настроены, дриллы пройдены |
| Почта | Resend, отправитель `noreply@attnd.io` (домен верифицирован) | Жив, sandbox-fallback выключен |

Ключевые связи: зона Cloudflare `attnd.io` (Registrar, DNS, TLS, CDN, Free
managed ruleset). Одно Free rate-limit правило `attndio-api-flood-300-per-10s`
(300 req/10s/IP, block 10s, исключения `/api/payments/ameria/callback` и
`/api/support/crisp/hooks`; Bot Fight Mode ВЫКЛЮЧЕН намеренно). DNS: `attnd.io`
→ Pages, `api.attnd.io` → Tunnel → loopback.

## 2. Доступ оператора (рабочая машина Windows)

| Что | Где |
| --- | --- |
| SSH-ключ на VPS (deploy user) | `C:\Users\varta\.ssh\attndio_servitro` (+ `.pub`, комментарий `attndio-servitro`), приватный ключ под passphrase — passphrase знает только владелец. Загрузка: `ssh-add ~\.ssh\attndio_servitro` (Windows OpenSSH agent) или `ssh -i`. Публичный ключ стоит в `/home/deploy/.ssh/authorized_keys` на VPS |
| VPS | `deploy@85.93.31.221`, sudo через приватный stdin (пароль знает владелец) |
| GitHub | репозиторий `Vardan-bg/arrivio` (private), ветка `main`, `gh` CLI авторизован; git hooks `.githooks` обязательны |
| Cloudflare | dashboard-логин владельца; wrangler-авторизация в профиле пользователя (для Pages deploy) |
| EAS / Expo | аккаунт `tanches`, проект `@tanches/attndio` (`extra.eas.projectId df0a99cb-dcc5-4a7a-9ac9-04b16ed5249c`), `eas` CLI залогинен |
| Прочие дашборды | Supabase, Resend, Sentry, UptimeRobot, Healthchecks, Crisp, Google Cloud — сессии в браузере владельца |

Передавая другому агенту: дайте SSH passphrase + sudo, доступ к GitHub
( collaborator) и перечисленным дашбордам. Локальные gitignored-файлы
(`.env.production.local`, `backend/.env.production.local`) живут на этой машине.

## 3. Как деплоить

### 3.1 Статический сайт (Pages)

1. `node scripts/production-env.mjs check` — валидный production env
   (загружаются только `.env.production` + gitignored `.env.production.local`,
   `EXPO_NO_DOTENV=1`; origin-guard требует `EXPO_PUBLIC_SITE_URL=https://attnd.io`).
2. `npm run build:web:prod` → чистый `dist/` (~2542 файла на 2026-11-20:
   42 локали, ~2436 локализованных HTML; растёт с числом языков — держать
   ниже лимита Cloudflare Pages Free в 20 000 файлов на деплой).
3. `npx wrangler pages deploy dist --project-name attndio --branch main --commit-hash <sha>`
   из корня репозитория: `functions/` (Pages Function `/geo/ip-region`) читается
   только из рабочей директории wrangler. Drag-and-drop в дашборде её не собирает.
   После деплоя проверить `https://attnd.io/geo/ip-region` (2xx JSON; при
   неизвестной стране `{"success":false}` — это нормально).
4. CI-вариант без публикации: workflow **Production web artifact** (manual),
   секреты/vars: `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `vars.EXPO_PUBLIC_SITE_URL`,
   `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_PAYMENT_PROVIDER`,
   `EXPO_PUBLIC_SENTRY_DSN`.

### 3.2 API (VPS)

Лейаут: релизы `/opt/attndio/releases/<commit-sha>`, симлинк
`/opt/attndio/current`, сервис `attndio-api` (пользователь `attndio`), env
`/etc/attndio/api.env` (root, `0600`). Текущий релиз на 2026-11-20:
`a17c0668`; предыдущий для откатa — `364e3342`. Механика выкатки (по факту
использована, скрипты-образцы в `.tmp/deploy-*.cjs`):

1. Локально: прогнать гейты (`npm run check` в корне, `npm test` в `backend/`),
   `npm run build` в `backend/` → `backend/dist`.
2. tar с `backend/dist` (+ при необходимости monitoring-collector), sha256
   каждого архива; `scp` в `/home/deploy/.attndio-setup/` на VPS.
3. Через SSH выполнить remote-скрипт: проверка checksum → `cp -a` текущего
   релиза в новый → распаковка dist → бэкап api.env → правка `SENTRY_RELEASE`
   → атомарный swap симлинка → `systemctl restart attndio-api` → ожидание
   `http://127.0.0.1:3000/health` (15–20 попыток) → при провале откат env и
   симлинка на предыдущий релиз. Шаг пишет в `/opt/attndio` и `/etc/attndio` и
   перезапускает сервис, поэтому идёт под `sudo` (`sudo -S -p '' ...`, пароль
   deploy подаётся на stdin). SSH-ключ `attndio_servitro` разблокируется
   passphrase в `ssh-agent`; сам `sudo` требует отдельный пароль.
4. Таймауты: systemd даёт stop до 45 c — установщик должен ждать ≥120 c.

Systemd-юниты бэкапа/мониторинга и инсталляторы лежат в `scripts/ops/`
(`install-backup.mjs`, `install-monitoring.mjs`); drain-конфиг
`scripts/ops/attndio-api-drain.conf` → `/etc/systemd/system/attndio-api.service.d/`.

### 3.3 Бэкапы

`scripts/production-backup.mjs` (Linux, на VPS): restic в R2, creds
`/etc/attndio/backup.env` (scoped S3 token), restic-пароль root-only, статус
`/var/lib/attndio-backup/status.json`; retention-гарды `scripts/lib/backup-retention.mjs`
(prune при ~5 GB, upload-guard 8 GB, защита 7 дней). Таймеры:
`attndio-backup.service/.timer` (ежедневно) + `attndio-backup-watchdog.timer`
(ежечасно). Полная инструкция и live-доказательства: `docs/PRODUCTION_BACKUPS.md`.

### 3.4 Мониторинг

Коллектор ставится `scripts/ops/install-monitoring.mjs` (юнит
`attndio-monitoring.service/.timer`), читает read-only токены из api.env и
показывает сводку на `/en/admin/health` (admin-only). Контракт:
`docs/SERVICE_MONITORING.md`, инвентарь: `docs/SERVICE_INVENTORY.md`.

## 4. Сервисы и аккаунты

| Сервис | Идентификатор | Примечание |
| --- | --- | --- |
| Cloudflare Registrar/DNS/Pages/R2 | зона `attnd.io`, Pages `attndio`, R2 `attndio-backups` | Всё Free; домен — платная годовая регистрация |
| Supabase production | `fyzchsflflierppheiix` | Прямое подключение/pooler 5432 (не 6543); managed backups нет — self-managed restic |
| Resend | sender `noreply@attnd.io` | Free 3k/мес; лимит 20 писем/день на получателя в приложении |
| Sentry | EU org `attndio`, проекты `attndio-app`, `attndio-api` | Alerts rules 1440950/1440949 → member `Vardan-bg` (primary `tanches.work@gmail.com`) |
| UptimeRobot | мониторы `804585772` (site), `804585787` (API health) | Free, 5-мин чеки |
| Healthchecks.io | проект `8e289eb6-8254-4768-b174-5ce7ab6d46a9` | 6 heartbeat URL в api.env + backup check |
| Crisp | workspace `a176dee2-7cfc-4d59-875e-a63e3d226d0e` | webhook `https://api.attnd.io/api/support/crisp/hooks`, bot live |
| Google Cloud | проект `arrivio-2beb4` | OAuth Web client (Google sign-in, in production), FCM V1, Search Console reader SA `attndio-seo-reader@arrivio-2beb4.iam.gserviceaccount.com`, Maps keys |
| Telegram bot | client `9203109925` | BotFather callbacks: production + tailscale |
| LinkedIn | app `265060688` | scopes openid/profile/email; company Not verified |
| Apple sign-in | — | НЕ настроен (Services ID), блокирует live AASA (placeholder `REPLACE_WITH_APPLE_TEAM_ID`) |
| EAS | `@tanches/attndio` | env `GOOGLE_SERVICES_JSON` (secret file), `GOOGLE_MAPS_API_KEY`; FCM V1 service account в credentials |
| Google Play | developer account ID `8231594919762305500`, имя `attnd.io`, Personal (Армения) | $25 оплачен; идёт identity verification (ВНЖ + банковская выписка); Trader сохранён; создание приложений заблокировано до верификации |
| Почтовые ящики | `tanches.work@gmail.com` (операционный), `vartan.bg@gmail.com` (владелец, Google-аккаунт) | Все алерты — на tanches.work |

Production OAuth включены: **google, telegram, linkedin**. Парольный логин
работает всегда. Apple — внешний onboarding.

## 5. Где лежат секреты (значения не печатать)

- **VPS** `/etc/attndio/api.env` (root `0600`): DATABASE_URL, JWT/AUTH secrets,
  `ATTENDANCE_ENCRYPTION_KEY`, Resend, Crisp, Sentry DSN+release, 6 HEARTBEAT_URL_*,
  OAuth client secrets, Search Console SA base64, мониторинг-токены
  (CLOUDFLARE/SUPABASE/HEALTHCHECKS/UPTIMEROBOT/SENTRY/RESEND/SERVITRO/GITHUB/EXPO),
  TRUST_PROXY=1, CORS origins. `/etc/attndio/backup.env` — R3 creds.
- **Локально** (gitignored): `.env.production.local`, `backend/.env.production.local`.
- **GitHub Actions**: vars/secrets из п.3.1; `GITHUB_MONITORING_TOKEN` истекает **2026-12-07** (продлить).
- **EAS environments** и **EAS credentials** (keystore, FCM SA, APNs — если появится Apple).
- Резервные копии env: `/etc/attndio/api.env.before-*` (датированные).

## 6. Быстрые проверки живости

- `curl https://attnd.io/en/` → 200; `/health` и `/health/live` API → 200.
- `ssh deploy@85.93.31.221 "readlink -f /opt/attndio/current; systemctl is-active attndio-api"`
  → путь ожидаемого релиза и `active` (публичного route с данными сервера нет —
  прежняя проверка `/api/server` ошибочна).
- `curl -s https://attnd.io/sitemap.xml` → индекс sitemap'ов по числу
  экспортированных локалей (на 2026-11-20 — 42).
- UptimeRobot dashboard: оба монитора Up; Healthchecks: 7 checks Up.
- `docs/PRODUCTION_VERIFICATION_2026-11-08.md` — полный аудит (edge rule,
  CORS/HSTS/CSP, missed-heartbeat дрилл, Google/Telegram/LinkedIn round trip,
  Search Console, shutdown-фикс релиза `ae68c72`).

## 7. Что НЕ сделано (ворота открыты)

1. **Google Play**: ждём identity verification (дни); затем phone verification,
   создание приложения, App content (Trader per-app + ToS URL), Data safety,
   internal→closed test (12 тестеров/14 дней)→production. Черновик листинга и
   пилота: `.tmp/ANDROID_LAUNCH_PACKAGE.md`, статус `.tmp/google-play-registration-status.md`.
2. **Apple**: нет Apple Developer/Team ID — AASA placeholder, iOS-подпись/deep links внешние.
3. **Платежи**: `PAYMENT_PROVIDER=disabled`; Ameria merchant onboarding + live callback/reconciliation внешние.
4. **AI/перевод**: ни одного production-провайдера не настроено (заглушки есть).
5. **Нагрузочные/бизнес-доказательства**: real venue burst под shared NAT,
   реальные банковские/Crisp callback-доказательства, production transactional
   smoke (регистрация/reset/queue/attendance/email/push).
6. **Supabase managed backups/PITR** нет — только self-managed restic; PITR = отдельное решение (~$100+).
7. Healthchecks mailbox-receipt подтверждён частично (дрилл DOWN-письма дошёл;
   тестовое письмо Healthchecks — нет); editorial Down-порог не проверялся.
8. Не куплено/не подключено ничего платного, кроме домена и $25 Play.
9. `docs/DEPLOYMENT.md` и `docs/LAUNCH_READINESS_TASKS.md` синхронизированы
   2026-11-08; обновлять при каждом изменении прод-состояния.

## 8. Первоисточники в репо

- `docs/DEPLOYMENT.md` — контракт хостинга, env-инвентарь, security-рецепты.
- `docs/SERVICE_INVENTORY.md` — источник правды по сервисам и токенам мониторинга.
- `docs/SERVICE_MONITORING.md` — коллектор и admin health.
- `docs/PRODUCTION_BACKUPS.md` — бэкапы и восстановление.
- `docs/PRODUCTION_VERIFICATION_2026-11-08.md` — live-доказательства.
- `docs/PRODUCTION_REHEARSAL.md` — локальный production-like стенд.
- `docs/POST_PRODUCTION_HARDENING.md`, `docs/LAUNCH_READINESS_TASKS.md`,
  `docs/SEO_SERVICES.md` — бэклоги.
- `.tmp/PRODUCTION_STATUS_2026-11-07.md`, `.tmp/HEALTHCHECKS_SETUP_2026-11-07.md`,
  `.tmp/ANDROID_LAUNCH_PACKAGE.md`, `.tmp/google-play-registration-status.md` —
  сессионные статусы (gitignored, держать вне репо).
