# Запуск attnd.io: RackNerd VPS Special + Cloudflare Free

Проверено по репозиторию и документации провайдеров 6 ноября 2026 года.
Это инструкция для первого развёртывания, а не отчёт о выполненном деплое.
Покупки, создание production-базы и проверки на реальном сервере ещё предстоят.
После каждого этапа сохраняем результат в журнале релиза; пункты O1–O20
закрываем только после фактической проверки.

## 1. Что покупаем и где что работает

Для первого запуска выбираем **RackNerd 2 GB KVM VPS Special**:
2 vCPU, 35 GB SSD, 5 TB трафика в месяц, один IPv4,
**$35.99 за год** по текущему каталогу. Проверить итоговую сумму, период и
цену продления в заказе. Панель управления сайтами и Windows не нужны.
[Каталог RackNerd](https://www.racknerd.com/specials/).

Схема:

```text
attnd.io          -> Cloudflare Pages -> статический dist/
api.attnd.io      -> Cloudflare Tunnel -> RackNerd -> API :3000
приложение / API  -> managed Supabase -> Postgres / REST / Realtime / Storage
письма приложения -> Resend
входящая почта    -> Cloudflare Email Routing -> существующий ящик
ошибки           -> Sentry; доступность -> внешний мониторинг
```

На VPS запускаются один API-процесс с фоновыми задачами и cloudflared.
Supabase и сборки Expo на этот сервер не переносим. 2 GB — начальная оценка;
перед пользователями проверяем пики бронирования и check-in.

Для API используем **постоянный named Tunnel**, доступный на Cloudflare Free.
Он устанавливает исходящее зашифрованное соединение с Cloudflare. Снаружи
VPS принимает только SSH; отдельные nginx/Caddy и сертификат на VPS этой
схеме не нужны. HTTP между cloudflared и API проходит только внутри сервера.
[Tunnel](https://developers.cloudflare.com/tunnel/).

Стоимость домена и VPS оплачивается отдельно. Managed Supabase, почта,
мониторинг и резервное хранилище имеют собственные тарифы/квоты.
Бесплатная переадресация почты не даёт отправку от имени домена.

## 2. Покупка VPS и домена

1. Открыть официальный каталог RackNerd, выбрать **2 GB KVM VPS Special**.
2. Выбрать **Ubuntu 24.04 LTS, amd64/x86_64**, обычный Linux-образ.
   Если такого образа в заказе нет, уточнить доступность до оплаты.
3. Локацию подбирать рядом с production-базой и пользователями.
   Если в этом Special доступны только США, а база будет в Европе,
   задержку API → DB нужно проверить до принятия этой схемы для production.
   Cloudflare не устраняет задержку SQL-запросов через океан.
4. Hostname: например `attndio-api-1`. Если форма требует FQDN, использовать
   выделенный `vps1.attnd.io`; это имя сервера, не запись публичного API.
5. Не добавлять cPanel, лицензии Windows и платные установщики приложений.
6. Убедиться, что период **Annually**, итог соответствует выбранному тарифу,
   IPv4 включён. Оплатить. Сохранить invoice, срок продления и правила тарифа.
7. В письме/кабинете получить IPv4 VPS, начальные данные SSH и доступ
   к консоли/VNC. Пароль кабинета и пароль root сервера — разные секреты.
   Хранить их в менеджере паролей, включить 2FA там, где доступно.

В Cloudflare зарегистрировать нужный доступный домен, включить auto-renew и
2FA, выбрать **Free**. Если домен уже куплен у Cloudflare, его DNS уже там.
Если у другого регистратора — добавить зону в Cloudflare и заменить NS
на выданные для этой зоны. Не удалять действующие почтовые записи вслепую.
Включить DNSSEC по инструкции регистратора после активации зоны.
[Подключение домена](https://developers.cloudflare.com/fundamentals/manage-domains/add-site/).

Дальше примеры используют `attnd.io`. Если выбран другой домен, заменить
его во всех настройках, ссылках, native associated domains и proof-файлах.

**Проверка этапа:** VPS доступен в кабинете, есть консоль восстановления,
домен в Cloudflare имеет статус Active. Покупка ещё не означает, что сайт открыт.

## 3. Первый доступ и SSH

Команды `powershell` выполняются на Windows, `bash` — в SSH на Ubuntu.
Значения `ВСТАВИТЬ_...` и `<...>` заменить своими до выполнения.

На Windows создать отдельный SSH-ключ с парольной фразой. Если такой файл
уже существует, не перезаписывать его; использовать существующий ключ или другое имя.

```powershell
$vpsIp = 'ВСТАВИТЬ_IPv4_VPS'
$sshKey = Join-Path $env:USERPROFILE '.ssh/attndio_racknerd'
New-Item -ItemType Directory -Force (Split-Path $sshKey) | Out-Null
ssh-keygen -t ed25519 -f $sshKey -C 'attndio-racknerd'
ssh root@$vpsIp
```

При первом подключении сверить SSH fingerprint через независимую консоль
провайдера, прежде чем принимать новый ключ хоста. В root-сессии:

```bash
apt update
apt upgrade -y
apt install -y sudo ufw ca-certificates curl nano
timedatectl set-timezone UTC
adduser deploy
usermod -aG sudo deploy
install -d -m 0700 -o deploy -g deploy /home/deploy/.ssh
```

Задать пользователю deploy отдельный сильный пароль для sudo.
В новом окне PowerShell передать **публичный** ключ:

```powershell
$vpsIp = 'ВСТАВИТЬ_IPv4_VPS'
$sshKey = Join-Path $env:USERPROFILE '.ssh/attndio_racknerd'
Get-Content "$sshKey.pub" | ssh root@$vpsIp 'cat >> /home/deploy/.ssh/authorized_keys; chown deploy:deploy /home/deploy/.ssh/authorized_keys; chmod 600 /home/deploy/.ssh/authorized_keys'
ssh -i $sshKey deploy@$vpsIp
```

В новой deploy-сессии проверить `sudo -v`. Root-сессию пока оставить открытой.
Затем из deploy-сессии открыть `sudoedit /etc/ssh/sshd_config.d/00-attndio.conf`:

```text
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
```

Проверить конфигурацию и эффективные значения до перезапуска:

```bash
sudo sshd -t
sudo sshd -T | grep -E '^(pubkeyauthentication|passwordauthentication|kbdinteractiveauthentication|permitrootlogin) '
```

Ожидаем yes/no/no/no соответственно. В OpenSSH обычно применяется первое
найденное значение: другой drop-in может менять результат. Если значения
не совпали, исправить конфликт до перезапуска, сохраняя рабочую сессию.

```bash
sudo systemctl restart ssh
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw limit OpenSSH
sudo ufw enable
sudo ufw status verbose
```

Открыть ещё одно новое SSH-подключение по ключу, проверить sudo.
Только после успеха закрыть старые сессии. Если потребуется reboot после
обновлений Ubuntu — выполнить его и повторно проверить доступ.

Если включаем отдельный сетевой firewall RackNerd, сначала разрешить SSH
с подходящего адреса/диапазона администратора и проверить новое соединение.
Сохранить outbound-доступ; Tunnel использует исходящие TCP/UDP 7844,
backend — DNS, HTTPS и соединение с БД. Порты 80, 443 и 3000 на вход не нужны.

## 4. Docker на VPS

Следующие команды рассчитаны на свежую Ubuntu 24.04 без старого Docker.
Если Docker уже установлен другим способом, сначала проверить пакеты и
совместимость по [официальной инструкции](https://docs.docker.com/engine/install/ubuntu/).

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: amd64
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker run --rm hello-world
sudo docker compose version
sudo install -d -m 0750 -o root -g deploy /opt/attndio
sudo install -d -m 0700 -o root -g root /opt/attndio/secrets
```

Пользователя deploy не обязательно добавлять в группу docker: далее используется
sudo. Доступ к Docker daemon фактически даёт управление сервером.
Не выполнять сборки/тесты на production-VPS во время обслуживания посетителей.

## 5. Production Supabase, почта и секреты до запуска API

Это O2–O4 и подготовка O8/O12. Использовать отдельный production-проект
Supabase. Development-пользователей, тестовые данные и пароли туда не копируем.

1. Выбрать регион с учётом VPS. Сохранить project ref, URL, публичный anon key,
   service-role key, DB password и совместимые JWT-настройки в менеджере секретов.
2. Выполнить O2/O3 из [launch-плана](LAUNCH_READINESS_TASKS.md#o2--production-supabase-project--data-plane):
   проверить target, применить всю **актуальную** цепочку миграций и необходимые
   cross-schema настройки из `supabase/local/extras.sql`, проверить buckets,
   RLS и reference data. Историческое число миграций в отчёте не заменяет
   сверку с текущим каталогом. Production `db reset` не выполнять.
3. Для нового проекта обычная последовательность CLI после установки зависимостей:

   ```powershell
   npx supabase login
   npx supabase link --project-ref ВСТАВИТЬ_PRODUCTION_REF
   npx supabase migration list --linked
   npx supabase db push --linked --dry-run
   ```

   Просмотреть dry-run и убедиться, что выбран production-проект и нужная
   цепочка. Только после этого выполнить `npx supabase db push --linked`.
   Проверку полного replay/RLS делать на **отдельной** scratch-базе.
   Если используем старый hosted-проект со старой историей, сначала её сверить
   и выполнить baseline repair согласно DEPLOYMENT/AGENTS; новую baseline
   нельзя вслепую повторно применить к существующей базе.
4. Для backend нужен Direct Connection либо **Session Pooler :5432**.
   Transaction Pooler :6543 не подходит: используются LISTEN/NOTIFY и
   session advisory locks. Если direct endpoint IPv6, а VPS без рабочего IPv6,
   использовать доступный session endpoint. Проверить TLS соединения.
5. `AUTH_JWT_SECRET` должен давать токены, принимаемые тем же PostgREST.
   Не генерировать независимый новый ключ вместо совместимого ключа проекта.
   Для нового проекта с другим форматом signing keys нужна отдельная проверка
   совместимости текущей авторизации до запуска.
6. Создать Sentry API project и получить DSN: backend требует его в production.
7. Настроить Resend: добавить отправляющий домен/поддомен, внести точные DNS
   из панели, дождаться verified. MX/TXT почты — DNS only. Не создавать
   несколько SPF-записей для одного и того же имени. DMARC сначала настроить
   осознанно с получением отчётов, затем ужесточать после проверки доставки.
8. Для входящей почты включить Email Routing, например support → проверенный
   существующий ящик. Если нужен полноценный ящик/ответы от имени домена — выбрать
   почтового провайдера; не смешивать конкурирующие MX для одного имени.

Шаблон API: [backend/.env.production.example](../backend/.env.production.example).
Пока банк не подключён, первым режимом будет **free-only**:

```dotenv
NODE_ENV=production
HOST=0.0.0.0
PORT=3000
TRUST_PROXY=1
PUBLIC_API_URL=https://api.attnd.io
APP_WEB_URL=https://attnd.io
CORS_ORIGIN=https://attnd.io,https://www.attnd.io
PAYMENT_PROVIDER=disabled
AMERIA_TEST_OVERRIDE=false
EMAIL_PROVIDER=resend
EMAIL_SANDBOX_FALLBACK=false
PUSH_PROVIDER=expo
CRISP_BOT_MODE=off
DISCOVERY_DEPLOY_ENABLED=false
```

Это только часть файла! Дополнительно нужны настоящие DATABASE_URL,
SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_JWT_SECRET,
AUTH_JWT_SECRET, отдельный стабильный ATTENDANCE_ENCRYPTION_KEY,
SENTRY_DSN, RESEND_API_KEY, EMAIL_FROM и остальные используемые настройки
из шаблона. Секрет шифрования создать криптографическим генератором
менеджера паролей и сохранить резервную копию отдельно от БД.
Не менять его при каждом релизе.

Для закрытого технического теста EMAIL_PROVIDER=none допускается, но письма
тогда не отправляются: O8 и запуск пользователей остаются незавершёнными.
Не подставлять mock-платежи или sandbox sender как production-настройку.

## 6. Создание Cloudflare Tunnel

В Cloudflare: **Networking → Tunnels → Create Tunnel**. Название:
`attndio-production`. Выбрать постоянный connector cloudflared.
Если интерфейс аккаунта отличается, открыть актуальную
[инструкцию](https://developers.cloudflare.com/tunnel/get-started/).

Панель покажет команду с token. Из неё нужен только сам tunnel token.
Не запускать команду с секретом в shell history, не публиковать её/скриншот.
На VPS создать файл и вставить туда token через редактор:

```bash
sudo install -m 0640 -o root -g 65532 /dev/null /opt/attndio/secrets/cloudflared_token
sudoedit /opt/attndio/secrets/cloudflared_token
```

В файле одна строка с token, без `--token`, кавычек и команды Docker.
После сохранения проверить режим, не печатая содержимое:

```bash
sudo chown root:65532 /opt/attndio/secrets/cloudflared_token
sudo chmod 0640 /opt/attndio/secrets/cloudflared_token
sudo stat -c '%a %u:%g %n' /opt/attndio/secrets/cloudflared_token
```

Числовая группа 65532 нужна нашему непривилегированному cloudflared.
Compose file-secret сохраняет права host-файла; запись mode/uid/gid в YAML
сама по себе их не исправляет.
[Параметр token-file](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/run-parameters/),
[Docker secrets](https://docs.docker.com/compose/how-tos/use-secrets/).

В tunnel → **Routes → Add route → Published application**:

| Поле | Значение |
| --- | --- |
| Subdomain | `api` |
| Domain | `attnd.io` |
| Path | оставить пустым |
| Service type | HTTP |
| URL | `127.0.0.1:3000` |

Если поле URL ожидает полный URL, указать `http://127.0.0.1:3000`.
Не добавлять `/api`: через этот маршрут также идут `/health` и `/ws`.
Cloudflare создаёт DNS-маршрут на tunnel. Если запись `api` уже существует,
сначала проверить её назначение и разрешить конфликт; **A-запись api → VPS
в нашей схеме не нужна**.

Не создавать Cloudflare Access login/application перед публичным API:
мобильный клиент, OAuth и банковские callbacks не проходят браузерный Access.
Обычная авторизация API сохраняется в приложении.

## 7. Образ backend и Compose

### На Windows: собрать и передать образ

Нужен Docker Desktop в режиме Linux containers и Node 22 совместимой версии.
Работать в согласованном clean checkout релиза. Не редактировать main параллельно
активной topic-ветке. Команды ниже запускаются из корня checkout.

```powershell
$vpsIp = 'ВСТАВИТЬ_IPv4_VPS'
$sshKey = Join-Path $env:USERPROFILE '.ssh/attndio_racknerd'
git status --short
git config --get core.hooksPath
npm run knowledge:check
$release = (git rev-parse --short=12 HEAD).Trim()
New-Item -ItemType Directory -Force .tmp | Out-Null
docker build --platform linux/amd64 -t "attndio-api:$release" ./backend
if ($LASTEXITCODE -ne 0) { throw 'Docker build failed' }
docker save --output ".tmp/attndio-api-$release.tar" "attndio-api:$release"
if ($LASTEXITCODE -ne 0) { throw 'Docker save failed' }
scp -i $sshKey ".tmp/attndio-api-$release.tar" "deploy@${vpsIp}:/home/deploy/"
scp -i $sshKey backend/.env.production.example "deploy@${vpsIp}:/home/deploy/backend.env.template"
```

Если status не пустой или hooksPath не `.githooks`, сначала привести checkout
и hooks в порядок. Перед релизом пройти предусмотренные O13/O18 проверки;
knowledge:check не заменяет тесты. При commit/push дать hooks выполнить свои
полные проверки, не дублировать тот же full gate непосредственно перед ними.

`docker save --output` важен: не передавать бинарный tar через текстовый
pipeline Windows PowerShell. В образ передаётся только backend; реальные
секреты в него не добавляются. Проверить также содержимое release-кода
и отсутствие секретов перед сборкой.

### На Ubuntu: файлы запуска

Вставить реальный SHA из `$release` вместо `ВСТАВИТЬ_SHA`:

```bash
sudo docker load -i /home/deploy/attndio-api-ВСТАВИТЬ_SHA.tar
sudo install -m 0600 -o root -g root /home/deploy/backend.env.template /opt/attndio/backend.env
sudoedit /opt/attndio/backend.env
sudo docker pull cloudflare/cloudflared:latest
sudo docker image inspect cloudflare/cloudflared:latest --format '{{index .RepoDigests 0}}'
sudoedit /opt/attndio/release.env
```

В backend.env заполнить настройки из этапа 5, убрать все шаблонные `<...>`.
Файл ниже читается Compose как raw: значения писать без внешних кавычек;
спецсимволы пароля в DATABASE_URL кодировать согласно URI.
Первый `install` — только для первоначальной установки: при обновлениях
не перезаписывать действующий env шаблоном.

В release.env только публичные имена образов:

```dotenv
API_IMAGE=attndio-api:ВСТАВИТЬ_SHA
CLOUDFLARED_IMAGE=cloudflare/cloudflared@sha256:ВСТАВИТЬ_DIGEST
```

У CLOUDFLARED_IMAGE всю правую часть после `=` заменить полной строкой
из image inspect (`cloudflare/cloudflared@sha256:...`), не добавляя второй
префикс. При последующих релизах сохранённый
digest обеспечивает повторяемость; обновление connector делать отдельно.
Открыть `sudoedit /opt/attndio/compose.yaml` и вставить:

```yaml
name: attndio
services:
  api:
    image: ${API_IMAGE:?Set API_IMAGE in release.env}
    restart: unless-stopped
    env_file:
      - path: ./backend.env
        format: raw
    ports:
      - "127.0.0.1:3000:3000"
    init: true
    stop_grace_period: 30s
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
      start_period: 30s
      retries: 3
  cloudflared:
    image: ${CLOUDFLARED_IMAGE:?Set CLOUDFLARED_IMAGE in release.env}
    user: "65532:65532"
    restart: unless-stopped
    network_mode: host
    command:
      - tunnel
      - --no-autoupdate
      - --metrics
      - 127.0.0.1:20241
      - run
      - --token-file
      - /run/secrets/cloudflared_token
    secrets:
      - cloudflared_token
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
secrets:
  cloudflared_token:
    file: ./secrets/cloudflared_token
```

Внутри api HOST=0.0.0.0 корректен: Docker публикует его **только на host
127.0.0.1**. У cloudflared host network позволяет достучаться до этого адреса.
Без host network адрес 127.0.0.1 означал бы сам контейнер cloudflared.
Metrics тоже привязаны к loopback.

Не менять mapping на `3000:3000`: опубликованные Docker-порты могут
обходить UFW. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/).

В дальнейшем использовать из `/opt/attndio`:

```bash
cd /opt/attndio
```

Каталог root-owned; deploy может в него перейти, секреты читает только sudo.
Для удобства в этой SSH-сессии определить:

```bash
alias attnd='sudo docker compose --project-directory /opt/attndio --env-file /opt/attndio/release.env -f /opt/attndio/compose.yaml'
attnd config --quiet
attnd up -d api
attnd ps
curl -fsS http://127.0.0.1:3000/health/live
curl -fsS http://127.0.0.1:3000/health
attnd up -d cloudflared
attnd logs --tail 50 cloudflared
```

Выполнять `config --quiet`, а не публиковать полный `compose config`:
развёрнутый конфиг может содержать env-секреты.
Не включать debug-логи cloudflared: они могут включать URL и заголовки.

**Проверка:** API healthy, оба контейнера running, tunnel Healthy в Cloudflare.
Docker healthcheck сам по себе не перезапускает unhealthy-контейнер:
restart policy помогает после выхода процесса, а DB outage должен заметить
внешний мониторинг. До старта backend tunnel может отвечать 502 — это
не успешная проверка приложения.

## 8. Публичная проверка API и защита Cloudflare

На Windows:

```powershell
curl.exe -fsS https://api.attnd.io/health/live
curl.exe -fsS https://api.attnd.io/health
curl.exe -I https://api.attnd.io/health
Test-NetConnection -ComputerName $vpsIp -Port 3000
Test-NetConnection -ComputerName $vpsIp -Port 20241
```

Первый endpoint проверяет процесс; второй — БД. Внешние порты 3000 и
20241 должны быть недоступны. Проверить также отсутствие незапланированного
прямого HTTP/HTTPS доступа к VPS; после настройки firewall публичен только SSH.

В Cloudflare для зоны:

- **Bot Fight Mode OFF**. Не включать browser challenges/Under Attack перед
  API, OAuth, webhooks и банковским callback.
- Free Managed Ruleset включён. Не покупать Business ради regex.
- Создать одно Free rate-limit правило из [DEPLOYMENT → API security](DEPLOYMENT.md#api-security-cors-rate-limits-and-edge-rules):
  10-секундное окно и блок, исключения Ameria/Crisp. Начальный порог 300/10 s
  условный: принять его только после проверки общего Wi-Fi/NAT на площадке.
- Для `api.attnd.io` явно задать **cache bypass**. Не применять Cache Everything
  к API/health/авторизованным ответам. WebSocket support должен быть включён.
- Публичный HTTPS-сертификат для api должен быть активен. У Tunnel transport
  собственное шифрование; настройка Full (strict) не превращает HTTP loopback
  в TLS. Она относится к обычным HTTPS origin, если такие тоже есть в зоне.

Проверить настоящий client IP и защиту от поддельного X-Forwarded-For:
обычный запрос и запрос с `X-Forwarded-For: 198.51.100.9` с одного устройства
должны попадать в bucket настоящего посетителя. TRUST_PROXY=1 — начальная
настройка именно этой цепочки; подтвердить фактическими логами/лимитером.
Не ставить TRUST_PROXY=true. Не добавлять постоянный публичный debug-endpoint.

Остальные проверки O11: CORS для разрешённого и чужого Origin, app 429 с
Retry-After, отдельный edge 429 на безопасном endpoint, WebSocket 101 и
переподключение после restart. Не отправлять тестовые bursts в bank/Crisp hooks.
Записать IP-тест и origin lockdown как отдельные доказательства, не делать
вывод только из статуса Healthy.

## 9. Сайт на Cloudflare Pages

Сначала API/БД, затем production-сборка сайта: SSG обращается к Supabase.
На Windows в release-checkout:

```powershell
Copy-Item .env.production.example .env.production.local
```

Только для **первого** заполнения; существующий production-файл не затирать.
Заполнить public-настройки для того же проекта Supabase:

```dotenv
EXPO_PUBLIC_SITE_URL=https://attnd.io
EXPO_PUBLIC_API_URL=https://api.attnd.io
EXPO_PUBLIC_SUPABASE_URL=https://ВСТАВИТЬ_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=ВСТАВИТЬ_PUBLIC_ANON_KEY
EXPO_PUBLIC_PAYMENT_PROVIDER=disabled
```

Также заполнить legal identity/контакты, Sentry app DSN и остальные нужные
публичные параметры. Service-role key, DB URL, Resend и банковские секреты
не должны попадать в EXPO_PUBLIC_*.

```powershell
node scripts/production-env.mjs check
if ($LASTEXITCODE -ne 0) { throw 'Production env is not ready' }
npm run build:web:prod
if ($LASTEXITCODE -ne 0) { throw 'Production export failed' }
$distFiles = @(Get-ChildItem dist -File -Recurse)
$distFiles.Count
$distFiles | Where-Object Length -gt 25MB | Select-Object FullName,Length
```

На Free не больше 20 000 файлов и 25 MiB на файл. Проверить `dist/index.html`,
`app-shell.html`, `_headers`, `robots.txt`, `sitemap.xml`, `.well-known`.
Не добавлять top-level 404.html и широкое `/* /index.html 200`:
они могут сломать штатный shell или перехватить готовые SSG-страницы.

Используем **build:web:prod**, который изолирует production env от dev
`.env`/`.env.local`. Не включать `SEO_ALLOW_FALLBACK` / `SEO_ALLOW_DEV_SITE_URL`
для реального релиза. Английский плюс опубликованные/включённые языки должны
реально загрузиться; ошибка загрузки требует исправления, а не обхода.

В Cloudflare Pages создать проект **Direct Upload**, имя например `attndio`.
Это согласовано с ручным/Wrangler-процессом. Не подключать одновременно
вторую независимую Git-сборку. Тип проекта выбирается заранее:
Direct Upload нельзя просто переключить в Git integration у того же проекта.
[Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/).

Авторизоваться через браузер, без вставки токена в команду:

```powershell
npx wrangler@4 login
npx wrangler@4 pages project create attndio --production-branch main
npx wrangler@4 pages deploy dist --project-name attndio --branch main
```

`pages project create` нужен только если проект ещё не создан; CLI создаёт
Direct Upload проект без предварительной drag-and-drop загрузки. Существующий
проект повторно не создавать. Для всех команд использовать его фактическое имя.

В **Pages → проект → Custom domains** добавить `attnd.io` и при необходимости
`www.attnd.io`; дождаться Active/TLS. Если UI сам создаёт Direct Upload проект,
использовать его фактическое имя вместо attndio. Для корня домена не делать
A → VPS. Канонический домен остаётся attnd.io; redirect www настроить один раз
после привязки обоих доменов, сохраняя path/query. Не включать глобальные
redirect-правила для api.

**Проверка:** главная, browse, queue/org/event, legal, sign-in; прямое открытие
и reload приватной/action-страницы через shell; locale/dir/canonical/hreflang;
sitemap/robots, security headers, отсутствие dev URL. До заполнения legal и
остальных go-live gates это техническая публикация, не запуск клиентов.

## 10. Все пункты запуска: порядок и доказательства

Это порядок работы по [O1–O20](LAUNCH_READINESS_TASKS.md), а не автоматическое
закрытие задач. Одну задачу реализуем отдельной сессией; инструкция описывает
всю последовательность. Указанные в старом backlog числа тестов/миграций и
состояние DNS — датированные снимки, их нужно сверять заново.

| Пункт | Что сделать / чем подтвердить |
| --- | --- |
| O1 — домен, DNS, TLS, почта | Этапы 2, 6, 8, 9; HTTPS работает на обоих origins, sender DNS verified, support inbox получает письмо. |
| O2 — production data plane | Этап 5; вся текущая цепочка migrations, cross-schema trigger/buckets, reference data, приватные таблицы закрыты RLS, совместимость custom JWT с REST. |
| O3 — replay и tenant isolation | На отдельной scratch-базе применить всю актуальную цепочку, повторить replay, выполнить tenant/backend проверки; сохранить свежий отчёт. Не reset production. |
| O4 — production env/guards | Оба production templates заполнены; local/private origins и mock не проходят guards, backend/client используют один hosted-проект. |
| O5 — API hosting | Этапы 3–8; HTTPS readiness, автозапуск после reboot, лимиты диска/логов, проверенный rollback. |
| O6 — schedulers | Один процесс и один лидер `attndio:workers`; реальные reminders/AI/webhooks, takeover при необходимости; Session DB, не :6543. |
| O7 — платежи | Сначала disabled на обеих сторонах. Для live отдельно договор/merchant, production endpoints и secrets, test override false, callback/reconcile/refund/ошибки. Не включать mock. Замороженные платежи за tickets этим деплоем не размораживать. |
| O8 — email/push | Resend verified, fallback false, реальная доставка confirmation/reminder/cancel/reset и локализация. Expo push проверить на устройствах; no-op не считать доставкой. |
| O9 — legal/store links | Реальное юрлицо/контакты/политики, проверка текста специалистом, корректные store links; незавершённые legal pages блокируют публичный запуск. |
| O10 — account lifecycle | Sign-up/confirmation, reset/change password, consent, deletion с зависимыми данными; проверить web и native handoff. |
| O11 — защита | Этап 8; BFM off, один Free edge rule, client-IP spoof test, CORS/лимиты/headers, общий NAT площадки и provider callbacks. |
| O12 — наблюдаемость/restore | Sentry alerts/получатель, uptime, heartbeat evidence; daily DB + отдельные Storage файлы, ключи и проверенное восстановление. Подробности ниже. |
| O13 — CI/releases | Сначала ручной повторяемый релиз и rollback. Обязательные hooks и release checks; секреты вне Git. Только затем включать проверенную автоматизацию. |
| O14 — Pages/SEO | Этап 9; static-first/shell, headers, экспорт языков, sitemap; добавить домен в Search Console/Bing и отправить sitemap index. |
| O15 — deep links | Настоящий Apple Team ID и Play app-signing SHA-256 в proof-файлах, JSON без redirect/auth/SPA; native intents и реальное открытие. |
| O16 — Expo tooling | Сверить текущие зависимости/engine, expo-doctor и device regression; старый список версий в backlog не выполнять вслепую. |
| O17 — native release | EAS production env, signing, Firebase/FCM/APNs, AAB/IPA, устройства, push/QR/maps/photo/audio/печать, store privacy/data safety. |
| O18 — E2E | Локальные/изолированные fixtures: browse→book→cancel, RSVP/QR, operator, monitor, auth/deletion, payment unavailable/live where appropriate; сохранить traces. |
| O19 — PWA scope | Сайт статический, без service worker/manifest и обещаний install/offline; сохранять уже принятое ограничение. |
| O20 — admin/support/smoke | Первый реальный admin, platform dashboard, settings/languages, production smoke и ответственный за поддержку; Crisp off→pilot→live только после проверки. |

### Первому администратору

После рабочей регистрации создать свой реальный аккаунт и подтвердить email.
В Supabase SQL Editor сначала найти его точный UUID в auth.users и связанную
строку profiles. Повысить **только выбранный** UUID через privileged SQL:

```sql
update public.profiles
set is_admin = true
where id = 'ВСТАВИТЬ_ПРОВЕРЕННЫЙ_UUID'::uuid
returning id, is_admin;
```

Должна измениться ровно одна ожидаемая строка. Проверить вход в admin console.
Не назначать роль через клиент, массовый UPDATE или тестовый аккаунт.

### Backup/monitoring до реальных клиентов

- `/health` и сайт: внешний HTTP-мониторинг каждые 5 min на подходящем Free
  плане, с фактическим получением алерта. `/health/live` — дополнительная диагностика.
- Настроить heartbeat по контракту success/`/fail` для каждого включённого worker.
  Проверить коммерческие условия провайдера. Throttle обычно 60 s, период/grace
  брать из DEPLOYMENT; частота worker tick не равна частоте heartbeat.
- Supabase Pro: ежедневные DB backup за 7 дней; либо доказанный автоматический
  ежедневный encrypted off-site export с минимум 7 копиями и missed-run alerts.
  Free-проект может приостанавливаться; это учитывается отдельно.
- Storage **файлы** копировать отдельно: DB backup хранит метаданные, не объекты.
  R2 возможен в пределах своей квоты, но bucket сам не запускает backup job.
- JWT/encryption/provider secrets — в отдельной зашифрованной резервной копии.
- Провести restore в scratch-проект: данные, Storage, ciphertext, auth и runtime.
  Зафиксировать дату, RPO/RTO, ответственного. PITR выбрать отдельно при необходимости.
- На VPS контролировать RAM/OOM, CPU, свободный диск, rotation и срок оплаты.
  Один snapshot хоста не заменяет backup удалённой Supabase.

### Native и поддержка

После размещения proof-файлов проверить из release-checkout:

```powershell
npm run verify:deep-links -- --url https://attnd.io
```

Не считать пустой Apple Team ID или только EAS fingerprint достаточным для
App Store/Play. EAS production env и credentials задаются отдельно от VPS/Pages.
Провайдеры social sign-in тоже настраиваются отдельно по [AUTH_PROVIDERS](AUTH_PROVIDERS.md).

Crisp включать через существующие настройки и master switch; сначала off,
затем проверенный pilot. Для ручных интеграционных тестов использовать только
согласованные aliases из [MANUAL_TEST_ACCOUNTS](MANUAL_TEST_ACCOUNTS.md);
не переносить их в production как реальных клиентов. Смена режима бота требует
проверки реальных server-side sessions/handoff и актуального knowledge bundle.

## 11. Следующие релизы, rollback и автоматизация

Записать SHA, API image ID, cloudflared digest, public build inputs и Pages
deployment ID в журнал релиза без секретов. Для обновления API:

1. Проверить актуальность backup и совместимость schema с новым/старым API.
2. Собрать новый tagged image вне VPS, передать tar и выполнить docker load.
3. Сохранить предыдущий release.env; поменять API_IMAGE на новый tag и
   SENTRY_RELEASE в backend.env на SHA этого релиза.
4. Выполнить `attnd up -d api`, readiness и smoke. Будет короткая пауза;
   одноузловая схема не обещает zero downtime. Проверить reconnect WebSocket.
5. При проблеме вернуть предыдущий tag и `attnd up -d api`. Старый image
   не удалять до окончания проверки. Откат API не откатывает миграции БД.
6. После успешного релиза удалить старый upload-tar и ненужные старые images
   выборочно, сохранив рабочий и rollback image. Не выполнять blind prune
   с удалением всех образов/volumes. Удаление старого token при ротации
   согласовывать с новым подключённым connector.

При изменении backend.env выполнить `attnd up -d --force-recreate api`:
обычный restart не перечитывает env_file. Для замены tunnel token после
его ротации пересоздать только cloudflared, проверить Healthy и публичный health.

Сайт: собрать новый production dist из того же согласованного релиза,
загрузить атомарно. При проблеме использовать Pages rollback к предыдущему
deployment; согласовать с API/schema. Не удалять локальные production env
и резервные ключи как часть очистки артефактов.

Автопубликация пока выключена: `.github/workflows/discoverability.yml`
требует repository variable DISCOVERY_DEPLOY_ENABLED=true. Перед включением:

- выбрать поддерживаемый Node (начальный ориентир Node 22, как в backend);
- проверить production build path и public env: текущий worker запускает
  `build:web`, поэтому защиту/production inputs нужно доказать или адаптировать;
- дать минимальный Pages deploy token и отдельный DISCOVERY_WORKER_TOKEN;
- проверить claim/build/deploy/fail/retry/rollback и отчёт в admin;
- учесть hourly polling, минуты GitHub, ограничения Pages и ручной urgent deploy;
- не включать второй pipeline для того же origin. Backend deployment этот
  workflow не делает.

Публикация UI-перевода в Storage меняет runtime UI, но SEO/sitemap меняются
только после следующей web-сборки. До включения CI обновления сайта
выполняются вручную; покупка сервера этого не автоматизирует.

## 12. Когда можно приглашать пользователей

- API readiness и важные сценарии проходят через публичный домен.
- Production DB/JWT/RLS проверены; нет dev plane, mock или sandbox redirect.
- Сайт, legal, consent/deletion, локали, SEO и ссылки проверены.
- Email/push работают в заявленных сценариях, администратор может управлять сервисом.
- Проверены restart/reboot, IP/edge limits, WebSocket reconnect и rollback.
- Настроены получатели алертов, ежедневные DB/Storage backup и состоялся restore drill.
- Для native пройдены отдельные O15–O17; web-релиз не доказывает готовность stores.

До этого можно завершать технические этапы и закрытый smoke, сохраняя
незавершённые go-live пункты открытыми. Все найденные расхождения исправлять
в основном [DEPLOYMENT](DEPLOYMENT.md), а не скрывать обходом проверок.
