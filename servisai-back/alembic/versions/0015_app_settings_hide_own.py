"""app_settings (admin sozlamalari: ustama, kurs, karta) va qo'lda qo'shilgan mahsulotlarni yashirish

Saytda endi faqat API (Canboso, Moonum, Fragment) mahsulotlari sotiladi. Qo'lda qo'shilganlar o'chirilmaydi —
yashiriladi (supplier_meta.hidden_0015 belgisi bilan), downgrade ularni qaytaradi.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-21 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0015'
down_revision: Union[str, None] = '0014'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'app_settings',
        sa.Column('key', sa.String(length=64), primary_key=True),
        sa.Column('value', sa.Text(), nullable=False, server_default=''),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.execute(
        "UPDATE products SET is_active = false, "
        "supplier_meta = supplier_meta || '{\"hidden_0015\": true}'::jsonb "
        "WHERE source = 'own' AND is_active"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE products SET is_active = true, supplier_meta = supplier_meta - 'hidden_0015' "
        "WHERE source = 'own' AND supplier_meta ? 'hidden_0015'"
    )
    op.drop_table('app_settings')
