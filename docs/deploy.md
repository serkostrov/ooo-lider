# Деплой фронтенда

## Как работает деплой

1. [Build Docker image](../.github/workflows/build_image.yml) собирает и проверяет образ. При запуске на `push` в `main` или вручную из `main` он публикует production-образ `linux/amd64` в GitHub Container Registry с тегами `main` и `sha-<commit>`.
2. [Deploy frontend](../.github/workflows/deploy_frontend.yml) запускается вручную из `main` через `workflow_dispatch`. GitHub Actions проверяет ключ SSH-сервера и входит под пользователем `deploy`.
3. OpenSSH запускает команду, закреплённую за ключом в `authorized_keys`. Она через `sudo` вызывает `/usr/local/sbin/deploy-frontend`. Скрипт обновляет только сервис `frontend` из `/srv/frontend/compose.yml`.
4. Docker Compose скачивает указанный в конфигурации образ, пересоздаёт контейнер при изменении образа или конфигурации и ждёт готовности до 120 секунд. Для штатного образа готовность проверяется по `/healthz`. Автоматического отката нет. [Документация Docker Compose](https://docs.docker.com/reference/cli/docker/compose/up/)

При стандартном `ghcr.io/serkostrov/ooo-lider:main` деплой использует образ, на который тег `main` указывает в момент скачивания. Перед деплоем нужного коммита дождитесь успешной публикации. Supabase и другие сервисы обновляются отдельно.

## Подготовка сервера

На сервере нужны Docker с плагином `docker compose`, OpenSSH и `sudo`. SSH-адрес должен быть доступен GitHub Actions. Команды настройки выполняйте из действующей административной сессии.

Поместите [production-конфигурацию из репозитория](../compose.prod.yaml) на сервер под именем `/srv/frontend/compose.yml`. Если файл уже есть, убедитесь, что в нём есть сервис `frontend` с нужным образом и сохранены действующие настройки порта и адреса. Опциональные `LIDER_IMAGE`, `LIDER_BIND_ADDRESS` и `LIDER_PORT` можно задать в `/srv/frontend/.env`, если Compose-файл использует эти переменные.

Для приватного пакета войдите в GHCR на сервере от root. Введите в поле пароля GitHub PAT (classic) с правом `read:packages`. Аккаунту токена нужен доступ к пакету. Учётные данные использует серверный Docker при каждом обновлении. [Документация GHCR](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry)

```bash
sudo -H docker login ghcr.io --username GITHUB_LOGIN
```

### Пользователь и скрипт

На сервере создайте отдельного пользователя без членства в группе `docker` и установите скрипт. Если пользователь уже создан, используйте его существующий домашний каталог при настройке ключа.

```bash
id deploy >/dev/null 2>&1 || sudo useradd --create-home --home-dir /home/deploy --shell /bin/sh deploy

sudo tee /usr/local/sbin/deploy-frontend >/dev/null <<'EOF'
#!/bin/sh
set -eu
cd /srv/frontend
exec docker compose -f compose.yml up -d \
  --no-deps --no-build --pull always --wait --wait-timeout 120 frontend
EOF

sudo chown root:root /usr/local/sbin/deploy-frontend
sudo chmod 0755 /usr/local/sbin/deploy-frontend
sudo visudo -f /etc/sudoers.d/deploy-frontend
```

В `visudo` добавьте правило. `NOPASSWD` позволяет запускать скрипт из CI, а `""` разрешает вызов только без аргументов. Ограничьте запись для `deploy` в сам скрипт, Compose-файл, `.env`, подключаемые конфигурации и каталоги, через которые их можно подменить. Эти файлы обрабатываются с правами root. [Синтаксис sudoers](https://www.sudo.ws/docs/man/1.9.14/sudoers.man.pdf#page=21)

```sudoers
deploy ALL=(root) NOPASSWD: /usr/local/sbin/deploy-frontend ""
```

### SSH-ключ GitHub Actions

На локальном компьютере, в закрытом каталоге вне репозитория, создайте пару ключей. Если для деплоя уже есть выделенная пара, используйте её и выполните только `printf` из каталога с ключами.

```bash
umask 077
ssh-keygen -t ed25519 -C "github-deploy" -f deploy_key -N ""
printf 'restrict,command="sudo -n -H /usr/local/sbin/deploy-frontend" %s\n' \
  "$(cat deploy_key.pub)"
```

На сервере добавьте в `authorized_keys` строку, которая начинается с `restrict,command=`, целиком. `command` закрепляет скрипт за ключом, а `restrict` отключает проброс портов и выделение терминала. Этот ключ запускает деплой при каждом успешном подключении. [Опции `authorized_keys`](https://man.openbsd.org/sshd.8)

```bash
sudo install -d -o deploy -g "$(id -gn deploy)" -m 0700 /home/deploy/.ssh
sudo touch /home/deploy/.ssh/authorized_keys
sudo chmod 0600 /home/deploy/.ssh/authorized_keys
sudoedit /home/deploy/.ssh/authorized_keys
```

## Настройка GitHub Actions

### Ключ SSH-сервера

`DEPLOY_KNOWN_HOSTS` содержит публичный ключ SSH-сервера. GitHub Actions сверяет его во время подключения и прерывает деплой, если ключ сервера отличается. `DEPLOY_SSH_KEY` содержит приватный ключ клиента, которым GitHub Actions аутентифицируется как `deploy`. [Проверка ключей сервера в OpenSSH](https://man.openbsd.org/ssh.1)

В доверенной административной сессии на сервере подставьте внешний адрес и порт, которые будет использовать GitHub Actions. Команда рассчитана на стандартный ключ хоста ED25519. Если `sshd` использует другой файл ключа, подставьте путь к соответствующему публичному ключу.

```bash
host='server.example.com'
port=22
host_entry="$host"
if [ "$port" != 22 ]; then
  host_entry="[$host]:$port"
fi

sudo awk -v host="$host_entry" '{print host, $1, $2}' \
  /etc/ssh/ssh_host_ed25519_key.pub
```

Сохраните строку целиком. Для порта `22` она начинается с `server.example.com ssh-ed25519`, для нестандартного порта, например `2222`, с `[server.example.com]:2222 ssh-ed25519`.

### Секреты и переменные репозитория

Откройте **Settings → Secrets and variables → Actions** в репозитории GitHub.

| Вкладка | Имя | Значение |
| --- | --- | --- |
| Secrets | `DEPLOY_HOST` | Домен или IP SSH-сервера без порта |
| Secrets | `DEPLOY_USER` | `deploy` |
| Secrets | `DEPLOY_SSH_KEY` | Полное содержимое приватного файла `deploy_key`, включая начальную и конечную строки |
| Secrets | `DEPLOY_KNOWN_HOSTS` | Строка с публичным ключом хоста из предыдущего шага |
| Variables | `DEPLOY_PORT` | SSH-порт, по умолчанию `22` |
| Variables | `VITE_SUPABASE_URL` | URL Supabase, доступный браузеру |
| Variables | `VITE_SUPABASE_PUBLISHABLE_KEY` | Публичный клиентский ключ Supabase |
| Variables | `VITE_TELEGRAM_BOT_USERNAME` | Имя бота без `@`, если используется Telegram |

Переменные `VITE_*` применяются при сборке образа. После их изменения запустите **Build Docker image** из `main` и дождитесь публикации образа перед деплоем.

## Запуск и проверка

На сервере проверьте правило `sudo` и конфигурацию Compose из рабочего каталога деплоя. `config --images` показывает, какой образ будет скачан.

```bash
sudo visudo -c
sudo -l -U deploy
cd /srv/frontend
sudo -H docker compose -f compose.yml config --quiet
sudo -H docker compose -f compose.yml config --images frontend
```

Когда workflow появится в `main`, откройте **Actions → Deploy frontend → Run workflow**, выберите ветку `main` и запустите деплой. После успешного запуска проверьте состояние контейнера на сервере и откройте рабочий URL приложения. [Ручной запуск GitHub Actions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

```bash
cd /srv/frontend
sudo -H docker compose -f compose.yml ps frontend
```

| Ошибка | Что проверить |
| --- | --- |
| `Host key verification failed` | Адрес, формат порта и ключ хоста в `DEPLOY_KNOWN_HOSTS`. После смены ключа получите новую строку из доверенной сессии. |
| `Permission denied (publickey)` | Пользователя, соответствие приватного ключа публичному и права на `.ssh` и `authorized_keys`. |
| `sudo: a password is required` | Строку запуска в `authorized_keys` и вывод `sudo -l -U deploy`. |
| `denied` или `unauthorized` от GHCR | Доступ аккаунта к пакету, срок действия токена и вход в GHCR на сервере от root. |
| Контейнер не прошёл проверку готовности | Вывод `docker compose ps frontend` и логи `docker compose logs --tail=100 frontend` из `/srv/frontend`. |

## Откат

Если серверный Compose использует `LIDER_IMAGE`, задайте в `/srv/frontend/.env` полный адрес ранее проверенного образа с тегом `sha-<commit>` или с digest вида `ghcr.io/serkostrov/ooo-lider@sha256:<digest>`. Повторите **Deploy frontend**. Для возврата к текущему `main` восстановите прежнее значение `LIDER_IMAGE` или удалите переопределение, если Compose по умолчанию использует `:main`.
