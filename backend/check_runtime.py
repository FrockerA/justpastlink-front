"""Check local dependencies without generating content or changing data."""
import importlib.util
import shutil
import sys

from sqlalchemy import text
import redis

from app.core.config import settings
from app.core.database import engine
from app.tasks.celery_app import celery_app


def main() -> int:
    failures = []
    for module in ('fastapi', 'uvicorn', 'celery', 'redis', 'psycopg2', 'torch', 'whisper', 'yt_dlp', 'yt_dlp_ejs'):
        available = importlib.util.find_spec(module) is not None
        print(f'{module}: {"OK" if available else "MISSING"}')
        if not available:
            failures.append(module)
    for binary in ('ffmpeg', 'ffprobe', 'node'):
        available = shutil.which(binary) is not None
        print(f'{binary}: {"OK" if available else "MISSING"}')
        if not available:
            failures.append(binary)
    try:
        with engine.connect() as connection:
            connection.execute(text('SELECT 1'))
        print('PostgreSQL: OK')
    except Exception as exc:
        print(f'PostgreSQL: FAILED ({type(exc).__name__})')
        failures.append('PostgreSQL')
    try:
        redis.Redis.from_url(settings.redis_url, socket_connect_timeout=3, socket_timeout=3).ping()
        print('Redis: OK')
    except Exception as exc:
        print(f'Redis: FAILED ({type(exc).__name__})')
        failures.append('Redis')
    try:
        replies = celery_app.control.inspect(timeout=3).active_queues() or {}
        workers = [name for name, queues in replies.items()
                   if any(queue['name'] == settings.processing_queue_name for queue in queues)]
        print(f'Celery ({settings.processing_queue_name}): {len(workers)} worker(s)')
        if not workers:
            failures.append('Celery worker')
    except Exception as exc:
        print(f'Celery: FAILED ({type(exc).__name__})')
        failures.append('Celery worker')
    print(f"Qwen model: {settings.qwen_model}; thinking: {settings.qwen_enable_thinking}")
    import os
    print('Qwen key: configured; generation not checked' if os.getenv('DASHSCOPE_API_KEY')
          else 'Qwen key: missing; add DASHSCOPE_API_KEY to backend/.env')
    if failures:
        print('Not ready: ' + ', '.join(failures))
        return 1
    print('Local runtime ready. Qwen generation is a separate check.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
