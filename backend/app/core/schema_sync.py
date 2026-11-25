"""
Lightweight startup schema sync.

SQLAlchemy's `create_all()` creates missing TABLES but never adds missing
COLUMNS to tables that already exist. Databases created by earlier versions
of this app were therefore missing columns added later (current_status, plan,
ai_credits, notification_prefs, ...), causing 500s on signup/login.

This adds any model column that is absent from the live table using
`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. New columns are added nullable so
existing rows remain valid; application code already tolerates NULL via
`or` defaults. A real Alembic migration can replace this later.
"""

import logging

from sqlalchemy import inspect
from sqlalchemy.engine import Engine
from sqlalchemy.schema import MetaData

logger = logging.getLogger(__name__)


def sync_missing_columns(engine: Engine, metadata: MetaData) -> list[str]:
    inspector = inspect(engine)
    added: list[str] = []

    for table in metadata.sorted_tables:
        if not inspector.has_table(table.name):
            continue  # create_all handles brand-new tables

        existing = {col["name"] for col in inspector.get_columns(table.name)}
        for column in table.columns:
            if column.name in existing:
                continue
            try:
                col_type = column.type.compile(dialect=engine.dialect)
                # Deliberately nullable: safe against pre-existing rows.
                ddl = (
                    f'ALTER TABLE {table.name} '
                    f'ADD COLUMN IF NOT EXISTS {column.name} {col_type}'
                )
                with engine.begin() as conn:
                    conn.exec_driver_sql(ddl)
                added.append(f"{table.name}.{column.name}")
            except Exception as e:
                logger.warning("Could not add column %s.%s: %s", table.name, column.name, e)

    return added
