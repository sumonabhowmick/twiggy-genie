"""email codes for login 2FA and signup verification

Revision ID: d0e1f2a3b4c5
Revises: c9d0e1f2a3b4
Create Date: 2026-12-27 06:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'd0e1f2a3b4c5'
down_revision: Union[str, Sequence[str], None] = 'c9d0e1f2a3b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("DELETE FROM login_otps")  # short-lived codes; old passwordless codes are no longer valid
    op.alter_column('login_otps', 'user_id', nullable=True)
    op.add_column('login_otps', sa.Column('email', sa.String(length=320), nullable=False, server_default=''))
    op.add_column('login_otps', sa.Column('purpose', sa.String(length=16), nullable=False, server_default='login'))
    op.create_index('ix_login_otps_email', 'login_otps', ['email'])


def downgrade() -> None:
    op.execute("DELETE FROM login_otps")
    op.drop_index('ix_login_otps_email', table_name='login_otps')
    op.drop_column('login_otps', 'purpose')
    op.drop_column('login_otps', 'email')
    op.alter_column('login_otps', 'user_id', nullable=False)
