# Запуск JustPastLink в PowerShell

Все команды ниже предназначены для этой машины и проекта C:\Users\vanga\PycharmProjects\justpastlink-front. Код API использует префикс /api; страницы /videos открываются независимо от API.

## Рекомендуемый запуск: API и обработчик в одном окне

Для Windows PostgreSQL/Memurai (текущая база с аккаунтами):

    cd C:\Users\vanga\PycharmProjects\justpastlink-front\backend
    python run_local.py

Открыть http://127.0.0.1:8000. Оставить окно открытым. Скрипт проверяет порт, PostgreSQL и Redis, затем запускает API и Celery с одинаковым окружением. Если один процесс завершится, второй останавливается — ошибка будет видна в этом окне. Ctrl+C останавливает оба; Celery может сначала закончить текущее видео. Повторный Ctrl+C принудительно прерывает остановку.

Для Docker сначала запустить контейнеры и удерживать WSL открытым по инструкции ниже, затем:

    python run_local.py --storage docker

Проверка подключений без запуска: `python run_local.py --check`. Если порт 8000 занят другим приложением, можно использовать `python run_local.py --port 8001` и открыть http://127.0.0.1:8001. Дополнительно запускать отдельные API/Celery при работающем `run_local.py` не нужно.

На этой машине `localhost:6379` может разрешиться в IPv6 `::1`, который перенаправляется в Docker Redis, тогда как `127.0.0.1:6379` обслуживает Memurai. Поэтому в `.env` и примере используются явные адреса `127.0.0.1`; Docker выбирается явно через `--storage docker` или `Use-Docker.ps1`. Оба процесса всегда должны пользоваться одной парой PostgreSQL/Redis. Старые переменные PowerShell по-прежнему имеют приоритет над `.env` при ручном запуске.

`Queued` означает, что задача ещё не взята Celery. Docker Compose этого проекта запускает только PostgreSQL и Redis: сам обработчик видео запускается отдельно или через `run_local.py`. Если видео удалено из базы, оставшееся сообщение в Redis не может восстановить его; потребуется повторно добавить видео.

## Быстрый запуск с текущими Windows-службами

Это проверенный текущий вариант: PostgreSQL 18 и Memurai уже работают. Docker для него не нужен. Из PowerShell администратора, если службы остановлены:

    Start-Service postgresql-x64-18
    Start-Service Memurai

После изменения frontend, один раз собрать интерфейс:

    cd C:\Users\vanga\PycharmProjects\justpastlink-front\frontend
    npm.cmd ci
    npm.cmd run build

Окно 1 — API и собранный сайт:

    cd C:\Users\vanga\PycharmProjects\justpastlink-front\backend
    python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

Окно 2 — обработка новых видео:

    cd C:\Users\vanga\PycharmProjects\justpastlink-front\backend
    python -m celery -A app.tasks.celery_app.celery_app worker --loglevel=info -Q video-processing --pool=solo --concurrency=1

Открыть http://127.0.0.1:8000. Оба окна оставить открытыми; Ctrl+C останавливает соответствующий процесс.

В третьем окне проверить готовность:

    cd C:\Users\vanga\PycharmProjects\justpastlink-front\backend
    python check_runtime.py
    Invoke-RestMethod http://127.0.0.1:8000/healthz

check_runtime.py проверяет зависимости, PostgreSQL, Redis и наличие воркера нужной очереди. Наличие ключа Qwen выводится без его значения; генерация не проверяется.

## Docker Engine внутри Ubuntu WSL, без Docker Desktop

Установлены Docker Engine 29.4.3 и Docker Compose v5.1.3 в Ubuntu WSL 2. Windows-команда docker не установлена: выполнять ее нужно через wsl. Compose запускает PostgreSQL и Redis, а API и Celery работают в Windows.

Окно Docker — PowerShell:

    wsl -d Ubuntu -u root --exec systemctl start docker
    wsl -d Ubuntu --exec docker compose -f /mnt/c/Users/vanga/PycharmProjects/justpastlink-front/docker-compose.yml up -d --wait --wait-timeout 30 postgres redis
    wsl -d Ubuntu --exec docker compose -f /mnt/c/Users/vanga/PycharmProjects/justpastlink-front/docker-compose.yml ps
    wsl -d Ubuntu --exec sleep infinity

Последняя команда удерживает Ubuntu активной: оставь это окно открытым. Одни systemd-службы не удерживают WSL запущенной — см. [документацию Microsoft](https://learn.microsoft.com/en-us/windows/wsl/systemd). Флаг --wait ожидает здоровья контейнеров — [документация Docker](https://docs.docker.com/reference/cli/docker/compose/up/).

На этой машине одновременно есть Windows PostgreSQL/Memurai на 5432/6379 и контейнеры на тех же портах. Для однозначного подключения к контейнерам используй scripts/Use-Docker.ps1: он выставляет адрес Ubuntu WSL напрямую, не останавливая Windows-службы и не переписывая backend/.env.

В каждом окне API и Celery перед их запуском:

    cd C:\Users\vanga\PycharmProjects\justpastlink-front
    Set-ExecutionPolicy -Scope Process Bypass
    .\scripts\Use-Docker.ps1
    cd backend

Затем в окне API:

    python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

А в отдельном окне Celery, повторив подключение Use-Docker.ps1:

    python -m celery -A app.tasks.celery_app.celery_app worker --loglevel=info -Q video-processing --pool=solo --concurrency=1

Оба процесса должны использовать один вариант базы и Redis. Перед переключением останови ранее запущенные API и Celery через Ctrl+C.

База в контейнере была пустой; схема подготовлена 11 октября 2026, данные из Windows-базы не переносились. При выборе Docker понадобятся новые аккаунты. Для нового пустого Docker volume, после Use-Docker.ps1 и перехода в backend:

    python apply_sql_migrations.py

Для подключения к Windows-службам используй новое окно PowerShell без запуска Use-Docker.ps1. Адрес WSL может измениться после его перезапуска; тогда перезапусти API/Celery, повторив Use-Docker.ps1.

Состояние и логи Docker:

    wsl -d Ubuntu --exec docker compose -f /mnt/c/Users/vanga/PycharmProjects/justpastlink-front/docker-compose.yml ps
    wsl -d Ubuntu --exec docker compose -f /mnt/c/Users/vanga/PycharmProjects/justpastlink-front/docker-compose.yml logs --tail 100 postgres redis

Остановка контейнеров с сохранением данных:

    wsl -d Ubuntu --exec docker compose -f /mnt/c/Users/vanga/PycharmProjects/justpastlink-front/docker-compose.yml stop

Если WSL возвращает Wsl/Service/CreateInstance/CreateVm/HCS/0x800705aa, это ошибка ресурсов запуска виртуальной машины. В проверке она возникла временно, затем Docker успешно запустился. Освободи память и повтори запуск; Windows-службы позволяют пользоваться приложением без WSL.

## YouTube

Проверены метаданные короткого публичного ролика и скачивание аудио через FFmpeg. Включен установленный Node.js 22 как JavaScript runtime yt-dlp и добавлен EJS-компонент. Если понадобится обновление загрузчика:

    python -m pip install --upgrade "yt-dlp[default]"

Нужен Node.js 22+ в PATH. Это соответствует [инструкции yt-dlp по EJS](https://github.com/yt-dlp/yt-dlp/wiki/EJS).

## Режим разработки интерфейса

При запущенных API на 8000 и Celery можно открыть дополнительное окно:

    cd C:\Users\vanga\PycharmProjects\justpastlink-front\frontend
    npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort

Открыть http://127.0.0.1:5173. Vite проксирует только /api, страницы видео можно обновлять. VITE_API_URL можно оставить пустым; также поддерживаются старое значение http://localhost:8000 и новое http://127.0.0.1:8000/api.

## Qwen

Ключ хранится только в backend/.env: DASHSCOPE_API_KEY. После его изменения перезапусти API и Celery. Переменные текущего PowerShell имеют приоритет над .env; если задавал ключ в PowerShell и хочешь читать его из файла:

    Remove-Item Env:DASHSCOPE_API_KEY -ErrorAction SilentlyContinue

Ошибка `AllocationQuota.FreeTierOnly` означает, что бесплатная квота выбранной модели исчерпана или истекла. Сам ключ принимается: список моделей доступен, включая Qwen 3.7 и 3.8. Генерация через новые модели пока не проверена; их наличие в списке не подтверждает остаток квоты.

Для лекций, квизов и ответов по лекции первым кандидатом выбрана `qwen3.8-flash`. Альтернативы — `qwen3.7-flash` и `qwen3.7-plus`. В Singapore International у них заявлены отдельные пробные квоты. Сначала открой [Model Studio](https://modelstudio.console.alibabacloud.com/), выбери Singapore → Model usage → Free Quota, проверь остаток/дату и включи Free Quota Only для выбранной модели. Защита включается отдельно для каждой модели; переключатель старой модели не гарантирует защиту новой. [Официальные условия квот](https://www.alibabacloud.com/help/en/model-studio/new-free-quota).

Модель теперь можно менять без изменения кода. После проверки квоты добавь в backend/.env:

    QWEN_MODEL=qwen3.8-flash
    QWEN_ENABLE_THINKING=false

Или перед запуском в каждом из окон API и Celery:

    $env:QWEN_MODEL = "qwen3.8-flash"
    $env:QWEN_ENABLE_THINKING = "false"

Затем перезапусти оба процесса. Если переменные QWEN_MODEL/QWEN_ENABLE_THINKING уже выставлены в PowerShell, они имеют приоритет над файлом .env. Без настройки модели используется qwen3.8-flash. Thinking по умолчанию выключен для прямых ответов и меньшего ожидания; его можно включить значением true. Это [поддерживается гибридными моделями Qwen](https://www.alibabacloud.com/help/en/model-studio/deep-thinking).

Без работающей генерации Qwen транскрипция доступна, но обработка не сможет завершить лекцию и квиз. В первоначальном сквозном тесте только внешний ответ Qwen заменялся заготовкой в отдельном тестовом воркере; обычный воркер использует реальный Qwen.

## Развёрнутые лекции и новый режим чтения

Промпт теперь запрашивает подробную учебную главу и отдельный развёрнутый обзор. Для содержательной расшифровки ориентир — 2000–3500 слов лекции и 600–900 слов саммари; для длинной — до 5000 и 1200 соответственно. Для коротких источников объём уменьшается. Это ориентиры генерации, а не обещание точного количества слов: полнота источника и достоверность важнее объёма.

Новый интерфейс доступен и во вкладке Lecture, и на странице результата: обычная прокрутка, оглавление с прогрессом, время чтения, вкладка Study brief, таблицы, код и блоки NOTE/EXAMPLE/TIP/WARNING. Старые Markdown-лекции тоже отображаются новым рендерером. Их текст автоматически не перегенерируется; обновлённый промпт действует на новые генерации.

Интерфейс собран в frontend/dist. Чтобы применить новый промпт, перезапусти Celery и API обычными командами выше, затем обнови страницу браузера. Лимит ответа для лекции увеличен до 32768 токенов; обрезанный по лимиту ответ теперь вызывает понятную ошибку и не сохраняется как готовый материал.

Проверки дизайна выполнены на отдельном учебном образце с тестовыми API-ответами: оглавление, редактирование, вопрос к лекции, подсветка поиска, таблицы, акцентные блоки и мобильная ширина. Реальная генерация новым промптом требует доступной квоты Qwen и пока не проверена.

## Проверки после исправлений

- Сборка и линтер прошли.
- 4 регрессионных теста маршрутов и 4 существующих тестовые функции прошли.
- Прямое открытие и обновление /videos, деталей и результатов работают в собранном сайте и Vite.
- Новая загрузка через браузер прошла Redis, Celery, FFmpeg и настоящий Whisper. Дополнительная контрольная запись с английским голосом распознана корректно: язык en и ожидаемый текст о круговороте воды.
- Сохранение и показ лекции/квиза проверены на тестовых ответах Qwen; каталог с лекцией и поиск работают.
- Рабочие зависимости: npm audit --omit=dev сообщает 0 уязвимостей. Этот результат не относится к отдельному аудиту инструментов разработки.
- Тестовые аккаунты, видео, результаты и загруженные файлы удалены. Старые видео и задания не восстанавливались.

Тесты маршрутов из backend:

    python -m unittest tests.test_routing -v

## Проверка очереди 11 октября 2026

После закрепления IPv4 сайт ответил HTTP 200, `/healthz` — `ok`, диагностика обнаружила один Celery worker очереди `video-processing`. Безвредная контрольная задача прошла Redis → Celery → результат. В Docker Redis остались сообщения для видео 35/36 и заданий 44/45, но соответствующих записей уже нет в PostgreSQL; сообщения не переносились и старые видео не восстанавливались. Для этих двух роликов нужно повторно добавить ссылки. Эта проверка не вызывает Qwen и не подтверждает текущую квоту модели.

## Исправление конспекта и прогресса чтения

Для лекции видео 37 восстановлены заголовок и конспект (356 слов) из уже сохранённого ответа Qwen. Повторная генерация не запускалась. Причиной была недопустимая escape-последовательность в JSON; ранее ошибочный ответ целиком попадал в content, а summary оставался пустым. Теперь ответ проверяется до записи: title, summary и content должны быть непустыми строками. Исправляются только однозначные ошибки экранирования; повреждённый или неполный ответ вызывает ошибку этапа и штатный повтор вместо сохранения пустого конспекта. Для новых лекций включён [JSON Object режим Qwen](https://www.alibabacloud.com/help/en/model-studio/qwen-structured-output).

Прогресс чтения заново подключается при появлении текста после переключения вкладок. Оглавление подсвечивает текущий раздел и прокручивается внутри своего списка; рядом с прогрессом показан оставшийся процент. Проверены начальная загрузка, возврат из Study brief, 100% в конце, прокрутка назад, мобильный экран и страница результата.

После обновления кода перезапустить `python run_local.py`, чтобы Celery загрузил новый парсер ответа Qwen. Уже восстановленный конспект и собранный интерфейс доступны после обновления страницы.

## Опубликованный сайт Vercel

Интерфейс: https://justpastlink.vercel.app. Команды запуска API, публичного туннеля и обновления деплоя: [VERCEL-DEPLOYMENT.md](VERCEL-DEPLOYMENT.md).
