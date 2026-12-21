"""Moonum (moonum-tg.com) — Telegram raqamlari: katalog, xarid va kirish kodi.

Har bir (server, davlat) juftligi saytda alohida mahsulot bo‘ladi. Xarid fonda bajariladi (run_worker):

  to‘landi → getNumber → raqam mijozga ko‘rsatiladi («Faollashtirilmoqda») → getCode → kod yoziladi («Bajarildi»)

  • raqam berilmasa — buyurtma bekor, pul hisobga qaytadi;
  • natija noma’lum bo‘lsa — pul qaytarilmaydi, admin tekshiradi;
  • kod kelmasa — ta’minotchi pulni qaytarmaydi, shuning uchun qarorni admin qabul qiladi.

Kunlik so‘rovlar chegarasi 5000 ta, shuning uchun kod tekshiruvi vaqt o‘tgan sari siyraklashadi.
API kalit faqat .env da (MOONUM_API_KEY). Sessions serveri (5) ZIP fayl beradi — bu yerda ishlatilmaydi.
"""

import asyncio
import html
import logging
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from .. import app_settings, brand_logos
from ..config import settings
from ..database import SessionLocal
from ..models import Order, OrderEvent, OrderStatus, Product, TransactionType, User
from ..notify import notify_order_created, notify_order_status, send_admins
from ..stock import give_back
from ..wallet import change_balance
from . import pricing
from .client import apply_lock, clean_uzs, usd_rate
from .countries import country_name, flag

log = logging.getLogger("servisai.moonum")

SOURCE = "moonum"
PREFIX = "mn:"  # external_id: "mn:<server>:<davlat>"; buyurtmada supplier_ref: "mn:<raqam id>"
REF_UNKNOWN = "mn?"  # xarid natijasi noma’lum — admin tekshiradi
REF_NO_CODE = "mnx:"  # kod kelmadi — qayta tekshirilmaydi
TIMEOUT = httpx.Timeout(60, connect=15)  # raqam olish ~30 soniyagacha cho‘zilishi mumkin
WORKER_INTERVAL = 3
SORT_BASE = 3000  # boshqa mahsulotlardan keyin


@dataclass(frozen=True)
class Server:
    brand: str
    description: str
    note: str


SERVERS: dict[int, Server] = {
    1: Server("Telegram: Toza", "Spam bloki yo‘q, toza akkaunt", "Akkaunt sotuv paytida spam bloksiz."),
    2: Server("Telegram: Arzon", "Kirish kodi bilan beriladigan arzon raqam", "Arzon raqam: spam blok yo‘qligi kafolatlanmaydi."),
    3: Server(
        "Telegram: Spam blokli",
        "Spam blokli akkaunt: notanish odamlarga birinchi bo‘lib yoza olmaydi",
        "Akkauntda spam blok bor: notanish odamlarga birinchi bo‘lib yozib bo‘lmaydi.",
    ),
    4: Server("Telegram: Kafolatsiz", "Eng arzon raqam, kafolatsiz", "Raqam boricha sotiladi, hech qanday kafolat berilmaydi."),
}
FEATURES = ["Raqam saytda darhol chiqadi", "Kirish kodi shu sahifaga avtomatik keladi"]
COMMON_NOTES = [
    "Raqamni Telegramga kiritib kod so‘rang — kod buyurtma sahifasida chiqadi.",
    "Kodni 120 daqiqa ichida oling, keyin raqam bekor bo‘ladi.",
    "Raqam berilgandan keyin pul qaytarilmaydi. Raqam berilmasa, pul hisobingizga avtomatik qaytadi.",
    "Telegram akkauntni cheklashi yoki bloklashi mumkin — bu uchun pul qaytarilmaydi.",
]


def enabled() -> bool:
    return bool(settings.moonum_api_key)


async def _call(action: str, **params) -> tuple[int, dict]:
    """(HTTP kodi, javob). Kalit sarlavhada yuboriladi — URL va loglarga tushmaydi. Tarmoq xatosi — httpx.HTTPError."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as http:
        resp = await http.get(
            settings.moonum_api_url, params={"action": action, **params}, headers={"X-Api-Key": settings.moonum_api_key}
        )
    try:
        data = resp.json()
    except ValueError:
        data = None
    return resp.status_code, data if isinstance(data, dict) else {}


async def fetch_balance() -> float | None:
    try:
        _, data = await _call("getBalance")
        return float(data["balance"]) if data.get("ok") else None
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return None


# ---------- Katalog ----------


def sell_price(usd: float, rate: float, markup: float | None = None) -> tuple[int, int]:
    """(ta’minotchi narxi, sotuv narxi) so‘mda. markup (%) — admin qo'ygan; aks holda pricing.py dagi umumiy jadval."""
    cost = usd * rate
    factor = 1 + markup / 100 if markup is not None else pricing._interp(usd)
    return int(round(cost)), clean_uzs(cost * factor, cost)


async def sync(session: AsyncSession) -> dict:
    """Davlatlar, narx va sonni yangilaydi. Bitta server javob bermasa, uning mahsulotlariga tegilmaydi."""
    rate = await usd_rate()
    markup = await app_settings.get_float("markup:moonum")
    existing = {p.external_id: p for p in await session.scalars(select(Product).where(Product.source == SOURCE))}
    logo = brand_logos.logo_url("Telegram")
    result = {"created": 0, "updated": 0, "hidden": 0, "errors": []}

    for number, server in SERVERS.items():
        try:
            status, data = await _call("getCountries", server=number)
        except httpx.HTTPError as ex:
            result["errors"].append(f"Moonum {number}-server: {type(ex).__name__}")
            continue
        rows = data.get("countries")
        off = data.get("error") == "SERVER_UNAVAILABLE"
        if off:
            rows = []  # server vaqtincha o‘chirilgan — mahsulotlari yashiriladi
        elif not data.get("ok") or data.get("currency") != "USD" or not isinstance(rows, list) or not rows:
            result["errors"].append(f"Moonum {number}-server: {data.get('error') or status}")
            continue

        seen: set[str] = set()
        for row in rows:
            try:
                code, usd = str(row["country"]).upper(), float(row["price"])
                stock = None if row.get("stock") is None else max(0, int(row["stock"]))
            except (KeyError, TypeError, ValueError):
                continue
            if not re.fullmatch(r"[A-Z]{2}", code) or usd <= 0:
                continue
            external_id = f"{PREFIX}{number}:{code}"
            seen.add(external_id)
            english = str(row.get("name") or code)
            cost, price = sell_price(usd, rate, markup)
            fields = {
                "name": f"{flag(code)} {country_name(code, english)} (+{row.get('dial')})",
                "description": f"{server.description}. {english}.",
                "price": price,
                "supplier_price": cost,
                "stock": stock,
                "brand": server.brand,
                "supplier_meta": {"fixed_qty": 1, "usd": usd, "type": "number"},
            }
            product = existing.get(external_id)
            if product is None:
                session.add(
                    Product(
                        id=f"tg-{number}-{code.lower()}",
                        external_id=external_id,
                        source=SOURCE,
                        delivery_mode="supplier",
                        category="social",
                        durations=[1],
                        duration_unit="item",
                        delivery_time="1–2 daqiqa",
                        features=FEATURES,
                        notes="\n".join([server.note, *COMMON_NOTES]),
                        sort_order=SORT_BASE + number,
                        logo_url=logo,
                        is_active=True,
                        **fields,
                    )
                )
                result["created"] += 1
                continue
            if product.supplier_meta.get("gone"):
                product.is_active = True  # ro‘yxatga qaytdi
            changed = {k: v for k, v in apply_lock(product, fields).items() if getattr(product, k) != v}
            for k, v in changed.items():
                setattr(product, k, v)
            result["updated"] += bool(changed)

        for external_id, p in existing.items():
            if p.is_active and external_id.startswith(f"{PREFIX}{number}:") and external_id not in seen:
                p.is_active, p.stock, p.supplier_meta = False, 0, {**p.supplier_meta, "gone": True}
                result["hidden"] += 1

    await session.commit()
    log.info("Moonum: +%(created)d ~%(updated)d -%(hidden)d %(errors)s", result)
    return result


async def hide_all() -> None:
    """Moonum o‘chirilganda: barcha raqamlarni yashiradi. Kalit qaytarilsa, sinxronlash ularni yana chiqaradi."""
    async with SessionLocal() as session:
        products = (await session.scalars(select(Product).where(Product.source == SOURCE, Product.is_active))).all()
        for p in products:
            p.is_active, p.supplier_meta = False, {**p.supplier_meta, "gone": True}
        await session.commit()
    if products:
        log.info("Moonum o‘chiq: %d ta raqam yashirildi", len(products))


async def run_sync(interval: int) -> None:
    while True:
        try:
            async with SessionLocal() as session:
                await sync(session)
        except Exception:  # noqa: BLE001 — keyingi safar qayta urinadi
            log.exception("Moonum katalogini yangilab bo‘lmadi")
        await asyncio.sleep(interval)


# ---------- Xarid ----------


@dataclass
class Purchase:
    kind: str  # "ok" | "failed" | "unknown"
    number_id: int | None = None
    phone: str = ""
    message: str = ""


# So‘rov xaridgacha yetmagan: oldingi urinish natijasi haqida hech narsa bildirmaydi
_GATE = {"BAD_KEY", "API_BLOCKED", "BANNED", "MAINTENANCE", "RATE_LIMIT", "DAILY_LIMIT"}
# Raqam berilmagani aniq, pul yechilmagan
_FAILED = {"BAD_COUNTRY", "BAD_MAX_PRICE", "BAD_SERVER", "SERVER_UNAVAILABLE", "NO_NUMBERS", "PRICE_TOO_HIGH", "NO_BALANCE", "NO_NUMBER_ISSUED"}


def request_id(order: Order) -> str:
    # Vaqt qo‘shilgan: lokal va serverdagi bazalarda bir xil ID li buyurtmalar bitta raqamni olib qolmasin
    return f"servisai-o{order.id}-{int(order.created_at.timestamp())}"


async def buy_number(server: int, country: str, max_price: float, req_id: str, *, retry_delay: float = 4) -> Purchase:
    """Bir xil request_id bilan qayta so‘rash ikki marta sotib olmaydi."""
    doubtful = False  # oldingi urinishda raqam berilgan bo‘lishi mumkin
    message = ""
    for attempt in range(4):
        if attempt:
            await asyncio.sleep(retry_delay * attempt)
        try:
            status, data = await _call("getNumber", server=server, country=country, max_price=max_price, request_id=req_id)
        except httpx.HTTPError as ex:
            doubtful, message = True, type(ex).__name__
            continue
        if data.get("ok") and data.get("id") and data.get("phone"):
            return Purchase("ok", int(data["id"]), str(data["phone"]).lstrip("+"))
        error = str(data.get("error") or f"HTTP {status}")
        message = f"{error}: {data.get('message') or ''}".strip(": ")
        if error in _FAILED:
            return Purchase("failed", message=message)
        if error in _GATE and not doubtful:
            return Purchase("failed", message=message)
        if error == "PENDING_REVIEW":
            break  # hujjatda qayta urinish taqiqlangan
        doubtful = True
    return Purchase("unknown", message=message or "javob kelmadi")


async def _alert(text: str) -> None:
    await send_admins(text)


async def _locked(session: AsyncSession, order_id: int) -> Order | None:
    return await session.scalar(
        select(Order).options(selectinload(Order.events)).where(Order.id == order_id).with_for_update(of=Order)
    )


async def process_purchase(order_id: int) -> None:
    async with SessionLocal() as session:
        order = await session.get(Order, order_id)
        product = await session.get(Product, order.product_id) if order and order.product_id else None
        if product is None or product.source != SOURCE:
            return
        _, server, country = product.external_id.split(":")
        max_price, req_id, delivery_time = float(product.supplier_meta["usd"]), request_id(order), product.delivery_time

    res = await buy_number(int(server), country, max_price, req_id)

    async with SessionLocal() as session:
        order = await _locked(session, order_id)
        if order is None or order.status != OrderStatus.paid or order.supplier_ref:
            if res.kind == "ok":
                await _alert(f"⚠️ Buyurtma #{order_id} o‘zgartirilgan, lekin Moonum raqam berdi: +{res.phone} (ID {res.number_id})")
            return
        if res.kind == "ok":
            order.supplier_ref = f"{PREFIX}{res.number_id}"
            order.status = OrderStatus.processing
            order.delivery_info = f"Raqam: +{res.phone}"
            order.events.append(OrderEvent(status=OrderStatus.processing, note="Raqam berildi, kirish kodi kutilmoqda"))
        elif res.kind == "failed":
            order.status = OrderStatus.cancelled
            await change_balance(
                session, order.user_id, order.price, TransactionType.refund, note=f"{order.number} bekor qilindi", order_id=order.id
            )
            await give_back(session, order.product_id, order.quantity)
            order.events.append(
                OrderEvent(status=OrderStatus.cancelled, note="Raqam hozircha berilmadi. Mablag‘ hisobingizga qaytarildi")
            )
        else:
            order.supplier_ref = REF_UNKNOWN
            order.events.append(OrderEvent(status=OrderStatus.paid, note="Buyurtmani operator tekshirmoqda"))
        await session.commit()
        user = await session.get(User, order.user_id)

    head = f"<b>{order.number}</b> — {html.escape(order.product_name)}"
    reason = f"\nSabab: {html.escape(res.message)}" if res.message else ""
    if res.kind == "ok":
        await notify_order_created(order, user, delivery_time)
    elif res.kind == "failed":
        log.warning("Moonum: %s berilmadi — %s", order.number, res.message)
        topup = "\n💳 Moonum hamyonida mablag‘ yetarli emas — to‘ldiring." if "NO_BALANCE" in res.message else ""
        await _alert(f"❌ {head}\nMoonum raqam bermadi — mijoz puli qaytarildi{reason}{topup}")
    else:
        log.error("Moonum: %s natijasi noma’lum — %s", order.number, res.message)
        await _alert(f"❓ {head}\nMoonum javobi noma’lum — pul QAYTARILMADI, tekshiring.{reason}\nrequest_id: <code>{req_id}</code>")


# ---------- Kirish kodi ----------


def poll_every(age: float) -> int:
    """Buyurtma yoshiga qarab necha soniyada bir tekshiriladi (120 daqiqada jami ~190 so‘rov)."""
    return 7 if age < 300 else 20 if age < 1200 else 60


async def process_code(order_id: int, number_id: int) -> None:
    try:
        _, data = await _call("getCode", id=number_id)
    except httpx.HTTPError:
        return
    state = data.get("status") if data.get("ok") else None
    if state not in ("ok", "cancelled"):
        return
    async with SessionLocal() as session:
        order = await _locked(session, order_id)
        if order is None or order.status != OrderStatus.processing or order.supplier_ref != f"{PREFIX}{number_id}":
            return
        if state == "ok":
            lines = [order.delivery_info or f"Raqam: +{data.get('phone')}", f"Kod: {data.get('code')}"]
            if data.get("password"):
                lines.append(f"2FA parol: {data['password']}")
            order.delivery_info = "\n".join(lines)
            order.status = OrderStatus.completed
            order.events.append(OrderEvent(status=OrderStatus.completed, note="Kirish kodi keldi"))
        else:
            order.supplier_ref = f"{REF_NO_CODE}{number_id}"
            order.events.append(OrderEvent(status=OrderStatus.processing, note="Kod kelmadi, raqam muddati tugadi. Operatorga yozing"))
        await session.commit()
        user = await session.get(User, order.user_id)
    if state == "ok":
        await notify_order_status(order, user, None)
    else:
        await _alert(
            f"⌛ <b>{order.number}</b> — {html.escape(order.product_name)}\nKod 120 daqiqada kelmadi. Moonum pulni qaytarmaydi; "
            "mijozga qaytarish uchun admin panelda buyurtmani bekor qiling."
        )


# ---------- Fon jarayoni ----------

_busy: set[int] = set()
_checked: dict[int, float] = {}


async def _guard(order_id: int, job) -> None:
    try:
        await job
    except Exception:  # noqa: BLE001 — keyingi aylanishda qayta urinadi
        log.exception("Moonum: buyurtma #%s bajarilmadi", order_id)
    finally:
        _busy.discard(order_id)


async def tick(tasks: set[asyncio.Task]) -> None:
    async with SessionLocal() as session:
        rows = (
            await session.execute(
                select(Order.id, Order.status, Order.supplier_ref, Order.created_at)
                .join(Product, Product.id == Order.product_id)
                .where(
                    Product.source == SOURCE,
                    Order.paid_from_balance,  # sovg‘alarni admin qo‘lda beradi
                    ((Order.status == OrderStatus.paid) & Order.supplier_ref.is_(None))
                    | ((Order.status == OrderStatus.processing) & Order.supplier_ref.startswith(PREFIX)),
                )
            )
        ).all()
    now = time.monotonic()
    for stale in _checked.keys() - {r.id for r in rows}:
        del _checked[stale]
    for row in rows:
        if row.id in _busy:
            continue
        if row.status == OrderStatus.paid:
            job = process_purchase(row.id)
        else:
            age = (datetime.now(timezone.utc) - row.created_at).total_seconds()
            if now - _checked.get(row.id, float("-inf")) < poll_every(age):
                continue
            _checked[row.id] = now
            job = process_code(row.id, int(row.supplier_ref.removeprefix(PREFIX)))
        _busy.add(row.id)
        task = asyncio.create_task(_guard(row.id, job))
        tasks.add(task)
        task.add_done_callback(tasks.discard)


async def run_worker() -> None:
    """Holat bazada saqlanadi: backend qayta ishga tushsa ham tugallanmagan buyurtmalar davom etadi."""
    tasks: set[asyncio.Task] = set()
    while True:
        try:
            await tick(tasks)
        except Exception:  # noqa: BLE001
            log.exception("Moonum navbatini tekshirib bo‘lmadi")
        await asyncio.sleep(WORKER_INTERVAL)
