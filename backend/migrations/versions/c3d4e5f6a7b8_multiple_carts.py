"""up to three carts per user (one active)

Revision ID: c3d4e5f6a7b8
Revises: b7c8d9e0f1a2
Create Date: 2026-12-26 18:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'c3d4e5f6a7b8'
down_revision: Union[str, Sequence[str], None] = 'b7c8d9e0f1a2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('carts', sa.Column('is_active', sa.Boolean(), server_default=sa.text('true'), nullable=False))
    op.drop_constraint('carts_user_id_key', 'carts', type_='unique')
    op.create_index('ix_carts_user_id', 'carts', ['user_id'])
    op.create_index('uq_carts_one_active_per_user', 'carts', ['user_id'], unique=True, postgresql_where=sa.text('is_active'))


def downgrade() -> None:
    op.execute("DELETE FROM carts WHERE NOT is_active")
    op.drop_index('uq_carts_one_active_per_user', table_name='carts')
    op.drop_index('ix_carts_user_id', table_name='carts')
    op.create_unique_constraint('carts_user_id_key', 'carts', ['user_id'])
    op.drop_column('carts', 'is_active')
