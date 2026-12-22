"""Fragment bozori vitrinasi: Telegram username'lar, anonim +888 raqamlar va kolleksion sovg'alar.

pyfragment faqat ro'yxat va narxni beradi (sotib olish funksiyasi yo'q) — shuning uchun:
  • saytda jonli ro'yxat (narx TON → so'm, ustama bilan) ko'rsatiladi;
  • mijoz «Sotib olish» bosganda element uchun yashirin mahsulot (source="fragment_market") yaratiladi
    va oddiy buyurtma oqimi ishlaydi (balansdan to'lov, adminga xabar);
  • admin Fragment'da qo'lda sotib olib, NFT'ni mijozga o'tkazadi; narx o'zgargan bo'lsa — bekor, pul qaytadi.
Faqat «sotuvda» (qat'iy narx) elementlarni sotib olish mumkin; auksiondagilar faqat ko'rsatiladi.
"""

import asyncio
import hashlib
import logging
import math
import time
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from .. import app_settings
from ..models import Product
from . import fragment
from .client import usd_rate

log = logging.getLogger("servisai.fragment_market")

SOURCE = "fragment_market"
Kind = Literal["username", "number", "gift"]
Filter = Literal["sale", "auction"]
Sort = Literal["price_asc", "price_desc", "listed", "ending"]

LIST_TTL = 60  # soniya — bir xil so'rov shuncha vaqt keshdan
ITEM_TTL = 15 * 60  # buyurtma uchun element narxi shuncha vaqt amal qiladi
RATE_TTL = 10 * 60
DEFAULT_MARKUP = 12.0

_lists: dict[tuple, tuple[float, dict]] = {}
_items: dict[str, tuple[float, dict]] = {}
_rate: tuple[float, float] | None = None
_lock = asyncio.Lock()


class MarketError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status, self.message = status, message


async def available() -> bool:
    return fragment.enabled() and await app_settings.enabled("fragment") and await app_settings.enabled(SOURCE)


async def ton_usd() -> float:
    """1 TON necha dollar — Fragment'ning o'z Stars narxlaridan (gram ↔ usd) hisoblanadi."""
    global _rate
    if _rate and time.monotonic() - _rate[0] < RATE_TTL:
        return _rate[1]
    packs = await fragment.client().get_stars_packages()
    ratios = [float(p.usd) / float(p.gram) for p in packs if p.gram and p.usd]
    if not ratios:
        raise MarketError(503, "TON kursini olib bo'lmadi")
    _rate = (time.monotonic(), sum(ratios) / len(ratios))
    return _rate[1]


async def markup() -> float:
    m = await app_settings.get_float("markup:fragment_market")
    return DEFAULT_MARKUP if m is None else m


def _round_uzs(v: float) -> int:
    return int(math.ceil(v / 1000.0) * 1000)


def _title(kind: str, name: str) -> str:
    if kind == "username":
        return f"Telegram username {name if name.startswith('@') else '@' + name}"
    if kind == "number":
        return f"Anonim raqam {name}"
    return f"Kolleksion sovg'a: {name}"


async def search(kind: Kind, query: str = "", filter: Filter = "sale", sort: Sort = "price_asc", offset: str | None = None) -> dict:
    if not await available():
        raise MarketError(409, "Fragment bozori hozircha yopiq")
    key = (kind, query.strip().lower(), filter, sort, offset or "")
    hit = _lists.get(key)
    if hit and time.monotonic() - hit[0] < LIST_TTL:
        return hit[1]
    async with _lock:  # Fragment'ga parallel so'rovlar bloklanmasligi uchun ketma-ket
        c = fragment.client()
        try:
            if kind == "username":
                r = await c.search_usernames(query.strip().lstrip("@"), sort=sort, filter=filter, offset_id=offset)
                items, nxt = r.items, r.next_offset_id
            elif kind == "number":
                r = await c.search_numbers(query.strip().lstrip("+").replace(" ", ""), sort=sort, filter=filter, offset_id=offset)
                items, nxt = r.items, r.next_offset_id
            else:
                r = await c.search_gifts(query.strip(), sort=sort, filter=filter, offset=int(offset) if offset else None)
                items, nxt = r.items, (str(r.next_offset) if r.next_offset else None)
        except Exception as e:  # noqa: BLE001
            log.warning("Fragment bozori qidiruvi: %s", e)
            raise MarketError(502, fragment.uz_error(e)) from e
        rate_uzs = await usd_rate() * await ton_usd()
        k = 1 + await markup() / 100
    now = time.monotonic()
    out = []
    for it in items:
        try:
            ton = float(it["price"]) if it.get("price") else None
        except ValueError:
            ton = None
        row = {
            "slug": it["slug"],
            "name": it["name"],
            "title": _title(kind, it["name"]),
            "kind": kind,
            "status": it.get("status"),
            "ends_at": it.get("date"),
            "ton": ton,
            "price": _round_uzs(ton * rate_uzs * k) if ton else None,
            "buyable": filter == "sale" and ton is not None,
            "url": f"https://fragment.com/{it['slug']}",
            "image": f"https://nft.fragment.com/{it['slug']}.webp" if kind == "gift" else None,
        }
        out.append(row)
        if row["buyable"]:
            _items[row["slug"]] = (now, row)
    result = {"items": out, "next_offset": nxt, "ton_uzs": round(rate_uzs), "markup": await markup()}
    _lists[key] = (now, result)
    return result


def product_id(slug: str) -> str:
    return "fm-" + hashlib.sha1(slug.encode()).hexdigest()[:20]


async def prepare(session: AsyncSession, slug: str) -> Product:
    """Ro'yxatda ko'rilgan (sotuvdagi) element uchun buyurtma beriladigan yashirin mahsulot."""
    if not await available():
        raise MarketError(409, "Fragment bozori hozircha yopiq")
    hit = _items.get(slug)
    if not hit or time.monotonic() - hit[0] > ITEM_TTL:
        raise MarketError(409, "Narx eskirdi — sahifani yangilab, qayta tanlang")
    row = hit[1]
    pid = product_id(slug)
    p = await session.get(Product, pid)
    meta = {"slug": slug, "kind": row["kind"], "ton": row["ton"], "url": row["url"], "need": "wallet", "fixed_qty": 1}
    if p is None:
        p = Product(
            id=pid, name=row["title"][:255], description=f"Fragment: {row['url']}", price=row["price"], durations=[1],
            duration_unit="item", category="social", source=SOURCE, delivery_mode="manual", is_active=True,
            delivery_time="1–24 soat (admin qo'lda o'tkazadi)", external_id=None, brand="Fragment", supplier_meta=meta,
            features=[], notes="", sort_order=0, sold_base=0,
        )
        session.add(p)
    else:
        p.name, p.price, p.is_active, p.supplier_meta = row["title"][:255], row["price"], True, meta
    await session.commit()
    await session.refresh(p)
    return p
