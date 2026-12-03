# Лидер

Внутренняя система контроля этапов строительных работ (ООО «Лидер»).

Стек: Vite + React + TypeScript, TanStack Router / Query, Supabase, shadcn/ui.

## Запуск

```bash
npm install
npm run dev
```

Откройте http://localhost:8080. Нужен файл `.env` с `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY`.

## Запуск в Docker

Compose запускает фронтенд на http://127.0.0.1:8080. Для подключения используйте URL действующего Supabase, доступный браузеру. Порт и адрес привязки задаются через `LIDER_PORT` и `LIDER_BIND_ADDRESS`.

### Образ из GitHub Container Registry

На сервере достаточно файла `compose.prod.yaml`. Для приватного пакета выполните `docker login ghcr.io` с токеном GitHub с правом `read:packages` и доступом к пакету.

```bash
docker compose -f compose.prod.yaml pull
docker compose -f compose.prod.yaml up -d --wait
```

Для обновления повторите эти команды. Для запуска заданной версии или отката укажите в `LIDER_IMAGE` полный адрес образа с тегом `sha-<commit>` или digest вида `ghcr.io/serkostrov/ooo-lider@sha256:<digest>`.

### Локальная сборка

Создайте `.env` по образцу `.env.example`. Задайте адрес Supabase и его клиентский ключ `sb_publishable_…` или старый ключ `anon`. Для Telegram укажите `VITE_TELEGRAM_BOT_USERNAME` без `@`.

```bash
docker compose -f compose.prod.yaml -f compose.build.yaml up -d --wait
```

Vite включает эти параметры в статические файлы при сборке. При изменении адреса, ключа или имени бота пересоберите образ. Серверные ключи Supabase и токены Telegram предназначены для окружения бэкенда.

### GitHub Actions

В настройках репозитория в **Settings → Secrets and variables → Actions → Variables** добавьте `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` и при необходимости `VITE_TELEGRAM_BOT_USERNAME`.

На pull request в `main` workflow собирает тестовый образ и проверяет его запуск. После push в `main` или ручного запуска workflow из этой ветки GitHub Actions проверяет и публикует production-образ для `linux/amd64` с тегами `main` и `sha-<commit>`.

## Скрипты

| Команда | Назначение |
| --- | --- |
| `npm run dev` | Dev-сервер |
| `npm run build` | Проверка типов + сборка в `dist/` |
| `npm run preview` | Превью сборки |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |
