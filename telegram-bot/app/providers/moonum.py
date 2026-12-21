"""Moonum (moonum-tg.com) — Telegram akkaunt uchun raqamlar.

Xarid: getNumber → raqam mijozga beriladi → getCode fon jarayonida tekshiriladi → kod keladi.
Kalit X-Api-Key sarlavhasida yuboriladi (URL va loglarga tushmaydi). Kunlik limit 5000 so'rov.
"""

import asyncio
import logging
import re
import time

import httpx

from .. import brands
from ..config import settings
from . import Product, ProviderError, Purchase

log = logging.getLogger("bot.moonum")

NAME = "moonum"
PREFIX = "mn:"
CACHE_TTL = 600
TIMEOUT = httpx.Timeout(60, connect=15)
CODE_TTL = 120 * 60  # raqam 120 daqiqa amal qiladi

SERVERS: dict[int, tuple[str, str, str]] = {
    1: ("Toza raqam", "💎", "Spam bloksiz toza akkaunt — eng ishonchli"),
    2: ("Arzon raqam", "💰", "Arzon raqam, spam blok yo'qligi kafolatlanmaydi"),
    3: ("Spam blokli", "⚠️", "Notanish odamlarga birinchi bo'lib yoza olmaydi"),
    4: ("Kafolatsiz", "🎲", "Eng arzon, hech qanday kafolatsiz"),
}

# Ko'p so'raladigan davlatlar — ro'yxat boshida chiqadi
POPULAR = ["UZ", "US", "RU", "KZ", "GB", "DE", "TR", "IN", "ID", "CA"]

_cache: dict[int, tuple[float, list[Product]]] = {}
_lock = asyncio.Lock()


def enabled() -> bool:
    return bool(settings.moonum_api_key)


async def _call(action: str, **params) -> tuple[int, dict]:
    for attempt in range(3):
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT) as http:
                resp = await http.get(
                    settings.moonum_api_url, params={"action": action, **params}, headers={"X-Api-Key": settings.moonum_api_key}
                )
            break
        except httpx.ConnectError:  # ulanish bo'lmagan — so'rov yetib bormagan, qayta urinish xavfsiz
            if attempt == 2:
                raise
            await asyncio.sleep(1.5 * (attempt + 1))
    try:
        data = resp.json()
    except ValueError:
        data = {}
    return resp.status_code, data if isinstance(data, dict) else {}


async def balance() -> float | None:
    try:
        _, data = await _call("getBalance")
        return float(data["balance"]) if data.get("ok") else None
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return None


async def countries(server: int, force: bool = False) -> list[Product]:
    async with _lock:
        ts, items = _cache.get(server, (0.0, []))
        if items and not force and time.monotonic() - ts < CACHE_TTL:
            return items
        try:
            status, data = await _call("getCountries", server=server)
        except httpx.HTTPError as ex:
            if items:
                return items
            raise ProviderError(f"Moonum'ga ulanib bo'lmadi: {type(ex).__name__}") from ex
        if data.get("error") == "SERVER_UNAVAILABLE":
            _cache[server] = (time.monotonic(), [])
            return []
        rows = data.get("countries")
        if not data.get("ok") or not isinstance(rows, list):
            if items:
                return items
            raise ProviderError(f"Moonum {server}-server: {data.get('error') or status}")
        name, icon, _ = SERVERS[server]
        out: list[Product] = []
        for row in rows:
            try:
                code, usd = str(row["country"]).upper(), float(row["price"])
                stock = None if row.get("stock") is None else max(0, int(row["stock"]))
            except (KeyError, TypeError, ValueError):
                continue
            if not re.fullmatch(r"[A-Z]{2}", code) or usd <= 0 or stock == 0:
                continue
            out.append(
                Product(
                    key=f"{PREFIX}{server}:{code}",
                    provider=NAME,
                    group=name,
                    icon=brands.flag(code),
                    title=f"{row.get('name') or code} (+{row.get('dial')})",
                    usd=usd,
                    stock=stock,
                    extra={"server": server, "country": code},
                )
            )
        out.sort(key=lambda p: (POPULAR.index(p.extra["country"]) if p.extra["country"] in POPULAR else 99, p.usd))
        _cache[server] = (time.monotonic(), out)
        return out


async def get(key: str) -> Product | None:
    try:
        _, server, code = key.split(":")
        return next((p for p in await countries(int(server)) if p.key == key), None)
    except (ValueError, KeyError):
        return None


_GATE = {"BAD_KEY", "API_BLOCKED", "BANNED", "MAINTENANCE", "RATE_LIMIT", "DAILY_LIMIT"}
_FAILED = {"BAD_COUNTRY", "BAD_MAX_PRICE", "BAD_SERVER", "SERVER_UNAVAILABLE", "NO_NUMBERS", "PRICE_TOO_HIGH",
           "NO_BALANCE", "NO_NUMBER_ISSUED"}


async def purchase(product: Product, request_id: str) -> Purchase:
    """Bir xil request_id bilan qayta so'rov ikki marta sotib olmaydi."""
    doubtful, message = False, ""
    for attempt in range(4):
        if attempt:
            await asyncio.sleep(4 * attempt)
        try:
            status, data = await _call(
                "getNumber",
                server=product.extra["server"],
                country=product.extra["country"],
                max_price=product.usd,
                request_id=request_id,
            )
        except httpx.HTTPError as ex:
            doubtful, message = True, type(ex).__name__
            continue
        if data.get("ok") and data.get("id") and data.get("phone"):
            phone = "+" + str(data["phone"]).lstrip("+")
            return Purchase("ok", delivery=phone, ref=str(data["id"]), done=False)
        error = str(data.get("error") or f"HTTP {status}")
        message = f"{error}: {data.get('message') or ''}".strip(": ")
        if error in _FAILED or (error in _GATE and not doubtful):
            return Purchase("failed", message=message)
        if error == "PENDING_REVIEW":
            break
        doubtful = True
    return Purchase("unknown", message=message or "javob kelmadi")


async def get_code(number_id: str) -> dict | None:
    """{"status": "ok"|"wait"|"cancelled", "code": ..., "password": ...} yoki None (tarmoq xatosi)."""
    try:
        _, data = await _call("getCode", id=number_id)
    except httpx.HTTPError:
        return None
    return data if data.get("ok") else None
