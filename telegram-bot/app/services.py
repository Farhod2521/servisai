"""Xarid jarayoni, adminlarga xabar va ta'minotchilarni bir joydan chaqirish."""

import logging

from aiogram import Bot
from aiogram.types import InlineKeyboardMarkup

from . import db, pricing
from .config import settings
from .providers import Product, ProviderError, canboso, fragment, moonum
from .ui import b, esc, kb

log = logging.getLogger("bot.orders")

PROVIDERS = {canboso.NAME: canboso, moonum.NAME: moonum, fragment.NAME: fragment}


def provider_of(key: str):
    for mod in PROVIDERS.values():
        if key.startswith(mod.PREFIX):
            return mod
    return None


async def get_product(key: str) -> Product | None:
    mod = provider_of(key)
    if mod is None:
        return None
    try:
        return await mod.get(key)
    except ProviderError:
        return None


async def is_enabled(provider: str) -> bool:
    return PROVIDERS[provider].enabled() and await db.get_setting(f"enabled:{provider}") == "1"


async def notify_admins(bot: Bot, text: str, markup: InlineKeyboardMarkup | None = None) -> None:
    for admin_id in settings.admin_ids:
        try:
            await bot.send_message(admin_id, text, reply_markup=markup)
        except Exception as ex:  # noqa: BLE001 — admin botni bloklagan bo'lishi mumkin
            log.warning("Adminga xabar bormadi %s: %s", admin_id, ex)


def order_admin_kb(order_id: int) -> InlineKeyboardMarkup:
    return kb(
        [b("↩️ Pulni qaytarish", f"a_ref:{order_id}", style="danger"), b("✅ Bajarildi", f"a_done:{order_id}", style="success")],
    )


class BuyResult:
    def __init__(self, ok: bool, text: str, order_id: int | None = None):
        self.ok, self.text, self.order_id = ok, text, order_id


async def buy(
    bot: Bot, user, product: Product, *, email: str | None = None, account: str | None = None, username: str | None = None
) -> BuyResult:
    if not await is_enabled(product.provider):
        return BuyResult(False, "⛔️ Bu xizmat vaqtincha o'chirilgan. Birozdan keyin urinib ko'ring.")
    fresh = await get_product(product.key)
    if fresh is None:
        return BuyResult(False, "😔 Bu mahsulot hozir tugagan. Boshqasini tanlang.")
    price, _ = await pricing.sell_price(fresh.provider, fresh.key, fresh.usd)

    if not await db.change_balance(user.id, -price, "purchase", fresh.title, require=True):
        return BuyResult(False, "insufficient")

    extra = {"email": email, "account": account, "username": username}
    order_id = await db.create_order(user.id, fresh.provider, fresh.key, fresh.title, price, fresh.usd, extra)
    req_id = f"sai-{order_id}-{db.now()}"
    await db.update_order(order_id, note=req_id)

    if fresh.provider == canboso.NAME:
        res = await canboso.purchase(fresh, req_id, email=email, account=account)
    elif fresh.provider == fragment.NAME:
        res = await fragment.purchase(fresh, username or "")
    else:
        res = await moonum.purchase(fresh, req_id)

    who = f"{esc(user.full_name)} (<code>{user.id}</code>)"
    head = f"#{order_id} · {fresh.icon} {esc(fresh.title)} · {pricing.fmt(price)}"

    if res.kind == "ok":
        if res.done:
            await db.update_order(order_id, status=db.COMPLETED, delivery=res.delivery, ext_ref=res.ref)
        elif fresh.provider == moonum.NAME:
            await db.update_order(order_id, status=db.WAIT_CODE, delivery=res.delivery, ext_ref=res.ref)
        else:
            await db.update_order(order_id, status=db.PROCESSING, delivery=res.delivery, ext_ref=res.ref)
        await notify_admins(bot, f"🛒 <b>Yangi sotuv</b>\n{head}\n👤 {who}\n💵 Tannarx: ${fresh.usd:.2f}")
        return BuyResult(True, "", order_id)

    if res.kind == "failed":
        await db.refund_order(order_id, f"Ta'minotchi: {res.message}")
        hint = ""
        if "BALANCE" in res.message.upper() or "insufficient" in res.message.lower() or "TON yetarli" in res.message:
            hint = "\n💳 Ta'minotchi hamyonida mablag' yetarli emas — to'ldiring!"
        await notify_admins(bot, f"❌ <b>Xarid o'tmadi</b> (pul qaytarildi)\n{head}\n👤 {who}\nSabab: {esc(res.message)}{hint}")
        return BuyResult(False, "😔 Hozir bu mahsulotni berib bo'lmadi. Pulingiz hisobingizga <b>qaytarildi</b>.", order_id)

    await db.update_order(order_id, status=db.REVIEW, delivery=res.delivery, ext_ref=res.ref)
    await notify_admins(
        bot,
        f"❓ <b>Natija noma'lum</b> — pul QAYTARILMADI, tekshiring\n{head}\n👤 {who}\nSabab: {esc(res.message)}\n"
        f"request_id: <code>{req_id}</code>",
        order_admin_kb(order_id),
    )
    return BuyResult(True, "", order_id)


def order_text(o, *, admin: bool = False) -> str:
    from datetime import datetime

    from .ui import LINE, STATUS

    when = datetime.fromtimestamp(o["created_at"]).strftime("%d.%m.%Y %H:%M")
    lines = [
        f"🧾 <b>Buyurtma #{o['id']}</b>",
        LINE,
        f"📦 {esc(o['title'])}",
        f"💵 {pricing.fmt(o['price'])}",
        f"📅 {when}",
        f"📍 Holat: <b>{STATUS.get(o['status'], o['status'])}</b>",
    ]
    if o["delivery"]:
        label = {moonum.NAME: "📱 Raqam va kod", fragment.NAME: "⭐️ Natija"}.get(o["provider"], "🔐 Ma'lumotlar")
        lines += ["", f"{label}:", f"<code>{esc(o['delivery'])}</code>"]
    if o["status"] == db.WAIT_CODE:
        lines += ["", "👉 Raqamni Telegram ilovasiga kiriting va kod so'rang.",
                  "Kod shu yerga <b>avtomatik</b> keladi (120 daqiqa ichida)."]
    elif o["status"] == db.PROCESSING:
        lines += ["", "⏳ Ta'minotchi buyurtmani bajarmoqda. Tayyor bo'lishi bilan xabar beramiz."]
    if admin:
        lines += ["", f"🔧 user: <code>{o['user_id']}</code> · tannarx ${o['cost_usd']:.2f} · ref <code>{esc(o['ext_ref'] or '-')}</code>"]
        if o["note"]:
            lines.append(f"📝 {esc(o['note'])}")
    return "\n".join(lines)
