"""Run the local API and Celery with one shared, explicit service configuration."""
from __future__ import annotations

import argparse
import ipaddress
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
from urllib.parse import urlsplit, urlunsplit

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from redis import Redis

BACKEND_DIR = Path(__file__).resolve().parent


def redis_at_host(url: str, host: str) -> str:
    parts = urlsplit(url)
    credentials = parts.netloc.rsplit("@", 1)[0] + "@" if "@" in parts.netloc else ""
    netloc = f"{credentials}{host}:{parts.port or 6379}"
    return urlunsplit(parts._replace(netloc=netloc))


def service_environment(source: dict[str, str], host: str) -> dict[str, str]:
    env = source.copy()
    database = make_url(env["DATABASE_URL"]).set(host=host)
    env["DATABASE_URL"] = database.render_as_string(hide_password=False)
    redis_url = env.get("REDIS_URL", "redis://127.0.0.1:6379/0")
    for key in ("REDIS_URL", "CELERY_BROKER_URL", "CELERY_RESULT_BACKEND"):
        env[key] = redis_at_host(env.get(key, redis_url), host)
    env["PYTHONUNBUFFERED"] = "1"
    return env


def docker_address() -> str:
    output = subprocess.check_output(
        ["wsl", "-d", "Ubuntu", "--exec", "hostname", "-I"], text=True, timeout=20
    )
    for item in output.split():
        try:
            address = ipaddress.ip_address(item)
        except ValueError:
            continue
        if address.version == 4:
            return str(address)
    raise RuntimeError("Ubuntu WSL has no IPv4 address. Start Docker first; see RUNNING.md.")


def check_services(env: dict[str, str], port: int) -> None:
    with socket.socket() as probe:
        if os.name == "nt":
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            probe.bind(("127.0.0.1", port))
        except OSError as exc:
            raise RuntimeError(f"Port {port} is unavailable. Stop the previous API or use --port 8001.") from exc
    engine = create_engine(env["DATABASE_URL"], connect_args={"connect_timeout": 5})
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    finally:
        engine.dispose()
    for key in ("CELERY_BROKER_URL", "CELERY_RESULT_BACKEND"):
        with Redis.from_url(env[key], socket_connect_timeout=5, socket_timeout=5) as client:
            client.ping()
    database = make_url(env["DATABASE_URL"])
    broker = urlsplit(env["CELERY_BROKER_URL"])
    print(f"PostgreSQL: {database.host}:{database.port or 5432}/{database.database}", flush=True)
    print(f"Celery Redis: {broker.hostname}:{broker.port or 6379}{broker.path}", flush=True)


def stop_children(children: list[subprocess.Popen], interrupted: bool) -> None:
    # A console Ctrl+C also reaches the children. Celery finishes its current job
    # on the first Ctrl+C; allow that warm shutdown instead of killing the job.
    for child in children:
        if child.poll() is None and not interrupted:
            child.terminate()
    try:
        for child in children:
            child.wait()
    except KeyboardInterrupt:
        print("Forced stop requested. Terminating remaining local processes.", flush=True)
        for child in children:
            if child.poll() is None:
                child.terminate()
        for child in children:
            child.wait()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--storage", choices=("windows", "docker"), default="windows")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--check", action="store_true", help="Check connections without starting processes")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    load_dotenv(BACKEND_DIR / ".env", override=False)
    try:
        host = docker_address() if args.storage == "docker" else "127.0.0.1"
        env = service_environment(dict(os.environ), host)
        check_services(env, args.port)
    except Exception as exc:
        # Connection errors may include credentials: print only our safe message.
        message = str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__
        print(f"Startup check failed: {message}. Check PostgreSQL/Redis and RUNNING.md.", file=sys.stderr)
        return 1
    if args.check:
        return 0
    commands = [
        [sys.executable, "-m", "celery", "-A", "app.tasks.celery_app.celery_app", "worker",
         "--loglevel=info", "-Q", env.get("PROCESSING_QUEUE_NAME", "video-processing"),
         "--pool=solo", "--concurrency=1", "--hostname=justpastlink-local@%h"],
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(args.port)],
    ]
    children: list[subprocess.Popen] = []
    interrupted = False
    try:
        for command in commands:
            children.append(subprocess.Popen(command, cwd=BACKEND_DIR, env=env))
        print(f"Starting site at http://127.0.0.1:{args.port}. Keep this window open. Ctrl+C stops both.", flush=True)
        while all(child.poll() is None for child in children):
            time.sleep(0.5)
        print("API or Celery exited. Stopping the paired process; check the error above.", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        interrupted = True
        print("Stopping. Celery may finish its current video; press Ctrl+C again to force stop.", flush=True)
        return 0
    finally:
        stop_children(children, interrupted)


if __name__ == "__main__":
    raise SystemExit(main())
