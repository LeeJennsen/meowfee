# Everyday commands. `make help` lists them.
.DEFAULT_GOAL := help
.PHONY: help install dev test test-pg lint fmt check migration migrate up down logs scale

help:  ## show this help
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[1m%-11s\033[0m %s\n", $$1, $$2}'

install:  ## install dependencies (incl. dev tools) and the git hook
	uv sync
	uv run pre-commit install || true

dev:  ## run locally with auto-reload (SQLite, http://localhost:8000)
	uv run meowfee serve --reload --port 8000

test:  ## run the test suite (SQLite)
	uv run pytest

test-pg:  ## run the test suite against PostgreSQL (needs MEOWFEE_TEST_DATABASE_URL)
	@test -n "$$MEOWFEE_TEST_DATABASE_URL" || (echo "set MEOWFEE_TEST_DATABASE_URL=postgresql+asyncpg://..." && exit 1)
	uv run pytest

lint:  ## lint and check formatting
	uv run ruff check src tests
	uv run ruff format --check src tests

fmt:  ## auto-fix lint issues and format
	uv run ruff check --fix src tests
	uv run ruff format src tests

check: lint test  ## everything CI runs

migration:  ## create a migration from model changes: make migration m="add x"
	uv run alembic revision --autogenerate -m "$(m)"

migrate:  ## apply migrations to MEOWFEE_DATABASE_URL
	uv run meowfee migrate

up:  ## start the full stack in Docker (app + Postgres + Redis + Caddy)
	@test -f .env || (cp .env.example .env && echo "Created .env — set POSTGRES_PASSWORD, then run make up again" && exit 1)
	docker compose up -d --build

down:  ## stop the Docker stack (data is kept)
	docker compose down

logs:  ## follow app logs
	docker compose logs -f app

scale:  ## run N app instances: make scale n=3
	docker compose up -d --scale app=$(n)
