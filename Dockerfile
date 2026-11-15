# syntax=docker/dockerfile:1.7
# ── build: install dependencies + the app into a self-contained virtualenv ────
FROM python:3.12-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.13.7 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_PROJECT_ENVIRONMENT=/app/.venv
WORKDIR /app
# Dependencies first: this layer is cached until uv.lock changes.
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project
COPY README.md alembic.ini ./
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-editable

# ── runtime: just Python + the virtualenv, running as a non-root user ─────────
FROM python:3.12-slim AS runtime
ARG VERSION=dev
LABEL org.opencontainers.image.title="kopimew" \
      org.opencontainers.image.description="A private app for two" \
      org.opencontainers.image.version="${VERSION}"
# Tesseract reads receipt photos on the server (English + Malay), offline.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-msa \
 && rm -rf /var/lib/apt/lists/* \
 && python -m pip uninstall -y pip setuptools wheel 2>/dev/null || true   # not needed at runtime: less to attack
RUN groupadd --system --gid 10001 kopimew \
 && useradd --system --uid 10001 --gid kopimew --home /app --shell /usr/sbin/nologin kopimew \
 && mkdir -p /data/media && chown -R kopimew:kopimew /data
COPY --from=build --chown=kopimew:kopimew /app/.venv /app/.venv
ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    KOPIMEW_ENV=prod \
    KOPIMEW_HOST=0.0.0.0 \
    KOPIMEW_PORT=8000 \
    KOPIMEW_MEDIA_DIR=/data/media \
    KOPIMEW_DATABASE_URL=sqlite+aiosqlite:////data/kopimew.db \
    KOPIMEW_LOG_JSON=true
WORKDIR /app
USER kopimew
VOLUME ["/data"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=2).status == 200 else 1)"]
ENTRYPOINT ["kopimew"]
CMD ["serve"]
