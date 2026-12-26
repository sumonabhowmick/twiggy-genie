"""offers, coupons and Twiggy One membership

Revision ID: a1b2c3d4e5f6
Revises: c5e0345784f8
Create Date: 2026-12-26 12:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, Sequence[str], None] = 'c5e0345784f8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('membership_plan', sa.String(length=20), nullable=True))
    op.add_column('users', sa.Column('membership_expires_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('carts', sa.Column('coupon_code', sa.String(length=20), nullable=True))
    op.add_column('orders', sa.Column('discount_amount', sa.Integer(), server_default='0', nullable=False))
    op.add_column('orders', sa.Column('coupon_code', sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column('orders', 'coupon_code')
    op.drop_column('orders', 'discount_amount')
    op.drop_column('carts', 'coupon_code')
    op.drop_column('users', 'membership_expires_at')
    op.drop_column('users', 'membership_plan')
