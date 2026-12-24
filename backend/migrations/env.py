"""Use the same DATABASE_URL as FastAPI. Do not persist credentials in configuration files."""

from alembic import context

from backend.db import Base, engine
from backend.models import database, workspace  # noqa: F401

with engine.connect() as connection:
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        render_as_batch=connection.dialect.name == "sqlite",
    )
    with context.begin_transaction():
        context.run_migrations()
