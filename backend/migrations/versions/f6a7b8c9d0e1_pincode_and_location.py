"""pincode on users/orders/addresses; exact coordinates on saved addresses

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-26 23:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'f6a7b8c9d0e1'
down_revision: Union[str, Sequence[str], None] = 'e5f6a7b8c9d0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('pincode', sa.String(length=6), nullable=True))
    op.add_column('orders', sa.Column('delivery_pincode', sa.String(length=6), nullable=True))
    op.add_column('saved_addresses', sa.Column('pincode', sa.String(length=6), nullable=True))
    op.add_column('saved_addresses', sa.Column('latitude', sa.Float(), nullable=True))
    op.add_column('saved_addresses', sa.Column('longitude', sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column('saved_addresses', 'longitude')
    op.drop_column('saved_addresses', 'latitude')
    op.drop_column('saved_addresses', 'pincode')
    op.drop_column('orders', 'delivery_pincode')
    op.drop_column('users', 'pincode')
