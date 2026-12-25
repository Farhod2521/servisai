"""bot language and admin <-> customer message relay

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-25 21:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0017'
down_revision: Union[str, None] = '0016'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Botdagi til: uz | ru; NULL — hali tanlanmagan
    op.add_column('users', sa.Column('bot_lang', sa.String(length=2), nullable=True))
    op.create_table(
        'bot_relay',
        sa.Column('chat_id', sa.BigInteger(), autoincrement=False, nullable=False),
        sa.Column('message_id', sa.BigInteger(), autoincrement=False, nullable=False),
        sa.Column('telegram_id', sa.BigInteger(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('chat_id', 'message_id'),
    )


def downgrade() -> None:
    op.drop_table('bot_relay')
    op.drop_column('users', 'bot_lang')
