"""Canboso (canboso.com) — AI va dasturlar obunalari. Swagger: https://canboso.com/api/swagger"""

import asyncio
import logging
import time

import httpx

from .. import brands
from ..config import settings
from . import Product, ProviderError, Purchase

log = logging.getLogger("bot.canboso")

NAME = "canboso"
PREFIX = "cb:"
CACHE_TTL = 600
TIMEOUT = httpx.Timeout(45, connect=15)

_cache: tuple[float, list[Product]] = (0.0, [])
_lock = asyncio.Lock()

_LABELS = {"user": "Login", "username": "Login", "email": "Email", "password": "Parol", "pass": "Parol",
           "verifyEmail": "Tiklash pochtasi", "twoFa": "2FA", "2fa": "2FA", "code": "Kod", "key": "Kalit",
           "link": "Havola", "note": "Izoh", "cookie": "Cookie"}


def enabled() -> bool:
    return bool(settings.canboso_api_key)


def _mask(text: str) -> str:
    return text.replace(settings.canboso_api_key, "***") if settings.canboso_api_key else text


async def _request(method: str, path: str, *, params=None, json_body=None, headers=None) -> tuple[int, dict]:
    url = f"{settings.canboso_api_url.rstrip('/')}/{path}"
    hdrs = {"Accept": "application/json", "Accept-Language": "en-US", **(headers or {})}
    if json_body is not None:
        json_body = {"key": settings.canboso_api_key, **json_body}
    else:
        params = {"key": settings.canboso_api_key, **(params or {})}
    async with httpx.AsyncClient(timeout=TIMEOUT) as http:
        resp = await http.request(method, url, params=params, json=json_body, headers=hdrs)
    try:
        data = resp.json()
    except ValueError:
        data = {}
    return resp.status_code, data if isinstance(data, dict) else {}


def _parse(row: dict) -> Product | None:
    name = str(row.get("name") or "").strip()
    pid = str(row.get("productId") or "")
    try:
        usd = float((row.get("price") or {}).get("amount"))
    except (TypeError, ValueError):
        return None
    available = (row.get("availability") or {}).get("available")
    if not pid or not name or usd <= 0 or brands.BLOCKED.search(name):
        return None
    if available is not None and int(available) <= 0:
        return None
    req = row.get("purchaseRequirements") or {}
    group, icon = brands.detect(name)
    return Product(
        key=f"{PREFIX}{pid}",
        provider=NAME,
        group=group,
        icon=icon,
        title=brands.localize(name),
        usd=usd,
        stock=None if available is None else int(available),
        description=str(row.get("description") or "").strip(),
        needs="accounts" if req.get("customerAccounts") else "email" if req.get("customerEmail") else None,
        extra={"type": row.get("productType"), "id": pid},
    )


async def catalog(force: bool = False) -> list[Product]:
    global _cache
    async with _lock:
        ts, items = _cache
        if items and not force and time.monotonic() - ts < CACHE_TTL:
            return items
        try:
            status, data = await _request("GET", "products")
        except httpx.HTTPError as ex:
            if items:
                return items
            raise ProviderError(f"Canboso'ga ulanib bo'lmadi: {_mask(str(ex)) or type(ex).__name__}") from ex
        if not data.get("success") or not isinstance(data.get("products"), list):
            if items:
                return items
            raise ProviderError(f"Canboso katalogni bermadi ({status}): {data.get('message') or ''}")
        if str(data.get("walletCurrency", "USD")).upper() != "USD":
            raise ProviderError(f"Kutilmagan valyuta: {data.get('walletCurrency')}")
        items = [p for p in (_parse(r) for r in data["products"]) if p]
        items.sort(key=lambda p: (p.group, p.usd))
        _cache = (time.monotonic(), items)
        return items


async def get(key: str) -> Product | None:
    return next((p for p in await catalog() if p.key == key), None)


async def balance() -> float | None:
    try:
        _, data = await _request("GET", "balance")
        return float(data["balance"]) if data.get("success") else None
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return None


def _fmt_entry(entry) -> str:
    if isinstance(entry, dict):
        return "\n".join(f"{_LABELS.get(k, k)}: {v}" for k, v in entry.items() if v not in (None, ""))
    return str(entry)


def format_delivery(delivery) -> str:
    if not delivery:
        return ""
    if isinstance(delivery, (str, int, float)):
        return str(delivery)
    if isinstance(delivery, list):
        return "\n\n".join(_fmt_entry(x) for x in delivery)
    parts: list[str] = []
    for key, val in delivery.items():
        if isinstance(val, list):
            parts += [e for e in (_fmt_entry(x) for x in val) if e]
        elif isinstance(val, dict):
            parts.append(_fmt_entry(val))
        elif val not in (None, ""):
            parts.append(f"{_LABELS.get(key, key)}: {val}")
    return "\n\n".join(parts)


async def purchase(product: Product, idem_key: str, *, email: str | None = None, account: str | None = None) -> Purchase:
    """failed — pul yechilmagan (qaytarish xavfsiz); unknown — noma'lum, admin tekshiradi.
    Bir xil Idempotency-Key bilan qayta so'rov ikki marta sotib olmaydi."""
    body: dict = {"product_id": product.extra["id"], "quantity": 1}
    if email:
        body["customer_email"] = email
    if account:
        body["customer_accounts"] = [account]
    last = ""
    for attempt in range(3):
        try:
            status, data = await _request("POST", "purchase", json_body=body, headers={"Idempotency-Key": idem_key})
        except httpx.HTTPError as ex:
            last = _mask(str(ex)) or type(ex).__name__
            await asyncio.sleep(2 * (attempt + 1))
            continue
        msg = str(data.get("message") or data.get("code") or "")
        if status == 200 and data.get("success"):
            order = data.get("order") or {}
            content = format_delivery(data.get("delivery"))
            return Purchase(
                "ok",
                delivery=content,
                ref=str(order.get("orderCode") or ""),
                done=str(order.get("status")) == "completed" and bool(content),
            )
        if status == 409 and "progress" in msg.lower():
            last = msg
            await asyncio.sleep(3 * (attempt + 1))
            continue
        if status in (400, 401, 402, 403, 404, 409, 422, 429, 503):
            return Purchase("failed", message=msg or f"HTTP {status}")
        last = f"HTTP {status} {msg}".strip()
        await asyncio.sleep(2 * (attempt + 1))
    return Purchase("unknown", message=last or "javob kelmadi")


async def order_status(order_code: str) -> str | None:
    """Ta'minotchidagi buyurtma holati (completed, paid, cancelled, refunded...)."""
    try:
        status, data = await _request("GET", "orders", params={"orderCode": order_code})
    except httpx.HTTPError:
        return None
    orders = data.get("orders") if status == 200 else None
    return str(orders[0].get("status")) if orders else None
