"""favourites, saved addresses, ratings, group orders, tips and scheduled orders

Revision ID: b7c8d9e0f1a2
Revises: a1b2c3d4e5f6
Create Date: 2026-12-26 15:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'b7c8d9e0f1a2'
down_revision: Union[str, Sequence[str], None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('carts', sa.Column('tip_amount', sa.Integer(), server_default='0', nullable=False))
    op.add_column('carts', sa.Column('scheduled_for', sa.DateTime(timezone=True), nullable=True))
    op.add_column('orders', sa.Column('tip_amount', sa.Integer(), server_default='0', nullable=False))
    op.add_column('orders', sa.Column('scheduled_for', sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        'favourites',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('restaurant_id', sa.String(length=8), sa.ForeignKey('restaurants.id'), nullable=True),
        sa.Column('dish_id', sa.String(length=8), sa.ForeignKey('dishes.id'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('user_id', 'restaurant_id', 'dish_id', name='uq_favourite'),
        sa.CheckConstraint('(restaurant_id IS NULL) <> (dish_id IS NULL)', name='ck_favourite_one_target'),
    )
    op.create_index('ix_favourites_user_id', 'favourites', ['user_id'])
    op.create_table(
        'saved_addresses',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('label', sa.String(length=20), nullable=False),
        sa.Column('city', sa.String(length=40), nullable=False),
        sa.Column('address', sa.String(length=500), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_saved_addresses_user_id', 'saved_addresses', ['user_id'])
    op.create_table(
        'order_ratings',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('order_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('orders.id', ondelete='CASCADE'), nullable=False, unique=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('restaurant_id', sa.String(length=8), sa.ForeignKey('restaurants.id'), nullable=False),
        sa.Column('food_rating', sa.Integer(), nullable=False),
        sa.Column('partner_rating', sa.Integer(), nullable=True),
        sa.Column('partner_tags', postgresql.ARRAY(sa.String()), nullable=True),
        sa.Column('review', sa.String(length=500), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('food_rating BETWEEN 1 AND 5', name='ck_food_rating'),
        sa.CheckConstraint('partner_rating IS NULL OR partner_rating BETWEEN 1 AND 5', name='ck_partner_rating'),
    )
    op.create_index('ix_order_ratings_user_id', 'order_ratings', ['user_id'])
    op.create_index('ix_order_ratings_restaurant_id', 'order_ratings', ['restaurant_id'])
    op.create_table(
        'group_orders',
        sa.Column('id', sa.String(length=24), primary_key=True),
        sa.Column('host_user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('status', sa.String(length=12), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_group_orders_host_user_id', 'group_orders', ['host_user_id'])
    op.create_table(
        'group_contributions',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('group_id', sa.String(length=24), sa.ForeignKey('group_orders.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('dish_id', sa.String(length=8), sa.ForeignKey('dishes.id'), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.UniqueConstraint('group_id', 'user_id', 'dish_id', name='uq_group_member_dish'),
    )
    op.create_index('ix_group_contributions_group_id', 'group_contributions', ['group_id'])


def downgrade() -> None:
    for table in ('group_contributions', 'group_orders', 'order_ratings', 'saved_addresses', 'favourites'):
        op.drop_table(table)
    op.drop_column('orders', 'scheduled_for')
    op.drop_column('orders', 'tip_amount')
    op.drop_column('carts', 'scheduled_for')
    op.drop_column('carts', 'tip_amount')
