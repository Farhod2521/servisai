"""Telegram Bot API orqali xabar yuborish (xato bo‘lsa jim o‘tkazib yuboriladi)."""

import html
import json
import logging

import httpx

from . import bot_text
from .config import settings
from .models import Order, OrderStatus, TopUp, User

log = logging.getLogger(__name__)

STATUS_LABELS = {
    OrderStatus.pending: "⏳ To‘lov kutilmoqda",
    OrderStatus.paid: "💳 To‘landi",
    OrderStatus.processing: "⚙️ Faollashtirilmoqda",
    OrderStatus.completed: "✅ Bajarildi",
    OrderStatus.cancelled: "❌ Bekor qilindi",
}


def duration_label(n: int, unit: str) -> str:
    """3, "day" -> "3 kun"; 1, "month" -> "1 oy"; "item" (kredit, kalit — muddatsiz) -> "1 dona" """
    return f"{n} kun" if unit == "day" else f"{n} dona" if unit == "item" else f"{n} oy"


def format_price(n: int) -> str:
    return f"{n:,}".replace(",", " ")


def user_contact(user: User) -> str:
    return " / ".join(
        html.escape(c)
        for c in (user.full_name, user.email, user.phone, user.telegram_username and f"@{user.telegram_username}")
        if c
    )


def topup_caption(topup: TopUp, user: User) -> str:
    return (
        f"💰 <b>Hisobni to‘ldirish #{topup.id}</b>\n\n"
        f"Summa: <b>{format_price(topup.amount)} so‘m</b>\n"
        f"Mijoz: {user_contact(user)} (ID {user.id})\n"
        f"Joriy balans: {format_price(user.balance)} so‘m"
    )


def topup_keyboard(topup_id: int) -> dict:
    return {
        "inline_keyboard": [
            [
                {"text": "✅ Tasdiqlash", "style": "success", "callback_data": f"topup:approve:{topup_id}"},
                {"text": "❌ Rad etish", "style": "danger", "callback_data": f"topup:reject:{topup_id}"},
            ]
        ]
    }


def order_keyboard(order: Order) -> dict | None:
    """Admin xabaridagi holat tugmalari; tugagan buyurtmada — yo'q."""
    if order.status in (OrderStatus.completed, OrderStatus.cancelled):
        return None
    rows = [[
        {"text": "🚀 Bajarildi", "style": "success", "callback_data": f"a_done:{order.id}"},
        {"text": "❌ Bekor (pul qaytadi)", "style": "danger", "callback_data": f"a_ref:{order.id}"},
    ]]
    # «tg-…» (raqam, Stars, Premium) navbatini fon jarayoni status bo'yicha oladi — qo'lda «qabul» uni to'xtatib qo'yardi
    if order.status != OrderStatus.processing and not (order.product_id or "").startswith("tg-"):
        rows.insert(0, [{"text": "✅ Qabul qilish", "style": "primary", "callback_data": f"a_acc:{order.id}"}])
    return {"inline_keyboard": rows}


async def send_topup_to_admin(topup: TopUp, user: User, file_name: str, content: bytes, content_type: str) -> bool:
    """Chekni har bir admin chatiga tugmalar bilan yuboradi. Kamida bittasiga yetsa True."""
    if not settings.telegram_bot_token or not settings.admin_chat_ids:
        return False
    is_photo = content_type in ("image/jpeg", "image/png", "image/webp")
    method, field = ("sendPhoto", "photo") if is_photo else ("sendDocument", "document")
    url = f"https://api.telegram.org/bot{settings.telegram_bot_token}/{method}"
    delivered = False
    relay: list[tuple[int, int]] = []
    async with httpx.AsyncClient(timeout=30) as client:
        for chat_id in settings.admin_chat_ids:
            data = {
                "chat_id": chat_id,
                "caption": topup_caption(topup, user),
                "parse_mode": "HTML",
                "reply_markup": json.dumps(topup_keyboard(topup.id)),
            }
            try:
                res = await client.post(url, data=data, files={field: (file_name, content, content_type)})
                if (body := res.json()).get("ok"):
                    delivered = True
                    relay.append((body["result"]["chat"]["id"], body["result"]["message_id"]))
                else:
                    log.warning("Chekni %s ga yuborib bo‘lmadi: %s", chat_id, res.text)
            except (httpx.HTTPError, ValueError):
                log.warning("Chekni yuborib bo‘lmadi", exc_info=True)
    await _save_relay(relay, user.telegram_id)
    return delivered


async def _save_relay(pairs: list[tuple[int, int]], telegram_id: int | None) -> None:
    try:
        await bot_text.remember_relay(pairs, telegram_id)
    except Exception:  # noqa: BLE001 — yozishma bog'lanmasa ham buyurtma to'xtamasin
        log.exception("Admin xabarini mijozga bog‘lab bo‘lmadi")


async def send_message(chat_id: int | str, text: str, reply_markup: dict | None = None, *, lang: str | None = None) -> tuple[int, int] | None:
    """Xabar mijoz tilida (lang berilmasa — o‘zi tanlagan) va premium emojilar bilan ketadi. (chat, xabar) ID sini qaytaradi."""
    if not settings.telegram_bot_token or not chat_id:
        return None
    url = f"https://api.telegram.org/bot{settings.telegram_bot_token}/sendMessage"
    try:
        lang = lang or await bot_text.lang_of(chat_id)
        ids = await bot_text.emoji_ids() if bot_text.premium_ok() else {}
    except Exception:  # noqa: BLE001 — sozlamani o‘qib bo‘lmasa ham xabar ketsin
        log.exception("Bot tili / emojilarini o‘qib bo‘lmadi")
        lang, ids = "uz", {}

    def build(ids: dict) -> dict:
        body = {
            "chat_id": chat_id, "text": bot_text.decorate(bot_text.translate(text, lang), ids),
            "parse_mode": "HTML", "disable_web_page_preview": True,
        }
        if reply_markup:
            body["reply_markup"] = bot_text.dress(reply_markup, lang, ids)
        return body

    plain, rich = build({}), build(ids)
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            res = (await client.post(url, json=rich)).json()
            if not res.get("ok") and res.get("error_code") == 400 and rich != plain:
                reason = res.get("description", "")
                res = (await client.post(url, json=plain)).json()
                if res.get("ok"):
                    bot_text.premium_failed(reason)
        if res.get("ok"):
            return res["result"]["chat"]["id"], res["result"]["message_id"]
        log.warning("Telegram xabari %s ga ketmadi: %s", chat_id, res.get("description"))
    except (httpx.HTTPError, ValueError):
        log.warning("Telegramga xabar yuborib bo‘lmadi", exc_info=True)
    return None


async def send_admins(text: str, reply_markup: dict | None = None, *, about: int | None = None) -> None:
    """Har bir admin chatiga (TELEGRAM_ADMIN_CHAT_ID va ADMIN_TELEGRAM_IDS), doim o‘zbekcha.
    about — mijozning Telegram ID si: admin shu xabarga Reply qilsa, javob mijozga boradi."""
    sent = [await send_message(chat_id, text, reply_markup, lang="uz") for chat_id in settings.admin_chat_ids]
    await _save_relay([s for s in sent if s], about)


def _delivery_block(order: Order) -> str:
    return f"\n\n📦 <b>Sizning ma’lumotlaringiz:</b>\n{html.escape(order.delivery_info)}" if order.delivery_info else ""


async def notify_order_created(order: Order, user: User, delivery_time: str, *, notify_user: bool = True) -> None:
    summary = (
        f"<b>{order.number}</b> — {html.escape(order.product_name)} ({duration_label(order.duration_months, order.duration_unit)})"
        + (f" × {order.quantity} ta" if order.quantity > 1 else "")
        + "\n"
        f"Narxi: {format_price(order.price)} so‘m"
    )
    done = order.status == OrderStatus.completed
    # Botda xarid qilinganda mijoz natijani o‘sha yerda ko‘radi — faqat admin xabardor qilinadi
    if user.telegram_id and notify_user:
        if done:
            text = f"🎉 Buyurtmangiz tayyor!\n\n{summary}{_delivery_block(order)}\n\nMa’lumotlar saytdagi «Buyurtmalarim» bo‘limida ham saqlanadi."
        else:
            text = (
                f"🛒 Buyurtmangiz qabul qilindi!\n\n{summary}\n\n"
                + ("Summa hisobingizdan yechildi.\n" if order.paid_from_balance else "")
                + f"⏳ Yetkazib berish vaqti: <b>{html.escape(delivery_time)}</b>\n"
                "Tayyor bo‘lgach, shu bot orqali va saytdagi «Buyurtmalarim» bo‘limida yuboramiz."
            )
        await send_message(user.telegram_id, text)
    paid = "\n💳 Hisobdan to‘landi" if order.paid_from_balance else ""
    manual = not done and not order.supplier_ref and order.customer_input is None
    state = (
        "\n✅ Avtomatik yetkazildi" if done
        else "\n⚙️ Raqam berildi, kirish kodi avtomatik kutilmoqda" if order.supplier_ref and order.supplier_ref.startswith("mn:")
        else "\n⚙️ Avtomatik bajarilmoqda (API)" if order.supplier_ref or order.customer_input is not None
        else "\n⏳ Yetkazib berish kerak (admin panel → Buyurtmalar)"
    )
    await send_admins(
        f"🆕 Yangi buyurtma\n\n{summary}{paid}{state}\nMijoz: {user_contact(user)}"
        + ("\n\n↩️ Mijozga yozish: shu xabarga Reply qiling" if user.telegram_id else ""),
        # Avtomatik bajariladigan buyurtmada holat tugmalari chiqmaydi — bexosdan ikki marta pul qaytmasin
        order_keyboard(order) if manual else None,
        about=user.telegram_id,
    )


async def notify_order_status(order: Order, user: User, note: str | None) -> None:
    if not user.telegram_id:
        return
    text = f"<b>{order.number}</b> — {html.escape(order.product_name)}\nHolati: {STATUS_LABELS[order.status]}"
    if order.status == OrderStatus.completed:
        text = "🎉 Buyurtmangiz tayyor!\n\n" + text + _delivery_block(order)
    if note:
        text += f"\n\n{html.escape(note)}"
    await send_message(user.telegram_id, text)


async def notify_topup_result(topup: TopUp, user: User) -> None:
    if not user.telegram_id:
        return
    if topup.status.value == "approved":
        text = (
            f"✅ Hisobingiz <b>{format_price(topup.amount)} so‘m</b>ga to‘ldirildi!\n"
            f"Joriy balans: <b>{format_price(user.balance)} so‘m</b>"
        )
    else:
        text = f"❌ {format_price(topup.amount)} so‘mlik to‘ldirish so‘rovingiz (#{topup.id}) rad etildi."
        if topup.admin_note:
            text += f"\nSabab: {html.escape(topup.admin_note)}"
        text += "\nSavollar bo‘lsa, operatorga yozing."
    await send_message(user.telegram_id, text)
