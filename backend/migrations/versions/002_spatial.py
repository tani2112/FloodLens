"""GiST index for area intersection on PostGIS. SQLite keeps JSON bounds."""

from alembic import op

revision = "002_spatial"
down_revision = "001_workspace"
branch_labels = depends_on = None


def upgrade():
    if op.get_bind().dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
        op.execute("""CREATE INDEX IF NOT EXISTS ix_study_footprint ON study_areas USING gist
            (ST_MakeEnvelope((bbox->>0)::float8,(bbox->>1)::float8,
                             (bbox->>2)::float8,(bbox->>3)::float8,4326))""")


def downgrade():
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP INDEX IF EXISTS ix_study_footprint")
