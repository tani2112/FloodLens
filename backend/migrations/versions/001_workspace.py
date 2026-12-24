"""Adopt the original tables and create new workspace tables additively."""

import sqlalchemy as sa
from alembic import op

revision = "001_workspace"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    # This baseline adopts databases already initialized by older FastAPI versions.
    from backend.db import Base
    from backend.models import database, workspace  # noqa: F401

    Base.metadata.create_all(bind=bind, checkfirst=True)
    for name, table, columns in [
        ("ix_simulations_created_id", "simulations", ["created_at", "id"]),
        ("ix_simulations_scenario_status", "simulations", ["scenario_id", "status"]),
        ("ix_scenarios_study_area", "scenarios", ["study_area_id"]),
        ("ix_artifacts_run", "result_artifacts", ["simulation_id"]),
    ]:
        if not any(ix["name"] == name for ix in sa.inspect(bind).get_indexes(table)):
            op.create_index(name, table, columns)


def downgrade():
    raise RuntimeError(
        "This baseline includes existing projects. Restore the pre-upgrade backup to revert."
    )
