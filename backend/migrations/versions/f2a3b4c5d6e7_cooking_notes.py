"""cooking notes for the restaurant on carts and orders

Revision ID: f2a3b4c5d6e7
Revises: e1f2a3b4c5d6
Create Date: 2026-12-27 10:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'f2a3b4c5d6e7'
down_revision: Union[str, Sequence[str], None] = 'e1f2a3b4c5d6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('carts', sa.Column('cooking_note', sa.String(length=200), nullable=True))
    op.add_column('orders', sa.Column('cooking_note', sa.String(length=200), nullable=True))


def downgrade() -> None:
    op.drop_column('orders', 'cooking_note')
    op.drop_column('carts', 'cooking_note')
