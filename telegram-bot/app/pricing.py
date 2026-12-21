"""Sotuv narxi: ta'minotchi narxi (USD) × kurs × (1 + ustama%) — yoki admin qo'ygan qat'iy narx."""

import logging
import math
import time

import httpx

from . import db

log = logging.getLogger("bot.pricing")

RATE_TTL = 6 * 3600
_rate: tuple[float, float] = (0.0, 0.0)  # (vaqt, kurs)
_SOURCES = [
    ("CBU", "https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/", lambda d: d[0]["Rate"]),
    ("open.er-api.com", "https://open.er-api.com/v6/latest/USD", lambda d: d["rates"]["UZS"]),
]
FALLBACK_RATE = 12_700.0


async def usd_rate() -> float:
    """1 USD necha so'm: admin qo'ygan kurs, aks holda Markaziy bank (6 soat keshlanadi)."""
    global _rate
    manual = await db.get_float("usd_rate")
    if manual > 0:
        return manual
    ts, cached = _rate
    if cached and time.monotonic() - ts < RATE_TTL:
        return cached
    async with httpx.AsyncClient(timeout=10) as http:
        for name, url, pick in _SOURCES:
            try:
                rate = float(pick((await http.get(url)).json()))
                if 1000 <= rate <= 100_000:
                    _rate = (time.monotonic(), rate)
                    return rate
            except Exception as ex:  # noqa: BLE001 — keyingi manba
                log.warning("Kurs manbasi %s ishlamadi: %s", name, type(ex).__name__)
    return cached or FALLBACK_RATE


def round_uzs(price: float) -> int:
    """Chiroyli narx: 48 120 emas — 48 500. Har doim yuqoriga (zarar bo'lmasin)."""
    step = 100 if price < 10_000 else 500 if price < 100_000 else 1_000 if price < 500_000 else 5_000
    return max(step, int(math.ceil(price / step) * step))


async def sell_price(provider: str, product_key: str, usd: float) -> tuple[int, bool]:
    """(narx so'mda, admin qo'lda qo'yganmi)."""
    override = await db.price_override(product_key)
    if override:
        return override, True
    return await auto_price(provider, usd), False


async def auto_price(provider: str, usd: float) -> int:
    markup = await db.get_float(f"markup:{provider}")
    return round_uzs(usd * await usd_rate() * (1 + markup / 100))


def fmt(amount: int | float) -> str:
    return f"{int(amount):,}".replace(",", " ") + " so'm"
