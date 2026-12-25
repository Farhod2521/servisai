"""Til tanlash, narxlar, to'lov usullari, savol-javob va admin bilan yozishma.

Mijoz yozgan har qanday xabar (matn, rasm, ovoz, chek) admin chatlariga boradi; admin o'sha xabarga Reply qilsa,
javob mijozga boradi (bot_relay jadvali). Buyurtma va chek xabarlariga ham Reply qilish mumkin.
"""

import logging
import re
import time

from aiogram import F, Router
from aiogram.exceptions import TelegramAPIError
from aiogram.filters import Command
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, KeyboardButton, Message, ReactionTypeEmoji, ReplyKeyboardMarkup
from sqlalchemy import func, select

from .. import app_settings, bot_text, integrations
from ..config import settings
from ..database import SessionLocal
from ..models import Order, OrderStatus, Product
from ..supplier import fragment, moonum
from .ui import b, esc, get_user, icon, is_admin, kb, nav, show, som

log = logging.getLogger("servisai.bot.support")
router = Router(name="support")
tail = Router(name="support_tail")  # eng oxirgi: boshqa hech narsa ushlamagan xabarlar

MENU_LABELS = {"catalog": "🛍 Katalog", "menu": "🏠 Menyu", "admin": "👨‍💻 Adminga yozish"}
REPLY_KB = ReplyKeyboardMarkup(
    resize_keyboard=True,
    is_persistent=True,
    keyboard=[[KeyboardButton(text=MENU_LABELS["catalog"]), KeyboardButton(text=MENU_LABELS["menu"])], [KeyboardButton(text=MENU_LABELS["admin"])]],
)


def _words(text: str | None) -> str:
    """Yozuv emojisiz: premium ikonka bo'lsa, Telegram tugma matnini emojisiz yuboradi."""
    return re.sub(r"[^\w\s]", "", text or "").strip().lower()


def label_filter(*labels: str):
    """Pastki klaviatura tugmasi (ikkala tilda ham)."""
    variants = {_words(v) for label in labels for v in (label, bot_text.translate(label, "ru", short=True))}
    return F.text.func(lambda text: _words(text) in variants)


# ───────────── Admin javobi (Reply) ─────────────


async def reply_target(message: Message) -> dict | bool:
    if not message.reply_to_message or not is_admin(message.from_user.id):
        return False
    target = await bot_text.relay_target(message.chat.id, message.reply_to_message.message_id)
    return {"target": target} if target else False


@router.message(reply_target, ~F.text.startswith("/"))
async def admin_reply(message: Message, target: int):
    try:
        await message.bot.send_message(target, "👨‍💻 <b>Admin javobi:</b>")
        await message.copy_to(target)
    except TelegramAPIError as ex:
        reason = "mijoz botni bloklagan" if "blocked" in ex.message else ex.message
        return await message.reply(f"❌ Yuborilmadi: {esc(reason)}")
    try:
        await message.react([ReactionTypeEmoji(emoji="👍")])
    except TelegramAPIError:
        await message.reply("✅ Mijozga yuborildi")


@router.message(Command("id"))
async def my_id(message: Message):
    await message.answer(f"🆔 ID: <code>{message.from_user.id}</code>")


# ───────────── Til ─────────────


async def ask_language(target: Message | CallbackQuery) -> None:
    await show(target, "🗣 <b>Tilni tanlang / Выберите язык:</b>", kb([b("🇺🇿 Oʻzbekcha", "lang:uz"), b("🇷🇺 Русский", "lang:ru")]))


@router.message(Command("til"))
async def language_cmd(message: Message, state: FSMContext):
    await state.clear()
    await ask_language(message)


@router.callback_query(F.data == "langs")
async def language_menu(call: CallbackQuery, state: FSMContext):
    await state.clear()
    await ask_language(call)


@router.callback_query(F.data.in_({"lang:uz", "lang:ru"}))
async def set_language(call: CallbackQuery, state: FSMContext):
    from .common import send_home, send_logo

    await state.clear()
    async with SessionLocal() as session:
        user = await get_user(session, call.from_user)
        first = user.bot_lang is None
        user.bot_lang = call.data[5:]
        await session.commit()
    bot_text.remember_lang(call.from_user.id, call.data[5:])
    bot_text.current_lang.set(call.data[5:])
    if first:
        await send_logo(call.message)
    else:
        await call.message.answer("✅ Til: o'zbekcha", reply_markup=REPLY_KB)
    try:
        await call.bot.delete_message(call.message.chat.id, call.message.message_id)
    except TelegramAPIError:
        pass
    await call.answer()
    await send_home(call.message, call.from_user)


# ───────────── Pastki klaviatura va buyruqlar ─────────────


@router.message(label_filter(MENU_LABELS["catalog"]))
@router.message(Command("katalog"))
async def catalog(message: Message, state: FSMContext):
    from .shop import shop

    await shop(message, state)


@router.message(label_filter(MENU_LABELS["menu"]))
async def menu(message: Message, state: FSMContext):
    from .common import send_home

    await state.clear()
    await send_home(message, message.from_user)


@router.message(Command("narxlar"))
@router.callback_query(F.data == "prices")
async def prices(target: Message | CallbackQuery, state: FSMContext):
    await state.clear()
    async with SessionLocal() as session:
        rows = (
            await session.execute(
                select(Product.source, Product.brand, func.count(Product.id), func.min(Product.price))
                .where(Product.is_active, Product.brand.is_not(None), Product.source.in_(("canboso", fragment.SOURCE, moonum.SOURCE)))
                .where(Product.stock.is_(None) | (Product.stock > 0))
                .group_by(Product.source, Product.brand)
                .order_by(func.min(Product.sort_order), Product.brand)
            )
        ).all()
    # Obunalar, keyin Stars/Premium, oxirida raqamlar
    order = {"canboso": 0, fragment.SOURCE: 1, moonum.SOURCE: 2}
    lines = []
    for source, brand, count, price in sorted(rows, key=lambda r: order[r[0]]):
        if not await app_settings.enabled(source):
            continue
        mark = "📱" if source == moonum.SOURCE else icon(brand)
        lines.append(f"{mark} <b>{esc(brand)}</b> — {som(price)}" + (" dan" if count > 1 else ""))
    if not lines:
        return await show(target, "😔 Hozircha mahsulotlar yo'q. Birozdan keyin urinib ko'ring.", kb(nav()))
    text = "🔥 <b>NARXLAR — barcha xizmatlar bir joyda</b>\n\n" + "\n".join(lines) + "\n\n🛒 Buyurtma berish uchun katalogni oching."
    await show(
        target, text,
        kb([b("🛍 AI va obunalar", "shop", style="primary")],
           [b("⭐️ Stars va Premium", "stars", style="primary"), b("📱 Telegram raqamlar", "num", style="primary")], nav()),
    )


@router.message(Command("tolov"))
@router.callback_query(F.data == "pay_info")
async def pay_info(target: Message | CallbackQuery, state: FSMContext):
    await state.clear()
    text = (
        "💳 <b>To'lov usullari</b>\n\nClick, Payme, Uzcard yoki Humo — istalgan ilovadan kartaga o'tkazasiz.\n\n"
        "1️⃣ «Hisobni to'ldirish» tugmasini bosing va summani tanlang\n"
        "2️⃣ Ko'rsatilgan kartaga pul o'tkazing\n"
        "3️⃣ To'lov chekini shu chatga rasm qilib yuboring\n\n"
        "✅ Admin tasdiqlashi bilan pul balansingizga tushadi va xarid qilasiz."
    )
    await show(target, text, kb([b("💳 Hisobni to'ldirish", "topup", style="success")], nav()))


@router.message(Command("savol"))
@router.callback_query(F.data.in_({"faq", "help", "m:how"}))
async def faq(target: Message | CallbackQuery):
    text = (
        "❓ <b>Savol-javob</b>\n\n"
        "<b>Qanday xarid qilaman?</b>\n"
        "1️⃣ 💳 Hisobni to'ldiring (kartaga o'tkazib, chek yuborasiz)\n"
        "2️⃣ 🛍 Kerakli mahsulotni tanlang\n"
        "3️⃣ ✅ «Sotib olish» — mahsulot avtomatik yetkaziladi\n\n"
        "<b>Qanday to'layman?</b>\nClick, Payme, Uzcard yoki Humo orqali kartaga o'tkazasiz.\n\n"
        "<b>Mahsulot berilmasa-chi?</b>\nPul hisobingizga avtomatik qaytadi.\n\n"
        "<b>Savolim bor bo'lsa-chi?</b>\nShu chatga yozing, admin shu yerda javob beradi.\n\n"
        "⭐️ <b>Stars / Premium</b>: @username yozasiz — bir necha soniyada o'sha akkauntga tushadi.\n"
        "📱 <b>Telegram raqam</b>: raqamni Telegramga kiriting — kirish kodi botga avtomatik keladi.\n\n"
        "🌐 Bot va servisai.uz saytida hisobingiz <b>bitta</b>: balans va buyurtmalar ikkalasida ham ko'rinadi."
    )
    await show(target, text, kb([b("👨‍💻 Adminga yozish", "ask", style="primary")], nav()))


@router.message(label_filter(MENU_LABELS["admin"]))
@router.message(Command("admin"), lambda m: not is_admin(m.from_user.id))
@router.callback_query(F.data == "ask")
async def ask_admin(target: Message | CallbackQuery, state: FSMContext):
    await state.clear()
    text = "👨‍💻 <b>Adminga yozish</b>\n\nSavolingizni shu yerga yozing: matn, rasm yoki ovozli xabar. Admin shu chatda javob beradi."
    await show(target, text, kb(nav()))


# ───────────── Mijoz xabari → admin ─────────────

LIMIT = 15  # bir daqiqada shuncha xabar
_recent: dict[int, list[float]] = {}
_confirmed: dict[int, float] = {}


def _too_many(uid: int) -> bool:
    now = time.monotonic()
    if len(_recent) > 2000:
        _recent.clear()
        _confirmed.clear()
    times = [t for t in _recent.get(uid, []) if now - t < 60]
    _recent[uid] = [*times, now]
    return len(times) >= LIMIT


@tail.message(F.text.startswith("/"))
async def unknown_command(message: Message, state: FSMContext):
    await menu(message, state)


@tail.message(lambda m: is_admin(m.from_user.id))
async def admin_hint(message: Message):
    await message.answer(
        "👑 Siz adminsiz. Mijozga javob berish uchun uning xabariga <b>Reply</b> qiling.\n\n"
        "/admin — panel · /buyurtmalar · /statistika · /yangila\n/sozlash · /emoji · /emoji_test — premium emojilar"
    )


@tail.message()
async def to_admin(message: Message):
    tg = message.from_user
    if _too_many(tg.id):
        if len(_recent[tg.id]) == LIMIT + 1:
            await message.answer("⏳ Juda ko'p xabar yubordingiz. Bir daqiqadan keyin yozing.")
        return
    async with SessionLocal() as session:
        user = await get_user(session, tg)
        last = await session.scalar(
            select(Order)
            .where(Order.user_id == user.id, Order.status.in_((OrderStatus.paid, OrderStatus.processing)))
            .order_by(Order.id.desc())
            .limit(1)
        )
    who = esc(tg.full_name) + (f" (@{esc(tg.username)})" if tg.username else "")
    head = f"💬 <b>{who}</b>\n🆔 <code>{tg.id}</code> · til: {user.bot_lang or 'uz'} · balans: {som(user.balance)}"
    if user.phone:
        head += f"\n📞 {esc(user.phone)}"
    if last:
        head += f"\n📦 Ochiq buyurtma: {last.number} — {esc(last.product_name)}"
    head += "\n\n↩️ Javob berish: shu xabarga Reply qiling"
    sent = 0
    for chat in settings.admin_chat_ids:
        try:
            info = await message.bot.send_message(chat, head)
            copy = await message.copy_to(chat, reply_to_message_id=info.message_id)
        except TelegramAPIError as ex:
            log.warning("Mijoz xabari %s ga yuborilmadi: %s", chat, ex.message)
            continue
        await bot_text.remember_relay([(info.chat.id, info.message_id), (info.chat.id, copy.message_id)], tg.id)
        sent += 1
    if not sent:
        return await message.answer(
            "😔 Hozir adminga yuborib bo'lmadi. To'g'ridan-to'g'ri yozing:",
            reply_markup=kb([b("💬 Operator bilan bog'lanish", url=integrations.support_url(), style="primary")]),
        )
    # Ketma-ket xabarlar yoki albomda tasdiq bir marta chiqadi
    now = time.monotonic()
    if now - _confirmed.get(tg.id, -99) > 30:
        await message.answer("✅ Xabaringiz adminga yuborildi. Javobni shu yerda olasiz.")
    _confirmed[tg.id] = now
