"""Fragment (fragment.com) — Telegram Stars va Premium.

Narx Fragment'dan USD/TON da keladi; to'lov bizning TON hamyonimizdan avtomatik yuboriladi
(pyfragment — hamyon so'zlari faqat shu jarayonda imzo uchun ishlatiladi, hech qayerga yuborilmaydi).

Natija:
  ok       — to'lov yuborildi;
  failed   — pul YUBORILMADI (username topilmadi, hamyonda TON yo'q, cookie eskirgan…) → mijoz puli qaytadi;
  unknown  — imzolangan to'lov yuborilgandan keyin uzildi → pul qaytarilmaydi, admin tekshiradi.
Bitta hamyon — xaridlar navbat bilan.
"""

import asyncio
import json
import logging
import re
import time

from ..config import settings
from . import Product, ProviderError, Purchase

log = logging.getLogger("bot.fragment")

NAME = "fragment"
PREFIX = "fr:"
CACHE_TTL = 300
MIN_STARS, MAX_STARS = 50, 10_000
MONTHS = (3, 6, 12)
USERNAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{3,31}$")

_client = None
_lock = asyncio.Lock()        # bitta hamyon: xaridlar navbat bilan
_cache: dict[str, tuple[float, object]] = {}
_state: dict = {}

_ERRORS = {
    "UserNotFoundError": "Bunday @username topilmadi (shaxsiy Telegram akkaunt bo'lishi kerak)",
    "RecipientError": "Qabul qiluvchi topilmadi",
    "AlreadySubscribedError": "Bu foydalanuvchida Premium allaqachon bor",
    "InsufficientBalanceError": "Fragment hamyonida TON yetarli emas",
    "SessionExpiredError": "Fragment sessiyasi eskirgan — cookie'larni yangilang",
    "CookieError": "Fragment cookie'lari noto'g'ri",
    "VerificationError": "Fragment tasdiq so'rayapti (KYC yoki hamyon ulanmagan)",
    "ConfigurationError": "Fragment sozlamasi xato (hamyon so'zlari yoki API kalit)",
    "NetworkError": "Fragment'ga ulanib bo'lmadi",
    "ProviderError": "TON tarmog'iga ulanib bo'lmadi",
}
# Mijoz tomonidagi xato (Fragment buzilgani emas)
_USER_ERRORS = {"UserNotFoundError", "RecipientError", "AlreadySubscribedError"}


def enabled() -> bool:
    return bool(settings.fragment_seed and settings.fragment_api_key and settings.fragment_cookies)


def uz_error(ex: Exception) -> str:
    for cls in type(ex).__mro__:
        if cls.__name__ in _ERRORS:
            return _ERRORS[cls.__name__]
    return f"Fragment xatosi: {type(ex).__name__}"


def _cookies():
    raw = settings.fragment_cookies.strip()
    try:
        return json.loads(raw)
    except ValueError:
        return raw


def client():
    global _client
    if _client is None:
        from pyfragment import FragmentClient

        seed = " ".join(w.lower() for w in re.findall(r"[a-zA-Z]+", settings.fragment_seed))
        _client = FragmentClient(
            seed=seed,
            api_key=settings.fragment_api_key.strip(),
            cookies=_cookies(),
            wallet_version=settings.fragment_wallet_version or "V5R1",
            api_provider=settings.fragment_api_provider or "tonapi",
            mnemonic_type=settings.fragment_mnemonic_type or None,
        )
    return _client


async def _cached(key: str, loader):
    ts, val = _cache.get(key, (0.0, None))
    if val is not None and time.monotonic() - ts < CACHE_TTL:
        return val
    try:
        val = await loader()
    except Exception as ex:  # noqa: BLE001
        if val is not None:
            return val
        raise ProviderError(uz_error(ex)) from ex
    _cache[key] = (time.monotonic(), val)
    return val


async def _stars_packages():
    return await _cached("stars", lambda: client().get_stars_packages())


async def _premium_packages():
    return await _cached("premium", lambda: client().get_premium_packages())


def stars_product(n: int, usd: float) -> Product:
    return Product(
        key=f"{PREFIX}st:{n}", provider=NAME, group="Telegram Stars", icon="⭐️",
        title=f"{n:,} Telegram Stars".replace(",", " "), usd=usd, needs="username", extra={"kind": "stars", "amount": n},
    )


def premium_product(months: int, usd: float) -> Product:
    return Product(
        key=f"{PREFIX}pr:{months}", provider=NAME, group="Telegram Premium", icon="💎",
        title=f"Telegram Premium — {months} oy", usd=usd, needs="username", extra={"kind": "premium", "months": months},
    )


async def stars_catalog(force: bool = False) -> list[Product]:
    if force:
        _cache.pop("stars", None)
    return [stars_product(int(p.stars), float(p.usd)) for p in await _stars_packages() if MIN_STARS <= int(p.stars) <= MAX_STARS]


async def premium_catalog(force: bool = False) -> list[Product]:
    if force:
        _cache.pop("premium", None)
    items = [premium_product(int(p.months), float(p.usd)) for p in await _premium_packages() if int(p.months) in MONTHS]
    return sorted(items, key=lambda p: p.extra["months"])


async def star_usd() -> float:
    """1 Stars tannarxi (USD) — paketlar bo'yicha o'rtacha."""
    pk = [p for p in await _stars_packages() if int(p.stars) <= MAX_STARS]
    return float(sum(p.usd for p in pk)) / sum(int(p.stars) for p in pk)


async def get(key: str) -> Product | None:
    try:
        _, kind, value = key.split(":")
        n = int(value)
    except ValueError:
        return None
    if kind == "st":
        if not MIN_STARS <= n <= MAX_STARS:
            return None
        exact = next((p for p in await stars_catalog() if p.extra["amount"] == n), None)
        return exact or stars_product(n, round(n * await star_usd(), 4))
    if kind == "pr":
        return next((p for p in await premium_catalog() if p.extra["months"] == n), None)
    return None


async def check_recipient(product: Product, username: str) -> tuple[str | None, str | None]:
    """(ism, xato). Xariddan oldin @username ni Fragment'da tekshiradi."""
    username = username.lstrip("@")
    if not USERNAME_RE.fullmatch(username):
        return None, "Username noto'g'ri. Namuna: @username"
    try:
        if product.extra["kind"] == "premium":
            r = await client().check_premium_recipient(username, product.extra["months"])
        else:
            r = await client().check_stars_recipient(username)
    except Exception as ex:  # noqa: BLE001
        return None, uz_error(ex)
    return (r.name or username), None


async def wallet() -> tuple[float, str] | None:
    try:
        w = await client().get_wallet()
        return float(w.gram_balance), str(w.address)
    except Exception as ex:  # noqa: BLE001
        log.warning("Fragment hamyoni: %s", uz_error(ex))
        return None


async def balance() -> float | None:
    """Hamyondagi TON ning USD qiymati (taxminiy)."""
    info = await wallet()
    if info is None:
        return None
    try:
        pk = await _stars_packages()
        usd_per_ton = float(sum(p.usd for p in pk) / sum(p.gram for p in pk))
    except ProviderError:
        return None
    return info[0] * usd_per_ton


async def purchase(product: Product, username: str) -> Purchase:
    username = username.lstrip("@")
    sent = {"tx": ""}

    async def on_prepared(intent):  # noqa: ANN001 — imzolandi, yuborilmoqda: bundan keyin pul ketgan bo'lishi mumkin
        sent["tx"] = intent.msg_hash
        log.info("Fragment to'lovi yuborilmoqda: %s → @%s (tx %s)", product.title, username, intent.msg_hash)

    async with _lock:
        cl = client()
        cl.on_transfer_prepared = on_prepared
        async def attempt():
            if product.extra["kind"] == "premium":
                return await cl.purchase_premium(username, product.extra["months"])
            return await cl.purchase_stars(username, product.extra["amount"])

        try:
            try:
                res = await attempt()
            except Exception as ex:  # noqa: BLE001
                # Hamyon Fragment akkauntiga bog'lanmagan bo'lsa — bir marta bog'lab qayta urinamiz (pul hali ketmagan)
                if sent["tx"] or type(ex).__name__ != "VerificationError" or _state.get("linked"):
                    raise
                log.info("Fragment: hamyon akkauntga bog'lanmoqda (link_wallet)")
                _state["linked"] = True
                await cl.link_wallet()
                res = await attempt()
        except Exception as ex:  # noqa: BLE001
            if sent["tx"]:
                log.error("Fragment: to'lovdan keyin xato %s — noma'lum", type(ex).__name__)
                return Purchase("unknown", ref=sent["tx"], message=f"To'lov yuborilgan, natija noma'lum ({type(ex).__name__})")
            log.warning("Fragment xaridi o'tmadi (pul ketmadi): %s: %s", type(ex).__name__, str(ex)[:300])
            return Purchase("failed", message=uz_error(ex))
        finally:
            cl.on_transfer_prepared = None
    what = f"⭐️ {product.extra['amount']} Stars" if product.extra["kind"] == "stars" else f"💎 Premium {product.extra['months']} oy"
    tx = getattr(res, "transaction_id", "") or sent["tx"]
    return Purchase("ok", delivery=f"{what} → @{username} yuborildi ✅", ref=str(tx), done=True)
