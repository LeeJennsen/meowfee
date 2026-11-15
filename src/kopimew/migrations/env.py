"""Alembic environment (async). The URL comes from the caller or from settings."""

import asyncio

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine

from kopimew.config import get_settings
from kopimew.db import Base

config = context.config
target_metadata = Base.metadata


def _url() -> str:
    return config.attributes.get("url") or get_settings().database_url


def _configure(connection=None, url=None) -> None:
    context.configure(
        connection=connection,
        url=url,
        target_metadata=target_metadata,
        render_as_batch=True,  # lets ALTERs work on SQLite too
        compare_type=True,
    )


def run_offline() -> None:
    _configure(url=_url())
    with context.begin_transaction():
        context.run_migrations()


async def run_online() -> None:
    engine = create_async_engine(_url())
    async with engine.connect() as conn:
        await conn.run_sync(lambda c: (_configure(connection=c), _run(c)))
    await engine.dispose()


def _run(_conn) -> None:
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    run_offline()
else:
    asyncio.run(run_online())
