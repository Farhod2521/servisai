"""Fon jarayoni: Moonum kirish kodlari va Canboso'ning kechiktirilgan (slot/upgrade) buyurtmalari.

Holat bazada saqlanadi — bot qayta ishga tushsa ham kutilayotgan buyurtmalar davom etadi.
"""

import asyncio
import logging
import time

from aiogram import Bot

from . import db, services
from .providers import canboso, moonum
from .ui import b, esc, kb

log = logging.getLogger("bot.workers")

INTERVAL = 5
_checked: dict[int, float] = {}
_lock: dict[int, asyncio.Lock] = {}


def _due(order_id: int, every: float) -> bool:
    now = time.monotonic()
    if now - _checked.get(order_id, float("-inf")) < every:
        return False
    _checked[order_id] = now
    return True


def _done_kb():
    return kb([b("📦 Buyurtmalarim", "orders:0"), b("🏠 Bosh menyu", "home")])


async def check_moonum(bot: Bot, order, *, notify: bool = True) -> None:
    lock = _lock.setdefault(order["id"], asyncio.Lock())
    async with lock:
        order = await db.get_order(order["id"])
        if order is None or order["status"] != db.WAIT_CODE or not order["ext_ref"]:
            return
        data = await moonum.get_code(order["ext_ref"])
        state = (data or {}).get("status")
        age = db.now() - order["created_at"]
        if state == "ok" and data.get("code"):
            lines = [order["delivery"] or f"+{data.get('phone')}", f"Kod: {data['code']}"]
            if data.get("password"):
                lines.append(f"2FA parol: {data['password']}")
            await db.update_order(order["id"], status=db.COMPLETED, delivery="\n".join(lines))
            order = await db.get_order(order["id"])
            if notify:
                try:
                    await bot.send_message(
                        order["user_id"], "🎉 <b>Kirish kodi keldi!</b>\n\n" + services.order_text(order), reply_markup=_done_kb()
                    )
                except Exception:  # noqa: BLE001
                    pass
        elif state == "cancelled" or age > moonum.CODE_TTL + 600:
            await db.update_order(order["id"], status=db.REVIEW, note="Kod 120 daqiqada kelmadi")
            try:
                await bot.send_message(
                    order["user_id"],
                    f"⌛ <b>Buyurtma #{order['id']}</b>: kod 120 daqiqa ichida kelmadi.\nOperator tekshirib, sizga javob beradi.",
                )
            except Exception:  # noqa: BLE001
                pass
            await services.notify_admins(
                bot,
                f"⌛ <b>Kod kelmadi</b> #{order['id']} · {esc(order['title'])}\n👤 <code>{order['user_id']}</code>\n"
                "Moonum pulni qaytarmaydi. Mijozga qaytarish — sizning qaroringiz.",
                services.order_admin_kb(order["id"]),
            )


async def check_canboso(bot: Bot, order) -> None:
    status = await canboso.order_status(order["ext_ref"])
    if status is None:
        return
    status = status.lower()
    if status in ("completed", "delivered", "done", "success"):
        await db.update_order(order["id"], status=db.COMPLETED)
        order = await db.get_order(order["id"])
        try:
            await bot.send_message(order["user_id"], "✅ <b>Buyurtmangiz bajarildi!</b>\n\n" + services.order_text(order), reply_markup=_done_kb())
        except Exception:  # noqa: BLE001
            pass
    elif status in ("cancelled", "canceled", "refunded", "failed", "rejected"):
        if await db.refund_order(order["id"], f"Ta'minotchi: {status}"):
            try:
                await bot.send_message(
                    order["user_id"],
                    f"↩️ <b>Buyurtma #{order['id']}</b> bajarilmadi.\n💰 {services.pricing.fmt(order['price'])} hisobingizga qaytarildi.",
                )
            except Exception:  # noqa: BLE001
                pass
            await services.notify_admins(bot, f"↩️ Canboso #{order['id']} bekor qildi ({status}) — mijozga pul qaytarildi.")


def poll_every(age: float) -> int:
    """Moonum: kunlik 5000 so'rov chegarasi — vaqt o'tgan sari siyraklashadi."""
    return 7 if age < 300 else 20 if age < 1200 else 60


async def tick(bot: Bot, tasks: set) -> None:
    rows = await db.fetchall(
        "SELECT * FROM orders WHERE (status = ? AND provider = ?) OR (status = ? AND provider = ? AND ext_ref IS NOT NULL AND ext_ref != '')",
        db.WAIT_CODE, moonum.NAME, db.PROCESSING, canboso.NAME,
    )
    alive = {r["id"] for r in rows}
    for stale in set(_checked) - alive:
        _checked.pop(stale, None)
        _lock.pop(stale, None)
    for order in rows:
        age = db.now() - order["created_at"]
        if order["provider"] == moonum.NAME:
            if not _due(order["id"], poll_every(age)):
                continue
            job = check_moonum(bot, order)
        else:
            if not _due(order["id"], 60 if age < 3600 else 300):
                continue
            job = check_canboso(bot, order)
        task = asyncio.create_task(job)
        tasks.add(task)
        task.add_done_callback(tasks.discard)


async def run(bot: Bot) -> None:
    tasks: set = set()
    while True:
        try:
            await tick(bot, tasks)
        except Exception:  # noqa: BLE001
            log.exception("Fon tekshiruvi xatosi")
        await asyncio.sleep(INTERVAL)
