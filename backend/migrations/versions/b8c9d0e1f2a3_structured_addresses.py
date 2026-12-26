"""structured saved addresses (house, area, landmark, receiver, location source)

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2
Create Date: 2026-12-27 02:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'b8c9d0e1f2a3'
down_revision: Union[str, Sequence[str], None] = 'a7b8c9d0e1f2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('saved_addresses', sa.Column('house', sa.String(length=120), nullable=True))
    op.add_column('saved_addresses', sa.Column('area', sa.String(length=300), nullable=True))
    op.add_column('saved_addresses', sa.Column('landmark', sa.String(length=120), nullable=True))
    op.add_column('saved_addresses', sa.Column('receiver_name', sa.String(length=120), nullable=True))
    op.add_column('saved_addresses', sa.Column('location_source', sa.String(length=12), nullable=True))


def downgrade() -> None:
    for col in ('location_source', 'receiver_name', 'landmark', 'area', 'house'):
        op.drop_column('saved_addresses', col)
