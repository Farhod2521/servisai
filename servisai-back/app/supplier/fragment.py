"""Fragment (fragment.com) — Telegram Stars va Premium. Sayt va bot uchun umumiy.

Har bir Stars paketi va Premium muddati saytda alohida mahsulot (source="fragment"). Xarid fonda (run_worker):

  to'landi → buyurtma «yuborilmoqda» deb belgilanadi (supplier_ref="fr~") → TON hamyondan to'lov → natija

  • ok       — Stars/Premium yuborildi → «Bajarildi»;
  • failed   — pul YUBORILMADI (username topilmadi, hamyonda TON yo'q, cookie eskirgan) → bekor, pul qaytadi;
  • unknown  — to'lov imzolanib yuborilgandan keyin uzildi → pul qaytarilmaydi, admin tekshiradi (supplier_ref="fr?").

Belgi to'lovdan OLDIN yoziladi: jarayon o'rtada to'xtasa, buyurtma qayta sotib olinmaydi (admin ko'radi).
Hamyon so'zlari faqat shu jarayonda imzo uchun ishlatiladi (pyfragment), hech qayerga yuborilmaydi.
"""

import asyncio
import html
import json
import logging
import re

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from .. import app_settings, brand_logos
from ..config import settings
from ..database import SessionLocal
from ..models import Order, OrderEvent, OrderStatus, Product, TransactionType, User
from ..notify import notify_order_status, send_admins
from ..stock import give_back
from ..wallet import change_balance
from .client import SupplierError, apply_lock, clean_uzs, usd_rate

log = logging.getLogger("servisai.fragment")

SOURCE = "fragment"
PREFIX = "fr:"
REF_SENDING = "fr~"     # to'lov yuborilmoqda
REF_UNKNOWN = "fr?"     # natija noma'lum — admin tekshiradi
MIN_STARS, MAX_STARS = 50, 10_000
MONTHS = (3, 6, 12)
USERNAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{3,31}$")
SORT_BASE = 500  # API mahsulotlari orasida yuqorida
WORKER_INTERVAL = 3

_client = None
_lock = asyncio.Lock()

_ERRORS = {
    "UserNotFoundError": "Bunday @username topilmadi (shaxsiy Telegram akkaunt bo‘lishi kerak)",
    "RecipientError": "Qabul qiluvchi topilmadi",
    "AlreadySubscribedError": "Bu foydalanuvchida Premium allaqachon bor",
    "InsufficientBalanceError": "Fragment hamyonida TON yetarli emas",
    "SessionExpiredError": "Fragment sessiyasi eskirgan — cookie’larni yangilang",
    "CookieError": "Fragment cookie’lari noto‘g‘ri",
    "VerificationError": "Fragment tasdiq so‘rayapti (KYC yoki hamyon ulanmagan)",
    "ConfigurationError": "Fragment sozlamasi xato (hamyon so‘zlari yoki API kalit)",
    "NetworkError": "Fragment’ga ulanib bo‘lmadi",
    "ProviderError": "TON tarmog‘iga ulanib bo‘lmadi",
}


def enabled() -> bool:
    return bool(settings.fragment_seed and settings.fragment_api_key and settings.fragment_cookies)


def uz_error(ex: Exception) -> str:
    for cls in type(ex).__mro__:
        if cls.__name__ in _ERRORS:
            return _ERRORS[cls.__name__]
    return f"Fragment xatosi: {type(ex).__name__}"


def client():
    global _client
    if _client is None:
        from pyfragment import FragmentClient

        raw = settings.fragment_cookies.strip()
        try:
            cookies = json.loads(raw)
        except ValueError:
            cookies = raw
        _client = FragmentClient(
            seed=" ".join(w.lower() for w in re.findall(r"[a-zA-Z]+", settings.fragment_seed)),
            api_key=settings.fragment_api_key.strip(),
            cookies=cookies,
            wallet_version=settings.fragment_wallet_version or "V5R1",
            api_provider=settings.fragment_api_provider or "tonapi",
            mnemonic_type=settings.fragment_mnemonic_type or None,
        )
    return _client


# ---------- Katalog ----------

STARS_FEATURES = ["Istalgan @username ga yuboriladi", "Bir necha soniyada tushadi", "Rasmiy — Fragment orqali"]
PREMIUM_FEATURES = ["Rasmiy Telegram Premium (sovg‘a sifatida)", "Faqat @username kerak — parol so‘ralmaydi",
                    "Bir necha soniyada faollashadi"]
NOTES = ("Username to‘g‘ri yozilganini tekshiring — boshqa odamga yuborilgan Stars/Premium qaytarilmaydi.\n"
         "Yuborilmasa, pul hisobingizga avtomatik qaytadi.")


async def sync(session: AsyncSession) -> dict:
    rate = await usd_rate()
    markup = await app_settings.get_float("markup:fragment")
    markup = 12.0 if markup is None else markup
    cl = client()
    try:
        stars = [p for p in await cl.get_stars_packages() if MIN_STARS <= int(p.stars) <= MAX_STARS]
        premium = [p for p in await cl.get_premium_packages() if int(p.months) in MONTHS]
    except Exception as ex:  # noqa: BLE001
        raise SupplierError(uz_error(ex)) from ex
    if not stars and not premium:
        raise SupplierError("Fragment bo‘sh ro‘yxat qaytardi")

    existing = {p.external_id: p for p in await session.scalars(select(Product).where(Product.source == SOURCE))}
    logo = brand_logos.logo_url("Telegram")
    rows = []
    for p in stars:
        n = int(p.stars)
        rows.append((f"{PREFIX}st:{n}", f"tg-stars-{n}", {
            "name": f"Telegram Stars — {n:,} ta".replace(",", " "),
            "description": f"{n:,} ta Telegram Stars istalgan akkauntga".replace(",", " "),
            "brand": "Telegram Stars", "durations": [1], "duration_unit": "item", "features": STARS_FEATURES,
            "sort_order": SORT_BASE + len(rows), "usd": float(p.usd), "meta": {"kind": "stars", "amount": n},
        }))
    for p in sorted(premium, key=lambda x: int(x.months)):
        m = int(p.months)
        rows.append((f"{PREFIX}pr:{m}", f"tg-premium-{m}", {
            "name": f"Telegram Premium — {m} oy",
            "description": f"Rasmiy Telegram Premium obunasi {m} oyga",
            "brand": "Telegram Premium", "durations": [m], "duration_unit": "month", "features": PREMIUM_FEATURES,
            "sort_order": SORT_BASE + 100 + m, "usd": float(p.usd), "meta": {"kind": "premium", "months": m},
        }))

    result = {"created": 0, "updated": 0, "hidden": 0}
    seen = set()
    for external_id, pid, row in rows:
        seen.add(external_id)
        cost = row["usd"] * rate
        fields = {
            "name": row["name"], "description": row["description"], "brand": row["brand"],
            "price": clean_uzs(cost * (1 + markup / 100), cost), "supplier_price": int(round(cost)),
            "durations": row["durations"], "duration_unit": row["duration_unit"], "features": row["features"],
            "stock": None,
            "supplier_meta": {"need": "username", "fixed_qty": 1, "usd": row["usd"], "type": "fragment", **row["meta"]},
        }
        product = existing.get(external_id)
        if product is None:
            session.add(Product(
                id=pid, external_id=external_id, source=SOURCE, delivery_mode="supplier", category="social",
                delivery_time="1–2 daqiqa", notes=NOTES, sort_order=row["sort_order"], logo_url=logo, is_active=True,
                **fields,
            ))
            result["created"] += 1
            continue
        if product.supplier_meta.get("gone"):
            product.is_active = True
        changed = {k: v for k, v in apply_lock(product, fields).items() if getattr(product, k) != v}
        for k, v in changed.items():
            setattr(product, k, v)
        result["updated"] += bool(changed)
    for external_id, p in existing.items():
        if p.is_active and external_id not in seen:
            p.is_active, p.supplier_meta = False, {**p.supplier_meta, "gone": True}
            result["hidden"] += 1
    await session.commit()
    log.info("Fragment: +%(created)d ~%(updated)d -%(hidden)d", result)
    return result


async def run_sync(interval: int) -> None:
    while True:
        try:
            async with SessionLocal() as session:
                await sync(session)
        except asyncio.CancelledError:
            raise
        except Exception as ex:  # noqa: BLE001
            log.warning("Fragment katalogini yangilab bo‘lmadi: %s", ex)
        await asyncio.sleep(interval)


# ---------- Tekshiruv va hamyon ----------


def clean_username(value: str | None) -> str:
    return (value or "").strip().split("/")[-1].lstrip("@")


async def check_recipient(product: Product, username: str) -> tuple[str | None, str | None]:
    """(ism, xato) — xariddan oldin @username ni Fragment'da tekshiradi."""
    username = clean_username(username)
    if not USERNAME_RE.fullmatch(username):
        return None, "Username noto‘g‘ri. Namuna: @username"
    if not enabled():
        return None, "Telegram Stars/Premium hozircha sotilmaydi"
    meta = product.supplier_meta or {}
    try:
        if meta.get("kind") == "premium":
            r = await client().check_premium_recipient(username, int(meta["months"]))
        else:
            r = await client().check_stars_recipient(username)
    except Exception as ex:  # noqa: BLE001
        return None, uz_error(ex)
    return (r.name or username), None


async def wallet() -> tuple[float, str] | None:
    if not enabled():
        return None
    try:
        w = await client().get_wallet()
        return float(w.gram_balance), str(w.address)
    except Exception as ex:  # noqa: BLE001
        log.warning("Fragment hamyoni: %s", uz_error(ex))
        return None


# ---------- Xarid (fon jarayoni) ----------


async def _purchase(meta: dict, username: str) -> tuple[str, str, str]:
    """(natija, tx, xabar). natija: ok | failed | unknown."""
    sent = {"tx": ""}

    async def on_prepared(intent):  # noqa: ANN001 — imzolandi: bundan keyin pul ketgan bo'lishi mumkin
        sent["tx"] = intent.msg_hash

    async with _lock:
        cl = client()
        cl.on_transfer_prepared = on_prepared
        try:
            if meta.get("kind") == "premium":
                res = await cl.purchase_premium(username, int(meta["months"]))
            else:
                res = await cl.purchase_stars(username, int(meta["amount"]))
        except Exception as ex:  # noqa: BLE001
            if sent["tx"]:
                return "unknown", sent["tx"], f"To‘lov yuborilgan, natija noma’lum ({type(ex).__name__})"
            log.warning("Fragment xaridi o‘tmadi: %s: %s", type(ex).__name__, str(ex)[:300])
            return "failed", "", uz_error(ex)
        finally:
            cl.on_transfer_prepared = None
    return "ok", str(getattr(res, "transaction_id", "") or sent["tx"]), ""


async def _locked(session: AsyncSession, order_id: int) -> Order | None:
    return await session.scalar(
        select(Order).options(selectinload(Order.events)).where(Order.id == order_id).with_for_update(of=Order)
    )


async def process(order_id: int) -> None:
    # 1) Belgi: to'lovdan oldin — qayta ishga tushsa ikki marta sotib olinmaydi
    async with SessionLocal() as session:
        order = await _locked(session, order_id)
        if order is None or order.status != OrderStatus.paid or order.supplier_ref:
            return
        product = await session.get(Product, order.product_id)
        meta, username = dict(product.supplier_meta or {}), clean_username(order.customer_input)
        order.supplier_ref = REF_SENDING
        await session.commit()

    kind, tx, message = await _purchase(meta, username)

    async with SessionLocal() as session:
        order = await _locked(session, order_id)
        what = f"⭐️ {meta.get('amount')} Stars" if meta.get("kind") == "stars" else f"💎 Premium {meta.get('months')} oy"
        note = None
        if kind == "ok":
            order.status = OrderStatus.completed
            order.supplier_ref = f"{PREFIX}{tx}"[:64]
            order.delivery_info = f"{what} → @{username} yuborildi ✅"
            order.events.append(OrderEvent(status=OrderStatus.completed, note="Yuborildi"))
        elif kind == "failed":
            order.status = OrderStatus.cancelled
            order.supplier_ref = None
            note = f"{message}. Mablag‘ hisobingizga qaytarildi"
            if order.paid_from_balance and order.price > 0:
                await change_balance(
                    session, order.user_id, order.price, TransactionType.refund, note=f"{order.number} bekor qilindi", order_id=order.id
                )
            await give_back(session, order.product_id, order.quantity)
            order.events.append(OrderEvent(status=OrderStatus.cancelled, note=note))
        else:
            order.supplier_ref = REF_UNKNOWN
            order.events.append(OrderEvent(status=OrderStatus.paid, note="Buyurtmani operator tekshirmoqda"))
        await session.commit()
        user = await session.get(User, order.user_id)

    head = f"<b>{order.number}</b> — {html.escape(order.product_name)} → @{html.escape(username)}"
    if kind == "ok":
        await notify_order_status(order, user, None)
        await send_admins(f"⭐️ {head}\n✅ Fragment orqali yuborildi")
    elif kind == "failed":
        await notify_order_status(order, user, note)
        hint = "\n💳 Fragment hamyonini (TON) to‘ldiring!" if "TON" in message else ""
        await send_admins(f"❌ {head}\nFragment yubormadi — mijoz puli qaytarildi\nSabab: {html.escape(message)}{hint}")
    else:
        await send_admins(f"❓ {head}\nFragment natijasi noma’lum — pul QAYTARILMADI, tekshiring.\ntx: <code>{html.escape(tx)}</code>")


async def tick() -> None:
    async with SessionLocal() as session:
        ids = (
            await session.scalars(
                select(Order.id)
                .join(Product, Product.id == Order.product_id)
                .where(Product.source == SOURCE, Order.status == OrderStatus.paid, Order.supplier_ref.is_(None),
                       Order.paid_from_balance)
                .order_by(Order.id)
            )
        ).all()
    for order_id in ids:  # bitta hamyon — navbat bilan
        try:
            await process(order_id)
        except Exception:  # noqa: BLE001
            log.exception("Fragment: buyurtma #%s bajarilmadi", order_id)


async def run_worker() -> None:
    while True:
        try:
            await tick()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            log.exception("Fragment navbatini tekshirib bo‘lmadi")
        await asyncio.sleep(WORKER_INTERVAL)


