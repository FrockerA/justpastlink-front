# Vercel + обработка на этом ПК

Обновлено и запущено 12 октября 2026: https://justpastlink.vercel.app

Проект: `frockeras-projects/justpastlink`. Интерфейс React/Vite размещён на Vercel. FastAPI, Celery/Whisper, PostgreSQL, Redis и файлы остаются на Windows-компьютере. Сайт обращается к API через HTTPS-туннель Cloudflare. Когда ПК, API или туннель выключены, интерфейс открывается, но вход, загрузка и обработка недоступны.

## Текущее состояние

- Production deployment: `dpl_k6R3Vbq6bhAKtS8TgWRWsBMnDkiD`, статус `READY`.
- Постоянный адрес интерфейса: https://justpastlink.vercel.app
- Временный API: https://pmid-perhaps-sections-adoption.trycloudflare.com/api
- API и Celery запущены через `backend/run_local.py` с Windows PostgreSQL/Memurai.
- `CORS_ORIGINS` в `backend/.env` дополнен точным адресом сайта, локальные адреса сохранены.
- `VITE_API_URL` установлен в Production environment проекта Vercel. Ключ Qwen, пароль PostgreSQL и SECRET_KEY остаются на ПК.
- Через обычную регистрацию временного аккаунта проверены вход, повторное открытие страницы, запросы профиля и списка видео с Vercel на реальный API. Тестовые аккаунты удалены.
- Проверены `/healthz`, CORS, отказ без авторизации, обработка тестовой задачи очереди Celery. Генерация нового видео через Qwen в ходе деплоя не запускалась.

## Запуск после перезагрузки ПК

Сейчас процессы уже запущены. Не запускай вторую копию API поверх первой.

Окно 1 — сервер и обработчик:

```powershell
cd C:\Users\vanga\PycharmProjects\justpastlink-front\backend
python run_local.py
```

Окно 2 — публичный туннель (порт должен совпадать с API):

```powershell
cd C:\Users\vanga\PycharmProjects\justpastlink-front
.\.tools\cloudflared.exe tunnel --url http://127.0.0.1:8000 --no-autoupdate
```

Скопируй HTTPS-адрес, напечатанный Cloudflare. При каждом новом запуске туннеля он меняется. Оба окна оставить открытыми; Ctrl+C останавливает соответствующий процесс.

Окно 3 — обновить адрес API и пересобрать сайт. В примере `NEW-TUNNEL` нужно заменить адресом из окна 2:

```powershell
cd C:\Users\vanga\PycharmProjects\justpastlink-front
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Publish-Vercel.ps1 -ApiUrl 'https://NEW-TUNNEL.trycloudflare.com'
```

Скрипт сначала проверит доступность API и соответствие проекта Vercel, затем обновит `VITE_API_URL` и опубликует текущий frontend. Адрес сайта `justpastlink.vercel.app` сохранится. Этот же скрипт подходит для публикации изменений интерфейса с текущим адресом туннеля.

Windows PostgreSQL/Memurai должны работать. Команды служб и вариант Docker без Docker Desktop — в [RUNNING.md](RUNNING.md). Для выбранного Windows-варианта Docker не требуется.

## Настройки публикации

| Параметр | Значение |
| --- | --- |
| Способ публикации | CLI из каталога `frontend` |
| Root Directory в текущем Vercel-проекте | `.` (загружается только содержимое `frontend`) |
| Framework | Vite |
| Node.js | 22.x |
| Install | `npm ci` |
| Build | `npm run build` |
| Output | `dist` |
| VITE_API_URL | Публичный HTTPS-адрес API, допускается окончание `/api` |

`frontend/vercel.json` содержит маршрутизацию SPA, поэтому прямые ссылки вроде `/videos/37?tab=lecture` открываются. Сборка в Vercel отклоняет пустой, HTTP или localhost-адрес API. Локальная сборка использует `/api`, как раньше.

`frontend/.vercelignore` исключает локальные env-файлы, `.git`, `.vercel`, логи, `node_modules` и `dist`. `.tools/` и `.vercel/` исключены из корневого Git. Портативный cloudflared 2026.10.0 скачан из официального релиза; SHA256 сверен с метаданными релиза.

Git-автодеплой не подключён. Опубликованы файлы текущей рабочей копии, включая незакоммиченные исправления. Если позже подключать корневой репозиторий через Git, Root Directory нужно изменить на `frontend`.

## Вход CLI и привязка на другой машине

Официальный CLI авторизован на этом ПК. После выхода или на другой машине:

```powershell
npx.cmd --yes vercel@63.1.2 login
cd C:\Users\vanga\PycharmProjects\justpastlink-front\frontend
npx.cmd --yes vercel@63.1.2 link --project justpastlink --scope frockeras-projects --non-interactive --yes
```

## Ограничения временной схемы

Quick Tunnel предназначен для временного доступа: адрес меняется при перезапуске, гарантии непрерывной работы нет. Для постоянного адреса API нужен именованный туннель с доменом либо отдельный сервер.

API доступен из интернета, регистрация открыта. Вход в существующий аккаунт требует пароль; зарегистрированные пользователи могут запускать обработку на этом ПК. Такой временный публичный доступ согласован в чате.

После остановки туннеля удалённый доступ к API закрывается. При остановке только сервера публичный туннель будет возвращать ошибку соединения.

Документация: [Vite на Vercel](https://vercel.com/docs/frameworks/frontend/vite), [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/get-started/), [официальные загрузки Cloudflare](https://developers.cloudflare.com/tunnel/downloads/).
