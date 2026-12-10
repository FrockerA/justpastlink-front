# justpastlink

Windows PowerShell quick start, including Docker Engine in Ubuntu WSL: [RUNNING.md](RUNNING.md).

Full-stack app split into two top-level workspaces:

```text
backend/   FastAPI app, migrations, Python requirements, Celery tasks
frontend/  React + Vite + TypeScript app
```

## What Runs Where

- FastAPI receives uploads and returns API responses.
- PostgreSQL stores users, videos, processing jobs, transcripts, lectures, and quizzes.
- Redis is the Celery broker/result backend.
- Celery worker processes videos in the background.
- Frontend talks to FastAPI through Vite proxy in development.

## Requirements

Install these before first run:

- Python 3.11 or 3.12
- Node.js 22+ and npm (also used by yt-dlp for YouTube JavaScript challenges)
- Docker Desktop, or local PostgreSQL + Redis
- FFmpeg with `ffmpeg` and `ffprobe` available in PATH
- A DashScope API key for Qwen generation

On Windows, FFmpeg can be installed with:

```powershell
winget install Gyan.FFmpeg
```

Restart the terminal after installing FFmpeg, then check:

```bash
ffmpeg -version
ffprobe -version
```

## 1. Start PostgreSQL And Redis

Recommended local setup:

```bash
docker compose up -d postgres redis
```

This starts:

- PostgreSQL on `localhost:5432`
- Redis on `localhost:6379`

If you do not use Docker, start your own PostgreSQL and Redis services and update `backend/.env` accordingly.

## 2. Configure Backend Environment

Create a local env file:

```bash
cd backend
cp .env.example .env
```

For Windows PowerShell:

```powershell
cd backend
Copy-Item .env.example .env
```

Default local values work with `docker-compose.yml`:

```env
DATABASE_URL=postgresql://postgres:123@localhost:5432/justpastlink
REDIS_URL=redis://localhost:6379/0
CELERY_BROKER_URL=redis://localhost:6379/0
CELERY_RESULT_BACKEND=redis://localhost:6379/0
PROCESSING_QUEUE_NAME=video-processing
```

You must set:

```env
DASHSCOPE_API_KEY=your_key_here
SECRET_KEY=replace_this_for_real_deployments
```

Optional for local smoke tests without Redis/Celery:

```env
PROCESSING_TASK_ALWAYS_EAGER=true
```

Use that only for quick local checks. Normal development should use Redis + Celery worker.

## 3. Install Backend Dependencies

From `backend/`:

```bash
python -m venv .venv
.venv\Scripts\activate
python -m pip install --upgrade pip
pip install -r requirements.txt
```

On macOS/Linux activation is:

```bash
source .venv/bin/activate
```

## 4. Apply Database Migrations

From `backend/`:

```bash
python apply_sql_migrations.py
```

This creates/updates the PostgreSQL tables, including the processing job fields used by Celery diagnostics.

## 5. Run Backend API

Open a terminal in `backend/` with the virtualenv activated:

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

API will run on:

```text
http://127.0.0.1:8000
```

## 6. Run Celery Worker

Open a second terminal in `backend/` with the same virtualenv activated:

```bash
celery -A app.tasks.celery_app.celery_app worker --loglevel=info -Q video-processing --pool=solo
```

This worker consumes jobs from Redis. If it is not running, uploads can be queued, but videos will not be processed.

## 7. Run Frontend

Open a third terminal:

```bash
cd frontend
npm install
npm run dev
```

Frontend runs on:

```text
http://localhost:5173
```

Vite proxies `/api` requests to `http://127.0.0.1:8000`. Page routes such as `/videos` stay in the frontend.

## Processing Flow

When a user uploads a file or submits a YouTube link:

1. FastAPI validates the input.
2. FastAPI creates a `videos` row.
3. FastAPI creates or reuses an idempotent `processing_jobs` row.
4. FastAPI sends a Celery task to Redis.
5. Celery worker picks up the task.
6. The worker runs stages:
   - `download`
   - `transcribe`
   - `summarize`
   - `quiz`
7. Each stage stores start time, finish time, duration, attempts, and error code/message.
8. Frontend polls status and shows progress, ETA, and failed stage details.

## Useful URLs

- Processing status: `GET /api/processing/{video_id}/status`
- Job diagnostics: `GET /api/processing/{video_id}/diagnostics`
- Videos list: `GET /api/videos/`

## Common Problems

### Redis is not running

Symptom: upload fails with a queue/Celery/Redis error.

Fix:

```bash
docker compose up -d redis
```

Then restart the Celery worker.

### Celery worker is not running

Symptom: video stays in `queued`.

Fix:

```bash
cd backend
.venv\Scripts\activate
celery -A app.tasks.celery_app.celery_app worker --loglevel=info -Q video-processing
```

### FFmpeg is missing

Symptom: YouTube download or transcription fails.

Fix: install FFmpeg and verify:

```bash
ffmpeg -version
ffprobe -version
```

### PostgreSQL is not reachable

Symptom: backend fails at startup or migrations fail.

Fix:

```bash
docker compose up -d postgres
```

Check that `DATABASE_URL` in `backend/.env` matches the running database.

### PowerShell blocks npm

Symptom: `npm` cannot load `npm.ps1`.

Use:

```powershell
npm.cmd run dev
npm.cmd run build
```

## Production-Style Local Run

Build frontend:

```bash
cd frontend
npm run build
```

Run backend:

```bash
cd ../backend
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

When `frontend/dist` exists, FastAPI serves the built frontend from the backend process.

Production still needs PostgreSQL, Redis, and a Celery worker running separately.

## Render Deployment

The repository includes `render.yaml` for a multi-service Render deployment:

- `justpastlink-web`: FastAPI API plus the built Vite frontend.
- `justpastlink-worker`: Celery worker for video processing.
- `justpastlink-db`: Render Postgres.
- `justpastlink-redis`: Render Key Value for Celery broker/results.

Create the deployment from Render Blueprints and point it at this repository. The web service build command installs backend production dependencies, builds `frontend/dist`, runs SQL migrations in `preDeployCommand`, and starts FastAPI on Render's `$PORT`. The worker installs the same backend production dependencies and starts Celery on the `video-processing` queue.

Render will prompt for these secret values because they are marked with `sync: false` in `render.yaml`:

```env
DASHSCOPE_API_KEY=
S3_BUCKET_NAME=
S3_ENDPOINT_URL=
S3_REGION_NAME=
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
```

Use an S3-compatible bucket, such as AWS S3, Cloudflare R2, Backblaze B2, or Supabase Storage. In production `STORAGE_BACKEND=s3`, so uploads are written to object storage and the worker downloads them before transcription. This is required because Render service filesystems are not shared between the web service and a separate background worker.

For local development, keep:

```env
STORAGE_BACKEND=local
UPLOAD_DIR=uploads
```

If you deploy under a custom domain or Render assigns a different `onrender.com` hostname, update `CORS_ORIGINS` on the web service. When FastAPI serves the built frontend from the same origin, `VITE_API_URL` should stay empty in production.

## Notes

The project stores quiz data in the `quizzes` table as a JSON payload per video. The old `quiz_questions` table is removed by migration `010_drop_quiz_questions.up.sql`.
