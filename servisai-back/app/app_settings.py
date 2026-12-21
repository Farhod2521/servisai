"""Admin sozlamalari (app_settings jadvali). Bot va backend alohida jarayon — qiymat har safar bazadan o'qiladi
(qisqa kesh bilan), shuning uchun botda o'zgartirilgan narx siyosati saytga ham darhol ta'sir qiladi.

Kalitlar:
  markup:canboso | markup:moonum | markup:fragment — ustama foizi ("" — avtomatik «aqlli narx»)
  usd_rate        — 1 USD necha so'm ("" yoki "0" — .env dagi USD_TO_UZS / Markaziy bank)
  card_number, card_holder — hisob to'ldirish kartasi ("" — .env dagi PAYMENT_CARD_*)
  enabled:canboso | enabled:moonum | enabled:fragment — "0" bo'lsa bo'lim sotuvdan olinadi
"""

import time

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .database import SessionLocal
from .models import AppSetting

TTL = 5.0
DEFAULTS = {"markup:fragment": "12"}
_cache: dict[str, tuple[float, str]] = {}


async def get(key: str, default: str = "") -> str:
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < TTL:
        return hit[1]
    async with SessionLocal() as session:
        value = await session.scalar(select(AppSetting.value).where(AppSetting.key == key))
    value = value if value is not None else DEFAULTS.get(key, default)
    _cache[key] = (time.monotonic(), value)
    return value


async def get_float(key: str) -> float | None:
    """Son qiymat; bo'sh yoki noto'g'ri bo'lsa None."""
    try:
        raw = (await get(key)).strip()
        return float(raw) if raw else None
    except ValueError:
        return None


async def put(key: str, value: str) -> None:
    async with SessionLocal() as session:
        stmt = insert(AppSetting).values(key=key, value=value)
        await session.execute(stmt.on_conflict_do_update(index_elements=[AppSetting.key], set_={"value": value}))
        await session.commit()
    _cache[key] = (time.monotonic(), value)


async def enabled(source: str) -> bool:
    return (await get(f"enabled:{source}", "1")) != "0"
