"""user phone and order contact phone

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-12-26 21:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'd4e5f6a7b8c9'
down_revision: Union[str, Sequence[str], None] = 'c3d4e5f6a7b8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('phone', sa.String(length=16), nullable=True))
    op.add_column('orders', sa.Column('contact_phone', sa.String(length=16), nullable=True))


def downgrade() -> None:
    op.drop_column('orders', 'contact_phone')
    op.drop_column('users', 'phone')
