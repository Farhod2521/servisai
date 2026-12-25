"""showroom logos (custom images for the rotating home page showcase)

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-25 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0016'
down_revision: Union[str, None] = '0015'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'showroom_logos',
        # Brend nomi yoki (brendsiz mahsulotda) mahsulot id si
        sa.Column('key', sa.String(length=128), nullable=False),
        sa.Column('image_url', sa.String(length=255), nullable=True),
        sa.Column('shown', sa.Boolean(), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('key'),
    )


def downgrade() -> None:
    op.drop_table('showroom_logos')
